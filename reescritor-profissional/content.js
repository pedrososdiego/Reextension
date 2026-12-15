// Content script: enquanto você digita, mostra um botão "✨ Reescrever" ao lado
// do campo; ao clicar, exibe um painel com a sugestão reescrita pelo Gemini.
(() => {
  // Se uma versão antiga deste script ficou "órfã" (extensão recarregada/atualizada),
  // pede para ela se desligar antes de iniciar a nova.
  const TAKEOVER_EVENT = "reescritor-profissional:takeover";
  document.dispatchEvent(new CustomEvent(TAKEOVER_EVENT));
  document.querySelectorAll("#reescritor-profissional-host").forEach((n) => n.remove());

  const TONE_LABELS = {
    profissional: "Profissional",
    formal: "Formal",
    conciso: "Conciso",
    amigavel: "Amigável",
    persuasivo: "Persuasivo"
  };
  const SETTINGS_DEFAULTS = { enabled: true, minChars: 10, tone: "profissional", blockedSites: "" };
  const TYPING_PAUSE_MS = 500; // espera esta pausa na digitação para mostrar o botão

  let settings = { ...SETTINGS_DEFAULTS };
  let siteBlocked = false;
  let activeEl = null;      // campo em foco
  let savedRange = null;    // seleção salva (contenteditable) ou {start,end} (input/textarea)
  let sourceText = "";      // texto enviado ao Gemini
  let panelOpen = false;
  let hideTimer = null;
  let typingTimer = null;
  let requestId = 0;
  let dead = false;

  const contextAlive = () => {
    try { return !!chrome.runtime?.id; } catch (_) { return false; }
  };

  // ---------- Configurações (lidas direto do storage, sem depender do service worker) ----------
  function loadSettings() {
    if (!contextAlive()) return;
    chrome.storage.local.get(SETTINGS_DEFAULTS, (s) => {
      if (chrome.runtime.lastError || !s) return;
      settings = { ...SETTINGS_DEFAULTS, ...s };
      const hostName = location.hostname.toLowerCase();
      siteBlocked = (settings.blockedSites || "")
        .split(/[\n,]/)
        .map((x) => x.trim().toLowerCase())
        .filter(Boolean)
        .some((b) => hostName === b || hostName.endsWith("." + b));
      if (!settings.enabled || siteBlocked) hideAll();
    });
  }
  loadSettings();
  const onStorageChanged = () => loadSettings();
  chrome.storage.onChanged.addListener(onStorageChanged);

  // ---------- UI em Shadow DOM (isolada do CSS da página) ----------
  const host = document.createElement("div");
  host.id = "reescritor-profissional-host";
  host.style.cssText = "all:initial;position:fixed;top:0;left:0;width:0;height:0;z-index:2147483647;";
  const root = host.attachShadow({ mode: "closed" });
  root.innerHTML = `
    <style>
      * { box-sizing: border-box; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
      .btn {
        position: fixed; height: 28px; padding: 0 11px 0 9px; border-radius: 14px;
        border: none; cursor: pointer; display: none; align-items: center; gap: 5px;
        background: linear-gradient(135deg, #4f46e5, #7c3aed); color: #fff;
        font-size: 12px; font-weight: 600; white-space: nowrap;
        box-shadow: 0 3px 10px rgba(79,70,229,.35);
        animation: pop .18s ease-out;
      }
      .btn:hover { filter: brightness(1.08); }
      .btn svg { width: 14px; height: 14px; flex: none; }
      @keyframes pop { from { transform: scale(.6); opacity: 0; } to { transform: scale(1); opacity: 1; } }
      .panel {
        position: fixed; width: 400px; max-width: calc(100vw - 16px);
        background: #fff; color: #1f2937; border-radius: 12px; display: none;
        box-shadow: 0 10px 30px rgba(0,0,0,.2), 0 0 0 1px rgba(0,0,0,.06);
        font-size: 13px; overflow: hidden; animation: pop .15s ease-out;
      }
      .head { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-bottom: 1px solid #eef0f3; }
      .title { font-weight: 600; flex: 1; }
      select { font-size: 12px; padding: 3px 6px; border: 1px solid #d1d5db; border-radius: 6px; background: #fff; color: #1f2937; }
      .x { border: none; background: transparent; cursor: pointer; font-size: 18px; line-height: 1; color: #6b7280; padding: 0 2px; }
      .body { padding: 12px; max-height: 280px; overflow: auto; white-space: pre-wrap; line-height: 1.45; }
      .body[contenteditable="true"]:focus { outline: 2px solid #c7d2fe; outline-offset: -2px; }
      .muted { color: #6b7280; }
      .err { color: #b91c1c; }
      .foot { display: flex; gap: 6px; padding: 10px 12px; border-top: 1px solid #eef0f3; justify-content: flex-end; }
      .foot button, .body button {
        font-size: 12px; padding: 6px 10px; border-radius: 7px; cursor: pointer;
        border: 1px solid #d1d5db; background: #fff; color: #1f2937;
      }
      .foot button.primary { background: #4f46e5; border-color: #4f46e5; color: #fff; }
      .foot button:disabled { opacity: .5; cursor: default; }
      .spin { display: inline-block; width: 12px; height: 12px; border: 2px solid #c7d2fe; border-top-color: #4f46e5; border-radius: 50%; animation: s 0.8s linear infinite; vertical-align: -2px; margin-right: 6px; }
      @keyframes s { to { transform: rotate(360deg); } }
      @media (prefers-color-scheme: dark) {
        .panel { background: #1f2937; color: #f3f4f6; }
        .head, .foot { border-color: #374151; }
        select, .foot button, .body button { background: #111827; color: #f3f4f6; border-color: #4b5563; }
        .muted { color: #9ca3af; }
      }
    </style>
    <button class="btn" title="Reescrever de forma profissional (Alt+Shift+R)">
      <svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l1.9 5.6L19.5 9.5l-5.6 1.9L12 17l-1.9-5.6L4.5 9.5l5.6-1.9zM19 14l.9 2.6 2.6.9-2.6.9L19 21l-.9-2.6-2.6-.9 2.6-.9z"/></svg>
      <span>Reescrever</span>
    </button>
    <div class="panel" role="dialog" aria-label="Sugestão de reescrita">
      <div class="head">
        <span class="title">✨ Sugestão</span>
        <select class="tone" title="Tom"></select>
        <button class="x" title="Fechar (Esc)">×</button>
      </div>
      <div class="body" contenteditable="true" spellcheck="false"></div>
      <div class="foot">
        <button class="regen">Gerar outra</button>
        <button class="copy">Copiar</button>
        <button class="apply primary">Substituir</button>
      </div>
    </div>`;

  function ensureHost() {
    if (!host.isConnected) (document.documentElement || document.body).appendChild(host);
  }
  ensureHost();

  const $ = (s) => root.querySelector(s);
  const btn = $(".btn"), panel = $(".panel"), body = $(".body"), toneSel = $(".tone");
  const applyBtn = $(".apply"), copyBtn = $(".copy"), regenBtn = $(".regen");

  // Impede que cliques na UI tirem o foco do campo (exceto no select e no texto editável).
  root.addEventListener("mousedown", (e) => {
    const t = e.composedPath()[0];
    if (t === toneSel || body.contains(t)) return;
    e.preventDefault();
  });

  // ---------- Campos suportados ----------
  const TEXT_INPUT_TYPES = new Set(["text", "search", "email", "url", ""]);

  function isEditable(el) {
    if (!el || el === host || el.nodeType !== 1) return false;
    if (el.tagName === "TEXTAREA") return !el.readOnly && !el.disabled;
    if (el.tagName === "INPUT") {
      return TEXT_INPUT_TYPES.has((el.getAttribute("type") || "").toLowerCase()) && !el.readOnly && !el.disabled;
    }
    return !!el.isContentEditable;
  }

  function editableRoot(el) {
    if (el && el.isContentEditable) {
      while (el.parentElement && el.parentElement.isContentEditable) el = el.parentElement;
    }
    return el;
  }

  function deepActiveElement() {
    let el = document.activeElement;
    while (el && el.shadowRoot && el.shadowRoot.activeElement) el = el.shadowRoot.activeElement;
    return el;
  }

  // Descobre o campo editável a partir de um evento (atravessa Shadow DOM da página).
  function editableFromEvent(e) {
    const path = e.composedPath ? e.composedPath() : [e.target];
    for (const n of path) {
      if (n === host) return null;
      if (isEditable(n)) return editableRoot(n);
    }
    const el = editableRoot(deepActiveElement());
    return isEditable(el) ? el : null;
  }

  const getText = (el) => (el.isContentEditable ? el.innerText : el.value) || "";

  function getSelectedText(el) {
    if (el.isContentEditable) {
      const sel = window.getSelection();
      if (sel && sel.rangeCount && !sel.isCollapsed && el.contains(sel.anchorNode)) return sel.toString();
      return "";
    }
    try {
      const { selectionStart: s, selectionEnd: e } = el;
      if (s != null && e != null && e > s) return el.value.slice(s, e);
    } catch (_) {}
    return "";
  }

  function saveSelection(el) {
    if (el.isContentEditable) {
      const sel = window.getSelection();
      savedRange = sel && sel.rangeCount && !sel.isCollapsed && el.contains(sel.anchorNode)
        ? sel.getRangeAt(0).cloneRange()
        : null;
    } else {
      try {
        const { selectionStart: s, selectionEnd: e } = el;
        savedRange = s != null && e > s ? { start: s, end: e } : null;
      } catch (_) { savedRange = null; }
    }
  }

  // ---------- Posicionamento ----------
  function positionButton() {
    if (!activeEl || !activeEl.isConnected) return hideAll();
    const r = activeEl.getBoundingClientRect();
    if (r.width === 0 || r.bottom < 0 || r.top > innerHeight) { btn.style.display = "none"; return; }
    const bw = btn.offsetWidth || 110, bh = 28;
    // Área visível do campo (campos altos, como o corpo do e-mail, podem passar da tela).
    const visTop = Math.max(r.top, 0), visBottom = Math.min(r.bottom, innerHeight);
    const singleLine = activeEl.tagName === "INPUT" || r.height < 44;
    let top = singleLine ? r.top + (r.height - bh) / 2 : visBottom - bh - 8;
    let left = r.right - bw - 8;
    if (singleLine && r.width < bw + 60) { top = r.bottom + 4; left = r.right - bw; } // campo estreito: abaixo
    top = Math.min(Math.max(4, top, visTop + 2), innerHeight - bh - 4);
    left = Math.min(Math.max(4, left), innerWidth - bw - 4);
    btn.style.top = `${top}px`;
    btn.style.left = `${left}px`;
    if (panelOpen) positionPanel();
  }

  function positionPanel() {
    const b = btn.getBoundingClientRect();
    const pw = panel.offsetWidth || 400, ph = panel.offsetHeight || 200;
    const left = Math.max(8, Math.min(b.right - pw, innerWidth - pw - 8));
    let top = b.bottom + 6;
    if (top + ph > innerHeight - 8) top = Math.max(8, b.top - ph - 6);
    panel.style.left = `${left}px`;
    panel.style.top = `${top}px`;
  }

  function showButton() {
    if (dead || !settings.enabled || siteBlocked || !activeEl) return;
    ensureHost();
    const len = getText(activeEl).trim().length;
    if (len < (settings.minChars || 1) && !panelOpen) { btn.style.display = "none"; return; }
    if (btn.style.display !== "flex") btn.style.display = "flex";
    positionButton();
  }

  function hideAll() {
    btn.style.display = "none";
    closePanel();
  }

  function setActive(el) {
    if (el === activeEl) return;
    if (panelOpen) closePanel();
    activeEl = el;
    btn.style.display = "none";
  }

  // ---------- Painel ----------
  function fillTones() {
    toneSel.innerHTML = "";
    Object.keys(TONE_LABELS).forEach((t) => {
      const o = document.createElement("option");
      o.value = t;
      o.textContent = TONE_LABELS[t];
      toneSel.appendChild(o);
    });
    toneSel.value = settings.tone || "profissional";
  }

  function setLoading() {
    body.contentEditable = "false";
    body.innerHTML = `<span class="spin"></span><span class="muted">Reescrevendo com o Gemini…</span>`;
    applyBtn.disabled = copyBtn.disabled = regenBtn.disabled = true;
  }

  function setResult(text) {
    body.contentEditable = "true";
    body.textContent = text;
    applyBtn.disabled = copyBtn.disabled = regenBtn.disabled = false;
  }

  function setError(msg, showOptions) {
    body.contentEditable = "false";
    body.innerHTML = "";
    const p = document.createElement("div");
    p.className = "err";
    p.textContent = msg;
    body.appendChild(p);
    if (showOptions) {
      const a = document.createElement("button");
      a.textContent = "Abrir configurações";
      a.style.marginTop = "8px";
      a.onclick = () => safeSend({ type: "openOptions" });
      body.appendChild(a);
    }
    regenBtn.disabled = false;
    applyBtn.disabled = copyBtn.disabled = true;
  }

  // Envia mensagem ao service worker; tenta de novo se ele estava "dormindo".
  function safeSend(msg, attempt = 0) {
    return new Promise((resolve, reject) => {
      if (!contextAlive()) return reject(new Error("invalidated"));
      try {
        chrome.runtime.sendMessage(msg, (res) => {
          const err = chrome.runtime.lastError;
          if (err) {
            if (attempt < 2) return setTimeout(() => safeSend(msg, attempt + 1).then(resolve, reject), 300);
            return reject(new Error(err.message));
          }
          resolve(res);
        });
      } catch (e) {
        reject(new Error("invalidated"));
      }
    });
  }

  async function requestRewrite(regenerate = false) {
    const id = ++requestId;
    setLoading();
    positionPanel();
    try {
      const res = await safeSend({ type: "rewrite", text: sourceText, tone: toneSel.value, regenerate });
      if (id !== requestId) return;
      if (!res?.ok) {
        const msg = res?.error || "Erro desconhecido.";
        return setError(msg, /chave|API key|api_key/i.test(msg));
      }
      setResult(res.result);
      positionPanel();
    } catch (e) {
      if (id !== requestId) return;
      if (!contextAlive()) setError("A extensão foi atualizada. Atualize esta página (F5) para continuar.");
      else setError("Não consegui falar com a extensão. Tente de novo.");
    }
  }

  function openPanel() {
    if (!activeEl || dead) return;
    clearTimeout(typingTimer);
    saveSelection(activeEl);
    sourceText = (getSelectedText(activeEl) || getText(activeEl)).trim();
    if (!sourceText) return;
    ensureHost();
    fillTones();
    panelOpen = true;
    btn.style.display = "flex";
    panel.style.display = "block";
    positionButton();
    requestRewrite(false);
  }

  function closePanel() {
    if (!panelOpen) return;
    panelOpen = false;
    requestId++;
    panel.style.display = "none";
  }

  // ---------- Inserir texto preservando Ctrl+Z e frameworks (React, etc.) ----------
  function applyText(newText) {
    const el = activeEl;
    if (!el) return;
    el.focus();

    if (el.isContentEditable) {
      const sel = window.getSelection();
      sel.removeAllRanges();
      if (savedRange) {
        sel.addRange(savedRange);
      } else {
        const r = document.createRange();
        r.selectNodeContents(el);
        sel.addRange(r);
      }
      const ok = document.execCommand("insertText", false, newText);
      if (!ok) {
        if (savedRange) {
          savedRange.deleteContents();
          savedRange.insertNode(document.createTextNode(newText));
        } else {
          el.innerText = newText;
        }
        el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: newText }));
      }
      return;
    }

    const start = savedRange ? savedRange.start : 0;
    const end = savedRange ? savedRange.end : el.value.length;
    try { el.setSelectionRange(start, end); } catch (_) {}
    const ok = document.execCommand("insertText", false, newText);
    if (!ok || !el.value.includes(newText)) {
      const value = el.value.slice(0, start) + newText + el.value.slice(end);
      const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }

  // ---------- Eventos da UI ----------
  btn.addEventListener("click", () => (panelOpen ? closePanel() : openPanel()));
  $(".x").addEventListener("click", closePanel);
  regenBtn.addEventListener("click", () => requestRewrite(true));
  toneSel.addEventListener("change", () => requestRewrite(false));
  applyBtn.addEventListener("click", () => {
    applyText(body.innerText.trim());
    closePanel();
    setTimeout(showButton, 50);
  });
  copyBtn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(body.innerText.trim());
      copyBtn.textContent = "Copiado!";
      setTimeout(() => (copyBtn.textContent = "Copiar"), 1200);
    } catch (_) {}
  });

  // ---------- Eventos da página ----------
  const listeners = [];
  const on = (target, type, fn, opts) => { target.addEventListener(type, fn, opts); listeners.push([target, type, fn, opts]); };

  on(document, "focusin", (e) => {
    const el = editableFromEvent(e);
    if (!el) return;
    clearTimeout(hideTimer);
    setActive(el);
    showButton(); // campo que já tem texto: mostra na hora
  }, true);

  on(document, "focusout", () => {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (panelOpen) return; // painel aberto: mantém até o usuário fechar
      const el = editableRoot(deepActiveElement());
      if (!isEditable(el)) { activeEl = null; btn.style.display = "none"; }
    }, 250);
  }, true);

  // Digitação: funciona mesmo se o campo já estava em foco antes da extensão carregar.
  const onTyping = (e) => {
    const el = editableFromEvent(e);
    if (!el) return;
    setActive(el);
    if (btn.style.display === "flex") positionButton();
    clearTimeout(typingTimer);
    typingTimer = setTimeout(showButton, TYPING_PAUSE_MS);
  };
  on(document, "input", onTyping, true);
  on(document, "keyup", (e) => { if (e.key.length === 1 || e.key === "Backspace" || e.key === "Enter") onTyping(e); }, true);

  on(document, "keydown", (e) => {
    if (e.key === "Escape" && panelOpen) closePanel();
  }, true);

  // Fecha o painel ao clicar fora dele e do campo.
  on(document, "mousedown", (e) => {
    if (!panelOpen) return;
    const path = e.composedPath();
    if (path.includes(host) || (activeEl && path.includes(activeEl))) return;
    closePanel();
  }, true);

  on(window, "scroll", () => activeEl && btn.style.display === "flex" && positionButton(), true);
  on(window, "resize", () => activeEl && positionButton());

  // Atalho Alt+Shift+R / menu de contexto
  const onMessage = (msg) => {
    if (msg?.type !== "openPanelForFocused") return;
    const el = editableRoot(deepActiveElement());
    if (!isEditable(el)) return;
    activeEl = el;
    openPanel();
  };
  chrome.runtime.onMessage.addListener(onMessage);

  // Se o campo já estava em foco quando a extensão carregou.
  const initial = editableRoot(deepActiveElement());
  if (isEditable(initial)) { activeEl = initial; setTimeout(showButton, 300); }

  // ---------- Desligamento (quando uma versão nova do script assume) ----------
  function teardown() {
    if (dead) return;
    dead = true;
    clearTimeout(typingTimer); clearTimeout(hideTimer);
    listeners.forEach(([t, type, fn, opts]) => t.removeEventListener(type, fn, opts));
    document.removeEventListener(TAKEOVER_EVENT, teardown);
    try { chrome.storage.onChanged.removeListener(onStorageChanged); } catch (_) {}
    try { chrome.runtime.onMessage.removeListener(onMessage); } catch (_) {}
    host.remove();
  }
  document.addEventListener(TAKEOVER_EVENT, teardown);
})();
