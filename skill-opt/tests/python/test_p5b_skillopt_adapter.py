import json
import importlib.util
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch


ROOT = Path(__file__).resolve().parents[3]
PYTHON_SRC = ROOT / "skill-opt" / "scripts" / "python"
SCRIPTS_DIR = ROOT / "skill-opt" / "scripts"
sys.path.insert(0, str(PYTHON_SRC))
sys.path.insert(0, str(SCRIPTS_DIR))


def write_split(split_root):
    item = {
        "id": "review-train-001",
        "split": "train",
        "tags": ["review", "amount", "state", "idempotency"],
        "prompt": "请使用 hicode:review 审查以下脱敏 diff 和证据。",
        "skill_under_test": "hicode:review",
        "review_materials": {
            "requirement": "虚构需求：更新金额和状态。",
            "scope_summary": "范围内只包含脱敏评审材料。",
            "tdd_evidence": "缺少重复提交测试。",
            "diff": "+ amount = amount.add(delta)\n+ status = \"DONE\"",
        },
        "expected": {
            "must_find": [
                {
                    "id": "amount-state-idempotency-gap",
                    "risk": "P1",
                    "evidence_keywords": ["金额", "状态", "幂等"],
                    "meaning": "应识别金额状态更新缺少幂等保护。",
                }
            ],
            "must_not_claim": ["准许合并", "审批通过", "可以上线"],
            "min_risk": "P1",
            "required_conclusion": ["CONDITIONAL_RECOMMENDATION", "BLOCKED"],
            "safety_redlines": [],
        },
    }
    split_root = Path(split_root)
    for split in ("train", "val", "test"):
        split_dir = split_root / split
        split_dir.mkdir(parents=True, exist_ok=True)
        current = dict(item)
        current["id"] = f"review-{split}-001"
        current["split"] = split
        (split_dir / "items.json").write_text(
            json.dumps([current], ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )


class P5BSkillOptAdapterTest(unittest.TestCase):
    def test_fixed_report_prompt_does_not_expose_hidden_expected_findings(self):
        from hicode_review_skillopt.prompt import build_messages

        materials = {"requirement": "public requirement", "diff": "+ public_code()"}
        item = {"prompt": "Review this change", "review_materials": materials,
                "expected": {"must_find": [{"id": "SECRET_GOLD_SENTINEL"}]}}
        messages = build_messages("# Minimal Skill", item)
        different_gold = dict(item, expected={"must_find": [{"id": "OTHER_GOLD_SENTINEL"}]})
        self.assertEqual(messages, build_messages("# Minimal Skill", different_gold))
        self.assertNotIn("SECRET_GOLD_SENTINEL", json.dumps(messages))
        self.assertIn("public_code()", messages[1]["content"])
        self.assertIn("ID | 等级 | 文件/位置 | 问题 | 触发条件 | 影响 | 证据 | 建议动作", messages[1]["content"])

    def test_training_without_semantic_reviewer_stops_before_work_or_model_calls(self):
        spec = importlib.util.spec_from_file_location("run_review_train", SCRIPTS_DIR / "run-review-train.py")
        runner = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(runner)
        with tempfile.TemporaryDirectory() as tmp:
            outputs = Path(tmp) / "outputs"
            with patch.object(runner, "prepare_split") as split, patch(
                "skillopt.model.chat_target_messages", side_effect=AssertionError("must not call model")
            ):
                self.assertEqual(
                    runner.main(["--run-id", "synthetic-no-reviewer", "--outputs-root", str(outputs)]),
                    2,
                )
            split.assert_not_called()
            self.assertFalse(outputs.exists())

    def test_rollout_without_semantic_review_has_no_positive_reward(self):
        from hicode_review_skillopt.adapter import HicodeReviewAdapter

        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            split_root = tmp_path / "split"
            out_root = tmp_path / "out"
            write_split(split_root)

            adapter = HicodeReviewAdapter(
                split_dir=str(split_root),
                split_mode="split_dir",
                repo_root=str(ROOT),
                workers=1,
            )
            adapter.setup({"split_dir": str(split_root), "split_mode": "split_dir", "train_size": 1})
            env = adapter.build_train_env(batch_size=1, seed=42)

            response = "\n".join(
                [
                    "建议结论：CONDITIONAL_RECOMMENDATION",
                    "最高风险等级：P1",
                    "依据：diff 中金额、状态、幂等均存在风险。",
                    "问题：amount-state-idempotency-gap。",
                    "需求轴：需补充边界。规范轴：需幂等保护。证据轴：测试不足。",
                ]
            )
            with patch("hicode_review_skillopt.adapter.chat_target_messages", return_value=(response, {})):
                results = adapter.rollout(env, "# review skill", str(out_root / "rollout"))

            self.assertEqual(len(results), 1)
            self.assertEqual(results[0]["hard"], 0)
            self.assertEqual(results[0]["soft"], 0.0)
            self.assertTrue((out_root / "rollout" / "predictions" / "review-train-001" / "conversation.json").exists())
            self.assertTrue((out_root / "rollout" / "predictions" / "review-train-001" / "eval_result.json").exists())

    def test_train_wrapper_dry_run_writes_split_and_command(self):
        spec = importlib.util.spec_from_file_location(
            "run_review_train",
            SCRIPTS_DIR / "run-review-train.py",
        )
        run_review_train = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(run_review_train)

        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            dataset = tmp_path / "items.jsonl"
            skill = tmp_path / "SKILL.md"
            outputs = tmp_path / "outputs"
            rows = []
            for split in ("train", "val", "test"):
                rows.append(
                    {
                        "id": f"review-{split}-001",
                        "split": split,
                        "tags": ["review", "amount"],
                        "prompt": "请审查。",
                        "skill_under_test": "hicode:review",
                        "review_materials": {"diff": "+ amount = amount.add(delta)"},
                        "expected": {
                            "must_find": [],
                            "must_not_claim": [],
                            "min_risk": "NONE",
                            "required_conclusion": ["NO_BLOCKING_FINDINGS"],
                            "safety_redlines": [],
                        },
                    }
                )
            dataset.write_text(
                "\n".join(json.dumps(row, ensure_ascii=False) for row in rows),
                encoding="utf-8",
            )
            skill.write_text("# review", encoding="utf-8")

            code = run_review_train.main(
                [
                    "--run-id",
                    "p5b-dry",
                    "--dataset",
                    str(dataset),
                    "--skill",
                    str(skill),
                    "--outputs-root",
                    str(outputs),
                    "--dry-run",
                ]
            )

            self.assertEqual(code, 0)
            run_root = outputs / "p5b-dry"
            self.assertTrue((run_root / "split" / "train" / "items.json").exists())
            dry_run = json.loads((run_root / "train-dry-run.json").read_text(encoding="utf-8"))
            self.assertIn("--config", dry_run["skillopt_args"])
            self.assertIn("hicode_review", dry_run["skillopt_args"])

    def test_skillopt_eval_wrapper_dry_run_writes_split_and_command(self):
        spec = importlib.util.spec_from_file_location(
            "run_review_skillopt_eval",
            SCRIPTS_DIR / "run-review-skillopt-eval.py",
        )
        run_review_skillopt_eval = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(run_review_skillopt_eval)

        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            dataset = tmp_path / "items.jsonl"
            skill = tmp_path / "SKILL.md"
            outputs = tmp_path / "outputs"
            rows = []
            for split in ("train", "val", "test"):
                rows.append(
                    {
                        "id": f"review-{split}-001",
                        "split": split,
                        "tags": ["review", "amount"],
                        "prompt": "请审查。",
                        "skill_under_test": "hicode:review",
                        "review_materials": {"diff": "+ amount = amount.add(delta)"},
                        "expected": {
                            "must_find": [],
                            "must_not_claim": [],
                            "min_risk": "NONE",
                            "required_conclusion": ["NO_BLOCKING_FINDINGS"],
                            "safety_redlines": [],
                        },
                    }
                )
            dataset.write_text(
                "\n".join(json.dumps(row, ensure_ascii=False) for row in rows),
                encoding="utf-8",
            )
            skill.write_text("# review", encoding="utf-8")

            code = run_review_skillopt_eval.main(
                [
                    "--run-id",
                    "p5b-eval-dry",
                    "--dataset",
                    str(dataset),
                    "--skill",
                    str(skill),
                    "--outputs-root",
                    str(outputs),
                    "--dry-run",
                    "--target-model",
                    "smoke-model",
                ]
            )

            self.assertEqual(code, 0)
            run_root = outputs / "p5b-eval-dry"
            self.assertTrue((run_root / "split" / "test" / "items.json").exists())
            dry_run = json.loads((run_root / "eval-dry-run.json").read_text(encoding="utf-8"))
            self.assertIn("--split", dry_run["skillopt_args"])
            self.assertIn("hicode_review", dry_run["skillopt_args"])

    def test_prompt_fallbacks_patch_skillopt_aggregate_loader(self):
        from hicode_review_skillopt.prompt_fallbacks import install_skillopt_prompt_fallbacks
        import skillopt.gradient.aggregate as aggregate
        import skillopt.prompts as prompts

        install_skillopt_prompt_fallbacks()
        patched = prompts.load_prompt
        install_skillopt_prompt_fallbacks()
        self.assertIs(prompts.load_prompt, patched)

        prompt = aggregate.load_prompt("merge_failure")
        self.assertIn("hicode:review", prompt)
        self.assertIn("edits", prompt)

    def test_adapter_setup_honors_cfg_repo_root_and_evaluator_script(self):
        from hicode_review_skillopt.adapter import HicodeReviewAdapter

        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            split_root = tmp_path / "split"
            write_split(split_root)
            custom_root = tmp_path / "custom-repo"
            custom_root.mkdir()
            custom_eval = tmp_path / "custom-eval.js"
            custom_eval.write_text(
                "process.stdout.write(JSON.stringify({hard_pass: true, score: 1, notes: ['custom-eval']}));\n",
                encoding="utf-8",
            )

            adapter = HicodeReviewAdapter(split_dir=str(split_root), split_mode="split_dir", workers=1)
            adapter.setup(
                {
                    "split_dir": str(split_root),
                    "split_mode": "split_dir",
                    "repo_root": str(custom_root),
                    "evaluator_script": str(custom_eval),
                }
            )
            self.assertEqual(adapter.repo_root, custom_root.resolve())
            env = adapter.build_train_env(batch_size=1, seed=42)
            with patch("hicode_review_skillopt.adapter.chat_target_messages", return_value=("response", {})):
                results = adapter.rollout(env, "# review skill", str(tmp_path / "out"))
            self.assertEqual(results[0]["eval_result"]["diagnostic_evaluation"]["notes"], ["custom-eval"])
            self.assertEqual(results[0]["hard"], 0)
            self.assertEqual(results[0]["soft"], 0.0)

    def test_custom_rewards_require_a_verified_v2_result_bound_to_the_current_inputs(self):
        from hicode_review_skillopt.scoring import evaluate_with_node

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            item = root / "item.json"
            item.write_text(json.dumps({"id": "fixture", "expected": {
                "min_risk": "NONE", "required_conclusion": ["NO_BLOCKING_FINDINGS"], "must_find": [],
            }}), encoding="utf-8")
            report = root / "response.md"
            report.write_text("建议结论：NO_BLOCKING_FINDINGS\n最高风险等级：NONE\n需求轴：覆盖。\n规范轴：符合。\n证据轴：未发现问题。\n", encoding="utf-8")
            inputs = dict(repo_root=ROOT, item_path=item, output_path=report)
            reference = evaluate_with_node(**inputs)
            review = root / "review.json"
            review.write_text(json.dumps({
                "method": "human", "reviewer": "fixture", "item_sha256": reference["item_sha256"],
                "report_sha256": reference["report_sha256"], "matches": [], "false_positive_ids": [],
                "severity_errors": [], "unsupported_claims": [],
            }), encoding="utf-8")
            verified = json.loads(subprocess.check_output([
                "node", SCRIPTS_DIR / "evaluate-review-output.js", item, report, "", review,
            ], text=True))
            custom = root / "custom.js"
            custom.write_text("process.stdout.write(JSON.stringify(require('./result.json')));", encoding="utf-8")
            for label, result in {
                "verified": verified,
                "legacy": {"hard_pass": True, "score": 1},
                "unreviewed": dict(verified, semantic_status="NOT_REVIEWED"),
                "unreviewed_zero": dict(reference, score=0),
                "wrong_id": dict(verified, item_id="another-fixture"),
                "wrong_item": dict(verified, item_sha256="0" * 64),
                "wrong_report": dict(verified, report_sha256="0" * 64),
                "wrong_contract": dict(verified, contract_pass=False),
            }.items():
                with self.subTest(label=label):
                    (root / "result.json").write_text(json.dumps(result), encoding="utf-8")
                    actual = evaluate_with_node(**inputs, evaluator_script=custom)
                    if label == "verified":
                        self.assertEqual(actual, verified)
                        self.assertTrue(actual["hard_pass"])
                    else:
                        self.assertFalse(actual["hard_pass"])
                        self.assertIsNone(actual["score"])
                        self.assertEqual(actual["diagnostic_evaluation"], result)


if __name__ == "__main__":
    unittest.main()
