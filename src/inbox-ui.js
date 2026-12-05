(function () {
  const incoming = [];
  let pumping = false;
  let lastStatus = null;
  let started = false;
  let toastItems = [];

  function bridge() {
    return window.budgetAPI || null;
  }

  function noticeItems(outcome) {
    if (!outcome || !outcome.ok) {
      return [{ kind: "bad", text: "Échec ✕ " + ((outcome && outcome.error) || "refusé") }];
    }
    const lines = outcome.lines || [];
    const results = outcome.results || [];
    if (!lines.length) return [{ kind: "ok", text: outcome.summary || "Demande traitée." }];
    return lines.map((line, index) => {
      const status = results[index] && results[index].status;
      const kind = status === "ignore" || status === "deja" || status === "absent" ? "skip" : "ok";
      return { kind, text: line };
    });
  }

  function showNotice(items) {
    const box = document.getElementById("inbox-notice");
    const text = document.getElementById("inbox-notice-text");
    if (!box || !text) return;
    text.replaceChildren();
    const rows = items || [];
    if (!rows.length) {
      box.hidden = true;
      return;
    }
    rows.forEach((item) => {
      const p = document.createElement("p");
      const kind = item && item.kind ? item.kind : "ok";
      p.className = "inbox-line " + kind;
      p.textContent = typeof item === "string" ? item : item.text;
      text.appendChild(p);
    });
    box.hidden = false;
  }

  function pushNotice(items) {
    const box = document.getElementById("inbox-notice");
    if (!box || box.hidden) toastItems = [];
    toastItems = toastItems.concat(items || []);
    showNotice(toastItems);
  }

  function fillLog(list, status) {
    list.replaceChildren();
    const rows = status && status.log ? status.log : [];
    if (!rows.length) {
      const item = document.createElement("li");
      item.textContent = "Aucune demande pour l’instant.";
      list.appendChild(item);
      return;
    }
    rows.forEach((entry) => {
      const item = document.createElement("li");
      const when = document.createElement("strong");
      when.textContent = (entry.file || "fichier") + (entry.ok ? "" : " — échec");
      item.appendChild(when);
    const lines = entry.lines && entry.lines.length ? entry.lines.slice() : [];
    if (entry.error) lines.push(entry.error);
    const shown = lines;
      (shown.length ? shown : [entry.summary || ""]).forEach((line) => {
        if (!line) return;
        const p = document.createElement("p");
        p.textContent = line;
        item.appendChild(p);
      });
      list.appendChild(item);
    });
  }

  function fillSettings(section) {
    const path = section.querySelector(".inbox-path");
    if (path) path.textContent = lastStatus && lastStatus.dir ? lastStatus.dir : "Lecture du dossier…";
    const hint = section.querySelector(".inbox-default");
    if (hint) hint.hidden = !(lastStatus && lastStatus.isDefault);
    const err = section.querySelector(".inbox-error");
    if (err) {
      err.hidden = !(lastStatus && lastStatus.error);
      err.textContent = lastStatus && lastStatus.error ? lastStatus.error : "";
    }
    const token = section.querySelector("#inbox-token");
    if (token && document.activeElement !== token) {
      token.placeholder = lastStatus && lastStatus.tokenSet ? "Phrase enregistrée" : "Facultative";
    }
    const log = section.querySelector(".inbox-log");
    if (log) fillLog(log, lastStatus);
  }

  function mountSettings() {
    const view = document.getElementById("view");
    if (!view || !window.BudgetInboxHost || BudgetInboxHost.page() !== "settings") return;
    let section = document.getElementById("inbox-settings");
    if (!section) {
      section = document.createElement("section");
      section.className = "section";
      section.id = "inbox-settings";
      section.innerHTML = [
        "<h2>Demandes reçues</h2>",
        "<p class=\"help\">Ce dossier est lu au démarrage, puis environ chaque minute. Pointe-le vers un dossier synchronisé par Google Drive pour ordinateur : l’assistant y dépose un fichier JSON par demande. Au retour, la dépense est déjà dans le profil.</p>",
        "<p class=\"help inbox-path\"></p>",
        "<p class=\"help inbox-default\">C’est le dossier par défaut, à côté du budget.</p>",
        "<p class=\"help inbox-error\" hidden></p>",
        "<div class=\"actions\">",
        "<button type=\"button\" class=\"text-btn\" id=\"inbox-pick-dir\">Choisir le dossier</button>",
        "<button type=\"button\" class=\"text-btn\" id=\"inbox-reset-dir\">Dossier par défaut</button>",
        "<button type=\"button\" class=\"primary\" id=\"inbox-import\">Importer un fichier</button>",
        "</div>",
        "<div class=\"fields\">",
        "<label class=\"field\">Phrase secrète, facultative <input id=\"inbox-token\" type=\"password\" autocomplete=\"off\"></label>",
        "</div>",
        "<div class=\"actions\">",
        "<button type=\"button\" class=\"text-btn\" id=\"inbox-save-token\">Enregistrer la phrase</button>",
        "<button type=\"button\" class=\"text-btn\" id=\"inbox-clear-token\">Retirer la phrase</button>",
        "</div>",
        "<p class=\"help\">Si une phrase est enregistrée, chaque fichier doit contenir le même token. Sans phrase, le dossier fait foi. Ne le partage pas.</p>",
        "<ul class=\"inbox-log\"></ul>",
      ].join("");
      view.appendChild(section);
    }
    fillSettings(section);
    if (!lastStatus && bridge()) refreshStatus();
  }

  function mountButton() {
    const tools = document.querySelector(".dock-tools");
    if (!tools || document.getElementById("inbox-open")) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "text-btn";
    button.id = "inbox-open";
    button.textContent = "Importer";
    tools.appendChild(button);
  }

  function mountNotice() {
    if (document.getElementById("inbox-notice")) return;
    const box = document.createElement("div");
    box.id = "inbox-notice";
    box.className = "inbox-notice";
    box.hidden = true;
    box.innerHTML = "<div class=\"inbox-notice-bar\"><strong>Demandes</strong><button type=\"button\" class=\"text-btn\" id=\"inbox-notice-close\">Fermer</button></div><div id=\"inbox-notice-text\"></div>";
    document.body.appendChild(box);
  }

  function paint() {
    mountButton();
    mountNotice();
    mountSettings();
  }

  async function refreshStatus() {
    const api = bridge();
    if (!api) return;
    lastStatus = await api.inboxStatus();
    const section = document.getElementById("inbox-settings");
    if (section) fillSettings(section);
  }

  async function finish(fileName, inInbox, outcome) {
    const api = bridge();
    if (!outcome.ok && outcome.retry) {
      if (fileName && api) await api.inboxRelease(fileName);
      pushNotice([{ kind: "bad", text: "Échec ✕ " + (outcome.error || "Pas enregistré.") }]);
      return;
    }
    const payload = {
      name: fileName,
      file: fileName,
      ok: !!outcome.ok,
      error: outcome.ok ? "" : (outcome.error || "refusé"),
      lines: outcome.lines || [],
      summary: outcome.summary || "",
    };
    if (api) {
      lastStatus = inInbox || fileName ? (inInbox ? await api.inboxSettle(payload) : await api.inboxNote(payload)) : lastStatus;
    }
    pushNotice(noticeItems(outcome));
    paint();
  }

  async function handleFile(file) {
    const outcome = await window.BudgetInboxHost.applyText(file.text);
    await finish(file.name, true, outcome);
  }

  async function pump() {
    if (pumping) return;
    pumping = true;
    try {
      while (incoming.length) {
        const file = incoming.shift();
        await handleFile(file);
      }
    } finally {
      pumping = false;
      if (incoming.length) pump();
    }
  }

  async function importPicked() {
    const api = bridge();
    if (!api || !window.BudgetInboxHost) return;
    const picked = await api.inboxPick();
    if (!picked || picked.canceled) return;
    if (!picked.ok) {
      if (picked.settled) await refreshStatus();
      pushNotice([{ kind: "bad", text: "Échec ✕ " + (picked.error || "Fichier refusé.") }]);
      paint();
      return;
    }
    const outcome = await window.BudgetInboxHost.applyText(picked.text);
    await finish(picked.name, !!picked.inInbox, outcome);
  }

  async function onClick(event) {
    const id = event.target && event.target.id;
    const api = bridge();
    if (id === "inbox-notice-close") {
      toastItems = [];
      showNotice([]);
      return;
    }
    if (id === "inbox-open" || id === "inbox-import") {
      importPicked();
      return;
    }
    if (!api) return;
    if (id === "inbox-pick-dir") {
      const result = await api.inboxChooseDir();
      if (result && !result.canceled) {
        lastStatus = result;
        if (result.error) pushNotice([{ kind: "bad", text: "Échec ✕ " + result.error }]);
        paint();
      }
      return;
    }
    if (id === "inbox-reset-dir") {
      lastStatus = await api.inboxResetDir();
      paint();
      return;
    }
    if (id === "inbox-save-token") {
      const input = document.getElementById("inbox-token");
      const value = input ? input.value.trim() : "";
      if (!value) {
        pushNotice([{ kind: "bad", text: "Échec ✕ Écris une phrase, ou retire celle qui est enregistrée." }]);
        return;
      }
      lastStatus = await api.inboxSetToken(value);
      if (input) input.value = "";
      pushNotice([{ kind: "ok", text: "Phrase enregistrée. Les prochains fichiers doivent contenir le même token." }]);
      paint();
      return;
    }
    if (id === "inbox-clear-token") {
      lastStatus = await api.inboxSetToken("");
      pushNotice([{ kind: "ok", text: "Phrase retirée. Le dossier seul suffit de nouveau." }]);
      paint();
    }
  }

  if (typeof render === "function") {
    const baseRender = render;
    window.render = function () {
      baseRender();
      paint();
      if (typeof dressFolds === "function") dressFolds();
    };
  }

  document.body.addEventListener("click", onClick);
  mountNotice();
  mountButton();

  function whenReady() {
    if (!window.BudgetInboxHost || !BudgetInboxHost.ready()) {
      setTimeout(whenReady, 50);
      return;
    }
    const api = bridge();
    if (!api || started) {
      paint();
      return;
    }
    started = true;
    api.onInbox((files) => {
      if (!Array.isArray(files)) return;
      files.forEach((file) => incoming.push(file));
      pump();
    });
    if (api.onInboxNotice) {
      api.onInboxNotice((items) => {
        if (Array.isArray(items) && items.length) pushNotice(items);
      });
    }
    api.inboxReady().then((status) => {
      lastStatus = status;
      paint();
    }).catch(() => {});
  }

  whenReady();
})();
