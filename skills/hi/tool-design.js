"use strict";

const fs = require("node:fs");
const path = require("node:path");

const STATUS_STYLE = {
  "已验证": { bg: "#e7f6ec", border: "#1f7a3e", text: "#14532d" },
  "执行中": { bg: "#e8f1ff", border: "#1d4ed8", text: "#1e3a8a" },
  "待验证": { bg: "#eef2ff", border: "#4338ca", text: "#312e81" },
  "待执行": { bg: "#f3f4f6", border: "#6b7280", text: "#374151" },
  "待设计": { bg: "#fef9c3", border: "#a16207", text: "#713f12" },
  "待确认": { bg: "#fff7ed", border: "#c2410c", text: "#7c2d12" },
  "阻断": { bg: "#fef2f2", border: "#b91c1c", text: "#7f1d1d" },
};

const FONT = 'font-family="system-ui,-apple-system,sans-serif"';
const esc = (v) => String(v ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
const safeJson = (obj) => JSON.stringify(obj).replaceAll("<", "\\u003c").replaceAll(">", "\\u003e").replaceAll("&", "\\u0026");

function wrapText(text, maxUnits = 22, maxLines = 2) {
  const lines = [];
  let cur = "";
  let units = 0;
  for (const ch of String(text || "").trim()) {
    const w = /[\u2e80-\u9fff\uff00-\uffef]/.test(ch) ? 2 : 1;
    if (units + w > maxUnits && cur) {
      lines.push(cur);
      if (lines.length >= maxLines) return lines;
      cur = ch;
      units = w;
    } else {
      cur += ch;
      units += w;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  return lines.length ? lines : [""];
}

function detectCycle(items, getDeps) {
  const mark = new Map();
  const stack = [];
  const dfs = (id) => {
    mark.set(id, 1);
    stack.push(id);
    for (const dep of getDeps(id)) {
      if (mark.get(dep) === 1) return [...stack.slice(stack.indexOf(dep)), dep];
      if (!mark.get(dep)) { const hit = dfs(dep); if (hit) return hit; }
    }
    stack.pop();
    mark.set(id, 2);
    return null;
  };
  for (const item of items) { if (!mark.get(item.id)) { const hit = dfs(item.id); if (hit) return hit; } }
  return null;
}

function validateDesignSpec(spec) {
  const errors = [];
  if (!spec || typeof spec !== "object" || Array.isArray(spec)) return { valid: false, errors: ["Spec must be a JSON object"] };
  if (typeof spec.title !== "string" || !spec.title.trim()) errors.push("Missing required field: title");
  if (typeof spec.root_goal !== "string" || !spec.root_goal.trim()) errors.push("Missing required field: root_goal");

  const nodes = Array.isArray(spec.nodes) ? spec.nodes : [];
  const acs = Array.isArray(spec.acs) ? spec.acs : [];
  const tasks = Array.isArray(spec.tasks) ? spec.tasks : [];
  const flows = Array.isArray(spec.flows) ? spec.flows : [];
  if (nodes.length === 0) errors.push("Spec must include at least one design node in nodes[]");

  const nodeMap = new Map();
  const acMap = new Map();
  const taskMap = new Map();
  const allIds = new Set();
  for (const [list, map, kind] of [[nodes, nodeMap, "node"], [acs, acMap, "ac"], [tasks, taskMap, "task"]]) {
    for (const item of list) {
      if (!item || typeof item.id !== "string" || !item.id.trim()) { errors.push(`${kind} item missing valid id`); continue; }
      if (allIds.has(item.id)) errors.push(`Duplicate ID across spec: ${item.id}`);
      allIds.add(item.id);
      map.set(item.id, item);
    }
  }

  const nodeAcs = new Set();
  for (const node of nodes) {
    if (node.parent && node.parent !== "ROOT" && !nodeMap.has(node.parent)) errors.push(`Node ${node.id} references unknown parent: ${node.parent}`);
    for (const acId of node.acs || []) {
      if (!acMap.has(acId)) errors.push(`Node ${node.id} references unknown AC: ${acId}`);
      else nodeAcs.add(acId);
    }
  }
  for (const ac of acs) {
    if (!nodeAcs.has(ac.id)) errors.push(`Orphan AC not mapped by any design node: ${ac.id}`);
  }

  const taskAcs = new Set();
  for (const task of tasks) {
    for (const nId of task.nodes || []) if (!nodeMap.has(nId)) errors.push(`Task ${task.id} references unknown node: ${nId}`);
    for (const acId of task.acs || []) {
      if (!acMap.has(acId)) errors.push(`Task ${task.id} references unknown AC: ${acId}`);
      else taskAcs.add(acId);
    }
    for (const dId of task.depends_on || []) if (!taskMap.has(dId)) errors.push(`Task ${task.id} depends on unknown task: ${dId}`);
  }
  if (tasks.length > 0) {
    for (const ac of acs) if (!taskAcs.has(ac.id)) errors.push(`AC not covered by any TDD task: ${ac.id}`);
  }
  for (const f of flows) if (!nodeMap.has(f.from) || !nodeMap.has(f.to)) errors.push(`Flow references unknown node: ${f.from} -> ${f.to}`);

  const nCycle = detectCycle(nodes, (id) => {
    const p = nodeMap.get(id)?.parent;
    return p && p !== "ROOT" && nodeMap.has(p) ? [p] : [];
  });
  if (nCycle) errors.push(`Design tree parent cycle detected: ${nCycle.join(" -> ")}`);
  const tCycle = detectCycle(tasks, (id) => (taskMap.get(id)?.depends_on || []).filter((d) => taskMap.has(d)));
  if (tCycle) errors.push(`Task dependency cycle detected: ${tCycle.join(" -> ")}`);

  return { valid: errors.length === 0, errors };
}

function computeLayers(items, getParents) {
  const depth = new Map();
  const resolve = (id) => {
    if (depth.has(id)) return depth.get(id);
    const parents = getParents(id);
    const lv = parents.length === 0 ? 0 : Math.max(...parents.map(resolve)) + 1;
    depth.set(id, lv);
    return lv;
  };
  const buckets = [];
  for (const item of items) {
    const lv = resolve(item.id);
    if (!buckets[lv]) buckets[lv] = [];
    buckets[lv].push(item);
  }
  return buckets.filter(Boolean);
}

function summarizeCounts(spec) {
  const all = [...(spec.nodes || []), ...(spec.tasks || [])];
  return {
    nodes: (spec.nodes || []).length,
    tasks: (spec.tasks || []).length,
    acs: (spec.acs || []).length,
    blocked: all.filter((i) => i.status === "阻断").length,
    pending: all.filter((i) => i.status === "待确认").length,
  };
}

function renderSvg(spec) {
  const nodes = spec.nodes || [];
  const tasks = spec.tasks || [];
  const flows = spec.flows || [];
  const counts = summarizeCounts(spec);
  const [boxW, boxH, gapX, gapY, padX] = [224, 92, 40, 62, 36];

  const nodeLayers = computeLayers(nodes, (id) => {
    const p = nodes.find((n) => n.id === id)?.parent;
    return p && p !== "ROOT" ? [p] : [];
  });
  const taskLayers = tasks.length ? computeLayers(tasks, (id) => tasks.find((t) => t.id === id)?.depends_on || []) : [];
  const maxCols = Math.max(1, ...nodeLayers.map((l) => l.length), ...taskLayers.map((l) => l.length));
  const width = Math.max(780, padX * 2 + maxCols * boxW + (maxCols - 1) * gapX);
  const pos = new Map();

  let y = 114;
  const rootW = Math.min(width - padX * 2, 480);
  const rootBox = { x: (width - rootW) / 2, y, w: rootW, h: 52 };
  y += rootBox.h + gapY;

  const placeLayers = (layers, kind) => {
    for (const layer of layers) {
      const rowW = layer.length * boxW + (layer.length - 1) * gapX;
      let x = (width - rowW) / 2;
      for (const item of layer) {
        pos.set(item.id, { x, y, w: boxW, h: boxH, kind, item });
        x += boxW + gapX;
      }
      y += boxH + gapY;
    }
  };

  placeLayers(nodeLayers, "node");
  let taskZoneY = null;
  if (taskLayers.length > 0) {
    taskZoneY = y - 20;
    y += 38;
    placeLayers(taskLayers, "task");
  }

  const height = y + 20;
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${esc(spec.title)}">`,
    `<defs><marker id="arr-s" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M 0 1 L 10 5 L 0 9 z" fill="#475569"/></marker><marker id="arr-d" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M 0 1 L 10 5 L 0 9 z" fill="#2563eb"/></marker></defs>`,
    `<rect width="${width}" height="${height}" fill="#ffffff"/>`,
    `<rect x="0" y="0" width="${width}" height="92" fill="#0f172a"/>`,
    `<text x="24" y="34" fill="#f8fafc" ${FONT} font-size="18" font-weight="700">${esc(spec.title)}</text>`,
    `<text x="24" y="58" fill="#cbd5e1" ${FONT} font-size="12">计划: ${esc(spec.plan_ref || "对话方案")} (${esc(spec.plan_version || "v1")}) | 状态: ${esc(spec.confirmation_status || "设计视图")} | 节点 ${counts.nodes} · 任务 ${counts.tasks} · 阻断 ${counts.blocked} · 待确认 ${counts.pending}</text>`,
    `<text x="24" y="78" fill="#94a3b8" ${FONT} font-size="11">图例：实线=组成/执行依赖(先完成) · 虚线=设计覆盖映射 · 颜色与文字双重标识状态</text>`,
  ];

  if (taskZoneY !== null) {
    parts.push(
      `<line x1="24" y1="${taskZoneY}" x2="${width - 24}" y2="${taskZoneY}" stroke="#cbd5e1" stroke-dasharray="6 4"/>`,
      `<text x="24" y="${taskZoneY + 18}" fill="#334155" ${FONT} font-size="12" font-weight="700">TDD 实施任务区（虚线：设计覆盖；实线：先完成依赖）</text>`
    );
  }

  const drawEdge = (a, b, { dashed = false, color = "#475569", label = "" } = {}) => {
    const style = dashed ? `stroke="${color}" stroke-opacity="0.68" stroke-width="1.5" stroke-dasharray="5 4" marker-end="url(#arr-d)"` : `stroke="${color}" stroke-width="1.6" marker-end="url(#arr-s)"`;
    if (Math.abs(a.y - b.y) < 10) {
      const [left, right] = a.x <= b.x ? [a, b] : [b, a];
      const [x1, y1, x2, y2] = a.x <= b.x ? [left.x + left.w, left.y + left.h / 2, right.x, right.y + right.h / 2] : [right.x, right.y + right.h / 2, left.x + left.w, left.y + left.h / 2];
      parts.push(`<path d="M ${x1} ${y1} L ${x2} ${y2}" fill="none" ${style}/>`);
      if (label) parts.push(`<text x="${(x1 + x2) / 2}" y="${y1 - 6}" text-anchor="middle" fill="${color}" ${FONT} font-size="10">${esc(label)}</text>`);
      return;
    }
    const [x1, y1, x2, y2] = [a.x + a.w / 2, a.y + a.h, b.x + b.w / 2, b.y];
    const span = y2 - y1;
    const bend = dashed && span > 180 ? (x1 <= x2 ? -52 : 52) : 0;
    const midY = (y1 + y2) / 2;
    parts.push(`<path d="M ${x1} ${y1} C ${x1 + bend} ${midY}, ${x2 + bend} ${midY}, ${x2} ${y2}" fill="none" ${style}/>`);
    if (label) parts.push(`<text x="${(x1 + x2) / 2 + bend * 0.4}" y="${midY - 5}" text-anchor="middle" fill="${color}" ${FONT} font-size="10">${esc(label)}</text>`);
  };

  for (const n of nodes) drawEdge(n.parent && n.parent !== "ROOT" ? pos.get(n.parent) : rootBox, pos.get(n.id), { label: "组成" });
  for (const f of flows) drawEdge(pos.get(f.from), pos.get(f.to), { color: "#0f766e", label: f.label || "流转" });
  for (const t of tasks) {
    const tb = pos.get(t.id);
    for (const nId of t.nodes || []) drawEdge(pos.get(nId), tb, { dashed: true, color: "#2563eb" });
    for (const dId of t.depends_on || []) drawEdge(pos.get(dId), tb, { color: "#334155", label: "先完成" });
  }

  parts.push(
    `<rect x="${rootBox.x}" y="${rootBox.y}" width="${rootBox.w}" height="${rootBox.h}" rx="10" fill="#eff6ff" stroke="#1d4ed8" stroke-width="2"/>`,
    `<text x="${rootBox.x + rootBox.w / 2}" y="${rootBox.y + 31}" text-anchor="middle" fill="#1e3a8a" ${FONT} font-size="14" font-weight="700">根目标：${esc(spec.root_goal)}</text>`
  );

  for (const [id, box] of pos.entries()) {
    const item = box.item;
    const status = item.status || "待执行";
    const st = STATUS_STYLE[status] || STATUS_STYLE["待执行"];
    const lines = wrapText(item.label || id, 28, 2);
    const acLine = (item.acs || []).length ? `AC: ${(item.acs || []).join("/")}` : "";
    parts.push(
      `<g class="hc-node" data-id="${esc(id)}" data-status="${esc(status)}" tabindex="0" role="button" aria-label="${esc(`${id} ${item.label || ""} ${status}`)}">`,
      `<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="8" fill="${st.bg}" stroke="${st.border}" stroke-width="1.8"/>`,
      `<text x="${box.x + 12}" y="${box.y + 21}" fill="${st.text}" ${FONT} font-size="12" font-weight="700">${esc(id)} · [${esc(status)}]</text>`,
      ...lines.map((ln, idx) => `<text x="${box.x + 12}" y="${box.y + 42 + idx * 17}" fill="#0f172a" ${FONT} font-size="12">${esc(ln)}</text>`),
      `<text x="${box.x + 12}" y="${box.y + box.h - 10}" fill="#475569" ${FONT} font-size="10">${esc(acLine)}</text></g>`
    );
  }
  parts.push("</svg>");
  return parts.join("\n");
}

function renderHtml(spec, svgMarkup) {
  const counts = summarizeCounts(spec);
  const payload = safeJson({
    title: spec.title,
    root_goal: spec.root_goal,
    plan_ref: spec.plan_ref || "对话方案",
    plan_version: spec.plan_version || "v1",
    confirmation_status: spec.confirmation_status || "设计视图",
    nodes: spec.nodes || [],
    tasks: spec.tasks || [],
    acs: spec.acs || [],
  });
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(spec.title)}</title>
<style>
:root{color-scheme:light;font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
*{box-sizing:border-box} body{margin:0;background:#f8fafc;color:#0f172a}
header{position:sticky;top:0;z-index:10;background:#0f172a;color:#f8fafc;padding:12px 20px;display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between}
.meta{font-size:12px;color:#cbd5e1} .badges{display:flex;flex-wrap:wrap;gap:8px}
.badge{border:1px solid #475569;background:#1e293b;color:#f8fafc;border-radius:999px;padding:4px 10px;font-size:12px;cursor:pointer}
.badge.warn{border-color:#f97316;background:#7c2d12} .badge.danger{border-color:#ef4444;background:#7f1d1d}
.toolbar{padding:10px 20px;background:#fff;border-bottom:1px solid #e2e8f0;display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.toolbar input{padding:6px 10px;border:1px solid #cbd5e1;border-radius:6px;min-width:200px}
.toolbar button{padding:6px 10px;border:1px solid #cbd5e1;background:#fff;border-radius:6px;cursor:pointer;font-size:12px}
.toolbar button[aria-pressed="true"]{background:#1d4ed8;color:#fff;border-color:#1d4ed8}
main{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:16px;padding:16px 20px;align-items:start}
.canvas{background:#fff;border:1px solid #e2e8f0;border-radius:10px;overflow-x:auto;padding:8px}
.canvas svg{max-width:100%;height:auto;display:block;margin:0 auto}
.hc-node{cursor:pointer} .hc-node:focus{outline:none}
.hc-node:focus rect,.hc-node.selected rect{stroke-width:3.2;filter:drop-shadow(0 0 4px rgba(37,99,235,.45))}
.hc-node.dimmed{opacity:.22}
aside{background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:16px;position:sticky;top:76px}
aside h2{margin:0 0 8px;font-size:16px} .kv{font-size:13px;margin:8px 0;line-height:1.5}
.notice{font-size:12px;color:#475569;border-top:1px solid #e2e8f0;margin-top:14px;padding-top:10px}
@media(max-width:860px){main{grid-template-columns:1fr}aside{position:static}}
</style></head><body>
<header>
  <div><strong>${esc(spec.title)}</strong><div class="meta">计划来源: ${esc(spec.plan_ref || "对话方案")} (${esc(spec.plan_version || "v1")}) · 确认状态: ${esc(spec.confirmation_status || "设计视图")}</div></div>
  <div class="badges" aria-label="关键状态计数">
    <button class="badge" data-filter="ALL">全部 (${counts.nodes + counts.tasks})</button>
    <button class="badge danger" data-filter="阻断">阻断 (${counts.blocked})</button>
    <button class="badge warn" data-filter="待确认">待确认 (${counts.pending})</button>
  </div>
</header>
<div class="toolbar" role="region" aria-label="筛选与检索">
  <input id="q" type="search" placeholder="按 ID、名称或 AC 检索..." aria-label="按 ID、名称或 AC 检索">
  <button data-status="ALL" aria-pressed="true">全部</button><button data-status="阻断" aria-pressed="false">阻断</button><button data-status="待确认" aria-pressed="false">待确认</button><button data-status="待执行" aria-pressed="false">待执行</button><button data-status="执行中" aria-pressed="false">执行中</button><button data-status="已验证" aria-pressed="false">已验证</button>
</div>
<main>
  <section class="canvas" aria-label="设计树与任务映射图">${svgMarkup}</section>
  <aside id="detail" aria-live="polite">
    <h2>节点 / 任务详情</h2>
    <p class="kv">点击或使用 Tab + Enter 选中图中任意节点或任务，查看规则、验收项、修改范围与阻断原因。</p>
    <div class="notice">本页面为原计划的本地展示副本；页面筛选或切换仅用于理解方案，不代表实施确认或测试通过证据。</div>
  </aside>
</main>
<script>
const DATA=${payload};
const acById=Object.fromEntries(DATA.acs.map(a=>[a.id,a.text]));
const items=new Map([...DATA.nodes.map(n=>[n.id,{...n,_type:"设计节点"}]),...DATA.tasks.map(t=>[t.id,{...t,_type:"实施任务"}])]);
let activeStatus="ALL",selectedId=null;
const h=s=>String(s??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
function applyFilters(){
  const q=document.getElementById("q").value.trim().toLowerCase();
  document.querySelectorAll(".hc-node").forEach(el=>{
    const id=el.dataset.id,it=items.get(id)||{},st=el.dataset.status||"";
    const hay=[id,it.label,it.summary,...(it.acs||[])].join(" ").toLowerCase();
    el.classList.toggle("dimmed",!((activeStatus==="ALL"||st===activeStatus)&&(!q||hay.includes(q))));
    el.classList.toggle("selected",id===selectedId);
  });
}
function showDetail(id){
  selectedId=id;applyFilters();const it=items.get(id);if(!it)return;
  const acHtml=(it.acs||[]).map(a=>"<li><strong>"+h(a)+"</strong>: "+h(acById[a]||"")+"</li>").join("");
  document.getElementById("detail").innerHTML="<h2>"+h(it.id)+" · "+h(it.label||"")+"</h2>"+
    "<div class='kv'><strong>类型:</strong> "+h(it._type)+" | <strong>状态:</strong> "+h(it.status||"待执行")+"</div>"+
    (it.summary?"<div class='kv'><strong>说明:</strong> "+h(it.summary)+"</div>":"")+
    (it.blocked_reason?"<div class='kv'><strong>阻断/待确认原因:</strong> "+h(it.blocked_reason)+"</div>":"")+
    ((it.nodes||[]).length?"<div class='kv'><strong>覆盖节点:</strong> "+h(it.nodes.join(", "))+"</div>":"")+
    ((it.depends_on||[]).length?"<div class='kv'><strong>前置依赖:</strong> "+h(it.depends_on.join(", "))+"</div>":"")+
    ((it.files||[]).length?"<div class='kv'><strong>修改范围:</strong> "+h(it.files.join(", "))+"</div>":"")+
    (acHtml?"<div class='kv'><strong>验收项:</strong><ul>"+acHtml+"</ul></div>":"")+
    "<div class='notice'>计划来源: "+h(DATA.plan_ref)+" ("+h(DATA.plan_version)+") · 页面交互仅用于理解，不构成实施确认。</div>";
}
function setStatus(st){activeStatus=st;document.querySelectorAll(".toolbar button[data-status]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.status===st)));applyFilters();}
document.querySelectorAll(".hc-node").forEach(el=>{el.addEventListener("click",()=>showDetail(el.dataset.id));el.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();showDetail(el.dataset.id);}});});
document.querySelectorAll(".toolbar button[data-status]").forEach(b=>b.addEventListener("click",()=>setStatus(b.dataset.status)));
document.querySelectorAll("header .badge[data-filter]").forEach(b=>b.addEventListener("click",()=>setStatus(b.dataset.filter)));
document.getElementById("q").addEventListener("input",applyFilters);
document.addEventListener("keydown",e=>{if(e.key==="Escape"){selectedId=null;setStatus("ALL");}});
</script></body></html>
`;
}

function runDesignCommand(argv, guard) {
  const opts = { input: null, outDir: null, name: "design-tree", format: "both", validateOnly: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => {
      if (i + 1 >= argv.length || argv[i + 1].startsWith("--")) throw guard.createExitError(2, `Missing value for ${arg}`);
      return argv[++i];
    };
    if (arg === "--input") opts.input = next();
    else if (arg === "--out-dir") opts.outDir = next();
    else if (arg === "--name") opts.name = next();
    else if (arg === "--format") opts.format = next();
    else if (arg === "--validate-only") opts.validateOnly = true;
    else throw guard.createExitError(2, `Unknown option for render: ${arg}`);
  }
  if (!opts.input) throw guard.createExitError(2, "render requires --input <spec.json|->");
  if (!["svg", "html", "both"].includes(opts.format)) throw guard.createExitError(2, `Unsupported --format: ${opts.format}`);
  if (!/^[A-Za-z0-9._-]+$/.test(opts.name)) throw guard.createExitError(2, `Invalid --name: ${opts.name}`);
  let raw;
  if (opts.input === "-") {
    raw = fs.readFileSync(0, "utf8");
  } else {
    const resolved = path.resolve(opts.input);
    if (guard.isSensitiveRelativePath(path.basename(resolved)).blocked) throw guard.createExitError(2, `Refusing sensitive input file: ${opts.input}`);
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) throw guard.createExitError(2, `Input file not found: ${opts.input}`);
    raw = fs.readFileSync(resolved, "utf8");
  }
  let spec;
  try { spec = JSON.parse(raw); } catch (e) { throw guard.createExitError(2, `Invalid JSON spec: ${e.message}`); }
  const validation = validateDesignSpec(spec);
  if (!validation.valid) return { exitCode: 1, stdout: `${JSON.stringify({ valid: false, errors: validation.errors }, null, 2)}\n`, stderr: "" };
  if (opts.validateOnly) return { exitCode: 0, stdout: `${JSON.stringify({ valid: true, counts: summarizeCounts(spec) }, null, 2)}\n`, stderr: "" };
  const svg = renderSvg(spec);
  const html = opts.format === "svg" ? null : renderHtml(spec, svg);
  const outputs = {};
  if (opts.outDir) {
    const dir = path.resolve(opts.outDir);
    fs.mkdirSync(dir, { recursive: true });
    if (opts.format !== "html") { outputs.svg = path.join(dir, `${opts.name}.svg`); fs.writeFileSync(outputs.svg, `${svg}\n`, "utf8"); }
    if (opts.format !== "svg") { outputs.html = path.join(dir, `${opts.name}.html`); fs.writeFileSync(outputs.html, html, "utf8"); }
  }
  return { exitCode: 0, stdout: `${JSON.stringify({ valid: true, counts: summarizeCounts(spec), outputs }, null, 2)}\n`, stderr: "" };
}

module.exports = { renderHtml, renderSvg, runDesignCommand, validateDesignSpec };
