/* Demandes JSON (dépense ou vente). N'écrit pas le fichier budget : l'interface applique puis enregistre. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BudgetInbox = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const MAX_REQUESTS = 30;
  const OPS = { add: "add", ajouter: "add", update: "update", modifier: "update", delete: "delete", supprimer: "delete" };
  const TARGETS = {
    expense: "expense", depense: "expense", dépense: "expense",
    sale: "sale", vente: "sale",
    income: "income", revenu: "income", rentree: "income", rentrée: "income",
  };
  const KINDS = {
    once: "once",
    repeat: "repeat",
    installment: "installment",
    prelevement: "installment",
    prélèvement: "installment",
  };

  function round2(n) {
    const x = Number(n) || 0;
    const sign = x < 0 ? -1 : 1;
    return (sign * Math.round((Math.abs(x) + 1e-8) * 100)) / 100;
  }

  function fail(error) {
    return { ok: false, error };
  }

  function fold(value) {
    return String(value || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
  }

  function looksLikeRequest(text) {
    return /"op"\s*:/.test(String(text || "")) || /"requests"\s*:/.test(String(text || ""));
  }

  function tokenAccepted(expected, presented) {
    if (!expected) return true;
    const a = String(presented || "");
    const b = String(expected);
    let diff = a.length === b.length ? 0 : 1;
    const n = Math.max(a.length, b.length);
    for (let i = 0; i < n; i++) {
      const left = i < a.length ? a.charCodeAt(i) : 0;
      const right = i < b.length ? b.charCodeAt(i) : 0;
      diff |= left ^ right;
    }
    return diff === 0;
  }

  function cleanSource(value, fallback) {
    if (value == null || String(value).trim() === "") return { ok: true, value: fallback || "inbox" };
    const text = String(value).trim();
    if (text.length > 40 || !/^[\p{L}\p{N} ._'’-]+$/u.test(text)) return fail("source invalide");
    return { ok: true, value: text };
  }

  function cleanId(value) {
    if (value == null) return "";
    const text = String(value).trim();
    if (!text) return "";
    if (text.length > 80 || /[\u0000-\u001f]/.test(text)) return null;
    return text;
  }

  function cleanLabel(value) {
    const text = String(value || "").replace(/\s+/g, " ").trim();
    if (!text) return fail("nom manquant");
    if (text.length > 80) return fail("nom manquant");
    return { ok: true, value: text };
  }

  function monthOf(value) {
    const match = String(value || "").trim().match(/^(\d{4})-(\d{2})/);
    if (!match) return null;
    const month = Number(match[2]);
    if (month < 1 || month > 12) return null;
    return match[1] + "-" + match[2];
  }

  function moneyOf(value) {
    if (typeof value === "number" && Number.isFinite(value)) return round2(value);
    if (typeof value !== "string") return null;
    const text = value.replace(/[\s\u00a0\u202f€$]/g, "").replace(",", ".");
    if (!/^\d+(\.\d+)?$/.test(text)) return null;
    return round2(Number(text));
  }

  function positive(value) {
    const amount = moneyOf(value);
    if (amount == null || amount <= 0 || amount > 1e9) return null;
    return amount;
  }

  function canonOp(value) {
    return OPS[fold(value)] || "";
  }

  function canonTarget(value) {
    return TARGETS[fold(value)] || "";
  }

  function canonKind(value) {
    if (value == null || String(value).trim() === "") return "once";
    return KINDS[fold(value)] || "";
  }

  function readSkip(value) {
    if (value == null) return { ok: true, value: null };
    if (!Array.isArray(value)) return fail("mois invalide (AAAA-MM)");
    const out = [];
    for (const item of value) {
      const month = monthOf(item);
      if (!month) return fail("mois invalide (AAAA-MM)");
      if (out.indexOf(month) < 0) out.push(month);
    }
    return { ok: true, value: out };
  }

  function buildExpense(item, meta) {
    const label = cleanLabel(item.label);
    if (!label.ok) return label;
    const kind = canonKind(item.kind);
    if (!kind) return fail("type inconnu");
    const skip = readSkip(item.skip);
    if (!skip.ok) return skip;
    const base = { kind, label: label.value, externalId: meta.externalId, source: meta.source };
    if (skip.value && skip.value.length) base.skip = skip.value;
    if (kind === "once") {
      const amount = positive(item.amount);
      const month = monthOf(item.month);
      if (amount == null) return fail("montant invalide");
      if (!month) return fail("mois invalide (AAAA-MM)");
      base.amount = amount;
      base.month = month;
      return { ok: true, value: base };
    }
    if (kind === "repeat") {
      const amount = positive(item.amount);
      const start = monthOf(item.start || item.month);
      const end = monthOf(item.end);
      if (amount == null) return fail("montant invalide");
      if (!start) return fail("mois invalide (AAAA-MM)");
      if (!end) return fail("dernier mois manquant");
      if (end < start) return fail("dernier mois avant le début");
      base.amount = amount;
      base.start = start;
      base.end = end;
      return { ok: true, value: base };
    }
    const first = moneyOf(item.first);
    const next = item.next == null || item.next === "" ? first : moneyOf(item.next);
    const start = monthOf(item.start || item.month);
    const count = Number(item.count);
    if (first == null || first < 0 || next == null || next < 0) return fail("montant invalide");
    if (first <= 0 && next <= 0) return fail("montant invalide");
    if (!start) return fail("mois invalide (AAAA-MM)");
    if (!Number.isInteger(count) || count < 0 || count > 240) return fail("nombre invalide");
    base.start = start;
    base.first = first;
    base.next = next;
    base.count = count;
    return { ok: true, value: base };
  }

  function buildSale(item, meta) {
    const label = cleanLabel(item.label);
    if (!label.ok) return label;
    const amount = positive(item.amount);
    const month = monthOf(item.month);
    if (amount == null) return fail("montant invalide");
    if (!month) return fail("mois invalide (AAAA-MM)");
    return { ok: true, value: { label: label.value, amount, month, externalId: meta.externalId, source: meta.source } };
  }

  function buildIncome(item, meta) {
    const label = cleanLabel(item.label);
    if (!label.ok) return label;
    const amount = positive(item.amount);
    if (amount == null) return fail("montant invalide");
    const hasStart = item.start != null && String(item.start).trim() !== "";
    const start = monthOf(hasStart ? item.start : item.month);
    if (!start) return fail("mois invalide (AAAA-MM)");
    let end = "";
    if (!hasStart) end = start;
    else if (item.end != null && String(item.end).trim() !== "") {
      end = monthOf(item.end);
      if (!end) return fail("mois invalide (AAAA-MM)");
      if (end < start) return fail("dernier mois avant le début");
    }
    const value = { label: label.value, amount, start, month: start, externalId: meta.externalId, source: meta.source };
    if (end) value.end = end;
    return { ok: true, value };
  }

  function buildItem(target, item, meta) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return fail("objet item manquant");
    if (target === "sale") return buildSale(item, meta);
    if (target === "income") return buildIncome(item, meta);
    return buildExpense(item, meta);
  }

  function signature(target, item) {
    if (target === "income") {
      return JSON.stringify({ label: item.label, amount: item.amount, start: item.start || item.month, end: item.end || "", month: item.month || item.start });
    }
    if (target === "sale") {
      return JSON.stringify({ label: item.label, amount: item.amount, month: item.month });
    }
    return JSON.stringify({
      kind: item.kind || "once",
      label: item.label,
      amount: item.amount,
      month: item.month,
      start: item.start,
      end: item.end,
      first: item.first,
      next: item.next,
      count: item.count,
      skip: item.skip || [],
    });
  }

  function parseDocument(input) {
    let data = input;
    if (typeof input === "string") {
      const trimmed = input.replace(/^\uFEFF/, "").trim();
      if (!trimmed) return fail("fichier vide");
      try {
        data = JSON.parse(trimmed);
      } catch (err) {
        return fail("JSON illisible");
      }
    }
    if (!data || typeof data !== "object" || Array.isArray(data)) return fail("document invalide");
    if (data.version != null && data.version !== 1) return fail("version non prise en charge");
    if (!data.op && !data.requests) return { ok: false, ignore: true, error: "pas une demande" };
    const source = cleanSource(data.source, "inbox");
    if (!source.ok) return source;
    const profile = data.profile == null ? "" : String(data.profile).trim();
    if (profile.length > 80) return fail("profil introuvable");
    const token = data.token == null ? "" : String(data.token);
    const raws = Array.isArray(data.requests) ? data.requests : [data];
    if (!raws.length) return fail("aucune demande");
    if (raws.length > MAX_REQUESTS) return fail("trop de demandes");
    const requests = [];
    for (const raw of raws) {
      const one = normalizeRequest(raw, source.value);
      if (!one.ok) return one;
      requests.push(one.request);
    }
    return { ok: true, document: { version: 1, source: source.value, profile, token, requests } };
  }

  function normalizeRequest(raw, inheritedSource) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fail("demande invalide");
    const op = canonOp(raw.op);
    if (!op) return fail("opération inconnue");
    const target = canonTarget(raw.target);
    if (!target) return fail("cible inconnue");
    const source = cleanSource(raw.source, inheritedSource);
    if (!source.ok) return source;
    const fromItem = raw.item && typeof raw.item === "object" ? raw.item.externalId : "";
    const externalId = cleanId(raw.externalId != null ? raw.externalId : fromItem);
    if (externalId == null) return fail("externalId invalide");
    const item = raw.item && typeof raw.item === "object" && !Array.isArray(raw.item) ? raw.item : null;
    const match = raw.match && typeof raw.match === "object" && !Array.isArray(raw.match) ? raw.match : null;
    if (op === "add" && !externalId) return fail("externalId manquant");
    if (op !== "add" && !externalId && !match) return fail("externalId manquant");
    if (op !== "delete" && !item) return fail("objet item manquant");
    if (op === "update" && item && !hasChange(item)) return fail("modification vide");
    const request = { op, target, externalId, source: source.value, item, match };
    if (raw.category != null) request.category = raw.category;
    if (raw.parent != null) request.parent = raw.parent;
    if (raw.merchant != null) request.merchant = raw.merchant;
    return { ok: true, request };
  }

  function shapeChange(item) {
    const keys = ["label", "amount", "month", "kind", "start", "end", "first", "next", "count", "skip"];
    return keys.some((key) => item[key] != null && item[key] !== "");
  }

  function hasChange(item) {
    const keys = ["label", "amount", "month", "kind", "start", "end", "first", "next", "count", "skip", "category", "parent", "merchant", "day", "date", "note"];
    return keys.some((key) => item[key] != null && item[key] !== "");
  }

  function listKey(target) {
    if (target === "sale") return "sales";
    if (target === "income") return "incomes";
    return "expenses";
  }

  function nameHits(foldedLabel, rawName) {
    const name = fold(rawName);
    if (name.length < 2) return false;
    if (foldedLabel === name) return true;
    if (name.length < 3) return false;
    return (" " + foldedLabel + " ").includes(" " + name + " ");
  }

  function protectedHit(data, label) {
    const folded = fold(label);
    if (!folded) return null;
    for (const charge of data.charges || []) {
      const name = String((charge && charge.name) || "").trim();
      if (name && nameHits(folded, name)) return { kind: "charge", name };
    }
    const debts = [];
    for (const debt of data.debts || []) debts.push(String((debt && debt.person) || "").trim());
    for (const loan of data.loans || []) debts.push(String((loan && loan.label) || "").trim());
    for (const name of debts) {
      if (name && nameHits(folded, name)) return { kind: "dette", name };
    }
    return null;
  }

  function locate(list, request) {
    if (request.externalId) {
      const hits = [];
      list.forEach((item, index) => {
        if (item && item.externalId === request.externalId) hits.push(index);
      });
      if (hits.length > 1) return { error: "plusieurs éléments avec cet externalId" };
      if (hits.length === 1) return { index: hits[0], how: "externalId" };
    }
    if (!request.match) return { missing: true };
    const label = fold(request.match.label);
    const month = monthOf(request.match.month);
    if (!label || !month) return { missing: true };
    const hits = [];
    list.forEach((item, index) => {
      if (!item || item.externalId) return;
      if (fold(item.label) !== label) return;
      const when = monthOf(item.month || item.start);
      if (when === month) hits.push(index);
    });
    if (hits.length > 1) return { error: "plusieurs éléments correspondent" };
    if (hits.length === 1) return { index: hits[0], how: "label" };
    return { missing: true };
  }

  function otherListHasId(data, target, externalId) {
    if (!externalId) return false;
    const keys = ["expenses", "sales", "incomes"].filter((key) => key !== listKey(target));
    return keys.some((key) => (data[key] || []).some((item) => item && item.externalId === externalId));
  }

  function detailOf(target, item) {
    if (target === "income") {
      if (item.start && item.end && item.end !== item.start) return eur(item.amount) + ", " + item.start + " → " + item.end;
      if (item.start && !item.end) return eur(item.amount) + ", dès " + item.start;
      return eur(item.amount) + ", " + (item.month || item.start || "");
    }
    if (target === "sale") return eur(item.amount) + ", " + item.month;
    if (item.kind === "repeat") return eur(item.amount) + ", " + item.start + " → " + item.end;
    if (item.kind === "installment") return "prélèvement " + eur(item.first) + " puis " + eur(item.next) + " × " + item.count;
    return eur(item.amount) + ", " + item.month;
  }

  function eur(n) {
    return new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(Number(n) || 0);
  }

  function mergeExpense(existing, item, meta) {
    const next = {
      kind: existing.kind || "once",
      label: existing.label,
      amount: existing.amount,
      month: existing.month,
      start: existing.start,
      end: existing.end,
      first: existing.first,
      next: existing.next,
      count: existing.count,
    };
    if (item.kind != null && item.kind !== "") next.kind = item.kind;
    if (item.label != null && item.label !== "") next.label = item.label;
    if (item.amount != null && item.amount !== "") next.amount = item.amount;
    if (item.month != null && item.month !== "") next.month = item.month;
    if (item.start != null && item.start !== "") next.start = item.start;
    if (item.end != null && item.end !== "") next.end = item.end;
    if (item.first != null && item.first !== "") next.first = item.first;
    if (item.next != null && item.next !== "") next.next = item.next;
    if (item.count != null && item.count !== "") next.count = item.count;
    if (item.skip != null) next.skip = item.skip;
    const kind = canonKind(next.kind);
    if (kind === "installment" && item.amount != null && item.amount !== "" && (item.next == null || item.next === "")) {
      next.next = item.amount;
    }
    const built = buildExpense(next, meta);
    if (!built.ok) return built;
    if (existing.skip && item.skip == null) built.value.skip = existing.skip.slice();
    return built;
  }

  function mergeIncome(existing, item, meta) {
    const next = {
      label: item.label != null && item.label !== "" ? item.label : existing.label,
      amount: item.amount != null && item.amount !== "" ? item.amount : existing.amount,
      start: existing.start || existing.month,
      end: existing.end || "",
    };
    if (item.start != null && String(item.start).trim() !== "") next.start = item.start;
    if (item.end != null) next.end = item.end;
    if ((item.start == null || String(item.start).trim() === "") && item.month != null && String(item.month).trim() !== "") {
      next.start = item.month;
      next.end = item.month;
    }
    return buildIncome(next, meta);
  }

  function mergeSale(existing, item, meta) {
    const next = {
      label: item.label != null && item.label !== "" ? item.label : existing.label,
      amount: item.amount != null && item.amount !== "" ? item.amount : existing.amount,
      month: item.month != null && item.month !== "" ? item.month : existing.month,
    };
    return buildSale(next, meta);
  }

  function applyToStore(store, document, options) {
    const expected = options && options.token ? String(options.token) : "";
    if (!tokenAccepted(expected, document && document.token)) return fail("jeton refusé");
    const found = resolveProfile(store, document && document.profile);
    if (found.error) return fail(found.error);
    const data = found.profile.data;
    const beforeExp = Array.isArray(data.expenses) ? data.expenses : [];
    const beforeSales = Array.isArray(data.sales) ? data.sales : [];
    const beforeIn = Array.isArray(data.incomes) ? data.incomes : [];
    const draft = {
      expenses: JSON.parse(JSON.stringify(beforeExp)),
      sales: JSON.parse(JSON.stringify(beforeSales)),
      incomes: JSON.parse(JSON.stringify(beforeIn)),
    };
    const results = [];
    for (const request of document.requests) {
      const step = applyOne(data, draft, request);
      if (step.error) return fail(step.error);
      results.push(step.result);
    }
    const before = JSON.stringify(beforeExp) + "|" + JSON.stringify(beforeSales) + "|" + JSON.stringify(beforeIn);
    const after = JSON.stringify(draft.expenses) + "|" + JSON.stringify(draft.sales) + "|" + JSON.stringify(draft.incomes);
    const changed = before !== after;
    if (changed) {
      data.expenses = draft.expenses;
      data.sales = draft.sales;
      data.incomes = draft.incomes;
    }
    const lines = results.map(lineFor);
    return {
      ok: true,
      changed,
      profileId: found.profile.id,
      profileName: found.profile.name,
      results,
      lines,
      summary: summaryOf(results),
    };
  }

  function resolveProfile(store, name) {
    const profiles = store && Array.isArray(store.profiles) ? store.profiles : [];
    if (!profiles.length) return { error: "profil introuvable" };
    if (!name) {
      const active = profiles.find((profile) => profile.id === store.activeId) || profiles[0];
      if (!active.data || typeof active.data !== "object") active.data = {};
      return { profile: active };
    }
    const key = fold(name);
    const hits = profiles.filter((profile) => fold(profile.name) === key);
    if (hits.length > 1) return { error: "plusieurs profils portent ce nom" };
    if (!hits.length) return { error: "profil introuvable : " + name };
    if (!hits[0].data || typeof hits[0].data !== "object") hits[0].data = {};
    return { profile: hits[0] };
  }

  function applyOne(data, draft, request) {
    const key = listKey(request.target);
    const list = draft[key];
    if (request.op === "add") return addOne(data, draft, list, request);
    if (request.op === "update") return updateOne(data, list, request);
    if (request.op === "delete") return deleteOne(list, request);
    return { error: "opération inconnue" };
  }

  function readEntry(raw, externalId, source) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fail("objet item manquant");
    const amount = positive(raw.amount);
    if (amount == null) return fail("montant invalide");
    const note = String(raw.note != null ? raw.note : raw.label || "").trim().slice(0, 80);
    const full = String(raw.day || raw.date || "").trim();
    let day = "";
    if (/^\d{4}-\d{2}-\d{2}$/.test(full)) day = full;
    else {
      const month = monthOf(raw.month || raw.day || raw.date);
      if (!month) return fail("mois invalide (AAAA-MM)");
      day = month + "-01";
    }
    return { ok: true, value: { day, note, amount, externalId: externalId || "", source: source || "inbox" } };
  }

  function entryAlready(list, externalId) {
    if (!externalId) return false;
    return list.some((expense) => (expense.items || []).some((item) => item && item.externalId === externalId));
  }

  function parentExpense(list, request, month, label) {
    if (request.item && request.item.parentId) {
      const index = list.findIndex((expense) => expense && expense.externalId === request.item.parentId);
      if (index >= 0) return { index };
    }
    if (!label || !month) return { missing: true };
    const hits = [];
    list.forEach((expense, index) => {
      if (!expense || fold(expense.label) !== label || expense.kind === "installment") return;
      if (expense.kind === "repeat") {
        const start = monthOf(expense.start);
        const end = monthOf(expense.end) || start;
        if (start && month >= start && (!end || month <= end)) hits.push(index);
        return;
      }
      if (monthOf(expense.month) === month) hits.push(index);
    });
    if (hits.length > 1) return { error: "plusieurs éléments correspondent" };
    if (hits.length === 1) return { index: hits[0] };
    return { missing: true };
  }

  function seedItems(expense, month) {
    if (!Array.isArray(expense.items)) expense.items = [];
    if (expense.items.length) return;
    const seed = Number(expense.amount) || 0;
    if (seed > 0.009) {
      expense.items.push({ day: month + "-01", note: "Solde initial", amount: round2(seed) });
    }
  }

  function syncOnce(expense) {
    if (!expense || expense.kind === "repeat" || expense.kind === "installment") return;
    if (!Array.isArray(expense.items)) return;
    expense.amount = round2(expense.items.reduce((sum, item) => sum + (Number(item.amount) || 0), 0));
  }

  function addEntry(data, list, request) {
    const month = monthOf((request.match && request.match.month) || request.item.month || request.item.entry.day || request.item.entry.month);
    const labelText = (request.match && request.match.label) || request.item.label;
    const label = fold(labelText);
    const entry = readEntry(request.item.entry, request.externalId, request.source);
    if (!entry.ok) return entry;
    if (!month) return fail("mois invalide (AAAA-MM)");
    if (entryAlready(list, request.externalId)) {
      return { result: resultOf(request, "deja", labelText || entry.value.note, "déjà présente, rien ajouté", entry.value) };
    }
    const parent = parentExpense(list, request, month, label);
    if (parent.error) return parent;
    if (!parent.missing && parent.index != null) {
      const expense = list[parent.index];
      seedItems(expense, month);
      expense.items.push(entry.value);
      syncOnce(expense);
      return { result: resultOf(request, "ajoute", expense.label, detailOf("income", entry.value), entry.value) };
    }
    const clean = cleanLabel(labelText);
    if (!clean.ok) return clean;
    const hit = protectedHit(data, clean.value);
    if (hit) return { result: resultOf(request, "ignore", clean.value, ignoreDetail(hit), entry.value) };
    list.push({
      kind: "once",
      label: clean.value,
      amount: entry.value.amount,
      month,
      source: request.source,
      items: [entry.value],
    });
    return { result: resultOf(request, "ajoute", clean.value, detailOf("income", entry.value), entry.value) };
  }

  function engineApi() {
    if (typeof module === "object" && module.exports) return require("./engine.js");
    return root.BudgetEngine;
  }

  function rulesOf(data) {
    if (data && Array.isArray(data.groupRules)) return data.groupRules;
    const api = engineApi();
    return api && typeof api.defaultGroupRules === "function" ? api.defaultGroupRules() : [];
  }

  function categoryOf(request) {
    const item = request.item && typeof request.item === "object" ? request.item : {};
    const raw = item.category != null && item.category !== "" ? item.category
      : item.parent != null && item.parent !== "" ? item.parent
        : request.category != null && request.category !== "" ? request.category
          : request.parent;
    return String(raw || "").replace(/\s+/g, " ").trim();
  }

  function merchantOf(request) {
    const item = request.item && typeof request.item === "object" ? request.item : {};
    const raw = item.merchant != null && item.merchant !== "" ? item.merchant : request.merchant;
    return String(raw || "").replace(/\s+/g, " ").trim().slice(0, 80);
  }

  function canonicalParent(rules, name) {
    const key = fold(name);
    for (const rule of rules || []) {
      const label = String((rule && rule.label) || "").replace(/\s+/g, " ").trim();
      if (label && fold(label) === key) return label;
    }
    return name;
  }

  function dayFor(request, month) {
    const item = request.item && typeof request.item === "object" ? request.item : {};
    const full = String(item.day || item.date || "").trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(full)) return full;
    return month + "-01";
  }

  function findMicros(list, externalId) {
    const hits = [];
    if (!externalId) return hits;
    (list || []).forEach((expense, expenseIndex) => {
      const items = expense && expense.items;
      if (!Array.isArray(items)) return;
      items.forEach((item, itemIndex) => {
        if (item && item.externalId === externalId) hits.push({ expenseIndex, itemIndex, item, expense });
      });
    });
    return hits;
  }

  function microMonth(expense, item) {
    return monthOf(item && item.day) || monthOf(expense && expense.month) || monthOf(expense && expense.start);
  }

  function findParentGroup(list, month, labelKey) {
    const once = [];
    const repeat = [];
    list.forEach((expense, index) => {
      if (!expense || fold(expense.label) !== labelKey || expense.kind === "installment") return;
      if (expense.kind === "repeat") {
        const start = monthOf(expense.start);
        const end = monthOf(expense.end) || start;
        if (start && month >= start && (!end || month <= end)) repeat.push(index);
        return;
      }
      if (monthOf(expense.month) === month) once.push(index);
    });
    if (once.length > 1 || (!once.length && repeat.length > 1)) return { error: "plusieurs éléments correspondent" };
    if (once.length === 1) return { index: once[0] };
    if (repeat.length === 1) return { index: repeat[0] };
    return { missing: true };
  }

  function finishParent(list, expense) {
    if (!expense) return;
    if (Array.isArray(expense.items) && expense.items.length) {
      syncOnce(expense);
      return;
    }
    if (expense.kind === "repeat") {
      if (Array.isArray(expense.items)) delete expense.items;
      return;
    }
    const index = list.indexOf(expense);
    if (index >= 0) list.splice(index, 1);
  }

  function insertMicro(list, parentLabel, month, entry) {
    const parent = findParentGroup(list, month, fold(parentLabel));
    if (parent.error) return parent;
    if (!parent.missing && parent.index != null) {
      const expense = list[parent.index];
      seedItems(expense, month);
      expense.items.push(entry);
      syncOnce(expense);
      return { expense };
    }
    list.push({
      kind: "once",
      label: parentLabel,
      amount: entry.amount,
      month,
      items: [entry],
    });
    return { expense: list[list.length - 1], created: true };
  }

  function sameMicro(hit, built, parentLabel) {
    if (Number(hit.item.amount) !== Number(built.amount)) return false;
    if (fold(hit.item.note) !== fold(built.label)) return false;
    if (microMonth(hit.expense, hit.item) !== built.month) return false;
    if (parentLabel && fold(hit.expense.label) !== fold(parentLabel)) return false;
    return true;
  }

  function addGrouped(data, list, request, built) {
    const explicit = categoryOf(request);
    let parentLabel = "";
    if (explicit) {
      const named = cleanLabel(explicit);
      if (!named.ok) return named;
      parentLabel = canonicalParent(rulesOf(data), named.value);
    } else {
      const merchant = merchantOf(request);
      const texts = [built.label];
      if (merchant) texts.push(merchant);
      const api = engineApi();
      const found = api && api.matchGroup ? api.matchGroup(rulesOf(data), texts) : null;
      if (found) parentLabel = found.label;
    }
    const micros = findMicros(list, request.externalId);
    if (micros.length > 1) return { error: "plusieurs éléments avec cet externalId" };
    if (micros.length === 1) {
      const hit = micros[0];
      if (sameMicro(hit, built, parentLabel)) {
        return { result: resultOf(request, "deja", built.label, "déjà présente, rien ajouté", built, { parent: hit.expense.label }) };
      }
      return { error: "déjà présente avec d'autres valeurs, envoie une modification" };
    }
    if (!parentLabel) return null;
    const named = cleanLabel(parentLabel);
    if (!named.ok) return named;
    const blocked = protectedHit(data, named.value);
    if (blocked) return { result: resultOf(request, "ignore", named.value, ignoreDetail(blocked), built) };
    const entry = {
      day: dayFor(request, built.month),
      note: built.label,
      amount: built.amount,
      externalId: request.externalId || "",
      source: request.source || "inbox",
    };
    const merchant = merchantOf(request);
    if (merchant) entry.merchant = merchant;
    const placed = insertMicro(list, named.value, built.month, entry);
    if (placed.error) return placed;
    return { result: resultOf(request, "ajoute", built.label, "", built, { parent: placed.expense.label }) };
  }

  function addOne(data, draft, list, request) {
    if (request.target === "expense" && request.item && request.item.entry) return addEntry(data, list, request);
    const meta = { externalId: request.externalId, source: request.source };
    const built = buildItem(request.target, request.item, meta);
    if (!built.ok) return built;
    if (otherListHasId(draft, request.target, request.externalId)) return { error: "externalId déjà utilisé" };
    const place = locate(list, request);
    if (place.error) return place;
    if (!place.missing && place.index != null) {
      const existing = list[place.index];
      if (signature(request.target, existing) === signature(request.target, built.value)) {
        return { result: resultOf(request, "deja", built.value.label, "déjà présente, rien ajouté", built.value) };
      }
      return { error: "déjà présente avec d'autres valeurs, envoie une modification" };
    }
    if (request.target === "expense" && (built.value.kind || "once") === "once") {
      const grouped = addGrouped(data, list, request, built.value);
      if (grouped) return grouped;
    }
    if (request.target === "expense") {
      const hit = protectedHit(data, built.value.label);
      if (hit) return { result: resultOf(request, "ignore", built.value.label, ignoreDetail(hit), built.value) };
    }
    list.push(built.value);
    return { result: resultOf(request, "ajoute", built.value.label, detailOf(request.target, built.value), built.value) };
  }

  function ignoreDetail(hit) {
    if (hit.kind === "charge") return "correspond à la charge « " + hit.name + " »";
    return "correspond au remboursement « " + hit.name + " »";
  }

  function updateMicro(data, list, request, found) {
    const item = request.item || {};
    const expense = found.expense;
    const micro = found.item;
    let amount = Number(micro.amount) || 0;
    if (item.amount != null && item.amount !== "") {
      const parsed = positive(item.amount);
      if (parsed == null) return fail("montant invalide");
      amount = parsed;
    }
    let note = micro.note || "";
    const nextNote = item.label != null && String(item.label).trim() !== "" ? item.label : item.note;
    if (nextNote != null && String(nextNote).trim() !== "") {
      const named = cleanLabel(nextNote);
      if (!named.ok) return named;
      note = named.value;
    }
    let month = microMonth(expense, micro);
    if (item.month != null && item.month !== "") {
      month = monthOf(item.month);
      if (!month) return fail("mois invalide (AAAA-MM)");
    }
    let day = String(micro.day || "").slice(0, 10);
    if (item.day || item.date) {
      const full = String(item.day || item.date).trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(full)) return fail("mois invalide (AAAA-MM)");
      day = full;
      if (!(item.month != null && item.month !== "")) month = monthOf(day) || month;
    } else if (month && !String(day).startsWith(month)) {
      day = month + "-01";
    }
    if (!month) return fail("mois invalide (AAAA-MM)");
    let parentLabel = expense.label;
    const explicit = categoryOf(request);
    if (explicit) {
      const named = cleanLabel(explicit);
      if (!named.ok) return named;
      parentLabel = canonicalParent(rulesOf(data), named.value);
    }
    const samePlace = fold(expense.label) === fold(parentLabel) && microMonth(expense, micro) === month;
    if (samePlace) {
      micro.amount = amount;
      micro.note = note;
      micro.day = day;
      const merchant = merchantOf(request);
      if (merchant) micro.merchant = merchant;
      syncOnce(expense);
      return { result: resultOf(request, "modifie", note, "modifiée", { amount }, { parent: expense.label }) };
    }
    const blocked = protectedHit(data, parentLabel);
    if (blocked) return { result: resultOf(request, "ignore", parentLabel, ignoreDetail(blocked), { amount }) };
    const moved = {
      day,
      note,
      amount,
      externalId: micro.externalId || request.externalId || "",
      source: micro.source || request.source || "inbox",
    };
    const merchant = merchantOf(request) || micro.merchant || "";
    if (merchant) moved.merchant = merchant;
    expense.items.splice(found.itemIndex, 1);
    finishParent(list, expense);
    const placed = insertMicro(list, parentLabel, month, moved);
    if (placed.error) return placed;
    return { result: resultOf(request, "modifie", note, "modifiée", { amount }, { parent: placed.expense.label }) };
  }

  function updateOne(data, list, request) {
    const place = locate(list, request);
    if (place.error) return place;
    if (place.missing || place.index == null) {
      if (request.target === "expense" && request.externalId) {
        const micros = findMicros(list, request.externalId);
        if (micros.length > 1) return { error: "plusieurs éléments avec cet externalId" };
        if (micros.length === 1) return updateMicro(data, list, request, micros[0]);
      }
      return { error: "introuvable" };
    }
    const existing = list[place.index];
    if (request.target === "expense" && request.item && !shapeChange(request.item)) {
      return { result: resultOf(request, "deja", existing.label, "déjà présente, rien ajouté", existing) };
    }
    const meta = { externalId: request.externalId || existing.externalId, source: request.source || existing.source || "inbox" };
    if (!meta.externalId) return { error: "externalId manquant" };
    const built = request.target === "sale"
      ? mergeSale(existing, request.item, meta)
      : request.target === "income"
        ? mergeIncome(existing, request.item, meta)
        : mergeExpense(existing, request.item, meta);
    if (!built.ok) return built;
    if (request.target === "expense") {
      const nextHit = protectedHit(data, built.value.label);
      const prevHit = protectedHit(data, existing.label);
      if (nextHit && !prevHit) return { result: resultOf(request, "ignore", built.value.label, ignoreDetail(nextHit), built.value) };
    }
    list[place.index] = built.value;
    return { result: resultOf(request, "modifie", built.value.label, detailOf(request.target, built.value), built.value) };
  }

  function deleteOne(list, request) {
    const place = locate(list, request);
    if (place.error) return place;
    if (place.missing || place.index == null) {
      if (request.target === "expense" && request.externalId) {
        const micros = findMicros(list, request.externalId);
        if (micros.length > 1) return { error: "plusieurs éléments avec cet externalId" };
        if (micros.length === 1) {
          const hit = micros[0];
          const note = hit.item.note || hit.expense.label;
          const amount = hit.item.amount;
          const parent = hit.expense.label;
          hit.expense.items.splice(hit.itemIndex, 1);
          finishParent(list, hit.expense);
          return { result: resultOf(request, "supprime", note, "supprimée", { amount }, { parent }) };
        }
      }
      const label = (request.match && request.match.label) || request.externalId || "élément";
      return { result: resultOf(request, "absent", label, "déjà absente") };
    }
    const existing = list[place.index];
    list.splice(place.index, 1);
    return { result: resultOf(request, "supprime", existing.label || request.externalId, "supprimée", existing) };
  }

  function moneyLabel(item) {
    if (!item) return "";
    const amount = item.amount != null ? item.amount : item.first;
    if (amount == null || !Number.isFinite(Number(amount))) return "";
    return eur(amount);
  }

  function resultOf(request, status, label, detail, item, extra) {
    const result = {
      status,
      target: request.target,
      externalId: request.externalId || "",
      label: label || "",
      detail: detail || "",
      money: moneyLabel(item),
    };
    if (extra && extra.parent) result.parent = extra.parent;
    return result;
  }

  function lineFor(result) {
    const name = result.label || result.externalId || "Élément";
    const money = result.money ? " " + result.money : "";
    if (result.parent && result.status === "ajoute") return name + money + " → " + result.parent;
    if (result.parent && result.status === "modifie") return name + money + " → " + result.parent + " modifié ✔";
    if (result.parent && result.status === "supprime") return name + money + " → " + result.parent + " supprimé ✔";
    if (result.status === "ajoute") return name + money + " ajouté ✔";
    if (result.status === "modifie") return name + money + " modifié ✔";
    if (result.status === "supprime") return name + money + " supprimé ✔";
    if (result.status === "deja") return name + " déjà présent";
    if (result.status === "ignore") return name + " ignoré — " + result.detail;
    if (result.status === "absent") return name + " déjà absent";
    return name + " — " + (result.detail || result.status);
  }

  function summaryOf(results) {
    const labels = [
      ["ajoute", "ajoutée", "ajoutées"],
      ["modifie", "modifiée", "modifiées"],
      ["supprime", "supprimée", "supprimées"],
      ["ignore", "ignorée", "ignorées"],
      ["deja", "déjà présente", "déjà présentes"],
      ["absent", "déjà absente", "déjà absentes"],
    ];
    const parts = [];
    for (const [status, one, many] of labels) {
      const count = results.filter((row) => row.status === status).length;
      if (!count) continue;
      parts.push(count + " " + (count > 1 ? many : one));
    }
    if (!parts.length) return "Rien à changer.";
    return parts.join(", ") + ".";
  }

  return {
    parseDocument,
    applyToStore,
    looksLikeRequest,
    tokenAccepted,
    lineFor,
    summaryOf,
  };
});
