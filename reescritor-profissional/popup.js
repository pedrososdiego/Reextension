// Popup do ícone da barra: só o essencial, salva sozinho a cada mudança.
const DEFAULTS = { apiKey: "", tone: "profissional", enabled: true, blockedSites: "" };
const $ = (id) => document.getElementById(id);

const parseSites = (txt) => (txt || "").split(/[\n,]/).map((x) => x.trim().toLowerCase()).filter(Boolean);

let currentHost = "";

async function init() {
  const s = await chrome.storage.local.get(DEFAULTS);

  $("enabled").checked = s.enabled;
  $("tone").value = s.tone;

  const ks = $("keyStatus");
  if (s.apiKey) {
    ks.className = "key ok";
    ks.textContent = "✔ Chave do Gemini configurada";
  } else {
    ks.className = "key missing";
    ks.textContent = "⚠ Falta configurar a chave do Gemini";
  }

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  try {
    const url = new URL(tab?.url || "");
    if (url.protocol.startsWith("http")) currentHost = url.hostname.replace(/^www\./, "");
  } catch (_) {}

  if (currentHost) {
    $("siteName").textContent = currentHost;
    const blocked = parseSites(s.blockedSites).some((b) => currentHost === b || currentHost.endsWith("." + b));
    $("siteOn").checked = !blocked;
  } else {
    $("siteName").textContent = "indisponível nesta página";
    $("siteOn").disabled = true;
  }
}

$("enabled").addEventListener("change", (e) => chrome.storage.local.set({ enabled: e.target.checked }));
$("tone").addEventListener("change", (e) => chrome.storage.local.set({ tone: e.target.value }));

$("siteOn").addEventListener("change", async (e) => {
  const { blockedSites } = await chrome.storage.local.get({ blockedSites: "" });
  let list = parseSites(blockedSites).filter((b) => b !== currentHost);
  if (!e.target.checked) list.push(currentHost);
  chrome.storage.local.set({ blockedSites: list.join("\n") });
});

$("openOptions").addEventListener("click", () => chrome.runtime.openOptionsPage());

init();
