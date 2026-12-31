/* Budget mensuel. Le reste est l'argent vraiment disponible, reporté au mois suivant. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BudgetEngine = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const MONTHS = [
    "janvier", "février", "mars", "avril", "mai", "juin",
    "juillet", "août", "septembre", "octobre", "novembre", "décembre",
  ];

  /* Pas de budget personnel dans l'application. Les chiffres arrivent par un fichier de profil. */

  const BILL_NAMES = new Set([
    "loyer", "electricite", "google", "cursor", "assurance", "internet", "prime video", "trottinette",
  ]);

  function round2(n) {
    const x = Number(n) || 0;
    const sign = x < 0 ? -1 : 1;
    return (sign * Math.round((Math.abs(x) + 1e-8) * 100)) / 100;
  }

  function parseMonth(value) {
    if (!value) return null;
    if (typeof value === "object" && value.y && value.m) return { y: value.y | 0, m: value.m | 0 };
    const match = String(value).match(/^(\d{4})-(\d{2})/);
    if (!match) return null;
    return { y: Number(match[1]), m: Number(match[2]) };
  }

  function monthKey(ym) {
    return ym.y * 12 + (ym.m - 1);
  }

  function addMonths(ym, delta) {
    const index = monthKey(ym) + delta;
    return { y: Math.floor(index / 12), m: (index % 12) + 1 };
  }

  function cmpMonth(a, b) {
    return monthKey(a) - monthKey(b);
  }

  function monthTitle(ym) {
    const name = MONTHS[ym.m - 1] || "";
    return name.charAt(0).toUpperCase() + name.slice(1) + " " + ym.y;
  }

  function payLabel(ym) {
    const prev = addMonths(ym, -1);
    const name = MONTHS[prev.m - 1] || "";
    const elide = prev.m === 4 || prev.m === 8 || prev.m === 10;
    return elide ? "Paye d'" + name : "Paye de " + name;
  }

  function eur(n) {
    return new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(Number(n) || 0);
  }

  function defaultBudget() {
    return blankBudget();
  }

  function todayParts(date) {
    const d = date instanceof Date ? date : new Date();
    return { y: d.getFullYear(), m: d.getMonth() + 1 };
  }

  function findException(data, ym) {
    return (data.exceptions || []).find((row) => {
      const month = parseMonth(row.month);
      return month && cmpMonth(month, ym) === 0;
    }) || null;
  }

  function fold(value) {
    return String(value || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
  }

  function monthId(ym) {
    return ym.y + "-" + String(ym.m).padStart(2, "0");
  }

  function isBill(name) {
    const key = fold(name);
    return BILL_NAMES.has(key) || key.startsWith("loyer");
  }

  function chargeToExpense(charge, data) {
    const from = parseMonth(charge.start) || parseMonth(data.start) || { y: 2026, m: 10 };
    const to = parseMonth(charge.end);
    const amount = Number(charge.amount) || 0;
    const label = (charge.name || "").trim() || "Dépense";
    if (to && cmpMonth(to, from) > 0) {
      return { kind: "repeat", label, amount, start: monthId(from), end: monthId(to) };
    }
    return { kind: "once", label, amount, month: monthId(to || from) };
  }

  function absorbShared(charge) {
    if (!charge || typeof charge !== "object") return;
    if (charge.shared == null && charge.halfEvan != null) charge.shared = !!charge.halfEvan;
    if ("halfEvan" in charge) delete charge.halfEvan;
  }

  function normalize(data) {
    if (!data || typeof data !== "object") return 0;
    if (!Array.isArray(data.expenses)) data.expenses = [];
    if (!Array.isArray(data.charges)) data.charges = [];
    if (!Array.isArray(data.incomes)) data.incomes = [];
    for (const charge of data.charges) absorbShared(charge);
    let moved = 0;
    if (!data.chargesReady) {
      const keep = [];
      for (const charge of data.charges) {
        if (!(charge.name || "").trim()) {
          if (Number(charge.amount)) data.expenses.push(chargeToExpense(charge, data));
          continue;
        }
        if (isBill(charge.name)) {
          keep.push(charge);
          continue;
        }
        data.expenses.push(chargeToExpense(charge, data));
        moved += 1;
      }
      data.charges = keep;
      data.chargesReady = true;
    }
    migrateLegacy(data);
    if (data.overdraft == null || data.overdraft === "" || !Number.isFinite(Number(data.overdraft))) data.overdraft = 0;
    else data.overdraft = round2(Math.max(0, Number(data.overdraft)));
    return moved;
  }

  function migrateLegacy(data) {
    if (!Array.isArray(data.sales)) data.sales = [];
    if (!Array.isArray(data.expenses)) data.expenses = [];
    if (data.mac && data.mac.sold && Number(data.mac.price)) {
      const month = String(data.mac.month || data.start || "").slice(0, 7);
      const exists = data.sales.some((sale) => fold(sale.label) === "mac" && String(sale.month || "").slice(0, 7) === month);
      if (!exists && month) data.sales.push({ label: "Mac", month, amount: Number(data.mac.price) });
    }
    if (data.pc && (Number(data.pc.first) || Number(data.pc.next))) {
      const start = String((data.mac && data.mac.month) || data.start || "").slice(0, 7);
      const exists = data.expenses.some((expense) => expense.kind === "installment" && fold(expense.label) === "pc");
      if (!exists && start) {
        data.expenses.push({
          kind: "installment",
          label: "PC",
          start,
          first: Number(data.pc.first) || 0,
          next: Number(data.pc.next) || Number(data.pc.first) || 0,
          count: Number(data.pc.count) || 0,
        });
      }
    }
    delete data.mac;
    delete data.pc;
    if (!Array.isArray(data.groupRules)) data.groupRules = defaultGroupRules();
    migrateIncomes(data);
  }

  function monthText(value) {
    const parsed = parseMonth(value);
    return parsed ? monthId(parsed) : "";
  }

  function migrateIncomes(data) {
    for (const item of data.incomes || []) {
      if (!item || typeof item !== "object") continue;
      const legacy = monthText(item.month);
      if (!monthText(item.start)) {
        if (!legacy) continue;
        item.start = legacy;
        item.end = legacy;
      }
      item.month = monthText(item.start);
      if (item.end) {
        const end = monthText(item.end);
        if (end) item.end = end;
      }
    }
  }

  function classifyExpense(expense, monthId) {
    const id = String(monthId || "").slice(0, 7);
    if (!expense) return "past";
    if (expense.kind === "repeat" || expense.kind === "installment") {
      const end = String(expense.end || "").slice(0, 7);
      const start = String(expense.start || "").slice(0, 7);
      if (end && id && end < id) return "past";
      if (start && id && start > id) return "later";
      return "repeat";
    }
    const month = String(expense.month || "").slice(0, 7);
    if (!month || month === id) return "now";
    if (id && month > id) return "later";
    return "past";
  }

  function expenseShownAmount(expense) {
    if (!expense) return 0;
    if (expense.kind === "installment") {
      const next = Number(expense.next);
      const first = Number(expense.first);
      if (Number.isFinite(next) && next) return next;
      return Number.isFinite(first) ? first : 0;
    }
    const amount = Number(expense.amount);
    return Number.isFinite(amount) ? amount : 0;
  }

  function canonTheme(id) {
    const keep = { graphite: 1, encre: 1, noyer: 1, neige: 1, sable: 1, sauge: 1 };
    return keep[id] ? id : "graphite";
  }

  function incomeActive(item, ym) {
    const start = parseMonth(item && (item.start || item.month));
    if (!start || cmpMonth(ym, start) < 0) return false;
    const end = parseMonth(item && item.end);
    if (end && cmpMonth(ym, end) > 0) return false;
    return true;
  }

  function blankBudget(date) {
    const now = todayParts(date);
    return {
      salary: 0,
      floor: 150,
      overdraft: 0,
      start: monthId(now),
      charges: [],
      sales: [],
      debts: [],
      receivables: [],
      exceptions: [],
      expenses: [],
      incomes: [],
      groupRules: defaultGroupRules(),
      chargesReady: true,
    };
  }

  function openStore(raw) {
    if (raw && Array.isArray(raw.profiles)) {
      if (!raw.profiles.length) {
        const id = "p" + Date.now().toString(36);
        raw.profiles.push({ id, name: "Nouveau profil", data: blankBudget() });
        raw.activeId = id;
      }
      if (!raw.profiles.some((profile) => profile.id === raw.activeId)) raw.activeId = raw.profiles[0].id;
      raw.version = 2;
      raw.profiles.forEach((profile) => {
        if (!profile.data || typeof profile.data !== "object") profile.data = blankBudget();
        normalize(profile.data);
      });
      return raw;
    }
    const legacy = raw && typeof raw === "object" && (raw.salary != null || raw.charges || raw.mac);
    const data = legacy ? raw : blankBudget();
    normalize(data);
    const id = "profil";
    return { version: 2, activeId: id, profiles: [{ id, name: legacy ? "Profil" : "Nouveau profil", data }] };
  }

  function skipIds(expense) {
    if (!expense || !Array.isArray(expense.skip)) return [];
    const seen = new Set();
    const out = [];
    for (const item of expense.skip) {
      const parsed = parseMonth(item);
      if (!parsed) continue;
      const id = monthId(parsed);
      if (seen.has(id)) continue;
      seen.add(id);
      out.push(id);
    }
    return out;
  }

  function installmentAt(expense, ym) {
    const start = parseMonth(expense && expense.start);
    const when = parseMonth(ym);
    if (!start || !when) return null;
    const count = Math.max(0, Number(expense.count) || 0);
    const total = count + 1;
    const skipped = new Set(skipIds(expense));
    let placed = 0;
    const limit = total + skipped.size + 48;
    for (let delta = 0; delta < limit; delta++) {
      const cursor = addMonths(start, delta);
      const id = monthId(cursor);
      const cmp = cmpMonth(cursor, when);
      if (skipped.has(id)) {
        if (cmp >= 0) return null;
        continue;
      }
      placed += 1;
      if (cmp === 0) {
        if (placed > total) return null;
        const amount = placed === 1 ? Number(expense.first) : Number(expense.next);
        if (!amount) return null;
        return {
          amount: round2(amount),
          note: "prélèvement " + placed + "/" + total,
          index: placed,
        };
      }
      if (cmp > 0 || placed >= total) return null;
    }
    return null;
  }

  function shiftMonth(value, delta) {
    const parsed = parseMonth(value);
    if (!parsed) return "";
    return monthId(addMonths(parsed, delta || 1));
  }

  function itemMonthId(item) {
    const parsed = parseMonth(item && (item.day || item.date || item.month));
    return parsed ? monthId(parsed) : "";
  }

  function itemsAmount(expense, ym) {
    if (!expense || expense.kind === "installment" || !Array.isArray(expense.items) || !expense.items.length) return null;
    const id = monthId(ym);
    const mine = expense.kind === "repeat"
      ? expense.items.filter((item) => itemMonthId(item) === id)
      : expense.items;
    if (expense.kind === "repeat" && !mine.length) return null;
    if (!mine.length) return null;
    return round2(mine.reduce((sum, item) => sum + (Number(item.amount) || 0), 0));
  }

  function expenseHits(expense, ym) {
    if (!expense || !(expense.label || "").trim()) return null;
    if (expense.kind === "installment") {
      const hit = installmentAt(expense, ym);
      if (!hit) return null;
      return { amount: hit.amount, note: hit.note, index: hit.index };
    }
    if (skipIds(expense).indexOf(monthId(ym)) >= 0) return null;
    const listed = itemsAmount(expense, ym);
    const amount = listed == null ? (Number(expense.amount) || 0) : listed;
    if (!amount) return null;
    if (expense.kind === "repeat") {
      const start = parseMonth(expense.start);
      const end = parseMonth(expense.end) || start;
      if (!start || cmpMonth(ym, start) < 0) return null;
      if (end && cmpMonth(ym, end) > 0) return null;
      return { amount: round2(amount), note: "plusieurs fois" };
    }
    const month = parseMonth(expense.month);
    if (!month || cmpMonth(month, ym) !== 0) return null;
    return { amount: round2(amount), note: "une fois" };
  }

  function chargeActive(charge, ym) {
    if (!charge || !(charge.name || "").trim()) return false;
    const start = parseMonth(charge.start);
    const end = parseMonth(charge.end);
    if (start && cmpMonth(ym, start) < 0) return false;
    if (end && cmpMonth(ym, end) > 0) return false;
    return true;
  }

  function openingOf(debt) {
    if (debt.settled) return 0;
    return round2(Math.max(0, (Number(debt.amount) || 0) - (Number(debt.paid) || 0)));
  }

  function forecast(data, today, count, opts) {
    normalize(data);
    const now = today && today.y ? today : todayParts(today);
    const start = parseMonth(data.start) || now;
    const span = Math.max(count || 24, monthKey(now) - monthKey(start) + 6, 1);
    const debts = data.debts || [];
    let carried = debts.map(openingOf);
    const floor = data.floor;
    const keep = floor === null || floor === undefined || floor === "" || !Number.isFinite(Number(floor))
      ? 150
      : Number(floor);
    const overdraft = data.overdraft == null || data.overdraft === "" || !Number.isFinite(Number(data.overdraft))
      ? 0
      : round2(Math.max(0, Number(data.overdraft)));
    const carryOff = !!(opts && opts.carry === false);
    const rows = [];

    for (let i = 0; i < span; i++) {
      const ym = addMonths(start, i);
      const ex = findException(data, ym);
      const openings = carried.slice();
      let halfSum = 0;
      let brut = 0;
      if (carryOff && i > 0) {
        rows[i - 1]._holdReste = rows[i - 1].reste;
        rows[i - 1].reste = 0;
      }
      const chargesDetail = [];
      for (const charge of data.charges || []) {
        if (!chargeActive(charge, ym)) continue;
        let amount = Number(charge.amount) || 0;
        let note = "";
        if (ex && Number(ex.rent) > 0 && /^loyer/i.test(charge.name || "")) {
          amount = Number(ex.rent);
          note = "avant la CAF";
        }
        brut += amount;
        if (charge.shared) halfSum += amount;
        chargesDetail.push({
          name: charge.name,
          amount: round2(amount),
          shared: !!charge.shared,
          note,
        });
      }
      brut = round2(brut);
      const part = round2(halfSum / 2);
      const halfIdx = debts.findIndex((d) => d.halfBills && (d.person || "").trim());
      const halfOpen = halfIdx >= 0 ? openings[halfIdx] : 999999;
      const reduc = halfOpen < 0.01 ? part : 0;
      const charges = round2(brut - reduc);

      let salary = Number(data.salary) || 0;
      if (ex && ex.salary !== null && ex.salary !== undefined && ex.salary !== "") salary = Number(ex.salary) || 0;
      const salesDetail = [];
      let sales = 0;
      for (const sale of data.sales || []) {
        const when = parseMonth(sale.month);
        const price = Number(sale.amount) || 0;
        if (!(sale.label || "").trim() || !when || !price || cmpMonth(when, ym) !== 0) continue;
        sales += price;
        salesDetail.push({ label: sale.label, amount: round2(price) });
      }
      sales = round2(sales);
      const incomeDetail = [];
      let otherIncome = 0;
      for (const item of data.incomes || []) {
        const amount = Number(item.amount) || 0;
        if (!(item.label || "").trim() || amount <= 0 || !incomeActive(item, ym)) continue;
        const rounded = round2(amount);
        otherIncome += rounded;
        incomeDetail.push({ label: String(item.label).trim(), amount: rounded });
      }
      otherIncome = round2(otherIncome);
      if (otherIncome) salary = round2(salary + otherIncome);
      let recu = 0;
      const receivedFrom = [];
      for (const row of data.receivables || []) {
        if (!row.received) continue;
        const amount = Number(row.amount) || 0;
        if (!amount) continue;
        const when = parseMonth(row.month);
        const hit = (when && cmpMonth(when, ym) === 0) || (!when && cmpMonth(ym, now) === 0);
        if (!hit) continue;
        recu += amount;
        receivedFrom.push(row.person || "Quelqu'un");
      }
      recu = round2(recu);
      const report = i === 0 ? 0 : rows[i - 1].reste;
      const extra = ex ? (Number(ex.extra) || 0) : 0;
      const income = round2(report + salary + sales + recu);
      const cash0 = round2(income - charges - extra);
      const expensesDetail = [];
      let spent = 0;
      let installments = 0;
      (data.expenses || []).forEach((expense, index) => {
        const hit = expenseHits(expense, ym);
        if (!hit) return;
        spent += hit.amount;
        if (expense.kind === "installment") installments += hit.amount;
        expensesDetail.push({ index, label: expense.label, amount: hit.amount, note: hit.note, kind: expense.kind || "once" });
      });
      spent = round2(spent);
      installments = round2(installments);
      let cash = round2(cash0 - spent);
      /* Les remboursements se calculent avant les dépenses : une dépense ne les réduit plus. */
      let planCash = round2(cash0);

      const closes = openings.slice();
      const debtRows = [];
      let cashPaid = 0;
      let creditPaid = 0;
      for (let d = 0; d < debts.length; d++) {
        const debt = debts[d];
        if (!(debt.person || "").trim()) {
          closes[d] = 0;
          continue;
        }
        const open = openings[d];
        const credit = !debt.settled && debt.halfBills ? round2(Math.min(part, open)) : 0;
        let blocked = false;
        const after = (debt.after || "").trim().toLowerCase();
        if (after) {
          const j = debts.findIndex((item) => (item.person || "").trim().toLowerCase() === after);
          if (j >= 0 && j < d) blocked = closes[j] > 0.009;
          else if (j > d) blocked = openings[j] > 0.009;
        }
        const startAt = parseMonth(debt.start);
        const notYet = !!(startAt && cmpMonth(ym, startAt) < 0);
        const capBlank = debt.cap === null || debt.cap === undefined || debt.cap === "" || Number(debt.cap) === 0;
        const cap = capBlank ? 999999999 : Number(debt.cap);
        const left = round2(Math.max(0, open - credit));
        const room = round2(Math.max(0, planCash - keep));
        let pay = 0;
        if (!debt.pause && !blocked && !notYet && !debt.settled) {
          if (debt.mode === "Solde entier") {
            if (left > 0 && room + 0.001 >= left) pay = left;
          } else {
            pay = round2(Math.min(room, left, cap));
          }
        }
        const close = round2(Math.max(0, open - credit - pay));
        planCash = round2(planCash - pay);
        closes[d] = close;
        cashPaid = round2(cashPaid + pay);
        creditPaid = round2(creditPaid + credit);
        let note = "";
        if (credit > 0.009) note = eur(credit) + " de factures, retirés de la dette";
        else if (notYet && startAt) note = "à partir de " + monthTitle(startAt);
        else if (blocked && after) note = "quand " + debt.after.trim() + " est soldé";
        else if (close <= 0.009 && open > 0.009) note = "soldé";
        debtRows.push({
          person: debt.person,
          open,
          pay: round2(pay),
          credit,
          close,
          note,
          amount: Number(debt.amount) || 0,
        });
      }
      carried = closes;
      cash = round2(planCash - spent);
      const cmp = cmpMonth(ym, now);
      rows.push({
        y: ym.y,
        m: ym.m,
        id: ym.y + "-" + String(ym.m).padStart(2, "0"),
        label: monthTitle(ym),
        status: cmp === 0 ? "current" : cmp < 0 ? "past" : "future",
        payLabel: payLabel(ym),
        salary: otherIncome ? round2(salary - otherIncome) : round2(salary),
        incomeDetail,
        otherIncome,
        mac: sales,
        sales,
        salesDetail,
        report: round2(report),
        recu,
        receivedFrom,
        extra: round2(extra),
        extraLabel: extra ? ((ex && ex.extraLabel) || "Extra") : "",
        charges,
        chargesDetail,
        expenses: spent,
        expensesDetail,
        reduc: round2(reduc),
        pc: installments,
        cashPaid,
        creditPaid,
        repaid: round2(cashPaid + creditPaid),
        reste: cash,
        encore: round2(debtRows.reduce((sum, row) => sum + row.close, 0)),
        debts: debtRows,
        floor: keep,
        overdraft,
      });
      if (carryOff && i > 0 && "_holdReste" in rows[i - 1]) {
        rows[i - 1].reste = rows[i - 1]._holdReste;
        delete rows[i - 1]._holdReste;
      }
    }
    return rows;
  }

  function currentRow(rows) {
    return rows.find((row) => row.status === "current") || rows[0];
  }

  const DEFAULT_GROUP_RULES = [
    {
      label: "Courses",
      keywords: [
        "Carrefour", "Carrefour City", "Aldi", "Lidl", "Leclerc", "Auchan", "Intermarché",
        "Casino", "Franprix", "Monoprix", "Super U", "Picard", "Action", "épicerie", "tabac",
        "Monster", "boisson", "Uber Eats", "Deliveroo", "Just Eat", "restaurant", "fast-food",
        "fast food", "McDo", "McDonald", "Burger King", "KFC", "Quick", "O'Tacos", "otacos",
        "kebab", "pizza", "sushi",
      ],
    },
    {
      label: "Laverie",
      keywords: [
        "laverie", "laundry", "lavomatic", "washing machine", "machine à laver", "séchoir", "pressing",
      ],
    },
  ];

  function defaultGroupRules() {
    return DEFAULT_GROUP_RULES.map((rule) => ({ label: rule.label, keywords: rule.keywords.slice() }));
  }

  function matchFold(value) {
    return String(value || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/['’ʼ]/g, " ")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
  }

  function escapeRegExp(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function hasWholeWord(text, keyword) {
    const hay = matchFold(text);
    const needle = matchFold(keyword);
    if (!needle || !hay) return false;
    return new RegExp("(?<![\\p{L}\\p{N}])" + escapeRegExp(needle) + "(?![\\p{L}\\p{N}])", "u").test(hay);
  }

  function matchGroup(rules, texts) {
    const sources = (Array.isArray(texts) ? texts : [texts]).filter((text) => String(text || "").trim());
    if (!sources.length) return null;
    let best = null;
    let bestLen = -1;
    const list = Array.isArray(rules) ? rules : [];
    for (let r = 0; r < list.length; r++) {
      const rule = list[r];
      const label = String((rule && rule.label) || "").replace(/\s+/g, " ").trim();
      if (!label) continue;
      const keywords = Array.isArray(rule.keywords) ? rule.keywords : [];
      for (let k = 0; k < keywords.length; k++) {
        const raw = keywords[k];
        const needle = matchFold(raw);
        if (!needle) continue;
        if (!sources.some((text) => hasWholeWord(text, raw))) continue;
        if (needle.length > bestLen) {
          bestLen = needle.length;
          best = { label, keyword: String(raw).replace(/\s+/g, " ").trim() };
        }
      }
    }
    return best;
  }

  return {
    forecast,
    normalize,
    defaultBudget,
    blankBudget,
    openStore,
    monthTitle,
    payLabel,
    eur,
    round2,
    todayParts,
    currentRow,
    parseMonth,
    installmentAt,
    shiftMonth,
    defaultGroupRules,
    matchGroup,
    incomeActive,
    classifyExpense,
    expenseShownAmount,
    canonTheme,
  };
});
