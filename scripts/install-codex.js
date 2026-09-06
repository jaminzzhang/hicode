#!/usr/bin/env node
const fs = require("fs");
const path = require("path");

const [
  ,
  ,
  mode,
  root,
  pluginTarget,
  marketplacePath,
  marketplaceDefaultName,
  marketplaceDisplayName,
  pluginName,
] = process.argv;

function assertPluginTarget(target, expectedBase, action) {
  const base = path.basename(target);
  if (base !== expectedBase) {
    throw new Error(`Refusing to ${action} non-hicode plugin target: ${target}`);
  }
  const resolved = fs.existsSync(target) ? fs.realpathSync(target) : path.resolve(target);
  const source = fs.realpathSync(root);
  if (source === resolved || source.startsWith(`${resolved}${path.sep}`)) {
    throw new Error("Refusing to replace the hicode source checkout or its parent");
  }
  if (path.resolve(marketplacePath).startsWith(`${path.resolve(target)}${path.sep}`)) {
    throw new Error("Marketplace file must be outside the plugin bundle");
  }
  try {
    if (fs.lstatSync(target).isSymbolicLink()) throw new Error("Refusing symlink plugin target");
  } catch (error) { if (error.code !== "ENOENT") throw error; }
  if (fs.existsSync(target)) {
    const manifest = path.join(target, ".codex-plugin", "plugin.json");
    if (!fs.existsSync(manifest) || JSON.parse(fs.readFileSync(manifest, "utf8")).name !== expectedBase) {
      throw new Error("Existing target is not a recognized hicode plugin bundle");
    }
  }
}

function sourcePath() {
  const catalogDir = path.dirname(path.resolve(marketplacePath));
  if (path.basename(marketplacePath) !== "marketplace.json" || path.basename(catalogDir) !== "plugins" || path.basename(path.dirname(catalogDir)) !== ".agents") {
    throw new Error("Codex marketplace must be at <root>/.agents/plugins/marketplace.json");
  }
  const relative = path.relative(path.resolve(catalogDir, "../.."), path.resolve(pluginTarget));
  if (!relative || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error("Codex plugin target must be inside the marketplace root");
  }
  return `./${relative.split(path.sep).join("/")}`;
}

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDir(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function readMarketplace(filePath) {
  if (!fs.existsSync(filePath)) {
    return {
      name: marketplaceDefaultName,
      interface: { displayName: marketplaceDisplayName },
      plugins: [],
    };
  }

  const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`${filePath} must contain a JSON object`);
  }
  if (typeof parsed.name !== "string" || !parsed.name.trim()) {
    parsed.name = marketplaceDefaultName;
  }
  if (!parsed.interface || typeof parsed.interface !== "object" || Array.isArray(parsed.interface)) {
    parsed.interface = { displayName: marketplaceDisplayName };
  } else if (typeof parsed.interface.displayName !== "string" || !parsed.interface.displayName.trim()) {
    parsed.interface.displayName = marketplaceDisplayName;
  }
  if (!Array.isArray(parsed.plugins)) {
    throw new Error(`${filePath} field plugins must be an array`);
  }
  return parsed;
}

function writeMarketplace(marketplace) {
  fs.mkdirSync(path.dirname(marketplacePath), { recursive: true });
  const temp = fs.mkdtempSync(path.join(path.dirname(marketplacePath), ".hicode-market-"));
  try {
    const staged = path.join(temp, "marketplace.json");
    fs.writeFileSync(staged, `${JSON.stringify(marketplace, null, 2)}\n`);
    fs.renameSync(staged, marketplacePath);
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
}

function install() {
  assertPluginTarget(pluginTarget, pluginName, "replace");
  const marketplace = readMarketplace(marketplacePath);
  marketplace.plugins = marketplace.plugins.filter((entry) => !entry || entry.name !== pluginName);
  marketplace.plugins.push({
    name: pluginName,
    source: {
      source: "local",
      path: sourcePath(),
    },
    policy: {
      installation: "AVAILABLE",
      authentication: "ON_INSTALL",
    },
    category: "Productivity",
  });

  fs.mkdirSync(path.dirname(pluginTarget), { recursive: true });
  const temp = fs.mkdtempSync(path.join(path.dirname(pluginTarget), ".hicode-install-"));
  const staged = path.join(temp, "new");
  const backup = path.join(temp, "old");
  let replaced = false;
  let preserveBackup = false;
  try {
    copyDir(path.join(root, ".codex-plugin"), path.join(staged, ".codex-plugin"));
    copyDir(path.join(root, "skills"), path.join(staged, "skills"));
    if (fs.existsSync(pluginTarget)) fs.renameSync(pluginTarget, backup);
    fs.renameSync(staged, pluginTarget);
    replaced = true;
    writeMarketplace(marketplace);
  } catch (error) {
    try {
      if (replaced) fs.rmSync(pluginTarget, { recursive: true, force: true });
      if (fs.existsSync(backup)) fs.renameSync(backup, pluginTarget);
    } catch (restoreError) {
      preserveBackup = true;
      throw new Error(`Restore failed; retained backup at ${backup}: ${restoreError.message}`, { cause: error });
    }
    throw error;
  } finally { if (!preserveBackup) fs.rmSync(temp, { recursive: true, force: true }); }
  process.stdout.write(marketplace.name);
}

function uninstall() {
  assertPluginTarget(pluginTarget, pluginName, "remove");
  if (fs.existsSync(marketplacePath)) {
    const marketplace = readMarketplace(marketplacePath);
    marketplace.plugins = marketplace.plugins.filter((entry) => !entry || entry.name !== pluginName);
    writeMarketplace(marketplace);
  }
  fs.rmSync(pluginTarget, { recursive: true, force: true });
}

if (mode === "install") {
  install();
} else if (mode === "uninstall") {
  uninstall();
} else if (mode === "check" || mode === "check-uninstall") {
  assertPluginTarget(pluginTarget, pluginName, "inspect");
  sourcePath();
  readMarketplace(marketplacePath);
} else {
  throw new Error(`Unknown Codex install mode: ${mode}`);
}
