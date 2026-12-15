// Service worker: única parte da extensão que fala com a API do Gemini.
// A chave fica em chrome.storage.local e nunca é exposta às páginas.

const DEFAULTS = {
  apiKey: "",
  model: "gemini-2.5-flash",
  tone: "profissional",
  language: "auto",
  minChars: 10,
  enabled: true,
  blockedSites: ""
};

const TONES = {
  profissional: "profissional, claro e cordial, adequado para o ambiente corporativo",
  formal: "formal e polido, adequado para comunicação oficial com clientes ou diretoria",
  conciso: "profissional e bem objetivo, eliminando redundâncias e encurtando o texto",
  amigavel: "profissional porém caloroso e próximo, sem perder a educação",
  persuasivo: "profissional e persuasivo, destacando benefícios e com chamada para ação clara"
};

async function getSettings() {
  const stored = await chrome.storage.local.get(DEFAULTS);
  return { ...DEFAULTS, ...stored };
}

function buildPrompt(text, tone, language) {
  const toneDesc = TONES[tone] || TONES.profissional;
  const langRule =
    language === "auto"
      ? "Responda no MESMO idioma do texto original."
      : `Responda em ${language}.`;
  return [
    "Você é um revisor de textos corporativos.",
    `Reescreva o texto abaixo em tom ${toneDesc}.`,
    "Regras:",
    "- Preserve o sentido, os fatos, nomes, números, datas e links.",
    "- Corrija ortografia, gramática e pontuação.",
    "- Mantenha quebras de linha e listas quando fizerem sentido.",
    "- Não invente informações nem adicione saudações/assinaturas que não existam.",
    `- ${langRule}`,
    "- Devolva APENAS o texto reescrito, sem aspas, sem comentários, sem markdown extra.",
    "",
    "Texto:",
    "<<<",
    text,
    ">>>"
  ].join("\n");
}

async function callGemini(text, overrides = {}) {
  const s = await getSettings();
  if (!s.apiKey) {
    throw new Error("Configure sua chave da API do Gemini nas opções da extensão.");
  }
  const tone = overrides.tone || s.tone;
  const model = (s.model || DEFAULTS.model).trim();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  const body = {
    contents: [{ role: "user", parts: [{ text: buildPrompt(text, tone, s.language) }] }],
    generationConfig: {
      temperature: overrides.regenerate ? 0.9 : 0.4,
      maxOutputTokens: 2048
    }
  };

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": s.apiKey },
    body: JSON.stringify(body)
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.error?.message || `HTTP ${res.status}`;
    throw new Error(`Gemini: ${msg}`);
  }

  const cand = data?.candidates?.[0];
  const out = (cand?.content?.parts || []).map((p) => p.text || "").join("").trim();
  if (!out) {
    const reason = cand?.finishReason || data?.promptFeedback?.blockReason || "resposta vazia";
    throw new Error(`O Gemini não retornou texto (${reason}).`);
  }
  return out.replace(/^<<<\s*|\s*>>>$/g, "").trim();
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === "rewrite") {
    callGemini(msg.text, { tone: msg.tone, regenerate: msg.regenerate })
      .then((result) => sendResponse({ ok: true, result }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true; // resposta assíncrona
  }
  if (msg?.type === "getSettings") {
    getSettings().then((s) => {
      const { apiKey, ...publicSettings } = s; // não manda a chave para a página
      sendResponse({ ...publicSettings, hasKey: !!apiKey, tones: Object.keys(TONES) });
    });
    return true;
  }
  if (msg?.type === "openOptions") {
    chrome.runtime.openOptionsPage();
  }
});

// Atalho de teclado: pede ao content script para abrir o painel no campo em foco.
chrome.commands.onCommand.addListener(async (command) => {
  if (command !== "rewrite-focused") return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id) chrome.tabs.sendMessage(tab.id, { type: "openPanelForFocused" }).catch(() => {});
});

// Recoloca o script nas abas já abertas. Sem isso, depois de instalar, atualizar
// ou recarregar a extensão, as abas abertas ficavam sem o botão até dar F5.
async function injectIntoOpenTabs() {
  const tabs = await chrome.tabs.query({ url: ["http://*/*", "https://*/*"] });
  for (const tab of tabs) {
    if (!tab.id || tab.discarded) continue;
    chrome.scripting
      .executeScript({ target: { tabId: tab.id, allFrames: true }, files: ["content.js"] })
      .catch(() => {}); // páginas protegidas (Chrome Web Store etc.) recusam: tudo bem
  }
}

// Menu de contexto para texto selecionado em campos editáveis.
chrome.runtime.onInstalled.addListener((details) => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "rewrite-selection",
      title: "Reescrever de forma profissional",
      contexts: ["editable"]
    });
  });
  injectIntoOpenTabs();
  if (details.reason === "install") chrome.runtime.openOptionsPage();
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === "rewrite-selection" && tab?.id) {
    chrome.tabs
      .sendMessage(tab.id, { type: "openPanelForFocused" }, { frameId: info.frameId })
      .catch(() => {});
  }
});
