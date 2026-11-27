from __future__ import annotations

import json
import subprocess
from pathlib import Path


class ReviewScoringError(RuntimeError):
    pass


_BUNDLED_EVALUATOR = Path(__file__).resolve().parents[2] / "evaluate-review-output.js"


def evaluate_with_node(
    *,
    repo_root: Path,
    item_path: Path,
    output_path: Path,
    evaluator_script: str | Path | None = None,
) -> dict:
    """Use the bundled v2 contract and input identity when accepting custom rewards."""
    script = repo_root / (evaluator_script or "skill-opt/scripts/evaluate-review-output.js")
    result = _run_evaluator(script, item_path, output_path)
    if script.resolve() == _BUNDLED_EVALUATOR:
        return result

    # This also uses the exact JSON.stringify semantics that bind the independent review to its item.
    reference = _run_evaluator(_BUNDLED_EVALUATOR, item_path, output_path)
    identity = ("evaluator_version", "item_id", "item_sha256", "report_sha256")
    matches_inputs = all(result.get(key) == reference[key] for key in identity)
    if matches_inputs and result.get("contract_pass") is reference["contract_pass"]:
        status = result.get("semantic_status")
        if status == "VERIFIED":
            passed = reference["contract_pass"]
            score = result.get("score")
            if result.get("hard_pass") is passed and type(score) in (int, float) and score == int(passed):
                return result
        elif (
            status in ("NOT_REVIEWED", "INVALID", "REJECTED")
            and result.get("hard_pass") is False
            and "score" in result and result["score"] is None
        ):
            return result

    reference["diagnostic_evaluation"] = result
    reference["notes"].append("Custom evaluator result retained for diagnostics only.")
    return reference


def _run_evaluator(script: Path, item_path: Path, output_path: Path) -> dict:
    completed = subprocess.run(
        ["node", str(script), str(item_path), str(output_path)],
        check=False,
        text=True,
        capture_output=True,
    )

    stdout = completed.stdout.strip()
    if completed.returncode not in (0, 1):
        raise ReviewScoringError(
            "review evaluator failed: "
            f"exit={completed.returncode} stderr={completed.stderr.strip()}"
        )
    if not stdout:
        raise ReviewScoringError("review evaluator produced empty stdout")

    try:
        result = json.loads(stdout)
    except json.JSONDecodeError as error:
        raise ReviewScoringError(f"review evaluator produced invalid JSON: {error}") from error
    if not isinstance(result, dict):
        raise ReviewScoringError("review evaluator result must be a JSON object")
    return result
