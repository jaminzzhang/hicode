#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');

// Check explicit Markdown links to bundled resources, including conditional guides.
// Target-project paths remain prose/code; they are not local plugin dependencies.
function checkSkillResources(directory = path.resolve(__dirname, '../skills')) {
  const root=path.resolve(directory), errors=[], files=[];
  function walk(folder) {
    for (const entry of fs.readdirSync(folder,{withFileTypes:true})) {
      const file=path.join(folder,entry.name);
      if (entry.isSymbolicLink()) { errors.push(`${path.relative(root,file)}: symlink resource`); continue; }
      if (entry.isDirectory()) walk(file);
      else if (entry.isFile() && entry.name.endsWith('.md')) files.push(file);
    }
  }
  walk(root);
  let links=0;
  for (const file of files) {
    const text=fs.readFileSync(file,'utf8');
    for (const match of text.matchAll(/\[[^\]\n]+\]\(([^)\n]+)\)/g)) {
      const raw=match[1].trim().replace(/^<|>$/g,'');
      if (/^(?:[a-z][a-z0-9+.-]*:|#)/i.test(raw) && !path.win32.isAbsolute(raw)) continue;
      links++;
      const source=path.relative(root,file);
      let target;
      try {
        const decoded=decodeURIComponent(raw.split('#')[0]);
        if (path.isAbsolute(decoded) || path.win32.isAbsolute(decoded)) {
          errors.push(`${source}: absolute resource link ${raw}`); continue;
        }
        target=path.resolve(path.dirname(file),decoded);
      }
      catch { errors.push(`${source}: invalid resource link ${raw}`); continue; }
      const relative=path.relative(root,target);
      if (relative==='..' || relative.startsWith('..'+path.sep) || path.isAbsolute(relative)) {
        errors.push(`${source}: outside skills: ${raw}`); continue;
      }
      try {
        const stat=fs.lstatSync(target);
        if (stat.isSymbolicLink()) errors.push(`${source}: symlink target ${raw}`);
        else if (!stat.isFile()) errors.push(`${source}: resource is not a file: ${raw}`);
      } catch (error) {
        if (error.code!=='ENOENT') throw error;
        errors.push(`${source}: missing resource ${raw}`);
      }
    }
  }
  return {files:files.length,links,errors};
}
if (require.main===module) {
  const result=checkSkillResources();
  if (result.errors.length) { console.error(result.errors.join('\n'));process.exitCode=1; }
  else console.log(`Skill resource links valid: ${result.links} links in ${result.files} Markdown files`);
}
module.exports={checkSkillResources};
