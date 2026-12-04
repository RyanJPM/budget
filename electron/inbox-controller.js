const { ensureLayout, listPending, inspectFile, settleFile } = require("./inbox-files.js");

function createInboxController() {
  const queue = new Map();
  const ignored = new Map();
  let ready = false;

  function forget(name) {
    queue.delete(name);
  }

  function scan(dir, opts) {
    ensureLayout(dir);
    const delivered = [];
    const settled = [];
    let waiting = 0;
    for (const entry of listPending(dir)) {
      const mark = entry.mtimeMs + ":" + entry.size;
      if (queue.has(entry.name)) continue;
      if (ignored.get(entry.name) === mark) continue;
      const read = inspectFile(entry.fullPath, opts || {});
      if (read.action === "wait") {
        waiting += 1;
        continue;
      }
      if (read.action === "ignore") {
        ignored.set(entry.name, mark);
        continue;
      }
      if (read.action === "fail") {
        settleFile(dir, entry.name, { status: "failed", error: read.error, lines: [], summary: "" });
        ignored.delete(entry.name);
        settled.push({ name: entry.name, ok: false, error: read.error, lines: [], summary: "" });
        continue;
      }
      queue.set(entry.name, { name: entry.name, text: read.text, sent: false });
      delivered.push(entry.name);
    }
    return { delivered, settled, waiting, pending: pull() };
  }

  function pull() {
    if (!ready) return [];
    const out = [];
    for (const item of queue.values()) {
      if (item.sent) continue;
      item.sent = true;
      out.push({ name: item.name, text: item.text });
    }
    return out;
  }

  function markReady() {
    ready = true;
    return pull();
  }

  function release(name) {
    const item = queue.get(name);
    if (!item) return;
    item.sent = false;
  }

  function settle(dir, name, outcome) {
    const status = outcome && outcome.ok === false ? "failed" : "processed";
    const result = settleFile(dir, name, {
      status,
      error: outcome && outcome.error,
      lines: outcome && outcome.lines,
      summary: outcome && outcome.summary,
    });
    forget(name);
    ignored.delete(name);
    return result;
  }

  function reset() {
    queue.clear();
    ignored.clear();
  }

  return { scan, pull, markReady, release, settle, reset };
}

module.exports = { createInboxController };
