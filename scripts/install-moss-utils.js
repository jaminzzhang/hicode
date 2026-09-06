// 只编辑约定的 skills.enabled 块；不重新序列化包含其他配置的整个 YAML。
function updateEnabledSkills(content, identifiers, uninstall = false) {
  const newline = content.includes("\r\n") ? "\r\n" : "\n";
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const meaningful = (line) => line.trim() && !/^\s*#/.test(line);
  const fail = () => { throw new Error("Unsupported Moss skills.enabled YAML; use a single skills: block with enabled: [] or an indented string list."); };
  const keys = lines.flatMap((line, index) => /^(?:skills|"skills"|'skills')\s*:/.test(line) ? [index] : []);
  if (keys.length > 1) fail();
  if (!keys.length) {
    if (uninstall) return content;
    return content + (content.endsWith(newline) ? "" : newline) +
      ["skills:", "  enabled:", ...identifiers.map((id) => `    - ${id}`), ""].join(newline);
  }
  const start = keys[0];
  if (!/^skills:\s*(?:#.*)?$/.test(lines[start])) fail();
  let end = start + 1;
  while (end < lines.length && (!meaningful(lines[end]) || /^\s/.test(lines[end]))) end++;
  const enabled = [];
  for (let i = start + 1; i < end; i++) {
    if (/^\s+(?:enabled|"enabled"|'enabled')\s*:/.test(lines[i])) enabled.push(i);
  }
  if (enabled.length > 1) fail();
  if (!enabled.length) {
    if (uninstall) return content;
    lines.splice(start + 1, 0, "  enabled:", ...identifiers.map((id) => `    - ${id}`));
    return lines.join(newline);
  }
  const at = enabled[0];
  const header = lines[at].match(/^  enabled:\s*(\[\])?\s*(#.*)?$/);
  if (!header) fail();
  let stop = at + 1;
  while (stop < end && (!meaningful(lines[stop]) || /^ {3}/.test(lines[stop]))) stop++;
  if (stop < end && /^\s*-/.test(lines[stop])) fail();
  const existing = new Set();
  const kept = [];
  for (const line of lines.slice(at + 1, stop)) {
    if (!meaningful(line)) { kept.push(line); continue; }
    const match = line.match(/^    - (?:([A-Za-z0-9_.:/-]+)|"([A-Za-z0-9_.:/-]+)"|'([A-Za-z0-9_.:/-]+)')\s*(?:#.*)?$/);
    if (!match || header[1]) fail();
    const id = match[1] || match[2] || match[3];
    if (uninstall && identifiers.includes(id)) continue;
    existing.add(id);
    kept.push(line);
  }
  if (!uninstall) {
    kept.unshift(...identifiers.filter((id) => !existing.has(id)).map((id) => `    - ${id}`));
  }
  const hasItems = kept.some((line) => /^    - /.test(line));
  lines.splice(at, stop - at, `  enabled:${hasItems ? "" : " []"}${header[2] ? ` ${header[2]}` : ""}`, ...kept);
  return lines.join(newline);
}

function checkSkillStatus(data, identifiers) {
  if (!data || !Array.isArray(data.skills)) throw new Error("Moss API response must contain a skills array");
  return identifiers.map((name) => {
    const matches = data.skills.filter((skill) => skill && skill.name === name);
    return { name, enabled: matches.length === 1 && matches[0].enabled === true };
  });
}

module.exports = { updateEnabledSkills, checkSkillStatus };
