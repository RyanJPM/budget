const E = window.BudgetEngine;

const THEMES = [
  { id: "default", name: "Défaut", font: "Segoe UI", note: "Indigo. Clair ou sombre." },
  { id: "papier", name: "Papier", font: "Georgia", note: "Crème et brun." },
  { id: "foret", name: "Forêt", font: "Verdana", note: "Vert profond." },
  { id: "ocean", name: "Océan", font: "Calibri", note: "Bleu d’eau." },
  { id: "atelier", name: "Atelier", font: "Palatino", note: "Terracotta." },
];

const state = {
  page: "now",
  data: null,
  focus: null,
  timer: null,
  editing: null,
  draft: { label: "", amount: null, end: "" },
};

function readLook() {
  let look = {};
  try { look = JSON.parse(localStorage.getItem("budget-look") || "{}") || {}; } catch (err) { look = {}; }
  const allowed = { default: 1, papier: 1, foret: 1, ocean: 1, atelier: 1 };
  if (!allowed[look.theme]) look.theme = "default";
  look.mode = look.mode === "dark" ? "dark" : "light";
  return look;
}

function writeLook(look) {
  localStorage.setItem("budget-look", JSON.stringify({ theme: look.theme, mode: look.mode }));
  applyLook();
}

function applyLook() {
  const look = readLook();
  document.documentElement.dataset.theme = look.theme;
  document.documentElement.dataset.mode = look.theme === "default" ? look.mode : "light";
  const btn = document.getElementById("mode-toggle");
  if (btn) {
    btn.hidden = look.theme !== "default";
    btn.textContent = look.mode === "dark" ? "Clair" : "Sombre";
  }
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[ch]));
}

function signed(n) {
  const value = Number(n) || 0;
  const abs = E.eur(Math.abs(value));
  if (value > 0.001) return { text: "+" + abs, cls: "pos" };
  if (value < -0.001) return { text: "−" + abs.replace(/^[−-]/, ""), cls: "neg" };
  return { text: E.eur(0), cls: "" };
}

function resteTone(row) {
  if (!row) return "";
  if (row.reste < -0.001) return "neg";
  if (row.reste < row.floor - 0.001) return "low";
  return "";
}

function overdraftBanner(row) {
  const limit = Number(row && row.overdraft) || 0;
  if (!(limit > 0.001) || !(row.reste < -limit - 0.001)) return "";
  return `<div class="banner warn">Découvert : le reste ${esc(E.eur(row.reste))} passe sous −${esc(E.eur(limit))}.</div>`;
}

function carryOn() {
  try {
    return localStorage.getItem("budget-carry") !== "off";
  } catch (err) {
    return true;
  }
}

function infoTip(text) {
  const tip = String(text || "").replace(/\s+/g, " ").trim();
  if (!tip) return "";
  return `<button type="button" class="info" data-action="info" data-tip="${esc(tip)}" aria-label="${esc(tip)}">i</button>`;
}

function shareMark() {
  return `<button type="button" class="info share" data-action="info" data-tip="Moitié partagée" aria-label="Moitié partagée"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="2.1"/><circle cx="16" cy="9" r="1.7"/><path d="M4.6 17.4c.6-2.1 2.3-3.2 4.4-3.2s3.8 1.1 4.4 3.2"/><path d="M14.2 14.5c1.1-.4 2.2-.3 3.2.3 1 .7 1.5 1.6 1.8 2.6"/></svg></button>`;
}

function ledgerTip(label, note) {
  if (!note) return "";
  if (label === "Charges" || label === "Dépenses" || label === "Remboursements") return "";
  if (/^Paye\b/.test(label)) return "";
  return infoTip(note);
}

function carrySwitch() {
  const on = carryOn();
  const tip = on ? "Le reste des mois d’avant est reporté." : "Chaque mois part de zéro.";
  return `<button type="button" class="carry-switch${on ? " on" : ""}" data-action="toggle-carry" aria-pressed="${on ? "true" : "false"}" title="${esc(tip)}">
    <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M11 4.5H6.2a2.7 2.7 0 1 0 0 5.4H12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M3.2 6.2 1.6 4.5l1.6-1.7" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
    <i></i>
    <span>${on ? "Report" : "À zéro"}</span>
  </button>`;
}

function writeCarry(on) {
  try {
    localStorage.setItem("budget-carry", on ? "on" : "off");
  } catch (err) { /* préférence locale indisponible */ }
}

function allRows() {
  return E.forecast(state.data, new Date(), undefined, { carry: carryOn() });
}

function emptyBudget() {
  const data = state.data || {};
  return !(Number(data.salary))
    && !(data.charges || []).length
    && !(data.expenses || []).length
    && !(data.sales || []).length
    && !(data.debts || []).length;
}

function shown(rows) {
  if (!state.focus) return E.currentRow(rows);
  return rows.find((row) => row.id === state.focus) || E.currentRow(rows);
}

function setByPath(obj, path, value) {
  const parts = path.split(".");
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    if (cur == null) return false;
    const next = cur[parts[i]];
    if (next == null || typeof next !== "object") return false;
    cur = next;
  }
  if (cur == null) return false;
  cur[parts[parts.length - 1]] = value;
  return true;
}

let saveTail = Promise.resolve();

function writeStore() {
  const run = saveTail.then(() => {
    const profile = activeProfile();
    profile.data = state.data;
    state.store.activeId = profile.id;
    if (window.budgetAPI) return window.budgetAPI.save(state.store);
    localStorage.setItem("budget-local", JSON.stringify(state.store));
  });
  saveTail = run.then(() => {
    const el = document.getElementById("save-state");
    if (el) {
      el.textContent = "Enregistré sur cet ordinateur";
      el.classList.add("on");
    }
  }, () => {});
  return run;
}

function persist() {
  clearTimeout(state.timer);
  state.timer = setTimeout(() => {
    writeStore().catch(() => {
      const el = document.getElementById("save-state");
      if (el) el.textContent = "Pas enregistré";
    });
  }, 160);
}

function flushStore() {
  clearTimeout(state.timer);
  state.timer = null;
  return writeStore();
}

function refreshSide(rows) {
  applyLook();
  const current = E.currentRow(rows);
  document.getElementById("side-month").textContent = current.label;
  const resteEl = document.getElementById("side-reste");
  resteEl.textContent = E.eur(current.reste);
  const tone = resteTone(current);
  resteEl.classList.toggle("low", tone === "low");
  resteEl.classList.toggle("neg", tone === "neg");
  const select = document.getElementById("profile-select");
  if (select && state.store) {
    const signature = state.store.profiles.map((profile) => profile.id + ":" + profile.name).join("|") + "#" + state.store.activeId;
    if (select.dataset.signature !== signature) {
      select.dataset.signature = signature;
      select.innerHTML = state.store.profiles.map((profile) => `<option value="${esc(profile.id)}" ${profile.id === state.store.activeId ? "selected" : ""}>${esc(profile.name)}</option>`).join("");
    }
  }
  document.querySelectorAll("nav [data-page], .profile-dock [data-page]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.page === state.page);
  });
  const live = document.getElementById("live-reste");
  if (live) live.innerHTML = "Reste maintenant, " + esc(current.label) + " : <strong>" + esc(E.eur(current.reste)) + "</strong>";
}

function ledger(row) {
  const lines = [
    ["Déjà en poche", row.report, carryOn() ? (row.report ? "Reste du mois d’avant." : "Rien à reporter.") : "Ce mois part de zéro."],
    [row.payLabel, row.salary, "Touchée ce mois, gagnée le mois d’avant."],
  ];
  for (const item of row.incomeDetail || []) {
    lines.push(["Reçu : " + item.label, item.amount, "En plus de la paye, pas un salaire."]);
  }
  for (const sale of row.salesDetail || []) {
    lines.push(["Vente : " + sale.label, sale.amount, "Encaissé à part, pas mélangé à la paye."]);
  }
  if (row.recu) lines.push(["On te rembourse", row.recu, row.receivedFrom.join(", ")]);
  if (row.extra) lines.push([row.extraLabel || "Extra", -row.extra, ""]);
  lines.push(["Charges", -row.charges, "Factures."]);
  if (row.expenses) lines.push(["Dépenses", -row.expenses, "Courses, achats, prélèvements."]);
  if (row.cashPaid) lines.push(["Remboursements", -row.cashPaid, "Argent qui sort vraiment."]);
  let run = 0;
  return lines.map(([label, amount, note]) => {
    run = E.round2(run + amount);
    return { label, amount, run, note };
  });
}

function groupNoticeHtml() {
  const notice = state.groupNotice;
  if (!notice) return "";
  return `<div class="group-notice">
    <p>${esc(notice.note)} ${esc(E.eur(notice.amount))} → ${esc(notice.parent)}</p>
    <div class="actions">
      <button type="button" class="text-btn" data-action="undo-group">Annuler</button>
      <button type="button" class="text-btn" data-action="separate-group">Garder séparée</button>
    </div>
  </div>`;
}

function addForm() {
  const draft = state.draft;
  const shownMonth = shown(allRows()).id;
  return `<div class="add-spend">
      ${text("draft.label", draft.label, "Courses, Uber, casque…")}
      ${num("draft.amount", draft.amount)}
      ${month("draft.end", draft.end || shownMonth)}
      <button type="button" class="primary" data-action="add-expense">Ajouter</button>
    </div>
    <p class="help">Dernier mois vide = une fois. Rempli = chaque mois jusqu’à cette date. Un nom reconnu part dans Dépenses : Annuler le retire, Garder séparée le laisse à part.</p>
    ${groupNoticeHtml()}`;
}

function itemsOpen(index) {
  return !!(state.openItems && state.openItems[index]);
}

function syncExpenseAmount(expense) {
  if (!expense || expense.kind === "installment" || expense.kind === "repeat") return;
  if (!Array.isArray(expense.items)) return;
  expense.amount = E.round2(expense.items.reduce((sum, item) => sum + (Number(item.amount) || 0), 0));
}

function itemEditor(expense, index, monthId) {
  if (!itemsOpen(index) || !expense || expense.kind === "installment") return "";
  const items = Array.isArray(expense.items) ? expense.items : [];
  return `<div class="item-list">
    ${items.map((item, j) => `<div class="item-row">
      <input data-bind="expenses.${index}.items.${j}.day" data-type="day" type="date" value="${esc(String(item.day || "").slice(0, 10))}" aria-label="Jour">
      ${text("expenses." + index + ".items." + j + ".note", item.note || "", "Note")}
      ${num("expenses." + index + ".items." + j + ".amount", item.amount)}
      <button type="button" class="text-btn danger" data-action="remove-item" data-index="${index}" data-item="${j}">Retirer</button>
    </div>`).join("")}
    <button type="button" class="text-btn" data-action="add-item" data-index="${index}" data-month="${esc(monthId)}">Ajouter une ligne</button>
    <p class="help">Le total est la somme des lignes. Une dépense qui n’a pas encore de ligne garde son montant.</p>
  </div>`;
}

function expenseCard(row) {
  const lines = row.expensesDetail || [];
  return `<article class="card spend-card">
    <h2>Dépenses</h2>
    ${lines.map((item) => {
      const expense = (state.data.expenses || [])[item.index];
      const listed = expense && expense.kind !== "installment" && Array.isArray(expense.items) && expense.items.length;
      return `<div class="spend-block">
      <div class="spend">
      <button type="button" class="text-btn spend-name" data-action="toggle-items" data-index="${item.index}">${esc(item.label)}</button>
      ${listed ? `<strong class="num">${esc(E.eur(item.amount))}</strong>` : num(expenseAmountBind(item, row.id), item.amount)}
      <span class="spend-actions">
        <button type="button" class="text-btn" data-action="toggle-items" data-index="${item.index}">${itemsOpen(item.index) ? "Fermer" : "Détail"}</button>
        <button type="button" class="text-btn" data-action="skip-month" data-index="${item.index}" data-month="${esc(row.id)}">Sauter ${esc(monthWord(row.id))}</button>
        <button type="button" class="text-btn danger" data-action="remove-expense" data-index="${item.index}">Retirer</button>
      </span>
    </div>
    ${itemEditor(expense, item.index, row.id)}
    </div>`;
    }).join("") || '<p class="empty">Rien pour l’instant. Courses et repas dehors s’ajoutent ici, le mois n’est pas fini.</p>'}
    <div class="line total"><span>Total</span><span></span><strong class="num">${esc(E.eur(row.expenses || 0))}</strong></div>
    <p class="help">Sauter un prélèvement le décale : novembre passe en décembre, décembre en janvier. Une dépense répétée saute seulement ce mois. Une dépense unique passe au mois suivant.</p>
    ${addForm()}
  </article>`;
}

function renderSpend(rows) {
  const row = shown(rows);
  const all = state.data.expenses || [];
  const query = nameKey(state.spendQuery || "");
  const groups = { now: [], later: [], repeat: [], past: [] };
  all.forEach((expense, index) => {
    if (query && !nameKey(expense && expense.label).includes(query)) return;
    const bucket = E.classifyExpense(expense, row.id);
    (groups[bucket] || groups.past).push(index);
  });
  const sumOf = (indexes) => E.round2(indexes.reduce((sum, index) => sum + E.expenseShownAmount(all[index]), 0));
  const lines = (indexes) => indexes.map((index) => expenseLine(all[index], index, row.id)).join("");
  const block = (title, indexes) => {
    if (!indexes.length) return "";
    return `<section class="ex-group">
      <h2>${esc(title)} <span>${esc(E.eur(sumOf(indexes)))}</span></h2>
      ${lines(indexes)}
    </section>`;
  };
  const pastOpen = !!query || !!(readFolds()["spend-past"]);
  const past = groups.past.length ? `<section class="fold ex-group ${pastOpen ? "open" : ""}">
      <div class="fold-bar">
        <button type="button" class="fold-head" data-action="toggle-fold" data-fold="spend-past" aria-expanded="${pastOpen ? "true" : "false"}">
          <strong>Passées</strong>
          <span class="fold-sum">${esc(E.eur(sumOf(groups.past)))}</span>
        </button>
      </div>
      <div class="fold-body">${lines(groups.past)}</div>
    </section>` : "";
  const any = groups.now.length || groups.later.length || groups.repeat.length || groups.past.length;
  return `
    <div class="page-head">
      <h1 class="page">Dépenses</h1>
      <p class="sub">${esc(row.label)} : ${esc(E.eur(row.expenses || 0))}.</p>
    </div>
    <article class="card">${addForm()}</article>
    <div class="spend-page">
      <label class="spend-search">
        <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.2"/><path d="M10.4 10.4 13 13"/></svg>
        <input data-bind="spendQuery" data-type="text" type="search" placeholder="Filtrer par nom" value="${esc(state.spendQuery || "")}" aria-label="Filtrer les dépenses par nom">
      </label>
      ${block("Ce mois", groups.now)}
      ${block("À venir", groups.later)}
      ${block("Récurrentes", groups.repeat)}
      ${past}
      ${any ? "" : '<p class="empty">Aucune dépense.</p>'}
      <div class="actions"><button type="button" class="text-btn" data-action="add-installment">Ajouter un prélèvement</button></div>
    </div>`;
}

function expenseAmountText(expense) {
  if (!expense) return "—";
  const empty = expense.kind !== "installment"
    && (expense.amount === null || expense.amount === "" || expense.amount === undefined)
    && !(expense.items && expense.items.length);
  if (empty) return "—";
  return E.eur(E.expenseShownAmount(expense));
}

function expenseWhen(expense) {
  if (!expense) return "";
  if (expense.kind === "repeat") {
    const start = E.parseMonth(expense.start);
    const end = E.parseMonth(expense.end);
    const a = start ? E.monthTitle(start) : "";
    const b = end ? E.monthTitle(end) : "";
    return a && b ? a + " → " + b : a || b;
  }
  if (expense.kind === "installment") {
    const start = E.parseMonth(expense.start);
    const times = (Number(expense.count) || 0) + 1;
    return (start ? E.monthTitle(start) : "") + " · " + times + " fois";
  }
  const month = E.parseMonth(expense.month);
  return month ? E.monthTitle(month) : "";
}

function expenseBadge(expense) {
  if (expense && expense.kind === "repeat") return "Plusieurs fois";
  if (expense && expense.kind === "installment") return "Prélèvement";
  return "Une fois";
}

function expenseEdit(expense, index, monthId) {
  const kind = expense.kind === "repeat" || expense.kind === "installment" ? expense.kind : "once";
  return `<div class="ex-edit">
    <div class="fields">
      <label class="field">Nom ${text("expenses." + index + ".label", expense.label, "Courses")}</label>
      ${kind === "installment"
        ? `<label class="field">Premier ${num("expenses." + index + ".first", expense.first)}</label>
           <label class="field">Suivants ${num("expenses." + index + ".next", expense.next)}</label>`
        : (kind !== "repeat" && Array.isArray(expense.items) && expense.items.length
          ? `<label class="field">Total <strong>${esc(E.eur(expense.amount || 0))}</strong></label>`
          : `<label class="field">Montant ${num("expenses." + index + ".amount", expense.amount)}</label>`)}
      <label class="field">Type <select data-bind="expenses.${index}.kind" data-type="text">
        <option value="once" ${kind === "once" ? "selected" : ""}>Une fois</option>
        <option value="repeat" ${kind === "repeat" ? "selected" : ""}>Plusieurs fois</option>
        <option value="installment" ${kind === "installment" ? "selected" : ""}>Prélèvement</option>
      </select></label>
      ${kind === "installment"
        ? `<label class="field">À partir de ${month("expenses." + index + ".start", expense.start)}</label>
           <label class="field">Suivants ${num("expenses." + index + ".count", expense.count)}</label>`
        : kind === "repeat"
        ? `<label class="field">Début ${month("expenses." + index + ".start", expense.start)}</label>
           <label class="field">Fin ${month("expenses." + index + ".end", expense.end)}</label>`
        : `<label class="field">Mois ${month("expenses." + index + ".month", expense.month)}</label>`}
    </div>
    <div class="actions">
      ${kind !== "installment" ? `<button type="button" class="text-btn" data-action="toggle-items" data-index="${index}">${itemsOpen(index) ? "Fermer le détail" : "Détail"}</button>` : ""}
      <button type="button" class="text-btn" data-action="skip-month" data-index="${index}" data-month="${esc(monthId)}">Sauter ${esc(monthWord(monthId))}</button>
      <button type="button" class="text-btn danger" data-action="remove-expense" data-index="${index}">Retirer</button>
      <button type="button" class="text-btn" data-action="edit-expense" data-index="${index}">Fermer</button>
    </div>
    ${kind !== "installment" ? itemEditor(expense, index, expense.month || expense.start || monthId) : ""}
    ${skipEditor(expense, index)}
  </div>`;
}

function expenseLine(expense, index, monthId) {
  const editing = state.spendEdit === index;
  return `<div class="ex-item ${editing ? "editing" : ""}">
    <button type="button" class="ex-row" data-action="edit-expense" data-index="${index}" aria-expanded="${editing ? "true" : "false"}">
      <span class="ex-name">${esc(expense.label || "Sans nom")}</span>
      <span class="ex-amt">${esc(expenseAmountText(expense))}</span>
      <span class="ex-badge">${esc(expenseBadge(expense))}</span>
      <span class="ex-when">${esc(expenseWhen(expense))}</span>
      <svg class="ex-chevron" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5"/></svg>
    </button>
    ${editing ? expenseEdit(expense, index, monthId) : ""}
  </div>`;
}


function renderNow(rows) {
  const row = shown(rows);
  const index = rows.findIndex((item) => item.id === row.id);
  const next = rows[index + 1];
  const lines = ledger(row);
  const tone = resteTone(row);
  const chip = row.status === "current" ? "Maintenant" : row.status === "past" ? "Passé" : "À venir";
  return `
    <section class="hero">
      <div>
        <p class="kicker">RESTE</p>
        <div class="month-switch">
          <button type="button" class="icon-btn" data-action="month" data-dir="-1" aria-label="Mois précédent">‹</button>
          <h1 class="month-title">${esc(row.label)}</h1>
          <button type="button" class="icon-btn" data-action="month" data-dir="1" aria-label="Mois suivant">›</button>
          <span class="chip ${esc(row.status)}">${chip}</span>
          ${row.status === "current" ? "" : '<button type="button" class="text-btn" data-action="month" data-dir="0">Aujourd’hui</button>'}
        </div>
        <p class="reste ${tone}">${esc(E.eur(row.reste))}</p>
        <p class="sub">${esc(row.payLabel)}, ${esc(E.eur(row.salary))}. Les remboursements prévus restent dus. Une dépense peut faire passer le reste sous ${esc(E.eur(row.floor))}, y compris en négatif.</p>
      </div>
      <div class="encore">
        <span>Encore dû</span>
        <strong>${esc(E.eur(row.encore))}</strong>
      </div>
    </section>
    ${overdraftBanner(row)}
    ${row.status === "future" ? `<div class="banner">Mois à venir. Aujourd’hui, en ${esc(E.currentRow(rows).label)}, il te reste ${esc(E.eur(E.currentRow(rows).reste))}.</div>` : ""}
    ${emptyBudget() && !(state.data.incomes || []).length ? `<div class="banner">Ce profil est vide. Importe un fichier .budget depuis Profil, ou remplis les réglages.</div>` : ""}
    <div class="grid">
      <article class="card">
        <h2>Mouvements</h2>
        ${lines.map((line) => {
          const amount = signed(line.amount);
          const carryBox = line.label === "Déjà en poche" ? carrySwitch() : "";
          return `<div class="line">
            <span>${esc(line.label)}${ledgerTip(line.label, line.note)}${carryBox}</span>
            <strong class="num ${amount.cls}">${esc(amount.text)}</strong>
            <strong class="num ${line.run < -0.001 ? "neg" : ""}">${esc(E.eur(line.run))}</strong>
          </div>`;
        }).join("")}
        <div class="line total"><span>Reste</span><span></span><strong class="num ${tone}">${esc(E.eur(row.reste))}</strong></div>
      </article>
      <div>
        <article class="card">
          <h2>Charges</h2>
          ${row.chargesDetail.map((item) => `<div class="charge">
            <span>${esc(item.name)}${item.shared ? shareMark() : ""}</span>
            <strong class="num">${esc(E.eur(item.amount))}</strong>
          </div>`).join("")}
          <div class="line total"><span>Total</span><span></span><strong class="num">${esc(E.eur(row.charges))}</strong></div>
        </article>
        ${expenseCard(row)}
        ${next ? `<article class="card next">En ${esc(next.label)}, avec la ${esc(next.payLabel.charAt(0).toLowerCase() + next.payLabel.slice(1))}, reste <strong class="${resteTone(next)}">${esc(E.eur(next.reste))}</strong>.</article>` : ""}
      </div>
      <article class="card" style="grid-column: 1 / -1">
        <h2>Dettes</h2>
        ${row.debts.map((debt) => {
          const paid = E.round2(debt.pay + debt.credit);
          const pct = debt.amount > 0 ? Math.max(0, Math.min(100, Math.round((1 - debt.close / debt.amount) * 100))) : 0;
          return `<div class="debt">
            <div>
              <div class="who">${esc(debt.person)}</div>
              <div class="bar"><i style="width:${pct}%"></i></div>
              ${debt.note ? `<div class="note">${esc(debt.note)}</div>` : ""}
            </div>
            <strong class="num ${paid ? "neg" : ""}">${paid ? "−" + esc(E.eur(paid)) : esc(E.eur(0))}</strong>
            <strong class="num">${esc(E.eur(debt.close))}</strong>
          </div>`;
        }).join("") || '<p class="empty">Aucune dette.</p>'}
      </article>
    </div>`;
}

function chart(rows) {
  const values = rows.map((row) => row.reste);
  const min = Math.min(0, ...values);
  const max = Math.max(1, ...values);
  const w = 720;
  const h = 150;
  const pad = 12;
  const coords = values.map((value, i) => {
    const x = pad + (i * (w - pad * 2)) / Math.max(1, values.length - 1);
    const y = pad + (1 - (value - min) / (max - min)) * (h - pad * 2);
    return [x, y, rows[i].status === "current"];
  });
  const poly = coords.map(([x, y]) => x.toFixed(1) + "," + y.toFixed(1)).join(" ");
  const now = coords.find((point) => point[2]);
  const dot = now ? `<circle class="now" cx="${now[0].toFixed(1)}" cy="${now[1].toFixed(1)}" r="4"/>` : "";
  return `<svg class="chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="Évolution du reste"><polyline points="${poly}"/>${dot}</svg>`;
}

function moneyRows(rows) {
  return rows.map((row) => `<tr class="${row.status === "current" ? "current" : ""}" data-action="open" data-id="${esc(row.id)}">
    <td>${esc(row.label)}</td>
    <td>${esc(row.payLabel)}</td>
    <td>${esc(E.eur(row.salary))}</td>
    <td>${esc(E.eur(row.sales || 0))}</td>
    <td class="${row.report < -0.001 ? "neg" : ""}">${esc(E.eur(row.report))}</td>
    <td>${esc(E.eur(row.charges))}</td>
    <td>${esc(E.eur(row.expenses || 0))}</td>
    <td>${esc(E.eur(row.repaid))}</td>
    <td><strong class="${resteTone(row)}">${esc(E.eur(row.reste))}</strong></td>
    <td>${esc(E.eur(row.encore))}</td>
  </tr>`).join("");
}

const HEAD = `<tr><th>Mois</th><th>Paye</th><th>Montant</th><th>Ventes</th><th>Reporté</th><th>Charges</th><th>Dépenses</th><th>Remboursé</th><th>Reste</th><th>Encore dû</th></tr>`;

function renderForecast(rows) {
  return `
    <div class="page-head">
      <h1 class="page">Prévision ${infoTip("La paye d’un mois est touchée le mois suivant. Le reste est reporté. Clique un mois pour le détail.")}</h1>
    </div>
    <article class="card chart-card">${chart(rows)}</article>
    <div class="table-wrap"><table><thead>${HEAD}</thead><tbody>${moneyRows(rows)}</tbody></table></div>`;
}

function renderHistory(rows) {
  const past = rows.filter((row) => row.status === "past");
  const current = E.currentRow(rows);
  if (!past.length) {
    return `<div class="page-head"><h1 class="page">Historique</h1><p class="empty">${esc(current.label)} s’ajoutera ici le mois prochain.</p></div>`;
  }
  return `
    <div class="page-head">
      <h1 class="page">Historique</h1>
      <p class="sub">${past.length} mois passé${past.length > 1 ? "s" : ""}. On est en ${esc(current.label)}.</p>
    </div>
    <div class="table-wrap"><table><thead>${HEAD}</thead><tbody>${moneyRows(past)}</tbody></table></div>`;
}

function formatAmount(value) {
  if (value === null || value === undefined || value === "") return "";
  const n = Number(value);
  if (!Number.isFinite(n)) return "";
  return String(n).replace(".", ",");
}

function cleanAmount(raw) {
  let text = String(raw).replace(/[^\d,.\-]/g, "").replace(/\./g, ",");
  const neg = text.startsWith("-");
  text = text.replace(/-/g, "");
  const bits = text.split(",");
  text = bits[0] + (bits.length > 1 ? "," + bits.slice(1).join("") : "");
  return (neg ? "-" : "") + text;
}

function parseAmount(raw) {
  const text = String(raw).replace(/\s/g, "").replace(",", ".");
  if (text === "") return { empty: true, value: null };
  if (!/^-?\d*\.?\d*$/.test(text)) return { invalid: true, value: null };
  if (text === "-" || text === "." || text === "-.") return { partial: true, value: null };
  if (text.endsWith(".")) {
    const n = Number(text.slice(0, -1));
    return { partial: true, value: Number.isFinite(n) ? n : null };
  }
  const n = Number(text);
  if (!Number.isFinite(n)) return { invalid: true, value: null };
  return { value: n };
}

function num(bind, value, placeholder) {
  const editing = state.editing && state.editing.bind === bind;
  const shownValue = editing ? state.editing.raw : formatAmount(value);
  return `<input data-bind="${bind}" data-type="number" type="text" inputmode="decimal" autocomplete="off" placeholder="${esc(placeholder || "")}" value="${esc(shownValue)}">`;
}
function text(bind, value, placeholder) {
  return `<input data-bind="${bind}" data-type="text" type="text" value="${esc(value || "")}" placeholder="${esc(placeholder || "")}">`;
}
function monthWord(id) {
  const parsed = E.parseMonth(id);
  if (!parsed) return "ce mois";
  return E.monthTitle(parsed).split(" ")[0].toLowerCase();
}

function month(bind, value) {
  return `<input data-bind="${bind}" data-type="month" type="month" value="${esc((value || "").slice(0, 7))}">`;
}
function check(bind, value, label) {
  return `<label class="check"><input data-bind="${bind}" data-type="check" type="checkbox" ${value ? "checked" : ""}>${esc(label)}</label>`;
}

function debtCardHtml(debt, i) {
  return `<article class="debt-card">
        <div class="fields">
          <label class="field">Personne ${text("debts." + i + ".person", debt.person, "Prénom")}</label>
          <label class="field">Dette ${num("debts." + i + ".amount", debt.amount)}</label>
          <label class="field">Déjà payé ${num("debts." + i + ".paid", debt.paid)}</label>
          <label class="field">Plafond / mois ${num("debts." + i + ".cap", debt.cap)}</label>
          <label class="field">Mode <select data-bind="debts.${i}.mode" data-type="text">
            <option ${debt.mode !== "Solde entier" ? "selected" : ""}>Progressif</option>
            <option ${debt.mode === "Solde entier" ? "selected" : ""}>Solde entier</option>
          </select></label>
          <label class="field">À partir de ${month("debts." + i + ".start", debt.start)}</label>
          <label class="field grow">Seulement après ${text("debts." + i + ".after", debt.after, "Nom de la personne au-dessus")}</label>
        </div>
        <div class="debt-top" style="margin-top:12px">
          <div class="checks">
            ${check("debts." + i + ".halfBills", debt.halfBills, "Moitié des factures")}
            ${check("debts." + i + ".pause", debt.pause, "Pause")}
            ${check("debts." + i + ".settled", debt.settled, "Réglé")}
          </div>
          <button type="button" class="text-btn danger" data-action="remove" data-list="debts" data-index="${i}">Retirer</button>
        </div>
      </article>`;
}

function pastDebtsHtml(data) {
  const past = (data.debts || []).map((debt, i) => ({ debt, i })).filter((item) => item.debt.settled);
  const pastOpen = !!(readFolds()["debts-past"]);
  return `<section class="fold subfold ${pastOpen ? "open" : ""}">
      <div class="fold-bar">
        <button type="button" class="fold-head" data-action="toggle-fold" data-fold="debts-past" aria-expanded="${pastOpen ? "true" : "false"}">
          <strong>Dettes passées</strong>
          <span class="fold-sum">${past.length}</span>
        </button>
      </div>
      <div class="fold-body">${past.map((item) => debtCardHtml(item.debt, item.i)).join("") || '<p class="empty">Aucune dette réglée.</p>'}</div>
    </section>`;
}

function renderSettings() {
  const data = state.data;
  return `
    <div class="live">
      <div id="live-reste"></div>
      <span id="save-state">Les cases se recalculent tout de suite</span>
    </div>
    <section class="section">
      <h2>Argent</h2>
      <p class="help">Le salaire habituel est touché le mois d’après. Un mois particulier se règle plus bas, dans « Un mois différent ». Minimum vide = 150 €. Écris 0 pour ne rien garder de côté. Découvert autorisé : 0 = pas de limite affichée. Un avertissement apparaît si le reste passe sous ce montant. Tu peux toujours ajouter une dépense.</p>
      <div class="fields">
        <label class="field">Salaire habituel ${num("salary", data.salary)}</label>
        <label class="field">Minimum à garder ${num("floor", data.floor, "150")}</label>
        <label class="field">Découvert autorisé ${num("overdraft", data.overdraft, "0")}</label>
        <label class="field">Premier mois ${month("start", data.start)}</label>
      </div>
    </section>
    <section class="section">
      <h2>Charges</h2>
      <p class="help">N’importe quelle facture, pas seulement le loyer. La ligne vide reste le temps de la remplir. Courses, achats et prélèvements : page Dépenses. Un loyer différent pour un mois se met dans « Un mois différent ».</p>
      <div class="table-wrap sheet-wrap"><table class="sheet"><thead><tr><th>Poste</th><th>Montant</th><th>Partagée</th><th>Dernier mois</th><th></th></tr></thead><tbody>
        ${data.charges.map((charge, i) => `<tr>
          <td>${text("charges." + i + ".name", charge.name, "Loyer")}</td>
          <td>${num("charges." + i + ".amount", charge.amount)}</td>
          <td>${check("charges." + i + ".shared", charge.shared, "Oui")}</td>
          <td>${month("charges." + i + ".end", charge.end)}</td>
          <td><button type="button" class="text-btn danger" data-action="remove" data-list="charges" data-index="${i}">Retirer</button></td>
        </tr>`).join("")}
      </tbody></table></div>
      <div class="actions"><button type="button" class="text-btn" data-action="add" data-list="charges">Ajouter une charge</button></div>
    </section>
    <section class="section">
      <h2>Objets vendus</h2>
      <p class="help">Chaque vente entre dans le mois choisi, à part de la paye. Un prélèvement, comme un ordinateur payé en plusieurs fois, se gère dans Dépenses.</p>
      ${(data.sales || []).map((sale, i) => `<article class="ex-card"><div class="fields">
        <label class="field">Objet ${text("sales." + i + ".label", sale.label, "Vélo, téléphone…")}</label>
        <label class="field">Mois ${month("sales." + i + ".month", sale.month)}</label>
        <label class="field">Prix encaissé ${num("sales." + i + ".amount", sale.amount)}</label>
      </div><div class="actions"><button type="button" class="text-btn danger" data-action="remove" data-list="sales" data-index="${i}">Retirer</button></div></article>`).join("")}
      <div class="actions"><button type="button" class="text-btn" data-action="add" data-list="sales">Ajouter un objet vendu</button></div>
    </section>
    <section class="section">
      <h2>Dettes actuelles</h2>
      <p class="help">L’ordre des cartes est l’ordre de paiement. Plafond vide : pas de limite. Solde entier : seulement si le reste d’avant les dépenses suffit. Seulement après : la personne nommée doit être soldée. Pause arrête le versement. Réglé met la dette à zéro. Le minimum à garder limite les remboursements. Les dépenses peuvent ensuite faire passer le reste en négatif.</p>
      ${pastDebtsHtml(data)}
      ${data.debts.map((debt, i) => debt.settled ? "" : `<article class="debt-card">
        <div class="fields">
          <label class="field">Personne ${text("debts." + i + ".person", debt.person, "Prénom")}</label>
          <label class="field">Dette ${num("debts." + i + ".amount", debt.amount)}</label>
          <label class="field">Déjà payé ${num("debts." + i + ".paid", debt.paid)}</label>
          <label class="field">Plafond / mois ${num("debts." + i + ".cap", debt.cap)}</label>
          <label class="field">Mode <select data-bind="debts.${i}.mode" data-type="text">
            <option ${debt.mode !== "Solde entier" ? "selected" : ""}>Progressif</option>
            <option ${debt.mode === "Solde entier" ? "selected" : ""}>Solde entier</option>
          </select></label>
          <label class="field">À partir de ${month("debts." + i + ".start", debt.start)}</label>
          <label class="field grow">Seulement après ${text("debts." + i + ".after", debt.after, "Nom de la personne au-dessus")}</label>
        </div>
        <div class="debt-top" style="margin-top:12px">
          <div class="checks">
            ${check("debts." + i + ".halfBills", debt.halfBills, "Moitié des factures")}
            ${check("debts." + i + ".pause", debt.pause, "Pause")}
            ${check("debts." + i + ".settled", debt.settled, "Réglé")}
          </div>
          <button type="button" class="text-btn danger" data-action="remove" data-list="debts" data-index="${i}">Retirer</button>
        </div>
      </article>`).join("")}
      <div class="actions"><button type="button" class="text-btn" data-action="add" data-list="debts">Ajouter une dette</button></div>
    </section>
    <section class="section">
      <h2>On me doit</h2>
      <p class="help">Coche « Reçu » le mois où l’argent arrive. Il entre dans le reste.</p>
      ${data.receivables.map((row, i) => `<article class="ex-card"><div class="fields">
        <label class="field">Personne ${text("receivables." + i + ".person", row.person)}</label>
        <label class="field">Montant ${num("receivables." + i + ".amount", row.amount)}</label>
        <label class="field">Mois ${month("receivables." + i + ".month", row.month)}</label>
      </div><div class="debt-top" style="margin-top:12px"><div class="checks">${check("receivables." + i + ".received", row.received, "Reçu")}</div>
        <button type="button" class="text-btn danger" data-action="remove" data-list="receivables" data-index="${i}">Retirer</button></div></article>`).join("")}
      <div class="actions"><button type="button" class="text-btn" data-action="add" data-list="receivables">Ajouter quelqu’un</button></div>
    </section>
    <section class="section">
      <h2>Autres rentrées</h2>
      <p class="help">En plus du salaire. Début obligatoire. Fin vide = chaque mois, sans limite. Même début et même fin = une seule fois. Décembre 2026 → décembre 2027 compte chaque mois de la période, puis s’arrête.</p>
      ${(data.incomes || []).map((item, i) => `<article class="ex-card"><div class="fields">
        <label class="field">Libellé ${text("incomes." + i + ".label", item.label, "Action Logement, prime…")}</label>
        <label class="field">Début ${month("incomes." + i + ".start", item.start || item.month)}</label>
        <label class="field" title="Vide : la rentrée continue chaque mois.">Fin ${month("incomes." + i + ".end", item.end)}</label>
        <label class="field">Montant reçu ${num("incomes." + i + ".amount", item.amount)}</label>
      </div><div class="actions"><button type="button" class="text-btn danger" data-action="remove" data-list="incomes" data-index="${i}">Retirer</button></div></article>`).join("")}
      <div class="actions"><button type="button" class="text-btn" data-action="add" data-list="incomes">Ajouter une rentrée</button></div>
    </section>
    <section class="section">
      <h2>Un mois différent</h2>
      <p class="help">Salaire vide = salaire habituel. Loyer vide = loyer habituel. Extra positif = argent déjà sorti, il est retiré du mois. Pour de l’argent reçu en plus du salaire, utilise Autres rentrées.</p>
      ${data.exceptions.map((row, i) => `<article class="ex-card"><div class="fields">
