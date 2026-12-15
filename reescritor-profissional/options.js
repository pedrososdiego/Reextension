const DEFAULTS = {
  apiKey: "",
  model: "gemini-2.5-flash",
  tone: "profissional",
  language: "auto",
  minChars: 10,
  enabled: true,
  blockedSites: ""
};

const $ = (id) => document.getElementById(id);
const status = (msg, cls = "") => { $("status").textContent = msg; $("status").className = cls; };

let savedTimer;
function flashSaved() {
  $("saved").classList.add("show");
  clearTimeout(savedTimer);
  savedTimer = setTimeout(() => $("saved").classList.remove("show"), 1200);
}

// ---------- Chave (fica escondida; só aparece o final) ----------
function renderKey(key) {
  const has = !!key;
  $("keyMasked").textContent = has ? `••••••••••${key.slice(-4)}` : "Nenhuma chave salva";
  $("keyPill").textContent = has ? "Configurada" : "Pendente";
  $("keyPill").className = `pill ${has ? "ok" : "missing"}`;
  $("changeKey").textContent = has ? "Alterar" : "Adicionar";
  $("removeKey").style.display = has ? "" : "none";
  $("test").style.display = has ? "" : "none";
  $("keyEdit").style.display = has ? "none" : "block"; // sem chave: já abre o campo
  $("apiKey").value = "";
}

$("changeKey").addEventListener("click", () => {
  $("keyEdit").style.display = "block";
  $("apiKey").focus();
});

$("cancelKey").addEventListener("click", async () => {
  const { apiKey } = await chrome.storage.local.get({ apiKey: "" });
  if (apiKey) $("keyEdit").style.display = "none";
  $("apiKey").value = "";
});

$("saveKey").addEventListener("click", async () => {
  const key = $("apiKey").value.trim();
  if (!key) return status("Cole a chave antes de salvar.", "err");
  await chrome.storage.local.set({ apiKey: key });
  renderKey(key);
  status("");
  flashSaved();
  test();
});

$("apiKey").addEventListener("keydown", (e) => { if (e.key === "Enter") $("saveKey").click(); });

$("removeKey").addEventListener("click", async () => {
  if (!confirm("Remover a chave do Gemini deste navegador?")) return;
  await chrome.storage.local.set({ apiKey: "" });
  renderKey("");
  status("");
});

function test() {
  status("Testando…");
  chrome.runtime.sendMessage(
    { type: "rewrite", text: "oi, preciso q vc me manda o relatorio ate amanha pq o chefe ta cobrando" },
    (res) => {
      if (chrome.runtime.lastError) return status("Não consegui testar agora. Tente de novo.", "err");
      if (res?.ok) status(`Funcionou: "${res.result}"`, "ok");
      else status(res?.error || "Falhou.", "err");
    }
  );
}
$("test").addEventListener("click", test);

// ---------- Avançado: salva sozinho a cada mudança ----------
const FIELDS = ["tone", "language", "model", "minChars", "blockedSites"];

function readField(id) {
  const v = $(id).value;
  if (id === "minChars") return Math.max(1, parseInt(v, 10) || DEFAULTS.minChars);
  if (id === "model") return v.trim() || DEFAULTS.model;
  return v;
}

FIELDS.forEach((id) => {
  $(id).addEventListener("change", async () => {
    await chrome.storage.local.set({ [id]: readField(id) });
    flashSaved();
  });
});

async function load() {
  const s = await chrome.storage.local.get(DEFAULTS);
  renderKey(s.apiKey);
  FIELDS.forEach((id) => ($(id).value = s[id]));
}

// Mantém a tela em dia se algo mudar pelo popup.
chrome.storage.onChanged.addListener((changes) => {
  FIELDS.forEach((id) => {
    if (changes[id] && document.activeElement !== $(id)) $(id).value = changes[id].newValue;
  });
});

load();
