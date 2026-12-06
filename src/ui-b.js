        <label class="field">Mois ${month("exceptions." + i + ".month", row.month)}</label>
        <label class="field">Salaire ${num("exceptions." + i + ".salary", row.salary)}</label>
        <label class="field">Extra ${num("exceptions." + i + ".extra", row.extra)}</label>
        <label class="field">Libellé de l’extra ${text("exceptions." + i + ".extraLabel", row.extraLabel, "Déjà sorti")}</label>
        <label class="field">Loyer de ce mois ${num("exceptions." + i + ".rent", row.rent)}</label>
      </div><div class="actions"><button type="button" class="text-btn danger" data-action="remove" data-list="exceptions" data-index="${i}">Retirer</button></div></article>`).join("")}
      <div class="actions"><button type="button" class="text-btn" data-action="add" data-list="exceptions">Ajouter un mois</button></div>
    </section>
    <section class="section">
      <h2>Dépenses</h2>
      <p class="help">Un achat ponctuel dont le nom contient un de ces mots entiers devient une ligne de la dépense du mois. Les majuscules et les accents ne comptent pas. « Free » ne prend pas « Freezer ». Le total est la somme des lignes.</p>
      ${(data.groupRules || []).map((rule, i) => `<article class="ex-card">
        <div class="fields">
          <label class="field">Catégorie ${text("groupRules." + i + ".label", rule.label, "Courses")}</label>
        </div>
        <div class="keyword-list">
          ${(rule.keywords || []).map((word, j) => `<button type="button" class="keyword-chip" data-action="remove-keyword" data-index="${i}" data-word="${j}">${esc(word)} ×</button>`).join("")}
        </div>
        <div class="keyword-add">
          <input type="text" data-keyword-for="${i}" placeholder="Nouveau mot" aria-label="Nouveau mot pour ${esc(rule.label || "cette catégorie")}">
          <button type="button" class="text-btn" data-action="add-keyword" data-index="${i}">Ajouter le mot</button>
        </div>
        <div class="actions"><button type="button" class="text-btn danger" data-action="remove-group" data-index="${i}">Retirer la catégorie</button></div>
      </article>`).join("")}
      <div class="keyword-add">
        <input type="text" id="new-group-label" placeholder="Nouvelle catégorie" aria-label="Nouvelle catégorie">
        <button type="button" class="text-btn" data-action="add-group">Ajouter une catégorie</button>
      </div>
    </section>
    <section class="section">
      <h2>Apparence</h2>
      <p class="help">Six apparences. Le choix reste sur cet ordinateur.</p>
      <div class="actions"><button type="button" class="text-btn" data-action="open-design">Choisir l’apparence</button></div>
    </section>
    <section class="section danger-zone">
      <h2>Remise à zéro</h2>
      <p class="help">Efface les chiffres de ce profil seulement. Les autres profils restent.</p>
      <div class="actions"><button type="button" class="text-btn danger" data-action="reset">Revenir aux chiffres de départ</button></div>
    </section>`;
}

const FOLD_GROUPS = [
  ["argent", "Rentrées d'argent", ["Argent", "Autres rentrées", "Objets vendus", "Un mois différent"]],
  ["charges", "Charges", ["Charges"]],
  ["places", "Placements", ["Investissements"]],
  ["dettes", "Dettes et prêts", ["Dettes actuelles", "Prêts", "On me doit"]],
  ["petites", "Dépenses", ["Dépenses"]],
  ["demandes", "Ajouts par l'IA", ["Ajouts par l'IA"]],
  ["apparence", "Apparence", ["Apparence"]],
  ["profil", "Profil et données", ["Remise à zéro"]],
];

function readFolds() {
  try {
    return JSON.parse(localStorage.getItem("budget-folds") || "{}") || {};
  } catch (err) {
    return {};
  }
}

function writeFolds(data) {
  try {
    localStorage.setItem("budget-folds", JSON.stringify(data));
  } catch (err) { /* préférence locale indisponible */ }
}

function foldLookup() {
  const map = {};
  FOLD_GROUPS.forEach(([id, title, names]) => {
    names.forEach((name) => { map[name] = { id, title }; });
  });
  return map;
}

function namedCount(list, field) {
  return (list || []).filter((item) => String((item && item[field]) || "").trim()).length;
}

function summaryFor(id) {
  const data = state.data || {};
  if (id === "charges") {
    const rows = (data.charges || []).filter((row) => String(row.name || "").trim());
    const total = E.round2(rows.reduce((sum, row) => sum + (Number(row.amount) || 0), 0));
    if (!rows.length) return "Aucune charge";
    return rows.length + " charge" + (rows.length > 1 ? "s" : "") + " · " + E.eur(total);
  }
  if (id === "argent") {
    const n = namedCount(data.incomes, "label");
    const sales = namedCount(data.sales, "label");
    const bits = ["Salaire " + E.eur(data.salary || 0)];
    if (n) bits.push(n + " rentrée" + (n > 1 ? "s" : ""));
    if (sales) bits.push(sales + " vente" + (sales > 1 ? "s" : ""));
    return bits.join(" · ");
  }
  if (id === "places") {
    const placed = namedCount(data.investments, "name");
    if (!placed) return "Rien de placé";
    return placed + " placement" + (placed > 1 ? "s" : "");
  }
  if (id === "dettes") {
    const debts = (data.debts || []).filter((row) => String(row.person || "").trim());
    const openDebts = debts.filter((row) => !row.settled);
    const past = debts.length - openDebts.length;
    const loans = (data.loans || []).filter((row) => String(row.label || "").trim());
    const bits = [];
    if (openDebts.length) bits.push(openDebts.length + " en cours");
    if (past) bits.push(past + " réglée" + (past > 1 ? "s" : ""));
    if (loans.length) bits.push(loans.length + " prêt" + (loans.length > 1 ? "s" : ""));
    return bits.join(" · ") || "Aucune dette";
  }
  if (id === "petites") {
    const rules = (data.groupRules || []).filter((rule) => String(rule.label || "").trim());
    const words = rules.reduce((sum, rule) => sum + ((rule.keywords || []).length), 0);
    if (!rules.length) return "Aucun mot";
    return rules.length + " catégorie" + (rules.length > 1 ? "s" : "") + " · " + words + " mot" + (words > 1 ? "s" : "");
  }
  if (id === "demandes") return "Dépenses envoyées par l’assistant";
  if (id === "apparence") {
    const look = readLook();
    const theme = THEMES.find((item) => item.id === look.theme);
    return (theme ? theme.name : "Défaut") + (look.theme === "default" && look.mode === "dark" ? " · sombre" : "");
  }
  if (id === "profil") return "Ce profil seulement";
  return "";
}

function dressNowCards(view) {
  const titles = state.page === "now"
    ? { Charges: "now-charges", Dépenses: "now-spend", Dettes: "now-debts" }
    : null;
  if (!titles) return;
  const open = readFolds();
  view.querySelectorAll("article.card, section.section").forEach((card) => {
    if (card.dataset.folded) return;
    const h2 = card.querySelector(":scope > h2");
    if (!h2) return;
    const id = titles[h2.textContent.trim()];
    if (!id) return;
    const help = card.querySelector(":scope > p.help");
    const total = card.querySelector(".line.total strong");
    const body = document.createElement("div");
    body.className = "fold-body";
    while (h2.nextSibling) body.appendChild(h2.nextSibling);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "fold-head";
    btn.dataset.action = "toggle-fold";
    btn.dataset.fold = id;
    const shown = !!open[id];
    btn.setAttribute("aria-expanded", shown ? "true" : "false");
    btn.appendChild(h2);
    if (total && total.textContent.trim()) {
      const sum = document.createElement("span");
      sum.className = "fold-sum";
      sum.textContent = total.textContent.trim();
      btn.appendChild(sum);
    }
    const bar = document.createElement("div");
    bar.className = "fold-bar";
    bar.appendChild(btn);
    if (help) {
      const info = makeInfo(help.textContent);
      if (info) bar.appendChild(info);
    }
    card.insertBefore(bar, card.firstChild);
    card.appendChild(body);
    card.classList.toggle("open", shown);
    card.classList.add("foldable");
    card.dataset.folded = "1";
  });
}

function dressFolds() {
  const view = document.getElementById("view");
  if (!view || !state || !state.data) return;
  dressNowCards(view);
  dressHints(view);
  if (state.page !== "settings") return;
  view.querySelectorAll(".subfold").forEach((past) => {
    const section = past.parentElement;
    const actions = section && section.querySelector(":scope > .actions");
    if (actions) section.insertBefore(past, actions);
  });
  const sections = [...view.querySelectorAll("section.section")];
  if (!sections.length) return;
  const known = foldLookup();
  const buckets = new Map();
  const order = [];
  sections.forEach((section) => {
    const heading = section.querySelector("h2");
    const name = heading ? heading.textContent.trim() : "";
    const group = known[name] || { id: "autre-" + name, title: name || "Autre" };
    if (heading && name === "Objets vendus") heading.textContent = "Ventes";
    if (!buckets.has(group.id)) {
      buckets.set(group.id, { id: group.id, title: group.title, sections: [], help: "" });
      order.push(group.id);
    }
    const bucket = buckets.get(group.id);
    const help = section.querySelector("p.help");
    if (help && !bucket.help) bucket.help = help.textContent.replace(/\s+/g, " ").trim();
    bucket.sections.push(section);
  });
  const rank = {};
  FOLD_GROUPS.forEach((row, index) => { rank[row[0]] = index; });
  order.sort((a, b) => (rank[a] == null ? 99 : rank[a]) - (rank[b] == null ? 99 : rank[b]));
  const open = readFolds();
  const live = view.querySelector(".live");
  const frag = document.createDocumentFragment();
  order.forEach((id) => {
    const bucket = buckets.get(id);
    if (bucket.sections.length === 1) {
      const heading = bucket.sections[0].querySelector("h2");
      if (heading && heading.textContent.trim() === bucket.title) heading.classList.add("fold-dup");
    }
    const fold = document.createElement("section");
    fold.className = "fold" + (open[id] ? " open" : "");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "fold-head";
    btn.dataset.action = "toggle-fold";
    btn.dataset.fold = id;
    btn.setAttribute("aria-expanded", open[id] ? "true" : "false");
    const title = document.createElement("strong");
    title.textContent = bucket.title;
    const sum = document.createElement("span");
    sum.className = "fold-sum";
    sum.textContent = summaryFor(id);
    btn.append(title, sum);
    const bar = document.createElement("div");
    bar.className = "fold-bar";
    bar.appendChild(btn);
    if (bucket.help) {
      const info = makeInfo(bucket.help);
      if (info) bar.appendChild(info);
    }
    const body = document.createElement("div");
    body.className = "fold-body";
    bucket.sections.forEach((section) => body.appendChild(section));
    fold.append(bar, body);
    frag.appendChild(fold);
  });
  view.replaceChildren();
  if (live) view.appendChild(live);
  view.appendChild(frag);
  dressHints(view);
}

function makeInfo(text) {
  const tip = String(text || "").replace(/\s+/g, " ").trim();
  if (!tip) return null;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "info";
  btn.dataset.action = "info";
  btn.dataset.tip = tip;
  btn.setAttribute("aria-label", tip);
  btn.textContent = "i";
  return btn;
}

function hideHint(el) {
  if (!el || el.dataset.hinted) return;
  el.dataset.hinted = "1";
  el.classList.add("hint-src");
}

function dressHints(root) {
  if (!root) return;
  document.querySelectorAll(".side-foot em").forEach(hideHint);
  root.querySelectorAll(".hero .sub, .side-foot em, section.section > p.help, .charge .note").forEach((el) => {
    if (el.classList.contains("inbox-path") || el.classList.contains("inbox-error") || el.classList.contains("inbox-default")) return;
    if (el.classList.contains("note")) {
      el.dataset.hinted = "1";
      return;
    }
    hideHint(el);
  });
  root.querySelectorAll("p.help, .note").forEach((el) => {
    if (el.dataset.hinted) return;
    if (el.classList.contains("inbox-path") || el.classList.contains("inbox-error") || el.classList.contains("inbox-default")) return;
    const text = el.textContent.replace(/\s+/g, " ").trim();
    if (!text) return;
    el.dataset.hinted = "1";
    el.classList.add("hint-src");
    const btn = makeInfo(text);
    if (!btn) return;
    const add = el.previousElementSibling;
    if (add && add.classList.contains("add-spend")) {
      add.appendChild(btn);
      return;
    }
    if (el.closest(".foldable")) return;
    const card = el.closest("article.card");
    const h2 = card && card.querySelector(":scope > h2");
    if (h2 && !h2.querySelector(".info")) h2.appendChild(btn);
    else if (!h2) el.after(btn);
  });
}

function render() {
  const rows = allRows();
  refreshSide(rows);
  const view = document.getElementById("view");
  const scroll = view.scrollTop;
  if (state.page === "now") view.innerHTML = renderNow(rows);
  else if (state.page === "spend") view.innerHTML = renderSpend(rows);
  else if (state.page === "profile") view.innerHTML = renderProfile();
  else if (state.page === "forecast") view.innerHTML = renderForecast(rows);
  else if (state.page === "history") view.innerHTML = renderHistory(rows);
  else {
    view.innerHTML = renderSettings();
    refreshSide(rows);
  }
  view.scrollTop = scroll;
}

function expenseAmountBind(item, rowId) {
  const expense = state.data.expenses[item.index];
  if (!expense || expense.kind !== "installment") return "expenses." + item.index + ".amount";
  const hit = E.installmentAt(expense, rowId);
  return "expenses." + item.index + "." + (hit && hit.index === 1 ? "first" : "next");
}

function skipEditor(expense, i) {
  if (expense.kind !== "installment" && expense.kind !== "repeat") return "";
  const skips = Array.isArray(expense.skip) ? expense.skip : [];
  const chips = skips.map((id) => {
    const parsed = E.parseMonth(id);
    const label = parsed ? E.monthTitle(parsed) : id;
    return `<button type="button" class="text-btn skip-chip" data-action="unskip" data-index="${i}" data-month="${esc(String(id).slice(0, 7))}">${esc(label)} ×</button>`;
  }).join("");
  const hint = expense.kind === "installment"
    ? "Mois sauté : les prélèvements suivants se décalent d’un mois."
    : "Mois sauté : pause ce mois-là. La date de fin ne bouge pas.";
  return `<div class="skip-row">
    <p class="help">${hint}</p>
    <div class="skip-chips">${chips}</div>
    <label class="field">Mois à sauter <input type="month" data-skip-for="${i}"></label>
    <button type="button" class="text-btn" data-action="skip-add" data-index="${i}">Sauter ce mois</button>
  </div>`;
}

function addSkip(expense, month) {
  const id = String(month || "").slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(id)) return;
  if (!Array.isArray(expense.skip)) expense.skip = [];
  if (expense.skip.indexOf(id) < 0) expense.skip.push(id);
}

function shapeExpense(expense) {
  if (!expense) return;
  const fallback = (state.data && state.data.start) || "";
  if (expense.kind === "installment") {
    if (expense.first == null || expense.first === "") expense.first = Number(expense.amount) || 0;
    if (expense.next == null || expense.next === "") expense.next = Number(expense.first) || 0;
    if (expense.count == null || expense.count === "") expense.count = 1;
    if (!expense.start) expense.start = expense.month || fallback;
  } else if (expense.kind === "repeat") {
    if (expense.amount == null || expense.amount === "") expense.amount = Number(expense.first) || Number(expense.next) || 0;
    if (!expense.start) expense.start = expense.month || fallback;
    if (!expense.end) expense.end = expense.start;
  } else {
    expense.kind = "once";
    if (expense.amount == null || expense.amount === "") expense.amount = Number(expense.first) || Number(expense.next) || 0;
    if (!expense.month) expense.month = expense.start || fallback;
  }
}

function nameKey(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['’ʼ]/g, " ")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function attachGrouped(parentLabel, note, amount, month) {
  const list = state.data.expenses;
  const key = nameKey(parentLabel);
  const once = [];
  const repeat = [];
  list.forEach((expense, index) => {
    if (!expense || nameKey(expense.label) !== key || expense.kind === "installment") return;
    if (expense.kind === "repeat") {
      const start = String(expense.start || "").slice(0, 7);
      const end = String(expense.end || expense.start || "").slice(0, 7);
      if (start && month >= start && (!end || month <= end)) repeat.push(index);
      return;
    }
    if (String(expense.month || "").slice(0, 7) === month) once.push(index);
  });
  const localId = "m" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const rounded = E.round2(amount);
  const entry = { day: month + "-01", note, amount: rounded, localId };
  const index = once.length ? once[0] : (repeat.length ? repeat[0] : -1);
  if (index < 0) {
    list.push({ kind: "once", label: parentLabel, amount: rounded, month, items: [entry] });
  } else {
    const expense = list[index];
    if (!Array.isArray(expense.items) || !expense.items.length) {
      const seed = Number(expense.amount) || 0;
      expense.items = [];
      if (seed > 0.009) expense.items.push({ day: month + "-01", note: "Solde initial", amount: E.round2(seed) });
    }
    expense.items.push(entry);
    syncExpenseAmount(expense);
  }
  const at = index < 0 ? list.length - 1 : index;
  if (!state.openItems) state.openItems = {};
  state.openItems[String(at)] = true;
  state.groupNotice = { localId, parent: list[at].label, note, amount: rounded, month };
}

function findGrouped() {
  const notice = state.groupNotice;
  if (!notice) return null;
  const expenses = state.data.expenses || [];
  for (let i = 0; i < expenses.length; i++) {
    const items = expenses[i].items || [];
    const j = items.findIndex((item) => item && item.localId === notice.localId);
    if (j >= 0) return { expense: expenses[i], index: i, itemIndex: j };
  }
  return null;
}

function releaseGrouped() {
  const found = findGrouped();
  state.groupNotice = null;
  if (!found) return;
  found.expense.items.splice(found.itemIndex, 1);
  if (!found.expense.items.length) {
    if (found.expense.kind === "repeat") delete found.expense.items;
    else state.data.expenses.splice(found.index, 1);
  } else syncExpenseAmount(found.expense);
}

function blank(list) {
  if (list === "charges") return { name: "", amount: null, shared: false, end: "" };
  if (list === "sales") return { label: "", month: shown(allRows()).id, amount: 0 };
  if (list === "debts") return { person: "", amount: 0, paid: 0, cap: null, mode: "Progressif", settled: false, pause: false, halfBills: false, after: "", start: "" };
  if (list === "receivables") return { person: "", amount: 0, month: "", received: false };
  if (list === "incomes") {
    const id = shown(allRows()).id;
    return { label: "", amount: null, start: id, end: id, month: id };
  }
  return { month: "", salary: null, extra: null, extraLabel: "", rent: null };
}

function activeProfile() {
  return state.store.profiles.find((profile) => profile.id === state.store.activeId) || state.store.profiles[0];
}

function renderProfile() {
  const profile = activeProfile();
  return `
    <div class="page-head">
      <h1 class="page">Profil</h1>
      <p class="sub">Un profil garde tout son budget. Tu peux en créer, en changer, et l’emporter chiffré sur un autre ordinateur.</p>
    </div>
    <section class="section">
      <h2>Nom</h2>
      <div class="fields">
        <label class="field">Nom du profil ${text("profile.name", profile.name, "Prénom Nom")}</label>
      </div>
    </section>
    <section class="section">
      <h2>Fichier</h2>
      <p class="help">Exporter écrit un fichier chiffré. Importer le relit avec le même mot de passe, sur cet ordinateur ou un autre.</p>
      <div class="actions">
        <button type="button" class="primary" data-action="export-profile">Exporter chiffré</button>
        <button type="button" class="text-btn" data-action="import-profile">Importer</button>
        <button type="button" class="text-btn" data-action="new-profile">Nouveau profil</button>
      </div>
    </section>
    <section class="section danger-zone">
      <h2>Supprimer</h2>
      <p class="help">Trois confirmations. Une copie chiffrée est proposée avant.</p>
      <div class="actions">
        <button type="button" class="text-btn danger" data-action="delete-profile">Supprimer ce profil</button>
      </div>
    </section>`;
}

function commitEditing() {
  if (!state.editing) return;
  const bind = state.editing.bind;
  const parsed = parseAmount(state.editing.raw);
  const value = parsed.empty || parsed.value == null ? null : parsed.value;
  state.editing = null;
  if (!bind || bind === "profile.name") return;
  if (bind.startsWith("draft.")) setByPath(state, bind, value);
  else setByPath(state.data, bind, value);
}

function onClick(event) {
  if (state.editing && event.target.closest("button")) {
    commitEditing();
    persist();
  }
  const page = event.target.closest("[data-page]");
  if (page) {
    state.page = page.dataset.page;
    render();
    return;
  }
  const action = event.target.closest("[data-action]");
  if (!action) return;
  const kind = action.dataset.action;
  if (kind === "info") {
    const was = action.classList.contains("open");
    document.querySelectorAll(".info.open").forEach((el) => el.classList.remove("open"));
    if (!was) action.classList.add("open");
    return;
  }
  if (kind === "toggle-fold") {
    const id = action.dataset.fold;
    const open = readFolds();
    open[id] = !open[id];
    writeFolds(open);
    const box = action.closest(".fold, .foldable");
    if (box) box.classList.toggle("open", !!open[id]);
    action.setAttribute("aria-expanded", open[id] ? "true" : "false");
    return;
  }
  if (kind === "toggle-carry") {
    writeCarry(!carryOn());
    render();
    return;
  }
  if (kind === "month") {
    const rows = allRows();
    const dir = Number(action.dataset.dir);
    if (dir === 0) state.focus = null;
    else {
      const current = shown(rows);
      const index = rows.findIndex((row) => row.id === current.id);
      const next = rows[index + dir];
      if (next) state.focus = next.status === "current" ? null : next.id;
    }
    render();
    return;
  }
  if (kind === "open") {
    state.focus = action.dataset.id;
    state.page = "now";
    const rows = allRows();
    const row = rows.find((item) => item.id === state.focus);
    if (row && row.status === "current") state.focus = null;
    render();
    return;
  }
  if (kind === "toggle-mode") {
    const look = readLook();
    if (look.theme !== "default") return;
    look.mode = look.mode === "dark" ? "light" : "dark";
    writeLook(look);
    return;
  }
  if (kind === "open-design") {
    openModal({ kind: "design" });
    return;
  }
  if (kind === "pick-theme") {
    const look = readLook();
    look.theme = action.dataset.theme || "default";
    if (look.theme !== "default") look.mode = "light";
    writeLook(look);
    paintModal();
    return;
  }
  if (kind === "skip-month") {
    const expense = (state.data.expenses || [])[Number(action.dataset.index)];
    if (expense) {
      if (expense.kind === "installment" || expense.kind === "repeat") addSkip(expense, action.dataset.month);
      else expense.month = E.shiftMonth(expense.month || action.dataset.month, 1) || expense.month;
    }
    persist();
    render();
    return;
  }
  if (kind === "skip-add") {
    const expense = (state.data.expenses || [])[Number(action.dataset.index)];
    const input = document.querySelector('[data-skip-for="' + action.dataset.index + '"]');
    if (expense) addSkip(expense, (input && input.value) || shown(allRows()).id);
    persist();
    render();
    return;
  }
  if (kind === "unskip") {
    const expense = (state.data.expenses || [])[Number(action.dataset.index)];
    if (expense && Array.isArray(expense.skip)) {
      expense.skip = expense.skip.filter((item) => String(item).slice(0, 7) !== action.dataset.month);
    }
    persist();
    render();
    return;
  }
  if (kind === "add-installment") {
    const row = shown(allRows());
    state.data.expenses.push({ kind: "installment", label: "", start: row.id, first: 0, next: 0, count: 1 });
    persist();
    render();
    return;
  }
  if (kind === "new-profile") {
    openModal({ kind: "create" });
    return;
  }
  if (kind === "export-profile") {
    openModal({ kind: "password", purpose: "export" });
    return;
  }
  if (kind === "import-profile") {
    startImport();
    return;
  }
  if (kind === "delete-profile") {
    openModal({ kind: "delete", step: 1 });
    return;
  }
  if (kind === "close-modal") {
    closeModal();
    return;
  }
  if (kind === "delete-next") {
    state.modal.step += 1;
    paintModal();
    return;
  }
  if (kind === "delete-now") {
    closeModal();
    removeActiveProfile();
    return;
  }
  if (kind === "delete-export") {
    openModal({ kind: "password", purpose: "export", thenDelete: true });
    return;
  }
  if (kind === "password-ok") {
    submitPassword();
    return;
  }
  if (kind === "create-ok") {
    createProfile();
    return;
  }
  if (kind === "import-new" || kind === "import-replace") {
    applyImport(kind === "import-replace");
    return;
  }
  if (kind === "edit-expense") {
    const index = Number(action.dataset.index);
    state.spendEdit = state.spendEdit === index ? null : index;
    render();
    return;
  }
  if (kind === "toggle-items") {
    const index = String(action.dataset.index);
    if (!state.openItems) state.openItems = {};
    state.openItems[index] = !state.openItems[index];
    render();
    return;
  }
  if (kind === "add-item") {
    const expense = (state.data.expenses || [])[Number(action.dataset.index)];
    if (!expense || expense.kind === "installment") return;
    const month = String(action.dataset.month || expense.month || expense.start || shown(allRows()).id).slice(0, 7);
    if (!Array.isArray(expense.items) || !expense.items.length) {
      const seed = Number(expense.amount) || 0;
      expense.items = [];
      if (seed > 0.009) expense.items.push({ day: month + "-01", note: "Solde initial", amount: E.round2(seed) });
    }
    expense.items.push({ day: month + "-01", note: "", amount: null });
    syncExpenseAmount(expense);
    if (!state.openItems) state.openItems = {};
    state.openItems[action.dataset.index] = true;
    persist();
    render();
    return;
  }
  if (kind === "remove-item") {
    const expense = (state.data.expenses || [])[Number(action.dataset.index)];
    if (!expense || !Array.isArray(expense.items)) return;
    expense.items.splice(Number(action.dataset.item), 1);
    syncExpenseAmount(expense);
    if (!expense.items.length) delete expense.items;
    persist();
    render();
    return;
  }
  if (kind === "add-expense") {
    const row = shown(allRows());
    const label = (state.draft.label || "").trim();
    const amount = Number(state.draft.amount) || 0;
    if (!label || !amount) return;
    if (!Array.isArray(state.data.expenses)) state.data.expenses = [];
    const end = state.draft.end;
    const repeat = !!(end && end > row.id);
    if (!repeat) {
      const rules = Array.isArray(state.data.groupRules) ? state.data.groupRules : E.defaultGroupRules();
      const hit = E.matchGroup(rules, [label]);
      if (hit) {
        attachGrouped(hit.label, label, amount, row.id);
        state.draft = { label: "", amount: null, end: "" };
        persist();
        render();
        return;
      }
    }
    if (repeat) {
      state.data.expenses.push({ kind: "repeat", label, amount, start: row.id, end });
    } else {
      state.data.expenses.push({ kind: "once", label, amount, month: end && end < row.id ? end : row.id });
    }
    state.draft = { label: "", amount: null, end: "" };
    persist();
    render();
    return;
  }
  if (kind === "undo-group") {
    releaseGrouped();
    persist();
    render();
    return;
  }
  if (kind === "separate-group") {
    const notice = state.groupNotice;
    if (!notice) return;
    releaseGrouped();
    if (!Array.isArray(state.data.expenses)) state.data.expenses = [];
    state.data.expenses.push({ kind: "once", label: notice.note, amount: notice.amount, month: notice.month });
    persist();
    render();
    return;
  }
  if (kind === "add-keyword") {
    const rules = state.data.groupRules || [];
    const rule = rules[Number(action.dataset.index)];
    const input = document.querySelector('[data-keyword-for="' + action.dataset.index + '"]');
    const word = input ? String(input.value || "").replace(/\s+/g, " ").trim() : "";
    if (rule && word) {
      if (!Array.isArray(rule.keywords)) rule.keywords = [];
      const key = nameKey(word);
      if (!rule.keywords.some((item) => nameKey(item) === key)) rule.keywords.push(word.slice(0, 80));
    }
    persist();
    render();
    return;
  }
  if (kind === "remove-keyword") {
    const rule = (state.data.groupRules || [])[Number(action.dataset.index)];
    if (rule && Array.isArray(rule.keywords)) rule.keywords.splice(Number(action.dataset.word), 1);
    persist();
    render();
    return;
  }
  if (kind === "add-group") {
    const input = document.getElementById("new-group-label");
    const label = input ? String(input.value || "").replace(/\s+/g, " ").trim() : "";
    if (!label) return;
    if (!Array.isArray(state.data.groupRules)) state.data.groupRules = [];
    if (state.data.groupRules.some((rule) => nameKey(rule.label) === nameKey(label))) return;
    state.data.groupRules.push({ label: label.slice(0, 80), keywords: [] });
    persist();
    render();
    return;
  }
  if (kind === "remove-group") {
    if (Array.isArray(state.data.groupRules)) state.data.groupRules.splice(Number(action.dataset.index), 1);
    persist();
    render();
    return;
  }
  if (kind === "remove-expense") {
    state.data.expenses.splice(Number(action.dataset.index), 1);
    persist();
    render();
    return;
  }
  if (kind === "add") {
    state.data[action.dataset.list].push(blank(action.dataset.list));
    persist();
    render();
    return;
  }
  if (kind === "remove") {
    state.data[action.dataset.list].splice(Number(action.dataset.index), 1);
    persist();
    render();
    return;
  }
  if (kind === "reset") {
    if (!confirm("Revenir aux chiffres de départ de ce profil ?")) return;
    state.data = E.defaultBudget();
    state.focus = null;
    persist();
    render();
  }
}

function openModal(modal) {
  state.modal = modal;
  paintModal();
}

function closeModal() {
  state.modal = null;
  paintModal();
}

function paintModal() {
  const root = document.getElementById("modal");
  if (!root) return;
  const modal = state.modal;
  if (!modal) {
    root.className = "";
    root.innerHTML = "";
    return;
  }
  root.className = "open";
  const name = state.store ? activeProfile().name : "";
  let body = "";
  let actions = "";
  if (modal.kind === "delete" && modal.step === 1) {
    body = `<h2>Supprimer ce profil ?</h2><p>Première confirmation. Tu veux supprimer « ${esc(name)} » ?</p>`;
    actions = modalButtons([["close-modal", "Annuler", "text-btn"], ["delete-next", "Continuer", "primary"]]);
  } else if (modal.kind === "delete" && modal.step === 2) {
    body = `<h2>Deuxième confirmation</h2><p>Le budget de « ${esc(name)} » disparaît de cet ordinateur. Les autres profils restent.</p>`;
    actions = modalButtons([["close-modal", "Annuler", "text-btn"], ["delete-next", "Continuer", "primary"]]);
  } else if (modal.kind === "delete") {
    body = `<h2>Troisième confirmation</h2><p>Avant de supprimer « ${esc(name)} », tu peux enregistrer une copie chiffrée pour un autre ordinateur.</p>`;
    actions = modalButtons([["close-modal", "Annuler", "text-btn"], ["delete-export", "Exporter puis supprimer", "primary"], ["delete-now", "Supprimer sans copie", "text-btn danger"]]);
  } else if (modal.kind === "password") {
    body = `<h2>${modal.purpose === "export" ? "Chiffrer l’export" : "Mot de passe du fichier"}</h2>
      <p>${modal.purpose === "export" ? "Choisis un mot de passe. Il faudra le même pour importer ce profil." : "Le fichier est chiffré. Entre le mot de passe choisi à l’export."}</p>
      <div class="fields">
        <label class="field">Mot de passe <input id="modal-password" type="password" autocomplete="off"></label>
        ${modal.purpose === "export" ? '<label class="field">Encore le mot de passe <input id="modal-password-2" type="password" autocomplete="off"></label>' : ""}
      </div>
      <div class="modal-error">${esc(modal.error || "")}</div>`;
    actions = modalButtons([["close-modal", "Annuler", "text-btn"], ["password-ok", "Valider", "primary"]]);
  } else if (modal.kind === "create") {
    body = `<h2>Nouveau profil</h2><p>Il commence vide, au mois en cours. Tu remplis les charges et les dépenses ensuite.</p>
      <label class="field">Nom <input id="modal-name" type="text" placeholder="Prénom Nom"></label>`;
    actions = modalButtons([["close-modal", "Annuler", "text-btn"], ["create-ok", "Créer", "primary"]]);
  } else if (modal.kind === "design") {
    const look = readLook();
    body = `<h2>Design</h2><p>Cinq apparences. Le bouton clair / sombre n’existe que pour Défaut.</p>
      <div class="theme-list">
        ${THEMES.map((theme) => `<button type="button" class="theme-choice ${look.theme === theme.id ? "on" : ""}" data-action="pick-theme" data-theme="${theme.id}">
          <strong>${esc(theme.name)}</strong>
          <span>${esc(theme.font)}</span>
          <em>${esc(theme.note)}</em>
        </button>`).join("")}
      </div>`;
    actions = modalButtons([["close-modal", "Fermer", "primary"]]);
  } else if (modal.kind === "import-choice") {
    body = `<h2>Importer « ${esc(modal.name)} »</h2><p>Nouveau profil, ou remplacer « ${esc(name)} ».</p>`;
    actions = modalButtons([["close-modal", "Annuler", "text-btn"], ["import-new", "Nouveau profil", "primary"], ["import-replace", "Remplacer celui-ci", "text-btn"]]);
  }
  root.innerHTML = `<div class="modal-card">${body}<div class="modal-actions">${actions}</div></div>`;
  const field = root.querySelector("input");
  if (field) field.focus();
}

function modalButtons(list) {
  return list.map(([action, label, cls]) => `<button type="button" class="${cls}" data-action="${action}">${esc(label)}</button>`).join("");
}

function removeActiveProfile() {
  const id = state.store.activeId;
  state.store.profiles = state.store.profiles.filter((profile) => profile.id !== id);
  if (!state.store.profiles.length) {
    state.store.profiles.push({ id: "p" + Date.now().toString(36), name: "Nouveau profil", data: E.blankBudget() });
  }
  state.store.activeId = state.store.profiles[0].id;
  state.data = activeProfile().data;
  state.focus = null;
  state.page = "now";
  persist();
  render();
}

async function finishExport(password) {
  if (!window.budgetAPI) return false;
  const payload = { name: activeProfile().name, data: state.data, exportedAt: new Date().toISOString() };
  const result = await window.budgetAPI.exportProfile({
    password,
    payload,
    suggestedName: activeProfile().name + ".budget",
  });
  return result && !result.canceled;
}

async function submitPassword() {
  const password = (document.getElementById("modal-password") || {}).value || "";
  const modal = state.modal;
  if (modal.purpose === "export") {
    const again = (document.getElementById("modal-password-2") || {}).value || "";
    if (password.length < 4) {
      modal.error = "Quatre caractères minimum.";
      paintModal();
      return;
    }
    if (password !== again) {
      modal.error = "Les deux mots de passe sont différents.";
      paintModal();
      return;
    }
    const thenDelete = modal.thenDelete;
    const ok = await finishExport(password);
    closeModal();
    if (ok && thenDelete) removeActiveProfile();
    return;
  }
  try {
    const payload = await window.budgetAPI.decrypt({ packed: state.pendingImport, password });
    state.pendingPayload = payload;
    openModal({ kind: "import-choice", name: (payload && payload.name) || "Profil importé" });
  } catch (err) {
    modal.error = "Mot de passe incorrect, ou fichier illisible.";
    paintModal();
  }
}

async function startImport() {
  if (!window.budgetAPI) return;
  const packed = await window.budgetAPI.pickImport();
  if (!packed) return;
  state.pendingImport = packed;
  openModal({ kind: "password", purpose: "import" });
}

function createProfile() {
  const name = ((document.getElementById("modal-name") || {}).value || "").trim();
  if (!name) return;
  activeProfile().data = state.data;
  const profile = { id: "p" + Date.now().toString(36), name, data: E.blankBudget() };
  state.store.profiles.push(profile);
  state.store.activeId = profile.id;
  state.data = profile.data;
  state.focus = null;
  state.page = "settings";
  closeModal();
  persist();
  render();
}

function applyImport(replace) {
  const payload = state.pendingPayload || {};
  const data = payload.data && typeof payload.data === "object" ? payload.data : E.blankBudget();
  E.normalize(data);
  const name = (payload.name || "Profil importé").trim() || "Profil importé";
  if (replace) {
    activeProfile().name = name;
    activeProfile().data = data;
    state.data = data;
  } else {
    let unique = name;
    let n = 2;
    while (state.store.profiles.some((profile) => profile.name === unique)) {
      unique = name + " " + n;
      n += 1;
    }
    const profile = { id: "p" + Date.now().toString(36), name: unique, data };
    state.store.profiles.push(profile);
    state.store.activeId = profile.id;
    state.data = data;
  }
  state.focus = null;
  state.page = "now";
  state.pendingImport = null;
  state.pendingPayload = null;
  closeModal();
  persist();
  render();
}

function caretOf(el) {
  try {
    return el && typeof el.selectionStart === "number" ? el.selectionStart : null;
  } catch (err) {
    return null;
  }
}

function renderKeepingFocus() {
  const active = document.activeElement;
  const bind = active && active.dataset ? active.dataset.bind : null;
  const caret = caretOf(active);
  render();
  if (!bind) return;
  const next = document.querySelector('[data-bind="' + CSS.escape(bind) + '"]');
  if (!next) return;
  next.focus({ preventScroll: true });
  if (caret != null && next.setSelectionRange) {
    try { next.setSelectionRange(caret, caret); } catch (err) { /* number input */ }
  }
}

function onField(event) {
  if (event.target && event.target.id === "carry-toggle") {
    writeCarry(!!event.target.checked);
    render();
    return;
  }
  const el = event.target.closest("[data-bind]");
  if (!el) return;
  const type = el.dataset.type || "text";
  if (event.type === "change" && (type === "number" || (type === "text" && el.tagName !== "SELECT"))) return;
  let value = el.value;
  let holdModel = false;
  if (type === "check") value = el.checked;
  else if (type === "number") {
    const cleaned = cleanAmount(el.value);
    if (cleaned !== el.value) {
      const caret = caretOf(el);
      el.value = cleaned;
      if (caret != null && el.setSelectionRange) {
        const pos = Math.max(0, Math.min(cleaned.length, caret - 1));
        try { el.setSelectionRange(pos, pos); } catch (err) { /* champ déjà remplacé */ }
      }
    }
    state.editing = { bind: el.dataset.bind, raw: cleaned };
    const parsed = parseAmount(cleaned);
    if (parsed.invalid) return;
    if (parsed.empty) value = null;
    else if (parsed.value == null) holdModel = true;
    else value = parsed.value;
  }
  else if (type === "day") value = String(el.value || "").slice(0, 10);
  else if (type === "text" && el.tagName === "SELECT") value = el.value;
  const bind = el.dataset.bind;
  if (bind === "spendQuery") {
    state.spendQuery = value == null ? "" : String(value);
    renderKeepingFocus();
    return;
  }
  if (bind === "profile.name") {
    activeProfile().name = value == null ? "" : String(value);
    persist();
    refreshSide(allRows());
    return;
  }
  if (/^expenses\.\d+\.kind$/.test(bind)) shapeExpense(state.data.expenses[Number(bind.split(".")[1])]);
  if (!holdModel) {
    if (bind.startsWith("draft.")) setByPath(state, bind, value);
    else {
      setByPath(state.data, bind, value);
      if (/^expenses\.\d+\.items\./.test(bind)) syncExpenseAmount(state.data.expenses[Number(bind.split(".")[1])]);
      const incomeStart = bind.match(/^incomes\.(\d+)\.start$/);
      if (incomeStart) {
        const row = state.data.incomes[Number(incomeStart[1])];
        if (row) row.month = value || "";
      }
      persist();
    }
  }
  if (state.page === "settings" || state.page === "profile") {
    refreshSide(allRows());
    return;
  }
  if (type === "number") {
    renderKeepingFocus();
    return;
  }
  if (el.tagName === "SELECT" || type === "check" || (type === "month" && event.type === "change")) {
    render();
    return;
  }
  refreshSide(allRows());
}

function installThemes() {
  THEMES.splice(0, THEMES.length,
    { id: "graphite", name: "Graphite", font: "Inter", note: "Sombre. Chartreuse." },
    { id: "encre", name: "Encre", font: "Inter", note: "Sombre. Encre et teal." },
    { id: "noyer", name: "Noyer", font: "Inter", note: "Sombre. Noyer et cuivre." },
    { id: "neige", name: "Neige", font: "Inter", note: "Clair. Blanc et bleu." },
    { id: "sable", name: "Sable", font: "Inter", note: "Clair. Sable et brun." },
    { id: "sauge", name: "Sauge", font: "Inter", note: "Clair. Sauge et vert." }
  );
  readLook = function () {
    let look = {};
    try { look = JSON.parse(localStorage.getItem("budget-look") || "{}") || {}; } catch (err) { look = {}; }
    look.theme = E.canonTheme(look.theme);
    look.mode = "light";
    return look;
  };
  const paintModalBase = paintModal;
  paintModal = function () {
    paintModalBase();
    const note = document.querySelector("#modal p");
    if (note && /apparence|Défaut|clair/i.test(note.textContent)) {
      note.textContent = "Six apparences. Le choix reste sur cet ordinateur.";
    }
  };
}

async function boot() {
  installThemes();
  let loaded = null;
  try {
    if (window.budgetAPI) loaded = await window.budgetAPI.load();
    else {
      const raw = localStorage.getItem("budget-local");
      if (raw) loaded = JSON.parse(raw);
    }
  } catch (err) {
    loaded = null;
  }
  state.store = E.openStore(loaded);
  state.data = activeProfile().data;
  for (const key of ["charges", "debts", "receivables", "exceptions", "expenses", "sales", "incomes"]) {
    if (!Array.isArray(state.data[key])) state.data[key] = [];
  }
  E.normalize(state.data);
  persist();
  document.getElementById("profile-select").addEventListener("change", (event) => {
    if (event.target.value === state.store.activeId) return;
    activeProfile().data = state.data;
    state.store.activeId = event.target.value;
    state.data = activeProfile().data;
    state.focus = null;
    state.page = "now";
    persist();
    render();
  });
  document.body.addEventListener("mousedown", (event) => {
    if (event.target.closest("button") && !event.target.closest(".info")) event.preventDefault();
  });
  document.body.addEventListener("click", onClick);
  document.body.addEventListener("input", onField);
  document.body.addEventListener("change", onField);
  document.body.addEventListener("focusout", (event) => {
    const el = event.target;
    if (!el || !el.dataset || el.dataset.type !== "number") return;
    const bind = el.dataset.bind;
    setTimeout(() => {
      if (!state.editing || state.editing.bind !== bind) return;
      commitEditing();
      persist();
      const active = document.activeElement;
      const typing = active && (active.tagName === "INPUT" || active.tagName === "SELECT" || active.tagName === "TEXTAREA");
      if (typing) refreshSide(allRows());
      else render();
    }, 0);
  });
  document.body.addEventListener("keydown", (event) => {
    if (!state.modal) return;
    if (event.key === "Escape") closeModal();
    if (event.key === "Enter") {
      const primary = document.querySelector("#modal .primary");
      if (primary) primary.click();
    }
  });
  render();
}

boot();
queueMicrotask(dressFolds);

window.BudgetInboxHost = {
  ready() {
    return !!(state && state.store && state.data);
  },
  page() {
    return state.page;
  },
  async applyText(text) {
    const inbox = window.BudgetInbox;
    if (!inbox) return { ok: false, error: "Import indisponible." };
    if (!state.store || !state.data) return { ok: false, retry: true, error: "Pas encore ouvert." };
    const parsed = inbox.parseDocument(text);
    if (!parsed.ok) return parsed;
    if (state.editing) commitEditing();
    activeProfile().data = state.data;
    const outcome = inbox.applyToStore(state.store, parsed.document, {});
    if (!outcome.ok) return outcome;
    const active = activeProfile();
    if (outcome.profileId === active.id) state.data = active.data;
    try {
      await flushStore();
    } catch (err) {
      return { ok: false, retry: true, error: "Pas enregistré sur cet ordinateur." };
    }
    if (outcome.changed) {
      const activeEl = document.activeElement;
      const typing = activeEl && /^(INPUT|TEXTAREA|SELECT)$/.test(activeEl.tagName);
      if (typing) renderKeepingFocus();
      else render();
    }
    return outcome;
  },
};
