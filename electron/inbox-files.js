const fs = require("fs");
const path = require("path");
const { looksLikeRequest, parseDocument, tokenAccepted } = require("../src/inbox.js");

const MAX_BYTES = 256 * 1024;
const RESERVED = new Set(["budget.json", "settings.json", "inbox-log.json"]);

function samePath(a, b) {
  if (!a || !b) return false;
  const left = path.resolve(a);
  const right = path.resolve(b);
  if (process.platform === "win32") return left.toLowerCase() === right.toLowerCase();
  return left === right;
}

function safeInboxDir(dir, userData) {
  if (!dir || typeof dir !== "string") return { ok: false, error: "Dossier invalide." };
  const resolved = path.resolve(dir);
  if (samePath(resolved, userData)) return { ok: false, error: "Ce dossier contient déjà le budget. Choisis un sous-dossier." };
  return { ok: true, dir: resolved };
}

function ensureLayout(dir) {
  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync(path.join(dir, "processed"), { recursive: true });
  fs.mkdirSync(path.join(dir, "failed"), { recursive: true });
}

function isCandidate(name) {
  if (!name || name.startsWith(".")) return false;
  const base = path.basename(name);
  if (base !== name) return false;
  if (!base.toLowerCase().endsWith(".json")) return false;
  if (base.toLowerCase().endsWith(".result.json")) return false;
  if (RESERVED.has(base.toLowerCase())) return false;
  return true;
}

function listPending(dir) {
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch (err) {
    if (err.code === "ENOENT") return [];
    throw err;
  }
  const out = [];
  for (const name of names) {
    if (!isCandidate(name)) continue;
    const fullPath = path.join(dir, name);
    let stat;
    try {
      stat = fs.statSync(fullPath);
    } catch (err) {
      continue;
    }
    if (!stat.isFile()) continue;
    out.push({ name, fullPath, mtimeMs: stat.mtimeMs, size: stat.size });
  }
  return out;
}

function inspectFile(fullPath, opts) {
  const minAge = opts && opts.minAgeMs != null ? opts.minAgeMs : 1500;
  const failAge = opts && opts.failAgeMs != null ? opts.failAgeMs : 20000;
  const token = opts && opts.token ? String(opts.token) : "";
  let stat;
  try {
    stat = fs.statSync(fullPath);
  } catch (err) {
    return { action: "wait" };
  }
  if (!stat.isFile()) return { action: "ignore" };
  const age = Date.now() - stat.mtimeMs;
  if (stat.size > MAX_BYTES) return { action: "ignore" };
  if (stat.size === 0) return age >= failAge ? { action: "ignore" } : { action: "wait" };
  if (age < minAge) return { action: "wait" };
  let text;
  try {
    text = fs.readFileSync(fullPath, "utf8");
  } catch (err) {
    return { action: "wait" };
  }
  let again;
  try {
    again = fs.statSync(fullPath);
  } catch (err) {
    return { action: "wait" };
  }
  if (again.size !== stat.size || again.mtimeMs !== stat.mtimeMs) return { action: "wait" };
  if (!looksLikeRequest(text)) return { action: "ignore" };
  const parsed = parseDocument(text);
  if (parsed.ignore) return { action: "ignore" };
  if (!parsed.ok) {
    if (age < failAge) return { action: "wait" };
    return { action: "fail", error: parsed.error || "fichier refusé" };
  }
  if (!tokenAccepted(token, parsed.document.token)) return { action: "fail", error: "jeton refusé" };
  return { action: "deliver", text };
}

function safeName(name) {
  const base = path.basename(String(name || ""));
  if (!base || base !== String(name || "") || base === "." || base === "..") return "";
  if (base.includes("\0")) return "";
  return base;
}

function moveFile(from, to) {
  try {
    fs.renameSync(from, to);
  } catch (err) {
    if (err.code !== "EXDEV") throw err;
    fs.copyFileSync(from, to);
    fs.unlinkSync(from);
  }
}

function uniqueDest(folder, name) {
  const target = path.join(folder, name);
  if (!fs.existsSync(target)) return target;
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const ext = path.extname(name);
  const stem = path.basename(name, ext);
  return path.join(folder, stem + "-" + stamp + ext);
}

function noteFor(outcome) {
  if (outcome.status === "failed") return outcome.error || "refusé";
  const lines = Array.isArray(outcome.lines) ? outcome.lines : [];
  const head = outcome.summary || "";
  return [head].concat(lines).filter(Boolean).join("\n");
}

function settleFile(dir, name, outcome) {
  const base = safeName(name);
  if (!base || !isCandidate(base)) return { ok: false, error: "nom refusé" };
  ensureLayout(dir);
  const from = path.join(dir, base);
  if (!fs.existsSync(from)) return { ok: true, missing: true };
  const folder = path.join(dir, outcome.status === "failed" ? "failed" : "processed");
  const dest = uniqueDest(folder, base);
  moveFile(from, dest);
  fs.writeFileSync(dest + ".txt", noteFor(outcome) + "\n", "utf8");
  return { ok: true, file: dest };
}

function directlyInside(parent, file) {
  if (!parent || !file) return false;
  const rel = path.relative(path.resolve(parent), path.resolve(file));
  return rel === path.basename(file);
}

module.exports = {
  MAX_BYTES,
  safeInboxDir,
  ensureLayout,
  isCandidate,
  listPending,
  inspectFile,
  settleFile,
  directlyInside,
};
