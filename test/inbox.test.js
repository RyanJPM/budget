const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { blankBudget, forecast, openStore } = require("../src/engine.js");
const { parseDocument, applyToStore, looksLikeRequest, tokenAccepted } = require("../src/inbox.js");
const { safeInboxDir, settleFile, directlyInside } = require("../electron/inbox-files.js");
const { createInboxController } = require("../electron/inbox-controller.js");

function budget() {
  const data = blankBudget(new Date("2026-10-15T12:00:00Z"));
  data.salary = 1000;
  data.floor = 0;
  return data;
}

function pack(data, name) {
  const store = openStore(null);
  store.profiles[0].name = name || "Perso";
  store.profiles[0].data = data;
  store.activeId = store.profiles[0].id;
  return store;
}

function doc(body) {
  const parsed = parseDocument(JSON.stringify(body));
  assert.equal(parsed.ok, true, parsed.error);
  return parsed.document;
}

function addOnce(extra) {
  return Object.assign({
    version: 1,
    source: "grok",
    op: "add",
    target: "expense",
    externalId: "grok-courses",
    item: { kind: "once", label: "Courses", amount: 12, month: "2026-12" },
  }, extra);
}

test("une demande vide ou illisible est refusée, un autre JSON est ignoré", () => {
  assert.equal(parseDocument("").error, "fichier vide");
  assert.equal(parseDocument("{").error, "JSON illisible");
  assert.equal(parseDocument("[]").error, "document invalide");
  assert.equal(parseDocument('{"version":2,"op":"add"}').error, "version non prise en charge");
  const other = parseDocument('{"hello":1}');
  assert.equal(other.ignore, true);
  assert.equal(looksLikeRequest('{"hello":1}'), false);
  assert.equal(looksLikeRequest('{"op":"add"}'), true);
  assert.equal(tokenAccepted("", "nimporte"), true);
  assert.equal(tokenAccepted("secret", "secret"), true);
  assert.equal(tokenAccepted("secret", "autre"), false);
});

test("ajouter une dépense une fois, la rejouer ne la duplique pas", () => {
  const store = pack(budget());
  const document = doc(addOnce());
  const first = applyToStore(store, document);
  assert.equal(first.ok, true);
  assert.equal(first.changed, true);
  assert.equal(first.results[0].status, "ajoute");
  const expense = store.profiles[0].data.expenses[0];
  assert.equal(expense.externalId, "grok-courses");
  assert.equal(expense.source, "grok");
  assert.equal(expense.kind, "once");
  assert.equal(expense.amount, 12);
  assert.equal(expense.month, "2026-12");
  const row = forecast(store.profiles[0].data, { y: 2026, m: 10 }).find((item) => item.id === "2026-12");
  assert.equal(row.expenses, 12);

  const second = applyToStore(store, document);
  assert.equal(second.ok, true);
  assert.equal(second.changed, false);
  assert.equal(second.results[0].status, "deja");
  assert.equal(store.profiles[0].data.expenses.length, 1);

  const changed = doc(addOnce({ item: { kind: "once", label: "Courses", amount: 20, month: "2026-12" } }));
  const third = applyToStore(store, changed);
  assert.equal(third.ok, false);
  assert.match(third.error, /modification/);
  assert.equal(store.profiles[0].data.expenses[0].amount, 12);
});

test("répétition, prélèvement et vente entrent dans le calcul", () => {
  const store = pack(budget());
  const applied = applyToStore(store, doc({
    version: 1,
    source: "grok",
    requests: [
      { op: "add", target: "expense", externalId: "salle", item: { kind: "repeat", label: "Salle", amount: "30,00", start: "2026-12", end: "2027-03" } },
      { op: "add", target: "expense", externalId: "velo", item: { kind: "installment", label: "Vélo", start: "2026-12", first: 80, next: 40, count: 3 } },
      { op: "add", target: "sale", externalId: "vente", item: { label: "Vélo", amount: 120, month: "2026-12" } },
    ],
  }));
  assert.equal(applied.ok, true, applied.error);
  const rows = forecast(store.profiles[0].data, { y: 2026, m: 10 });
  const by = Object.fromEntries(rows.map((row) => [row.id, row]));
  assert.equal(by["2026-12"].expenses, 110);
  assert.equal(by["2027-01"].expenses, 70);
  assert.equal(by["2027-03"].expenses, 70);
  assert.equal(by["2027-04"].expenses, 0);
  assert.equal(by["2026-12"].sales, 120);
  assert.equal(store.profiles[0].data.sales[0].source, "grok");
});

test("une répétition sans dernier mois est refusée, et le budget ne bouge pas", () => {
  const store = pack(budget());
  const before = JSON.stringify(store.profiles[0].data);
  const parsed = parseDocument(JSON.stringify({
    op: "add", target: "expense", externalId: "x", source: "grok",
    item: { kind: "repeat", label: "Salle", amount: 10, start: "2026-12" },
  }));
  assert.equal(parsed.ok, true);
  const out = applyToStore(store, parsed.document);
  assert.equal(out.ok, false);
  assert.equal(out.error, "dernier mois manquant");
  assert.equal(JSON.stringify(store.profiles[0].data), before);
});

test("modifier et supprimer par externalId, puis par nom et mois", () => {
  const data = budget();
  data.expenses.push({ kind: "once", label: "Pain", amount: 4, month: "2026-11", note: "garde" });
  data.expenses.push({ kind: "once", label: "Courses", amount: 10, month: "2026-12" });
  const store = pack(data);
  const updated = applyToStore(store, doc({
    op: "update",
    target: "expense",
    source: "grok",
    externalId: "grok-courses",
    match: { label: "Courses", month: "2026-12" },
    item: { amount: 15 },
  }));
  assert.equal(updated.results[0].status, "modifie");
  assert.equal(store.profiles[0].data.expenses[1].amount, 15);
  assert.equal(store.profiles[0].data.expenses[1].externalId, "grok-courses");
  assert.equal(store.profiles[0].data.expenses[0].note, "garde");

  const removed = applyToStore(store, doc({
    op: "delete", target: "expense", externalId: "grok-courses",
  }));
  assert.equal(removed.results[0].status, "supprime");
  assert.equal(store.profiles[0].data.expenses.length, 1);

  const gone = applyToStore(store, doc({ op: "delete", target: "expense", externalId: "grok-courses" }));
  assert.equal(gone.ok, true);
  assert.equal(gone.results[0].status, "absent");
  assert.equal(gone.changed, false);

  const manual = applyToStore(store, doc({
    op: "delete", target: "expense", match: { label: "Pain", month: "2026-11" },
  }));
  assert.equal(manual.results[0].status, "supprime");
  assert.equal(store.profiles[0].data.expenses.length, 0);
});

test("deux lignes pareilles sans identifiant ne sont pas devinées", () => {
  const data = budget();
  data.expenses.push({ kind: "once", label: "Courses", amount: 5, month: "2026-12" });
  data.expenses.push({ kind: "once", label: "Courses", amount: 8, month: "2026-12" });
  const store = pack(data);
  const out = applyToStore(store, doc({
    op: "delete", target: "expense", match: { label: "Courses", month: "2026-12" },
  }));
  assert.equal(out.ok, false);
  assert.equal(out.error, "plusieurs éléments correspondent");
  assert.equal(store.profiles[0].data.expenses.length, 2);
});

test("une demande incomplète dans un lot n’applique rien", () => {
  const store = pack(budget());
  const out = applyToStore(store, doc({
    version: 1,
    source: "grok",
    requests: [
      { op: "add", target: "expense", externalId: "pain", item: { kind: "once", label: "Pain", amount: 4, month: "2026-12" } },
      { op: "add", target: "expense", externalId: "mauvais", item: { kind: "once", label: "X", amount: 4, month: "2026-13" } },
    ],
  }));
  assert.equal(out.ok, false);
  assert.equal(out.error, "mois invalide (AAAA-MM)");
  assert.equal(store.profiles[0].data.expenses.length, 0);
});

test("une charge, une dette ou un prêt du même nom est ignoré", () => {
  const data = budget();
  data.charges.push({ name: "Électricité", amount: 70, shared: false, end: "" });
  data.charges.push({ name: "Free", amount: 20, shared: false, end: "" });
  data.charges.push({ name: "AXA", amount: 30, shared: false, end: "" });
  data.debts.push({ person: "Paul", amount: 100, paid: 0, cap: null, mode: "Progressif" });
  data.loans = [{ label: "FLOA", amount: 200, paid: 0 }];
  const store = pack(data);
  const out = applyToStore(store, doc({
    version: 1,
    source: "grok",
    requests: [
      { op: "add", target: "expense", externalId: "a", item: { kind: "once", label: "électricité", amount: 70, month: "2026-12" } },
      { op: "add", target: "expense", externalId: "b", item: { kind: "once", label: "Facture électricité", amount: 10, month: "2026-12" } },
      { op: "add", target: "expense", externalId: "c", item: { kind: "once", label: "Free mobile", amount: 9, month: "2026-12" } },
      { op: "add", target: "expense", externalId: "d", item: { kind: "once", label: "Remboursement Paul", amount: 20, month: "2026-12" } },
      { op: "add", target: "expense", externalId: "e", item: { kind: "once", label: "FLOA", amount: 15, month: "2026-12" } },
      { op: "add", target: "expense", externalId: "f", item: { kind: "once", label: "Courses", amount: 12, month: "2026-12" } },
    ],
  }));
  assert.equal(out.ok, true, out.error);
  const skipped = out.results.filter((row) => row.status === "ignore");
  assert.equal(skipped.length, 5);
  assert.match(out.summary, /ignorées/);
  assert.match(out.lines.join("\n"), /charge « Électricité »/);
  assert.match(out.lines.join("\n"), /remboursement « Paul »/);
  assert.equal(store.profiles[0].data.expenses.length, 1);
  assert.equal(store.profiles[0].data.expenses[0].label, "Courses");
  assert.equal(store.profiles[0].data.charges.length, 3);
});

test("renommer une dépense comme une charge est ignoré, changer son montant reste possible", () => {
  const data = budget();
  data.charges.push({ name: "Loyer", amount: 800, shared: false, end: "" });
  data.expenses.push({ kind: "once", label: "Courses", amount: 12, month: "2026-12", externalId: "courses", source: "grok" });
  const store = pack(data);
  const renamed = applyToStore(store, doc({
    op: "update", target: "expense", externalId: "courses", source: "grok", item: { label: "Loyer" },
  }));
  assert.equal(renamed.results[0].status, "ignore");
  assert.equal(store.profiles[0].data.expenses[0].label, "Courses");
  const amount = applyToStore(store, doc({
    op: "update", target: "expense", externalId: "courses", source: "grok", item: { amount: 18 },
  }));
  assert.equal(amount.results[0].status, "modifie");
  assert.equal(store.profiles[0].data.expenses[0].amount, 18);
});

test("le profil nommé reçoit la demande, un profil inconnu n’écrit rien", () => {
  const store = pack(budget(), "Perso");
  store.profiles.push({ id: "ete", name: "Été", data: budget() });
  const missed = applyToStore(store, doc(addOnce({ profile: "Hiver" })));
  assert.equal(missed.ok, false);
  assert.match(missed.error, /profil introuvable/);
  assert.equal(store.profiles[0].data.expenses.length, 0);
  assert.equal(store.profiles[1].data.expenses.length, 0);
  const hit = applyToStore(store, doc(addOnce({ profile: "ete" })));
  assert.equal(hit.ok, true, hit.error);
  assert.equal(hit.profileName, "Été");
  assert.equal(store.profiles[0].data.expenses.length, 0);
  assert.equal(store.profiles[1].data.expenses.length, 1);
});

test("un mauvais jeton n’écrit rien", () => {
  const store = pack(budget());
  const document = doc(Object.assign(addOnce(), { token: "non" }));
  const out = applyToStore(store, document, { token: "oui" });
  assert.equal(out.error, "jeton refusé");
  assert.equal(store.profiles[0].data.expenses.length, 0);
  const ok = applyToStore(store, doc(Object.assign(addOnce(), { token: "oui" })), { token: "oui" });
  assert.equal(ok.ok, true);
});

test("les alias français et le prélèvement modifié par montant", () => {
  const store = pack(budget());
  const added = applyToStore(store, doc({
    op: "ajouter",
    target: "depense",
    source: "grok",
    externalId: "velo",
    item: { kind: "prélèvement", label: "Vélo", start: "2026-12", first: 80, next: 40, count: 2 },
  }));
  assert.equal(added.ok, true, added.error);
  assert.equal(store.profiles[0].data.expenses[0].kind, "installment");
  const updated = applyToStore(store, doc({
    op: "modifier", target: "expense", externalId: "velo", source: "grok", item: { amount: 55 },
  }));
  assert.equal(updated.ok, true, updated.error);
  assert.equal(store.profiles[0].data.expenses[0].next, 55);
  assert.equal(store.profiles[0].data.expenses[0].first, 80);
});

test("l’ajout puis la modification dans le même fichier", () => {
  const store = pack(budget());
  const out = applyToStore(store, doc({
    version: 1,
    source: "grok",
    requests: [
      { op: "add", target: "expense", externalId: "pain", item: { kind: "once", label: "Pain", amount: 4, month: "2026-12" } },
      { op: "update", target: "expense", externalId: "pain", item: { amount: 6 } },
    ],
  }));
  assert.equal(out.ok, true, out.error);
  assert.equal(store.profiles[0].data.expenses.length, 1);
  assert.equal(store.profiles[0].data.expenses[0].amount, 6);
});

test("une mise à jour introuvable échoue sans rien effacer", () => {
  const data = budget();
  data.expenses.push({ kind: "once", label: "Pain", amount: 4, month: "2026-12", externalId: "pain", source: "grok" });
  const store = pack(data);
  const out = applyToStore(store, doc({
    op: "update", target: "expense", externalId: "absent", source: "grok", item: { amount: 9 },
  }));
  assert.equal(out.error, "introuvable");
  assert.equal(store.profiles[0].data.expenses[0].amount, 4);
});

function tempInbox() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "budget-inbox-"));
  return dir;
}

function writeAged(dir, name, text, ageMs) {
  const full = path.join(dir, name);
  fs.writeFileSync(full, text);
  if (ageMs) {
    const when = new Date(Date.now() - ageMs);
    fs.utimesSync(full, when, when);
  }
  return full;
}

test("le dossier ignore le budget, attend un fichier jeune, et range les échecs", () => {
  const dir = tempInbox();
  const userData = path.join(dir, "userdata");
  fs.mkdirSync(userData);
  assert.equal(safeInboxDir(userData, userData).ok, false);
  assert.equal(safeInboxDir(path.join(userData, "inbox"), userData).ok, true);
  assert.equal(directlyInside(dir, path.join(dir, "a.json")), true);
  assert.equal(directlyInside(dir, path.join(dir, "processed", "a.json")), false);

  writeAged(dir, "budget.json", JSON.stringify({ version: 2, activeId: "p", profiles: [] }), 60000);
  writeAged(dir, "note.json", JSON.stringify({ hello: 1 }), 60000);
  writeAged(dir, "jeune.json", '{"op":', 0);
  writeAged(dir, "casse.json", '{"op":', 60000);
  writeAged(dir, "mauvais-jeton.json", JSON.stringify(Object.assign(addOnce(), { token: "non" })), 60000);
  writeAged(dir, "courses.json", JSON.stringify(Object.assign(addOnce(), { token: "oui" })), 60000);

  const controller = createInboxController();
  const early = controller.scan(dir, { token: "oui", minAgeMs: 0, failAgeMs: 20000 });
  assert.equal(early.pending.length, 0);
  assert.equal(fs.existsSync(path.join(dir, "budget.json")), true);
  assert.equal(fs.existsSync(path.join(dir, "note.json")), true);
  assert.equal(fs.existsSync(path.join(dir, "jeune.json")), true);
  assert.equal(fs.existsSync(path.join(dir, "failed", "casse.json")), true);
  assert.match(fs.readFileSync(path.join(dir, "failed", "casse.json.txt"), "utf8"), /JSON illisible/);
  assert.equal(fs.existsSync(path.join(dir, "failed", "mauvais-jeton.json")), true);
  assert.match(fs.readFileSync(path.join(dir, "failed", "mauvais-jeton.json.txt"), "utf8"), /jeton refusé/);

  const files = controller.markReady();
  assert.equal(files.length, 1);
  assert.equal(files[0].name, "courses.json");
  assert.equal(controller.pull().length, 0);
  controller.release("courses.json");
  assert.equal(controller.pull()[0].name, "courses.json");

  const settled = controller.settle(dir, "courses.json", {
    ok: true,
    summary: "1 ajoutée.",
    lines: ["Courses : ajoutée."],
  });
  assert.equal(settled.ok, true);
  assert.equal(fs.existsSync(path.join(dir, "courses.json")), false);
  assert.match(fs.readFileSync(path.join(dir, "processed", "courses.json.txt"), "utf8"), /ajoutée/);
  const again = controller.scan(dir, { token: "oui", minAgeMs: 0, failAgeMs: 20000 });
  assert.equal(again.pending.length, 0);

  const refused = settleFile(dir, "../budget.json", { status: "failed", error: "non" });
  assert.equal(refused.ok, false);
  assert.equal(fs.existsSync(path.join(dir, "budget.json")), true);
});

test("l’interface et l’enregistrement branchent l’import", () => {
  const html = fs.readFileSync(path.join(__dirname, "../src/index.html"), "utf8");
  const ui = fs.readFileSync(path.join(__dirname, "../src/ui-b.js"), "utf8");
  const preload = fs.readFileSync(path.join(__dirname, "../electron/preload.js"), "utf8");
  assert.match(html, /src="inbox\.js"/);
  assert.match(html, /src="inbox-ui\.js"/);
  assert.match(ui, /BudgetInboxHost/);
  assert.match(ui, /flushStore/);
  assert.match(preload, /inboxPick/);
});
