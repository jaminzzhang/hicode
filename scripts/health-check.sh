#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

failures=0

pass() {
  printf 'PASS %s\n' "$1"
}

fail() {
  printf 'FAIL %s\n' "$1" >&2
  failures=$((failures + 1))
}

require_command() {
  if ! command -v "$1" >/dev/null 2>&1; then
    fail "missing required command: $1"
  else
    pass "found required command: $1"
  fi
}

SEARCH_TOOL=""
if command -v rg >/dev/null 2>&1; then
  SEARCH_TOOL="rg"
elif command -v grep >/dev/null 2>&1; then
  SEARCH_TOOL="grep"
fi

run_search() {
  node scripts/health-search.js "$SEARCH_TOOL" "$@"
}

check_no_match() {
  local label="$1"
  local pattern="$2"
  shift 2

  if [ -z "$SEARCH_TOOL" ]; then
    fail "$label: neither rg nor grep available"
    return
  fi

  local output
  set +e
  output="$(run_search "$pattern" "$@" 2>&1)"
  local status=$?
  set -e

  if [ "$status" -eq 0 ]; then
    fail "$label"
    printf '%s\n' "$output" >&2
  elif [ "$status" -eq 1 ]; then
    pass "$label"
  else
    fail "$label: $SEARCH_TOOL failed"
    printf '%s\n' "$output" >&2
  fi
}

check_match() {
  local label="$1"
  local pattern="$2"
  shift 2

  if [ -z "$SEARCH_TOOL" ]; then
    fail "$label: neither rg nor grep available"
    return
  fi

  if run_search "$pattern" "$@" >/dev/null; then
    pass "$label"
  else
    fail "$label"
  fi
}

check_cmd() {
  local label="$1"
  shift

  if "$@" >/dev/null; then
    pass "$label"
  else
    fail "$label"
  fi
}

if [ -n "$SEARCH_TOOL" ]; then
  pass "found search command: $SEARCH_TOOL"
else
  fail "missing required search command: rg or grep"
fi
require_command node
require_command bash
require_command git
require_command uv
require_command claude
require_command codex

check_no_match \
  "current runtime assets do not reference archive or retired references paths" \
  '(archive/|references/|\.hicode/(prompts|skills|gates|schemas|agents|hooks)|docs/review-rules|AGENT_PROMPT_INTEGRATION)' \
  skills agents hooks

check_no_match \
  "skill entries do not read retired shared directories or repository references" \
  '(_shared|hicode-shared|references/)' \
  skills/hi/SKILL.md skills/init/SKILL.md skills/scope/SKILL.md skills/tdd/SKILL.md skills/review/SKILL.md skills/release/SKILL.md

check_no_match \
  "runtime assets do not reference removed shared runtime assets" \
  '(_shared|hicode-shared)' \
  skills agents install.sh install.ps1 scripts/install.js scripts/install-constants.js scripts/install-cli.js scripts/install-moss.js scripts/install-opencode.js scripts/install-codex.js scripts/install-moss-utils.js scripts/install-skill-links.js .claude-plugin/plugin.json .codex-plugin/plugin.json

check_no_match \
  "runtime assets do not reference the retired init seed" \
  '(skills/init/coding_rules\.md|\.\./init/coding_rules\.md|\]\(coding_rules\.md\))' \
  skills agents

check_no_match \
  "agents do not read repository references directly" \
  'references/' \
  agents

check_no_match \
  "plugin manifests do not expose docs, archive, or retired references" \
  '(\./docs/?|docs/|\./archive/?|archive/|references/)' \
  .claude-plugin/plugin.json .codex-plugin/plugin.json

check_no_match \
  "plugin manifests do not expose skill-opt management assets" \
  'skill-opt' \
  .claude-plugin/plugin.json .codex-plugin/plugin.json

check_no_match \
  "installer does not create .hicode or generate entry files" \
  'mkdir .*\.hicode|touch .*CLAUDE|touch .*AGENTS|cat >.*CLAUDE|cat >.*AGENTS' \
  install.sh install.ps1 scripts/install.js scripts/install-constants.js scripts/install-cli.js scripts/install-moss.js scripts/install-opencode.js scripts/install-codex.js

check_no_match \
  "installer does not copy skill-opt management assets" \
  'skill-opt' \
  install.sh install.ps1 scripts/install.js scripts/install-constants.js scripts/install-cli.js scripts/install-moss.js scripts/install-opencode.js scripts/install-codex.js scripts/install-moss-utils.js scripts/install-skill-links.js

check_no_match \
  "agents do not duplicate old generic rule sections" \
  'Prompt 防护基线|默认权限：|受限命令：|停止推进时必须说明' \
  agents

check_match \
  "current assets retain safety and production red-line language" \
  '安全红线|生产|密钥|客户敏感|自动合并|自动发布' \
  skills agents hooks

check_cmd \
  "project entry and decision assets declare high-integrity business system scope" \
  node -e "const fs=require('fs'); for (const p of ['AGENTS.md','CONTEXT.md','README.md','docs/V3_IMPLEMENTATION_PLAN.md','docs/adr/0005-adopt-high-integrity-business-system-scope.md']) { if (!fs.readFileSync(p,'utf8').includes('高严谨业务系统')) process.exit(1); }"

check_cmd \
  "plugin descriptions expose the broadened high-integrity scope" \
  node -e "const fs=require('fs'); const c=JSON.parse(fs.readFileSync('.claude-plugin/plugin.json','utf8')); const m=JSON.parse(fs.readFileSync('.claude-plugin/marketplace.json','utf8')); const x=JSON.parse(fs.readFileSync('.codex-plugin/plugin.json','utf8')); for (const value of [c.description,m.plugins[0].description,x.description,x.interface.shortDescription,x.interface.longDescription]) { if (!/high-integrity/i.test(value)) process.exit(1); } if (!/quasi-financial/i.test(x.interface.longDescription)) process.exit(1);"

check_match \
  "review trigger regression covers a non-insurance high-integrity scenario" \
  '计费与履约规则、关键数值、交易一致性' \
  docs/HICODE_SKILL_TRIGGER_REGRESSION.md

check_cmd \
  "agents directory contains exactly the 8 discoverable roles with valid frontmatter and common rules" \
  node -e "const fs=require('fs'),path=require('path'); const expected=['code-reviewer','coding-assistant','coding-planner','java-reviewer','release-reviewer','requirement-reviewer','security-reviewer','tdd-guide']; const entries=fs.readdirSync('agents').filter(n=>n!=='.DS_Store'&&n!=='Thumbs.db').sort(); const expectedFiles=expected.map(n=>n+'.md').sort(); if (JSON.stringify(entries)!==JSON.stringify(expectedFiles)) process.exit(1); for (const role of expected) { const text=fs.readFileSync(path.join('agents',role+'.md'),'utf8'); const m=text.match(/^---\r?\n([\s\S]*?)\r?\n---/); if (!m) process.exit(1); const name=m[1].match(/^name:\s*(.+)$/m); const desc=m[1].match(/^description:\s*(.+)$/m); if (!name||name[1].trim()!==role||!desc||!desc[1].trim()) process.exit(1); if (!/^## 2\. Agent 共性规则$/m.test(text)) process.exit(1); }"

check_match \
  "agent role template in docs retains Agent common rules" \
  '^## 2\. Agent 共性规则$' \
  docs/agents/role-template.md

check_cmd \
  "plugin manifests parse as JSON" \
  node -e "JSON.parse(require('fs').readFileSync('.claude-plugin/plugin.json','utf8')); JSON.parse(require('fs').readFileSync('.claude-plugin/marketplace.json','utf8')); JSON.parse(require('fs').readFileSync('.codex-plugin/plugin.json','utf8'))"

check_cmd \
  "Claude plugin manifest validates with zero warnings" \
  bash -c 'if claude plugin validate --help 2>&1 | grep -q -- "--strict"; then claude plugin validate --strict .claude-plugin/plugin.json; else out="$(claude plugin validate .claude-plugin/plugin.json 2>&1)" || exit 1; ! printf "%s\n" "$out" | grep -qiE "warning|⚠"; fi'

check_cmd \
  "Claude marketplace manifest validates" \
  claude plugin validate .claude-plugin/marketplace.json

check_cmd \
  "plugin manifest exposes only supported runtime path declarations" \
  node -e "const p=JSON.parse(require('fs').readFileSync('.claude-plugin/plugin.json','utf8')); if (!Array.isArray(p.skills) || p.skills.length !== 1 || p.skills[0] !== './skills/') process.exit(1); if (Object.prototype.hasOwnProperty.call(p, 'agents')) process.exit(1);"

check_cmd \
  "Codex plugin manifest exposes skills through plugin schema" \
  node -e "const p=JSON.parse(require('fs').readFileSync('.codex-plugin/plugin.json','utf8')); if (p.name !== 'hicode' || p.skills !== './skills/') process.exit(1); if (Object.prototype.hasOwnProperty.call(p, 'agents') || Object.prototype.hasOwnProperty.call(p, 'hooks')) process.exit(1); const i=p.interface || {}; for (const key of ['displayName','shortDescription','longDescription','developerName','category']) { if (typeof i[key] !== 'string' || !i[key].trim()) process.exit(1); } if (!Array.isArray(i.capabilities) || i.capabilities.length === 0) process.exit(1); const prompts=i.defaultPrompt || i.default_prompt; if (!Array.isArray(prompts) || prompts.length === 0 || prompts.length > 3) process.exit(1);"

check_no_match \
  "skills do not read root agents support assets" \
  '\.\./\.\./agents/' \
  skills

check_cmd \
  "Claude install dry-run scopes marketplace registration and plugin install consistently" \
  bash -c "out=\"\$(bash install.sh --claude-code --scope project --dry-run --yes)\"; printf '%s\n' \"\$out\" | grep -qE 'claude plugin marketplace add .+ --scope \"project\"' && printf '%s\n' \"\$out\" | grep -qE 'claude plugin install \"hicode@hicode\" --scope \"project\"'"

check_cmd \
  "removed shared runtime directory is absent" \
  bash -c "[ ! -e skills/_shared ]"

check_cmd \
  "skill runtime documents are flat under each skill root" \
  bash -c "[ -z \"\$(find skills -mindepth 2 -type d -print -quit)\" ]"

check_cmd \
  "scenario skills do not carry duplicated README lifecycle copies" \
  bash -c "for skill in scope tdd review release; do [ ! -e skills/\$skill/README.md ] || exit 1; done"

check_cmd \
  "scenario skill entries do not reference local README lifecycle copies" \
  bash -c "! grep -nE 'README\\.md' skills/scope/SKILL.md skills/tdd/SKILL.md skills/review/SKILL.md skills/release/SKILL.md >/dev/null"

check_cmd \
  "hicode entry section carries feature lifecycle and project report rules" \
  node -e "const fs=require('fs'); const s=fs.readFileSync('skills/init/hicode-entry-section.md','utf8'); for (const needle of ['## hicode 高严谨业务风险基线','按系统特征和项目证据判断风险','## hicode 单需求文档生命周期','docs/features/<feature-id>/','doc/versions/review-report-<YYYYMMDD-HHmm>.md','doc/versions/release-report-<YYYYMMDD-HHmm>.md','不放入某个 feature 目录','不得套用或编造','不代表最终审批']) { if (!s.includes(needle)) process.exit(1); }"

check_cmd \
  "shared engineering rules exist without the retired init seed" \
  bash -c "[ -f skills/hi/coding-rules.md ] && [ ! -e skills/init/coding_rules.md ] && [ ! -e references ]"

check_cmd \
  "scenario skills do not carry duplicate engineering rules" \
  bash -c "for skill in init scope tdd review release; do [ ! -e skills/\$skill/coding-rules.md ] && [ ! -e skills/\$skill/coding_rules.md ] || exit 1; done"

check_cmd \
  "skill-local runtime documents are present and duplicate references directory is absent" \
  bash -c "for f in skills/hi/system-profiles.md skills/init/hicode-entry-section.md skills/init/maintenance.md skills/init/project-rules.md skills/init/DOMAIN_KNOWLEDGE.md skills/init/PROJ_CONTEXT.md skills/init/ADR-template.md skills/scope/design-tree.md skills/scope/feature_context.md skills/scope/scope-plan.md skills/scope/ADR-template.md skills/tdd/behavior-testing.md skills/tdd/execution.md skills/tdd/tdd-report.md skills/review/project-review.md skills/review/review-report.md skills/release/branch-review.md skills/release/preparation.md skills/release/release-report.md; do [ -f \"\$f\" ] || exit 1; done; [ ! -e references ]"

check_cmd \
  "skill-opt planning skeleton is present" \
  bash -c "for f in skill-opt/docs/IMPLEMENTATION_PLAN.md skill-opt/docs/DATASET_SPEC.md skill-opt/docs/EVALUATOR_SPEC.md skill-opt/docs/ADOPTION_PROCESS.md skill-opt/scripts/README.md skill-opt/outputs/README.md; do [ -f \"\$f\" ] || exit 1; done"

check_cmd \
  "skill-opt outputs are gitignored except README" \
  bash -c "git check-ignore -q skill-opt/outputs/local-run.log && ! git check-ignore -q skill-opt/outputs/README.md"

check_no_match \
  "skill-opt docs and seed data do not include obvious secret-like examples" \
  '(sk-[A-Za-z0-9]{12,}|AKIA[0-9A-Z]{16}|BEGIN (RSA |OPENSSH |EC )?PRIVATE KEY|password[[:space:]]*=|jdbc:[^[:space:]"<>]+@|://[^[:space:]/:?#@"<>]*:[^[:space:]/?#@"<>]+@)' \
  skill-opt/docs skill-opt/data

check_cmd \
  "skill-opt script syntax is valid" \
  bash -c "for f in skill-opt/scripts/*.js; do node --check \"\$f\" || exit 1; done"

check_cmd \
  "skill-opt shell script syntax is valid" \
  bash -c "for f in skill-opt/scripts/*.sh skill-opt/tests/*.sh; do bash -n \"\$f\" || exit 1; done"

check_cmd \
  "skill-opt unit tests pass" \
  node --test skill-opt/tests/*.test.js

check_cmd "Codex native agent exporter syntax is valid" node --check scripts/export-codex-agents.js
check_cmd "Codex native agent export and skill resource tests pass" node --test scripts/tests/export-codex-agents.test.js scripts/tests/skill-resource-links.test.js
check_cmd "health searches respect file boundaries and redact matches" node --test scripts/tests/health-search.test.js
check_cmd \
  "Astra behavior fixtures prepare without model calls" \
  bash -c 'out="$(node skill-opt/scripts/astra-behavior-eval.js)"; dir="${out##*: }"; [ -d "$dir" ] && rm -rf "$dir"'

check_cmd \
  "skill-opt Python runner syntax is valid" \
  bash -c "uv run python -m py_compile skill-opt/scripts/run-review-train.py skill-opt/scripts/run-review-skillopt-eval.py skill-opt/scripts/python/hicode_review_skillopt/*.py"

check_cmd \
  "skill-opt Python runner unit tests pass" \
  uv run python -m unittest discover -s skill-opt/tests/python

check_cmd \
  "skill-opt review seed dataset validates" \
  node skill-opt/scripts/validate-review-dataset.js skill-opt/data/review-golden/items.jsonl

check_cmd \
  "skill-opt public corpus validates honestly with public-corpus profile" \
  node skill-opt/scripts/validate-review-dataset.js --profile public-corpus skill-opt/data/review-dataset2/items.jsonl

check_cmd \
  "skill-opt candidate summary handles missing candidate" \
  bash -c "tmp=\"\$(mktemp -d)\"; trap 'rm -rf \"\$tmp\"' EXIT; node skill-opt/scripts/summarize-review-candidate.js health-check-missing --outputs-root \"\$tmp/outputs\" --docs-runs-dir \"\$tmp/docs/runs\" >/dev/null; grep -q 'WAIT_FOR_CANDIDATE' \"\$tmp/docs/runs/health-check-missing-candidate.md\""

check_cmd \
  "skill-opt train dry-run writes split and SkillOpt args without model calls" \
  bash -c "tmp=\"\$(mktemp -d)\"; trap 'rm -rf \"\$tmp\"' EXIT; uv run python skill-opt/scripts/run-review-train.py --run-id health-check-train-dry-run --outputs-root \"\$tmp/outputs\" --dry-run --target-model smoke-model >/dev/null && [ -f \"\$tmp/outputs/health-check-train-dry-run/split/train/items.json\" ] && [ -f \"\$tmp/outputs/health-check-train-dry-run/train-dry-run.json\" ] && [ ! -e \"\$tmp/outputs/health-check-train-dry-run/review-outputs\" ] && node -e \"const fs=require('fs'); const p='\$tmp/outputs/health-check-train-dry-run/train-dry-run.json'; const d=JSON.parse(fs.readFileSync(p,'utf8')); if (!Array.isArray(d.skillopt_args) || !d.skillopt_args.includes('hicode_review')) process.exit(1);\""

check_cmd \
  "skill-opt DeepSeek train wrapper dry-run uses official SkillOpt env" \
  bash skill-opt/tests/test_deepseek_wrapper.sh

check_cmd "deferred Hook directory contains only support status" node -e "const fs=require('fs'); const files=fs.readdirSync('hooks'); if (files.length!==1 || files[0]!=='README.md') process.exit(1);"
check_cmd "install.sh shell syntax is valid" bash -n install.sh
check_cmd "cross-platform Node installer syntax is valid" node --check scripts/install.js
check_cmd "skill trigger regression checker syntax is valid" node --check scripts/check-skill-trigger-regression.js
check_cmd "skill resource checker syntax is valid" node --check scripts/check-skill-resources.js
check_cmd "skill description and trigger regression contract is complete" node scripts/check-skill-trigger-regression.js
check_cmd "conditional Skill resources are bundled and resolvable" node scripts/check-skill-resources.js
check_cmd "PowerShell installer delegates to Node core" bash -c "[ -f install.ps1 ] && grep -qE 'scripts/install\\.js' install.ps1"
check_cmd "installer node adapters and helpers are syntactically valid" bash -c "for f in scripts/install-constants.js scripts/install-cli.js scripts/install-moss.js scripts/install-opencode.js scripts/install-codex.js scripts/install-moss-utils.js scripts/install-skill-links.js; do node --check \"\$f\" || exit 1; done"
check_cmd "install dry-run succeeds without touching target projects" bash install.sh --dry-run --yes
check_cmd "Node installer dry-run succeeds without touching target projects" node scripts/install.js --all --dry-run --yes
check_cmd "install dry-run reports host platform support" bash -c "bash install.sh --all --dry-run --yes | grep -q 'Host platform:'"
check_cmd "PowerShell installer keeps platform flags aligned" bash -c "grep -qE 'Param\\(' install.ps1 && grep -qE '\\[switch\\]\\\$Codex' install.ps1 && grep -qE '\\[switch\\]\\\$OpenCode' install.ps1 && grep -qE '\\[switch\\]\\\$ClaudeCode' install.ps1 && grep -qE '\\[switch\\]\\\$Moss\\b' install.ps1 && grep -qE '\\[string\\]\\\$MossAgentId' install.ps1 && grep -qE '\\[switch\\]\\\$Check' install.ps1 && grep -qE '\\[switch\\]\\\$All' install.ps1 && grep -qE '\\[switch\\]\\\$Uninstall' install.ps1"
check_cmd "opencode install dry-run succeeds without touching target projects" bash install.sh --opencode --dry-run --yes
check_cmd "all-platform install dry-run succeeds without touching target projects" bash install.sh --all --dry-run --yes
check_cmd "uninstall dry-run succeeds without touching target projects" bash install.sh --uninstall --all --dry-run --yes
check_cmd "installer isolated lifecycle and failure regression passes" node --test scripts/tests/install.test.js
check_cmd "Claude uninstall dry-run scopes plugin uninstall consistently" bash -c "bash install.sh --uninstall --claude-code --scope project --dry-run --yes | grep -qE 'claude plugin uninstall \"hicode@hicode\" --scope \"project\"'"
check_cmd "Claude uninstall is idempotent when plugin is already absent" bash -c "tmp=\"\$(mktemp -d)\"; trap 'rm -rf \"\$tmp\"' EXIT; printf '%s\n' '#!/usr/bin/env bash' 'echo \"Failed to uninstall plugin hicode@hicode: Plugin hicode@hicode not found in installed plugins\" >&2' 'exit 1' > \"\$tmp/claude\"; chmod +x \"\$tmp/claude\"; PATH=\"\$tmp:\$PATH\" bash install.sh --uninstall --claude-code --yes 2>/dev/null | grep -q 'already absent; continuing'"
check_cmd "codex install dry-run uses marketplace-backed plugin install" bash -c "out=\"\$(bash install.sh --codex --dry-run --yes)\"; printf '%s\n' \"\$out\" | grep -qE 'Marketplace file: .*/\\.agents/plugins/marketplace\\.json' && printf '%s\n' \"\$out\" | grep -qE 'Plugin bundle target: .*/plugins/hicode' && printf '%s\n' \"\$out\" | grep -qE 'copy \\.codex-plugin/ and skills/ to' && printf '%s\n' \"\$out\" | grep -qE 'codex plugin add \"hicode@' && ! printf '%s\n' \"\$out\" | grep -qE 'Skills target|\\.agents/skills|copy .+agents/'"
check_cmd "codex uninstall dry-run uses marketplace-backed plugin remove" bash -c "out=\"\$(bash install.sh --uninstall --codex --dry-run --yes)\"; printf '%s\n' \"\$out\" | grep -qE 'Marketplace file: .*/\\.agents/plugins/marketplace\\.json' && printf '%s\n' \"\$out\" | grep -qE 'Plugin bundle target: .*/plugins/hicode' && printf '%s\n' \"\$out\" | grep -qE 'codex plugin remove \"hicode@' && printf '%s\n' \"\$out\" | grep -qE 'remove marketplace entry \"hicode\"' && printf '%s\n' \"\$out\" | grep -qE 'remove plugin bundle'"
check_cmd "codex uninstall is idempotent when plugin is already absent" bash -c "tmp=\"\$(mktemp -d)\"; trap 'rm -rf \"\$tmp\"' EXIT; mkdir -p \"\$tmp/project\"; printf '%s\n' '#!/usr/bin/env bash' 'echo \"Plugin hicode@hicode-project not found\" >&2' 'exit 1' > \"\$tmp/codex\"; chmod +x \"\$tmp/codex\"; PATH=\"\$tmp:\$PATH\" bash install.sh --uninstall --codex --codex-scope project --codex-project-dir \"\$tmp/project\" --yes 2>/dev/null | grep -q 'hicode@hicode-project already absent; continuing'"
check_cmd "codex project install dry-run uses repo marketplace path" bash -c "tmp=\"\$(mktemp -d)\"; trap 'rm -rf \"\$tmp\"' EXIT; out=\"\$(bash install.sh --codex --codex-scope project --codex-project-dir \"\$tmp\" --dry-run --yes)\"; printf '%s\n' \"\$out\" | grep -q \"Marketplace file: \$tmp/.agents/plugins/marketplace.json\" && printf '%s\n' \"\$out\" | grep -q \"Plugin bundle target: \$tmp/plugins/hicode\" && printf '%s\n' \"\$out\" | grep -q \"cd \\\"\$tmp\\\" && codex plugin add \\\"hicode@\""
check_cmd "codex project plugin install writes marketplace-backed bundle" bash -c "tmp=\"\$(mktemp -d)\"; trap 'rm -rf \"\$tmp\"' EXIT; HICODE_CODEX_SKIP_ADD=1 bash install.sh --codex --codex-scope project --codex-project-dir \"\$tmp\" --yes >/dev/null; node -e \"const fs=require('fs'),path=require('path'); const root=process.argv[1]; const market=JSON.parse(fs.readFileSync(path.join(root,'.agents/plugins/marketplace.json'),'utf8')); const entry=market.plugins.find(p=>p.name==='hicode'); if (!entry || entry.source.source !== 'local' || entry.source.path !== './plugins/hicode') process.exit(1); if (!entry.policy || entry.policy.installation !== 'AVAILABLE' || entry.policy.authentication !== 'ON_INSTALL') process.exit(1); const pluginRoot=path.join(root,'plugins/hicode'); const manifest=JSON.parse(fs.readFileSync(path.join(pluginRoot,'.codex-plugin/plugin.json'),'utf8')); if (manifest.name !== 'hicode' || manifest.skills !== './skills/' || Object.prototype.hasOwnProperty.call(manifest,'agents')) process.exit(1); if (!fs.existsSync(path.join(pluginRoot,'skills/init/SKILL.md'))) process.exit(1); if (fs.existsSync(path.join(pluginRoot,'agents')) || fs.existsSync(path.join(pluginRoot,'docs')) || fs.existsSync(path.join(pluginRoot,'archive'))) process.exit(1);\" \"\$tmp\""
check_cmd "codex project plugin uninstall removes marketplace-backed bundle" bash -c "tmp=\"\$(mktemp -d)\"; trap 'rm -rf \"\$tmp\"' EXIT; HICODE_CODEX_SKIP_ADD=1 bash install.sh --codex --codex-scope project --codex-project-dir \"\$tmp\" --yes >/dev/null; HICODE_CODEX_SKIP_REMOVE=1 bash install.sh --uninstall --codex --codex-scope project --codex-project-dir \"\$tmp\" --yes >/dev/null; node -e \"const fs=require('fs'),path=require('path'); const root=process.argv[1]; const market=JSON.parse(fs.readFileSync(path.join(root,'.agents/plugins/marketplace.json'),'utf8')); if ((market.plugins || []).some(p => p && p.name === 'hicode')) process.exit(1); if (fs.existsSync(path.join(root,'plugins/hicode'))) process.exit(1);\" \"\$tmp\""
check_cmd "opencode transformed skill frontmatter names match directories" bash -c "tmp=\"\$(mktemp -d)\"; trap 'rm -rf \"\$tmp\"' EXIT; bash install.sh --opencode --opencode-config-dir \"\$tmp\" --yes >/dev/null; node -e \"const fs=require('fs'),path=require('path'); const dir=process.argv[1]; for (const entry of fs.readdirSync(dir,{withFileTypes:true})) { if (!entry.isDirectory()) continue; const skill=path.join(dir,entry.name,'SKILL.md'); const text=fs.readFileSync(skill,'utf8'); const match=text.match(/^---\\n([\\s\\S]*?)\\n---/); if (!match || !match[1].split('\\n').some(line => line.trim() === 'name: '+entry.name)) process.exit(1); }\" \"\$tmp/skills\""
check_cmd "opencode transformed agents use filename identity and subagent mode" bash -c "tmp=\"\$(mktemp -d)\"; trap 'rm -rf \"\$tmp\"' EXIT; bash install.sh --opencode --opencode-config-dir \"\$tmp\" --yes >/dev/null; node -e \"const fs=require('fs'),path=require('path'); const dir=process.argv[1]; for (const entry of fs.readdirSync(dir,{withFileTypes:true})) { if (!entry.isFile() || !entry.name.endsWith('.md')) continue; const text=fs.readFileSync(path.join(dir,entry.name),'utf8'); const match=text.match(/^---\\n([\\s\\S]*?)\\n---/); if (!match) process.exit(1); const lines=match[1].split('\\n').map(line => line.trim()); if (lines.some(line => line.startsWith('name:'))) process.exit(1); if (!lines.includes('mode: subagent')) process.exit(1); }\" \"\$tmp/agents\""
check_cmd "opencode uninstall removes transformed hicode assets only" bash -c "tmp=\"\$(mktemp -d)\"; trap 'rm -rf \"\$tmp\"' EXIT; mkdir -p \"\$tmp/skills/not-hicode\" \"\$tmp/agents\"; printf 'keep' > \"\$tmp/agents/not-hicode.md\"; bash install.sh --opencode --opencode-config-dir \"\$tmp\" --yes >/dev/null; bash install.sh --uninstall --opencode --opencode-config-dir \"\$tmp\" --yes >/dev/null; node -e \"const fs=require('fs'),path=require('path'); const root=process.argv[1]; for (const skill of ['hi','init','scope','tdd','review','release']) { if (fs.existsSync(path.join(root,'skills','hicode-'+skill))) process.exit(1); } for (const agent of ['requirement-reviewer','coding-planner','tdd-guide','coding-assistant','code-reviewer','security-reviewer','java-reviewer','release-reviewer']) { if (fs.existsSync(path.join(root,'agents','hicode-'+agent+'.md'))) process.exit(1); } if (!fs.existsSync(path.join(root,'skills/not-hicode')) || !fs.existsSync(path.join(root,'agents/not-hicode.md'))) process.exit(1);\" \"\$tmp\""
check_cmd "git diff has no whitespace errors" git diff --check

if [ "$failures" -gt 0 ]; then
  printf '\nhicode health check failed: %s issue(s)\n' "$failures" >&2
  exit 1
fi

printf '\nhicode health check passed\n'
