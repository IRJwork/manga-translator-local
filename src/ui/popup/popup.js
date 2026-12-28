const $ = (id) => document.getElementById(id);
// Firefox Android : pas de raccourci clavier Alt+O (l'API commands n'existe pas sur mobile)
const markAndroid = () => {
  document.documentElement.classList.add('android');
  $('peek').title = "Afficher l'original ou la traduction";
};
if (/Android/i.test(navigator.userAgent)) markAndroid();
else chrome.runtime.getPlatformInfo?.().then((p) => { if (p?.os === 'android') markAndroid(); }).catch(() => {});
MTLI.start(); // traduit le popup selon la langue choisie
const DEFAULTS = {
  baseUrl: 'http://localhost:1234', model: '', targetLang: 'français',
  glossary: '', fontScale: '1', fontFamily: 'comic',
  uiLang: 'auto'
};
const save = (key, value) => chrome.storage.local.set({ [key]: value });
const setNote = (t) => ($('note').textContent = t);

function setChip(kind, text) {
  $('chip').className = 'chip ' + kind;
  $('chipTxt').textContent = text;
}

// ---------- Lecteur de texte et langue à lire ----------
let readerMode = 'vision'; // 'vision', 'ocr' (tout lecteur local) ou 'hybrid' (OCR local + Vision) : sert aux avertissements sur le modèle
try { const m = localStorage.getItem('mtl.readerMode'); if (m === 'ocr' || m === 'hybrid') readerMode = m; } catch {} // dernier choix connu, disponible tout de suite
const READER_HINTS = {
  vision: 'Le modèle de traduction lit les images : il doit avoir la vision.',
  auto: "Choisit le meilleur lecteur local selon la langue (manga-ocr pour le japonais, PaddleOCR sinon) et se rabat sur un autre lecteur si les modèles manquent. Le modèle ne reçoit que du texte.",
  hybrid: "Lit d'abord avec l'OCR local (comme Auto), puis fait relire par le modèle les bulles vides, en échec ou peu sûres. Le modèle doit avoir la vision.",
  mangaocr: 'Japonais, horizontal ou vertical. Modèle à télécharger depuis ce popup (environ 140 Mo).',
  paddle: 'Rapide, 12 langues (le vietnamien passe par Tesseract). Modèles à télécharger depuis ce popup.',
  ocr: 'Léger : anglais, vietnamien, japonais, coréen. Le moteur est inclus, les données de langue (quelques Mo) se téléchargent depuis ce popup.'
};

async function readAdvanced() {
  const { advanced } = await chrome.storage.local.get({ advanced: {} });
  return advanced || {};
}
const patchAdvanced = async (patch) => chrome.storage.local.set({ advanced: { ...(await readAdvanced()), ...patch } });

async function refreshReader() {
  const adv = await readAdvanced();
  const reader = adv.reader in READER_HINTS ? adv.reader : 'vision';
  const mode = reader === 'vision' ? 'vision' : reader === 'hybrid' ? 'hybrid' : 'ocr';
  if (mode !== readerMode) console.log(`[MTL] lecteur de texte : ${readerMode} → ${mode} (${reader})`);
  readerMode = mode;
  try { localStorage.setItem('mtl.readerMode', mode); } catch {}
  $('readerSel').value = reader;
  $('readerHint').textContent = READER_HINTS[reader];
  const langs = MTL_LANGS.READER_LANGS[reader];
  $('ocrLangField').hidden = langs.length < 2; // vision : pas de langue ; manga-ocr : japonais seulement
  if (langs.length > 1) {
    const sel = $('ocrLangSel');
    sel.replaceChildren(...langs.map((c) => new Option(MTL_LANGS.LABELS[c], c)));
    sel.value = langs.includes(adv.ocrLang) ? adv.ocrLang : langs[0];
  }
  updateModelHint();
  refreshPacks();
}

$('readerSel').onchange = async () => {
  const reader = $('readerSel').value;
  const adv = await readAdvanced();
  const langs = MTL_LANGS.READER_LANGS[reader];
  const patch = { reader };
  if (langs.length && !langs.includes(adv.ocrLang)) patch.ocrLang = langs[0]; // langue non gérée par ce lecteur
  await patchAdvanced(patch);
  refreshReader();
};
$('ocrLangSel').onchange = () => patchAdvanced({ ocrLang: $('ocrLangSel').value }).then(refreshReader);
chrome.storage.onChanged.addListener((ch, area) => {
  if (area !== 'local' || !ch.advanced) return;
  const o = ch.advanced.oldValue?.reader, n = ch.advanced.newValue?.reader;
  if (o !== n) console.log(`[MTL] réglage « reader » modifié : ${o} → ${n}`);
  refreshReader();
});
refreshReader();

const showScale = () => ($('scaleVal').textContent = Math.round(Number($('fontScale').value) * 100) + ' %');

// ---------- Langue : menu de langues courantes + « Autre langue… » ----------
function initLanguage(value) {
  const presets = [...$('langSel').options].map((o) => o.value).filter((v) => v !== '__other');
  if (presets.includes(value)) {
    $('langSel').value = value;
    $('targetLang').hidden = true;
  } else {
    $('langSel').value = '__other';      // langue saisie à la main : conservée
    $('targetLang').value = value;
    $('targetLang').hidden = false;
  }
  $('langSel').onchange = () => {
    if ($('langSel').value === '__other') {
      $('targetLang').hidden = false;
      $('targetLang').focus();
      return;
    }
    $('targetLang').hidden = true;
    save('targetLang', $('langSel').value);
  };
  $('targetLang').onchange = () => {
    const v = $('targetLang').value.trim();
    if (v) save('targetLang', v);
  };
}

// ---------- Modèle : liste issue de LM Studio ----------
let savedModel = '';

async function getJson(url) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 2500);
  try {
    const res = await fetch(url, { signal: ctl.signal });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

const group = (label, opts) => {
  const g = document.createElement('optgroup');
  g.label = label;
  g.append(...opts);
  return g;
};

// Garde le modèle enregistré dans la liste même s'il est absent (serveur arrêté, modèle supprimé)
function ensureSavedOption() {
  const sel = $('model');
  if (savedModel && ![...sel.options].some((o) => o.value === savedModel)) {
    sel.append(new Option(`${savedModel} (introuvable)`, savedModel));
  }
}

let modelList = []; // dernière liste reçue du serveur

// ---------- Modèles : type de serveur détecté (LM Studio, Ollama ou autre serveur compatible OpenAI) ----------
let serverKind = 'lmstudio';
const SERVER_NAME = { lmstudio: 'LM Studio', ollama: 'Ollama', openai: 'Serveur compatible OpenAI' };

async function postJson(url, body) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 4000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctl.signal
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

// Capacité « vision » d'un modèle Ollama : true / false, ou null si cette version d'Ollama ne l'indique pas
async function ollamaVision(base, name) {
  try {
    const j = await postJson(`${base}/api/show`, { model: name, name });
    return Array.isArray(j.capabilities) ? j.capabilities.includes('vision') : null;
  } catch {
    return null;
  }
}

async function fetchModels(base = $('baseUrl').value.trim().replace(/\/$/, '')) {
  // Ollama : API native (liste, modèles en mémoire, capacités)
  try {
    const tags = await getJson(`${base}/api/tags`);
    if (Array.isArray(tags.models)) {
      serverKind = 'ollama';
      let running = new Set();
      try {
        const ps = await getJson(`${base}/api/ps`);
        running = new Set((ps.models || []).map((m) => m.name || m.model));
      } catch { /* liste des modèles en mémoire indisponible */ }
      const items = tags.models.filter((m) => !/embed/i.test(m.name));
      const caps = await Promise.all(items.map((m) => ollamaVision(base, m.name)));
      return items.map((m, i) => ({
        id: m.name, vision: caps[i], loaded: running.has(m.name),
        quant: m.details?.quantization_level, size: m.details?.parameter_size
      }));
    }
  } catch { /* ce n'est pas Ollama */ }

  // LM Studio : API détaillée, reconnue à ses champs « type »
  try {
    const r = await getJson(`${base}/api/v0/models`);
    if (Array.isArray(r.data) && r.data.some((m) => /^(llm|vlm|embeddings)$/.test(m.type))) {
      serverKind = 'lmstudio';
      return r.data.filter((m) => m.type !== 'embeddings').map((m) => ({
        id: m.id, vision: m.type === 'vlm', loaded: m.state === 'loaded',
        quant: m.quantization, ctx: m.loaded_context_length || m.max_context_length
      }));
    }
  } catch { /* ce n'est pas LM Studio */ }

  // Autre serveur compatible OpenAI : liste simple, capacités inconnues
  serverKind = 'openai';
  const r = await getJson(`${base}/v1/models`);
  return (r.data || []).filter((m) => !/embed/i.test(m.id)).map((m) => ({ id: m.id, vision: null, loaded: null }));
}

function renderModels(list) {
  modelList = list;
  const sel = $('model');
  sel.replaceChildren(new Option(
    serverKind === 'lmstudio' ? 'Automatique (modèle chargé dans LM Studio)' : '— Choisir un modèle —', ''
  ));
  const opt = (m) => new Option(m.loaded ? `${m.id} · en mémoire` : m.id, m.id);
  const withVision = list.filter((m) => m.vision === true);
  const noVision = list.filter((m) => m.vision === false);
  const unknown = list.filter((m) => m.vision === null);
  if (withVision.length) sel.append(group('Modèles vision (recommandés)', withVision.map(opt)));
  if (unknown.length) {
    sel.append(group(withVision.length || noVision.length ? 'Capacités inconnues' : 'Modèles disponibles', unknown.map(opt)));
  }
  if (noVision.length) sel.append(group('Texte seulement (ne lisent pas les images)', noVision.map(opt)));
  if (savedModel && !list.some((m) => m.id === savedModel)) {
    sel.append(new Option(`${savedModel} (introuvable)`, savedModel));
  }
  sel.value = savedModel;
  updateModelHint();
}

function updateModelHint() {
  const hint = $('modelHint');
  hint.className = 'hint';
  const id = $('model').value;
  const m = modelList.find((x) => x.id === id);
  const state = (mm) => {
    const ollama = serverKind === 'ollama';
    return mm.loaded === true ? (ollama ? 'en mémoire' : 'chargé')
      : mm.loaded === false ? (ollama ? 'sera chargé au premier appel' : 'pas encore chargé (1er appel plus lent)') : '';
  };
  if (!id) {
    hint.textContent = serverKind === 'lmstudio'
      ? 'LM Studio utilisera le modèle actuellement chargé.'
      : 'Choisis un modèle dans la liste.';
  } else if (!m) {
    hint.textContent = 'Modèle enregistré, absent de la liste actuelle (serveur arrêté ?).';
    hint.classList.add('warn');
  } else if (readerMode === 'ocr') { // OCR local : le modèle ne reçoit que du texte, la vision n'est pas nécessaire
    hint.textContent = ['OCR local : texte seulement', state(m), m.size, m.quant, m.ctx && `${m.ctx} ctx`].filter(Boolean).join(' \u00b7 ');
  } else if (m.vision === false) { // information fiable du serveur : ce modèle n'a pas la vision
    hint.textContent = '⚠ Ce modèle ne lit pas les images : choisis un modèle vision.';
    hint.classList.add('warn');
  } else if (m.vision === null) {
    hint.textContent = 'Capacité vision inconnue : vérifie que ce modèle accepte les images.';
  } else {
    hint.textContent = [readerMode === 'hybrid' ? 'Hybride (repli Vision)' : 'Vision', state(m), m.size, m.quant, m.ctx && `${m.ctx} ctx`].filter(Boolean).join(' \u00b7 ');
  }
}

let modelsRetry = 0; // échecs consécutifs de la liste des modèles

function showServerBanner(info) {
  $('serverText').textContent = `Le serveur ${info.origin} n'est pas sur cet ordinateur : autorise l'extension à lui parler pour lister les modèles et traduire.`;
  $('serverBanner').hidden = false;
}
function hideServerBanner() { $('serverBanner').hidden = true; }

// Adresse du serveur + permission d'hôte : localhost/127.0.0.1 sont déjà autorisés par le manifeste ;
// toute autre adresse (réseau local ou distant) doit être explicitement autorisée par l'utilisateur.
async function ensureServerAccess() {
  const info = MTL.serverInfo($('baseUrl').value);
  if (!info.ok) {
    hideServerBanner();
    const err = new Error(info.error);
    err.code = 'invalid';
    throw err;
  }
  if (info.needsPermission) {
    const granted = await chrome.permissions.contains({ origins: [info.pattern] }).catch(() => false);
    if (!granted) {
      showServerBanner(info);
      const err = new Error('Autorise le serveur pour voir ses modèles.');
      err.code = 'permission';
      throw err;
    }
  }
  hideServerBanner();
  return info;
}

async function loadModels(manual = false) {
  $('refresh').classList.add('spin');
  try {
    let info;
    try {
      info = await ensureServerAccess();
    } catch (e) {
      renderModels([]);
      $('modelHint').textContent = e.message;
      $('modelHint').classList.add('warn');
      if (e.code === 'permission') {
        setChip('', 'Accès au serveur requis');
        if (manual) setNote('⚠ Autorise le serveur ci-dessus pour lister les modèles.');
      } else {
        setChip('err', 'Adresse de serveur invalide');
        setNote('⚠ ' + e.message);
      }
      return;
    }
    await chrome.runtime.sendMessage({ type: 'MTL_LOCAL_RULE', baseUrl: info.base }).catch(() => {}); // retire l'Origin des requêtes vers le serveur
    try {
      const list = await fetchModels(info.base);
      modelsRetry = 0;
      renderModels(list);
      const name = SERVER_NAME[serverKind];
      $('sub').textContent = `Traduction locale · ${name}`;
      setChip('ok', `${name} · ${list.length} modèle${list.length > 1 ? 's' : ''}`);
      if (manual) setNote('\u2714 Liste actualisée');
    } catch (e) {
      // Réponse perdue pendant que le navigateur est occupé : la liste connue est gardée et on réessaie sans rien afficher.
      if (!manual && modelList.length && modelsRetry < 3) {
        modelsRetry++;
        setTimeout(() => loadModels(false), 2000);
        return;
      }
      renderModels([]);
      setChip('err', 'Serveur injoignable');
      if (manual) setNote('\u2716 ' + (e.name === 'AbortError' ? 'pas de réponse du serveur' : e.message));
    }
  } finally {
    $('refresh').classList.remove('spin');
  }
}

// Contrôle avant démarrage, adapté au type de serveur
function preflight() {
  const chosen = $('model').value;
  const m = modelList.find((x) => x.id === chosen);
  if (serverKind !== 'lmstudio' && !chosen) {
    return '⚠ Choisis un modèle dans la liste : ce serveur ne charge pas de modèle automatiquement.';
  }
  const needsVision = readerMode !== 'ocr';
  if (needsVision && m?.vision === false) return '⚠ Ce modèle ne lit pas les images : choisis un modèle vision.';
  if (serverKind === 'lmstudio') {
    if (chosen && m && m.loaded === false) {
      return "⚠ Ce modèle n'est pas chargé : charge-le dans LM Studio, ou active le chargement automatique des modèles dans les réglages du serveur (si ta version le propose).";
    }
    if (!chosen && needsVision && modelList.some((x) => x.vision !== null) && !modelList.some((x) => x.vision && x.loaded)) {
      return "⚠ Aucun modèle vision n'est chargé dans LM Studio.";
    }
  }
  return '';
}

function markPreset() {
  const url = $('baseUrl').value.trim().replace(/\/$/, '');
  document.querySelectorAll('.preset').forEach((b) => b.classList.toggle('active', b.dataset.url === url));
}

document.querySelectorAll('.preset').forEach((b) => {
  b.onclick = () => {
    $('baseUrl').value = b.dataset.url;
    save('baseUrl', b.dataset.url);
    savedModel = ''; // les identifiants de modèles diffèrent d'un serveur à l'autre
    save('model', '');
    markPreset();
    loadModels(false);
  };
});

$('serverAllow').onclick = async () => {
  // Firefox exige que permissions.request() parte immédiatement dans le clic, sans aucune attente avant.
  const info = MTL.serverInfo($('baseUrl').value);
  if (!info.ok) {
    setNote('⚠ ' + info.error);
    loadModels(false);
    return;
  }
  const reqP = chrome.permissions.request({ origins: [info.pattern] });
  setNote("Demande d'accès au serveur…");
  let granted = false, failure = '';
  try { granted = await reqP; } catch (e) { failure = e?.message || String(e); }
  if (!granted) {
    setNote(failure
      ? `⚠ La demande d'accès au serveur a échoué : ${failure}`
      : "⚠ Accès au serveur refusé : l'extension ne peut pas l'utiliser.");
    return;
  }
  if ($('baseUrl').value !== info.base) $('baseUrl').value = info.base;
  await save('baseUrl', info.base);
  markPreset();
  setNote('✔ Accès au serveur autorisé');
  hideServerBanner();
  loadModels(false);
};

// Autorisation retirée depuis les réglages du navigateur : on réaffiche la demande si le serveur en a besoin
chrome.permissions.onRemoved?.addListener(() => { loadModels(false); });

// ---------- Initialisation ----------
(async () => {
  const s = await chrome.storage.local.get(DEFAULTS);

  $('baseUrl').value = s.baseUrl;
  for (const f of ['glossary', 'fontScale', 'fontFamily']) {
    $(f).value = s[f];
    $(f).addEventListener('change', () => save(f, $(f).value.trim()));
    if ($(f).type === 'range') {
      $(f).addEventListener('input', () => { save(f, $(f).value); showScale(); }); // la taille du texte change en direct
    }
  }
  markPreset();
  showScale();
  $('uiLang').value = s.uiLang;
  $('uiLang').onchange = () => save('uiLang', $('uiLang').value);
  $('baseUrl').addEventListener('change', () => {
    const info = MTL.serverInfo($('baseUrl').value);
    if (info.ok) {
      if ($('baseUrl').value !== info.base) $('baseUrl').value = info.base;
      save('baseUrl', info.base);
    } else {
      setNote('⚠ ' + info.error);
    }
    markPreset();
    loadModels(false);
  }); // autre serveur : nouvelle liste (et demande d'accès s'il n'est pas sur localhost)

  initLanguage(s.targetLang);

  savedModel = s.model;
  $('model').onchange = () => {
    savedModel = $('model').value;
    save('model', savedModel);
    updateModelHint();
  };
  $('refresh').onclick = () => loadModels(true);
  ensureSavedOption();
  $('model').value = savedModel;
  updateModelHint();
  loadModels(false);
})();

// ---------- État de la page en cours ----------
// État du script de contenu de l'onglet actif, ou null s'il ne répond pas
async function pageStatus() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id == null) return null;
  try { return (await chrome.tabs.sendMessage(tab.id, { type: 'MTL_STATUS' })) || null; } catch { return null; }
}

let stateFlight = false; // un seul contrôle à la fois : la page peut être occupée et répondre lentement
let stateTimer = 0;
let stateDelay = 3000;

function scheduleStatePoll() {
  if (stateTimer) clearTimeout(stateTimer);
  stateTimer = 0;
  if (document.hidden) return;
  stateTimer = setTimeout(() => {
    stateTimer = 0;
    if (!document.hidden) refreshState().catch(() => {});
  }, stateDelay);
}

async function refreshState() {
  if (stateFlight) return;
  stateFlight = true;
  let st = null;
  try {
    st = await pageStatus();
    if (!st) {
      $('stateTxt').textContent = 'Inactif sur cette page';
      $('stateCount').textContent = '';
      $('stateBar').style.width = '0%';
      $('go').textContent = '▶ Démarrer';
      return;
    }
    const busy = st.inflight || st.queued;
    $('stateTxt').textContent = !st.running ? 'Arrêté'
      : st.paused ? 'En pause (LM Studio ne répond pas)'
      : busy ? 'Traduction en cours…' : 'À jour';
    $('stateCount').textContent = st.running && st.total
      ? `${st.done}/${st.total} pages${st.errors ? ` · ${st.errors} ignorée(s)` : ''}` : '';
    $('stateBar').style.width = st.total ? `${Math.round((st.done / st.total) * 100)}%` : '0%';
    $('go').textContent = st.running ? '⟳ Relancer' : '▶ Démarrer';
  } finally {
    stateDelay = st?.running ? 1000 : 3000; // rapide quand la page travaille, ralenti au repos
    stateFlight = false;
    scheduleStatePoll();
  }
}
refreshState().catch(() => {});

// ---------- Commandes ----------
// Vérifie qu'un script vivant répond dans l'onglet ; sinon l'injecte, puis attend qu'il réponde
async function ensureContent(tabId) {
  const ping = () => chrome.tabs.sendMessage(tabId, { type: 'MTL_STATUS' }).then((r) => !!r, () => false);
  if (await ping()) return;
  await chrome.scripting.executeScript({ target: { tabId }, files: ['src/shared/config.js', 'src/content/fonts.js', 'src/content/content.js'] });
  for (let i = 0; i < 6; i++) {
    if (await ping()) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  await chrome.scripting.executeScript({ target: { tabId }, files: ['src/shared/config.js', 'src/shared/i18n.js', 'src/content/fonts.js', 'src/content/content.js'] });
  throw new Error("le script de la page n'a pas démarré. Ouvre la console de la page (F12) : une erreur rouge indique pourquoi.");
}

async function inTab(msg) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  try {
    await ensureContent(tab.id);
    await chrome.tabs.sendMessage(tab.id, msg);
    setNote('');
    return true;
  } catch (e) {
    setNote('✖ ' + e.message);
    return false;
  }
}

$('go').onclick = async () => {
  if (modelReady === false) {
    setNote("⚠ Télécharge d'abord le modèle de détection (bouton ci-dessus).");
    return;
  }
  if (packsReady === false) {
    setNote(packNeeded.length
      ? "⚠ Télécharge d'abord les modèles du lecteur de texte (bouton ci-dessus)."
      : '⚠ Les modèles du lecteur de texte sont introuvables : lis le message ci-dessus.');
    return;
  }
  const server = MTL.serverInfo($('baseUrl').value);
  if (!server.ok) {
    setNote('⚠ ' + server.error);
    return;
  }
  // Firefox exige que permissions.request() soit appelé tout de suite dans le clic, sans aucune attente avant
  // (sinon la demande est rejetée). Tout le reste est préparé sans attendre.
  // L'accès aux sites couvre aussi le serveur ; on demande en plus explicitement son origine si elle n'est pas locale.
  const origins = ['<all_urls>'];
  if (server.needsPermission) origins.push(server.pattern);
  const hadP = chrome.permissions.contains({ origins: ['<all_urls>'] }).catch(() => false); // état avant la demande
  const hadServerP = server.needsPermission
    ? chrome.permissions.contains({ origins: [server.pattern] }).catch(() => false)
    : Promise.resolve(true);
  const reqP = chrome.permissions.request({ origins });
  const pendingP = chrome.tabs.query({ active: true, currentWindow: true })
    .then(([tab]) => chrome.storage.session.set({ pending: { kind: 'start', tabId: tab?.id, at: Date.now() } }))
    .catch(() => {});

  let granted = false, failure = '';
  try { granted = await reqP; } catch (e) { failure = e?.message || String(e); }
  const had = await hadP;
  const hadServer = await hadServerP;
  await pendingP;
  // Le serveur n'est joignable que si son origine est réellement accordée (accès aux sites ou autorisation à part)
  const serverOk = !granted || !server.needsPermission
    || await chrome.permissions.contains({ origins: [server.pattern] }).catch(() => false);

  let denied = '';
  if (had || !granted || !serverOk) { // rien à reprendre en arrière-plan
    await chrome.storage.session.remove('pending');
    if (!granted) {
      denied = failure
        ? "⚠ Le navigateur n'a pas pu afficher la demande d'accès aux sites. Clique à nouveau sur Démarrer."
        : hadServer
          ? '⚠ Accès aux sites refusé : seuls les lecteurs qui affichent leurs images localement fonctionneront.'
          : '⚠ Accès aux sites et au serveur refusé : la traduction ne peut pas démarrer.';
    } else if (!serverOk) {
      denied = '⚠ Accès au serveur refusé : autorise-le dans le popup, puis relance Démarrer.';
      setNote(denied);
      return;
    }
  } else {
    // Accordée à l'instant : l'arrière-plan démarre la traduction (le popup a pu se fermer).
    // Si son événement n'arrive pas, on démarre ici.
    for (let i = 0; i < 8; i++) {
      await new Promise((r) => setTimeout(r, 250));
      const { pending } = await chrome.storage.session.get('pending');
      if (!pending) {
        setTimeout(refreshState, 500);
        return;
      }
    }
    await chrome.storage.session.remove('pending');
  }
  const warn = preflight();
  await inTab({ type: 'MTL_START' });
  if (denied || warn) setNote(denied || warn); // affiché après l'envoi : la traduction démarre quand même
  refreshState();
};

$('stop').onclick = async () => { await inTab({ type: 'MTL_STOP' }); refreshState(); };
$('clear').onclick = async () => { await inTab({ type: 'MTL_CLEAR' }); refreshState(); };
$('peek').onclick = () => inTab({ type: 'MTL_TOGGLE' });

$('purge').onclick = () => {
  const req = indexedDB.deleteDatabase('mtl-cache');
  req.onsuccess = () => {
    chrome.runtime.sendMessage({ type: 'PURGE_CACHE' }).catch(() => {});
    setNote('✔ Cache vidé');
  };
  req.onerror = () => setNote('✖ Impossible de vider le cache');
  req.onblocked = () => setNote('… en attente de la fermeture du cache');
};

// ---------- Moteur (service worker / page d'arrière-plan) ----------
// Contrôle patient : au démarrage à froid, le réveil du moteur peut être lent (PC chargé en mémoire).
// 3 essais de 6 s ; si le moteur ne répond toujours pas, une tentative de redémarrage automatique
// (au plus une par 2 minutes, jamais pendant une traduction : un moteur occupé n'est pas en panne),
// puis le bandeau avec le bouton de redémarrage.
let enginePingMs = 6000, engineRetryMs = 1000;
async function pingEngine(ms) {
  try {
    const r = await Promise.race([
      chrome.runtime.sendMessage({ type: 'MTL_HEALTH' }),
      new Promise((res) => setTimeout(() => res(null), ms))
    ]);
    return !!r?.ok;
  } catch {
    return false;
  }
}

async function checkEngine() {
  setNote('Démarrage du moteur…');
  for (let i = 0; i < 3; i++) {
    if (await pingEngine(enginePingMs)) {
      $('engine').hidden = true;
      setNote('');
      return;
    }
    await new Promise((r) => setTimeout(r, engineRetryMs));
  }
  setNote('');
  $('engine').hidden = false;
  const translating = !!(await pageStatus())?.running;
  const { lastAutoReload = 0 } = await chrome.storage.local.get('lastAutoReload');
  if (!translating && Date.now() - lastAutoReload > 120000) {
    await chrome.storage.local.set({ lastAutoReload: Date.now() });
    chrome.runtime.reload(); // le popup se ferme : rouvre-le, puis actualise la page
  }
}
$('repair').onclick = () => chrome.runtime.reload();
$('repairLink').onclick = () => chrome.runtime.reload();
checkEngine();

$('openOptions').onclick = () => chrome.runtime.openOptionsPage();

// Envoie un message au moteur et vérifie qu'il l'a bien reçu ET traité (il répond { ok: true }).
// Un moteur qui ne connaît pas le message ne répond rien : on le dit au lieu de ne rien faire.
async function engineCall(msg) {
  try {
    const r = await chrome.runtime.sendMessage(msg);
    return r?.ok ? { ok: true } : { ok: false, reason: 'unknown' };
  } catch (e) {
    return { ok: false, reason: 'gone', message: e?.message || String(e) };
  }
}
const engineFailure = (r, type) => r.reason === 'gone'
  ? `⚠ Le moteur ne répond pas : ${r.message}`
  : `⚠ Le moteur ne connaît pas « ${type} » : ajoute les blocs correspondants à offscreen.js.`;

// ---------- Modèle de détection des bulles : état et téléchargement ----------
let modelReady = null; // null = pas encore connu
const modelSleep = (ms) => new Promise((r) => setTimeout(() => r(null), ms));
let modelEngineWait = 1500;  // attente de la réponse du moteur (il peut être occupé à lire une page)
let modelInfoWait = 10000;   // attente de la lecture directe du stockage
let modelLast = null;        // dernier état fiable du modèle
let modelNeg = 0;            // réponses « non installé » consécutives alors qu'il l'était
let modelFails = 0;          // lectures impossibles consécutives
let modelFlight = false;     // une seule vérification à la fois
let modelAgain = false;      // une demande est arrivée pendant le contrôle : on le refait juste après
let modelPollTimer = 0;

// 0,8 s seulement pendant un téléchargement, 3 s au repos ; en pause onglet caché.
function scheduleModelPoll() {
  if (modelPollTimer) clearTimeout(modelPollTimer);
  modelPollTimer = 0;
  if (document.hidden) return;
  const busy = modelLast && ['downloading', 'verifying'].includes(modelLast.state);
  modelPollTimer = setTimeout(() => {
    modelPollTimer = 0;
    if (!document.hidden) refreshModel().catch(() => {});
  }, busy ? 800 : 3000);
}

async function refreshModel() {
  if (modelFlight) { modelAgain = true; return; }
  modelFlight = true;
  try {
    let st = null;
    let fresh = true; // false quand on retombe sur le dernier état connu (la lecture a échoué)
    try {
      st = await Promise.race([chrome.runtime.sendMessage({ type: 'MODEL_STATUS' }), modelSleep(modelEngineWait)]);
    } catch {
      st = null;
    }
    if (!st) { // moteur occupé ou absent : on lit le stockage directement
      try {
        const info = await Promise.race([MTLMODEL.info(), modelSleep(modelInfoWait)]);
        if (!info) throw new Error('délai dépassé');
        st = { state: 'idle', received: 0, total: MTLMODEL.APPROX_SIZE, error: '', ...info };
      } catch (e) {
        modelFails++;
        console.warn('[MTL] état du modèle :', e);
        if (modelLast) { // dernier état connu
          st = { ...modelLast, state: ['downloading', 'verifying'].includes(modelLast.state) ? modelLast.state : 'idle' };
          fresh = false;
        } else if (modelFails < 3) return; // premiers échecs : on réessaie sans rien afficher
        else st = { state: 'idle', received: 0, total: 0, error: String(e?.message || e), installed: false, bundled: false, statusFailed: true };
      }
    }
    if (!st.statusFailed) {
      // Un « non installé » isolé alors que le modèle l'était est le plus souvent une lecture ratée : il en faut 3 d'affilée
      const had = modelLast && (modelLast.installed || modelLast.bundled);
      if (had && !(st.installed || st.bundled) && st.state === 'idle' && modelNeg < 2) {
        modelNeg++;
        st = modelLast;
      } else {
        modelNeg = 0;
        modelLast = st;
      }
      if (fresh) modelFails = 0;
    }

    const busy = st.state === 'downloading' || st.state === 'verifying';
    modelReady = st.statusFailed ? null : !!(st.installed || st.bundled);
    const show = st.statusFailed || !modelReady || busy || st.state === 'error';
    $('modelBanner').hidden = !show;
    if (!show) return;
    const pct = st.total ? Math.min(100, Math.round((st.received / st.total) * 100)) : 0;
    const mo = (n) => `${Math.round(n / 1048576)} Mo`;
    $('modelTitle').textContent = st.statusFailed ? 'Impossible de vérifier le modèle'
      : st.state === 'verifying' ? 'Vérification du modèle…'
      : st.state === 'downloading' ? `Téléchargement du modèle… ${pct} %`
      : st.state === 'error' ? 'Échec du téléchargement' : 'Modèle de détection requis';
    $('modelText').textContent = busy ? `${mo(st.received)} / ${mo(st.total)}`
      : st.statusFailed || st.state === 'error' ? st.error
      : "Téléchargement unique d'environ 168 Mo depuis Hugging Face (licence Apache-2.0), vérifié par empreinte SHA-256.";
    $('modelBar').style.width = busy ? `${pct}%` : '0%';
    $('modelGet').hidden = busy;
    $('modelCancel').hidden = !busy || st.state === 'verifying';
  } finally {
    modelFlight = false;
    if (modelAgain) {
      modelAgain = false;
      refreshModel().catch(() => {});
    } else {
      scheduleModelPoll();
    }
  }
}

$('modelGet').onclick = async () => {
  // La demande d'accès part immédiatement, avant toute attente : Firefox l'exige (le clic doit être « frais »)
  const hadP = chrome.permissions.contains({ origins: MTLMODEL.ORIGINS }).catch(() => false);
  const reqP = chrome.permissions.request({ origins: MTLMODEL.ORIGINS });
  const pendingP = chrome.storage.session.set({ pending: { kind: 'model', at: Date.now() } }).catch(() => {});
  setNote("Demande d'accès à Hugging Face…");
  console.log('[MTL] popup : clic sur « Télécharger » (modèle de détection)');

  let granted = false, failure = '';
  try { granted = await reqP; } catch (e) { failure = e?.message || String(e); }
  const had = await hadP;
  await pendingP;
  console.log('[MTL] popup : accès accordé =', granted, '| déjà accordé avant le clic =', had, failure ? '| erreur : ' + failure : '');

  if (!granted) {
    await chrome.storage.session.remove('pending').catch(() => {});
    setNote(failure ? `⚠ La demande d'accès a échoué : ${failure}` : '⚠ Accès à huggingface.co refusé : le modèle ne peut pas être téléchargé.');
    return;
  }
  if (!had) { // accordée à l'instant (le popup a pu se fermer) : l'arrière-plan reprend ; filet de sécurité si son événement n'arrive pas
    for (let i = 0; i < 8; i++) {
      await new Promise((r) => setTimeout(r, 250));
      const { pending } = await chrome.storage.session.get('pending');
      if (!pending) { setNote('Téléchargement lancé…'); setTimeout(refreshModel, 500); return; }
    }
  }
  await chrome.storage.session.remove('pending').catch(() => {});
  await chrome.runtime.sendMessage({ type: 'ENSURE_OFFSCREEN' }).catch(() => {});
  const r = await engineCall({ type: 'MODEL_DOWNLOAD' });
  if (!r.ok) { setNote(engineFailure(r, 'MODEL_DOWNLOAD')); return; }
  setNote('Téléchargement lancé…');
  refreshModel();
};

$('modelCancel').onclick = async () => {
  const r = await engineCall({ type: 'MODEL_CANCEL' });
  if (!r.ok) setNote(engineFailure(r, 'MODEL_CANCEL'));
  else setNote('Téléchargement annulé');
  setTimeout(refreshModel, 300);
};

refreshModel().catch(() => {});

// ---------- Modèles du lecteur de texte (téléchargement à la demande) ----------
let packsReady = true;     // false seulement si des modèles manquent À COUP SÛR (jamais sur un simple doute de lecture)
let packNeeded = [];       // lots à télécharger
let packInstalledIds = []; // lots installés pour ce lecteur (supprimables)
let packDeleteTimer = null;
let packCache = null;      // { key, at, ttl, missing, have } : dernier contrôle du stockage, réutilisé tant que rien n'a changé
let packDirty = true;      // à vrai : refaire le contrôle du stockage au prochain tour
let packWasBusy = false;
let packFlight = false;    // un seul contrôle à la fois
let packAgain = false;     // une demande est arrivée pendant un contrôle : on le refait juste après
let packRuns;              // nombre de téléchargements terminés connu du moteur
let packPollTimer = 0;
const packMo = (n) => `${Math.round(n / 1048576)} Mo`;
const packSleep = (ms) => new Promise((r) => setTimeout(() => r(null), ms));

function packHide() {
  packsReady = true;
  packNeeded = [];
  packInstalledIds = [];
  $('packBanner').hidden = true;
  $('packInstalled').hidden = true;
}

function packShowProblem(text, optional = false) { // modèles introuvables : on dit pourquoi, sans bouton de téléchargement
  packsReady = optional; // en Hybride, le modèle Vision peut lire les bulles sans les modèles locaux
  packNeeded = [];
  $('packBanner').hidden = false;
  $('packTitle').textContent = 'Modèles introuvables';
  $('packText').textContent = text;
  $('packBar').style.width = '0%';
  $('packGet').hidden = true;
  $('packCancel').hidden = true;
  $('packInstalled').hidden = true;
}

// 0,8 s seulement pendant un téléchargement, 3 s au repos ; en pause onglet caché.
function schedulePackPoll() {
  if (packPollTimer) clearTimeout(packPollTimer);
  packPollTimer = 0;
  if (document.hidden) return;
  packPollTimer = setTimeout(() => {
    packPollTimer = 0;
    if (!document.hidden) refreshPacks().catch(() => {});
  }, packWasBusy ? 800 : 3000);
}

async function refreshPacks() {
  if (packFlight) { packAgain = true; return; }
  packFlight = true;
  try { await refreshPacksNow(); } finally {
    packFlight = false;
    if (packAgain) {
      packAgain = false;
      refreshPacks().catch(() => {});
    } else {
      schedulePackPoll();
    }
  }
}

async function refreshPacksNow() {
  const adv = await readAdvanced();
  const reader = adv.reader in READER_HINTS ? adv.reader : 'vision';
  if (reader === 'vision') { packWasBusy = false; return packHide(); }
  const optional = reader === 'hybrid'; // les packs locaux restent optionnels : Vision relit les bulles si besoin
  const composite = reader === 'auto' || reader === 'hybrid';
  const lang = adv.ocrLang || 'eng';
  const dir = adv.ocrJpnDirection || 'auto';
  if (typeof MTLPACKS === 'undefined') {
    return packShowProblem("Le script ocr-models.js n'est pas chargé : ajoute <script src=\"../models/ocr-models.js\"></script> dans popup.html, avant popup.js.", optional);
  }

  // État du téléchargement : un simple message, peu coûteux (le moteur peut être occupé : on n'attend pas plus de 1,5 s)
  const st = (await Promise.race([chrome.runtime.sendMessage({ type: 'PACK_STATE' }).catch(() => null), packSleep(1500)]))
    ?? { state: 'idle', received: 0, total: 0, error: '' };
  const busy = st.state === 'downloading' || st.state === 'verifying';
  // Un téléchargement s'est terminé (même trop court pour être vu « en cours ») : on relit le stockage
  if ((packWasBusy && !busy) || (packRuns !== undefined && st.runs !== packRuns)) { packDirty = true; MTLPACKS.invalidate(); }
  packWasBusy = busy;
  packRuns = st.runs;

  // Contrôle du stockage : seulement à l'ouverture, au changement de lecteur ou de langue, après un téléchargement
  // ou une suppression, puis au plus toutes les 30 s. Un doute de lecture garde le dernier résultat fiable.
  const key = `${reader}|${adv.ocrLang}|${adv.ocrJpnDirection}`;
  if (packDirty || !packCache || packCache.key !== key || Date.now() - packCache.at > packCache.ttl) {
    try {
      // Auto / Hybride : premier lecteur de la chaîne dont les modèles sont disponibles. S'il n'y en a aucun,
      // on propose ceux du meilleur lecteur ; en Hybride, ces modèles restent facultatifs.
      const chain = composite ? MTL_LANGS.autoChain(lang) : [reader];
      let engine = chain[0];
      let needed = null;
      let anyUnsure = false;
      for (const m of chain) {
        const inf = await MTLPACKS.info(MTLPACKS.neededPacks(m, lang, dir));
        if (inf.some((i) => i.unsure)) anyUnsure = true;
        if (!needed) needed = inf; // aucun disponible : packs du meilleur lecteur, proposés au téléchargement
        if (inf.every((i) => i.installed || i.bundled)) { engine = m; needed = inf; break; }
      }
      const family = await MTLPACKS.info(MTLPACKS.family(engine));
      const unsure = anyUnsure || [...needed, ...family].some((i) => i.unsure);
      if (unsure) {
        if (packCache?.key === key) packCache.ttl = 0;             // on garde l'ancien résultat et on réessaie au prochain tour
        else packCache = { key, at: 0, ttl: 0, missing: [], have: [], engine }; // rien de fiable : on n'affirme rien
        packDirty = true;
      } else {
        packCache = { key, at: Date.now(), ttl: 30000, missing: needed.filter((i) => !i.installed && !i.bundled), have: family.filter((i) => i.installed), engine };
        packDirty = false;
      }
    } catch (e) {
      if (!packCache || packCache.key !== key) return packShowProblem(String(e?.message || e), optional); // manifeste illisible
      packCache.ttl = 0;
    }
  }
  const { missing, have, engine } = packCache;

  // Le moteur de Tesseract est du code : il doit être dans l'extension (seules ses données de langue se téléchargent)
  if (engine === 'ocr' || (engine === 'paddle' && MTL_LANGS.VIA_TESSERACT.includes(lang))) {
    const missingCode = await MTLPACKS.codeMissing();
    if (missingCode.length) {
      return packShowProblem(`Le moteur de Tesseract est incomplet : ${missingCode.join(', ')} manque. Ces fichiers sont du code et doivent rester dans lib/tesseract/ (seules les données de langue se téléchargent).`, optional);
    }
  }

  const unknown = missing.filter((i) => !i.known);
  if (unknown.length) {
    return packShowProblem(unknown.some((i) => i.absent)
      ? "Le fichier ocr-models.manifest.json est absent de l'extension : lance « node tools/make-manifest.mjs » à la racine, puis recharge l'extension."
      : `Le manifeste ne contient pas : ${[...new Set(unknown.flatMap((i) => i.unknownFiles))].join(', ')}. Régénère-le avec « node tools/make-manifest.mjs ».`, optional);
  }

  packNeeded = missing.map((i) => i.id);
  packsReady = optional || missing.length === 0; // en Hybride, des modèles locaux absents ne bloquent pas Démarrer
  packInstalledIds = have.map((i) => i.id);
  $('packInstalled').hidden = !have.length || busy; // jamais de suppression pendant un téléchargement
  $('packInstalledText').textContent = `Modèles installés : ${packMo(have.reduce((n, i) => n + i.size, 0))}`;

  const show = missing.length > 0 || busy;
  $('packBanner').hidden = !show;
  if (!show) return;

  const pct = st.total ? Math.min(100, Math.round((st.received / st.total) * 100)) : 0;
  const size = missing.reduce((n, i) => n + i.size, 0);
  $('packTitle').textContent = st.state === 'verifying' ? 'Vérification des modèles…'
    : st.state === 'downloading' ? `Téléchargement des modèles… ${pct} %`
    : st.state === 'error' ? 'Échec du téléchargement'
    : optional ? 'Modèles locaux optionnels' : 'Modèles du lecteur requis';
  $('packText').textContent = busy ? `${packMo(st.received)} / ${packMo(st.total)}`
    : st.state === 'error' ? st.error
    : `${missing.map((i) => i.label).join(', ')} : ${packMo(size)}. Téléchargement unique depuis Hugging Face et GitHub, vérifié par empreinte SHA-256.`;
  $('packBar').style.width = busy ? `${pct}%` : '0%';
  $('packGet').hidden = busy;
  $('packCancel').hidden = !busy || st.state === 'verifying';
}

$('packGet').onclick = async () => {
  // La demande d'accès part immédiatement, avant toute attente (Firefox l'exige)
  const hadP = chrome.permissions.contains({ origins: MTLPACKS.ORIGINS }).catch(() => false);
  const reqP = chrome.permissions.request({ origins: MTLPACKS.ORIGINS });
  const packs = [...packNeeded];
  const pendingP = chrome.storage.session.set({ pending: { kind: 'pack', packs, at: Date.now() } }).catch(() => {});
  setNote("Demande d'accès aux sites de téléchargement…");
  console.log('[MTL] popup : clic sur « Télécharger » (modèles du lecteur)', packs);

  let granted = false, failure = '';
  try { granted = await reqP; } catch (e) { failure = e?.message || String(e); }
  const had = await hadP;
  await pendingP;
  console.log('[MTL] popup : accès accordé =', granted, '| déjà accordé avant le clic =', had, failure ? '| erreur : ' + failure : '');

  if (!granted) {
    await chrome.storage.session.remove('pending').catch(() => {});
    setNote(failure ? `⚠ La demande d'accès a échoué : ${failure}` : '⚠ Accès à Hugging Face et GitHub refusé : les modèles ne peuvent pas être téléchargés.');
    return;
  }
  if (!had) { // accordée à l'instant : l'arrière-plan lance le téléchargement ; filet de sécurité si l'événement n'arrive pas
    for (let i = 0; i < 8; i++) {
      await new Promise((r) => setTimeout(r, 250));
      const { pending } = await chrome.storage.session.get('pending');
      if (!pending) {
        setNote('Téléchargement lancé…');
        setTimeout(() => { packDirty = true; refreshPacks(); }, 500);
        return;
      }
    }
  }
  await chrome.storage.session.remove('pending').catch(() => {});
  await chrome.runtime.sendMessage({ type: 'ENSURE_OFFSCREEN' }).catch(() => {});
  const r = await engineCall({ type: 'PACK_DOWNLOAD', packs });
  if (!r.ok) { setNote(engineFailure(r, 'PACK_DOWNLOAD')); return; }
  setNote('Téléchargement lancé…');
  packDirty = true;
  refreshPacks();
};

$('packCancel').onclick = async () => {
  const r = await engineCall({ type: 'PACK_CANCEL' });
  setNote(r.ok ? 'Téléchargement annulé' : engineFailure(r, 'PACK_CANCEL'));
  packDirty = true;
  refreshPacks();
};

// Supprimer : un premier clic demande confirmation (4 s pour confirmer), le second supprime
$('packDelete').onclick = async () => {
  if (!packDeleteTimer) {
    $('packDelete').textContent = 'Confirmer la suppression';
    packDeleteTimer = setTimeout(() => {
      packDeleteTimer = null;
      $('packDelete').textContent = 'Supprimer';
    }, 4000);
    return;
  }
  clearTimeout(packDeleteTimer);
  packDeleteTimer = null;
  $('packDelete').textContent = 'Supprimer';
  $('packDelete').disabled = true;
  try {
    await MTLPACKS.remove([...packInstalledIds]);
    chrome.runtime.sendMessage({ type: 'PACK_RESET' }).catch(() => {}); // le moteur oublie les modèles chargés en mémoire
    setNote('Modèles supprimés ✓');
  } catch (e) {
    setNote('⚠ Suppression impossible : ' + (e?.message || e));
  }
  $('packDelete').disabled = false;
  packDirty = true;
  refreshPacks();
};

refreshPacks().catch(() => {});

// ---------- Mises à jour de l'extension ----------
let updateShown = null; // { version, releaseUrl, assetUrl } affiché dans le bandeau
let updateBusy = false;
let updateQueued = false; // clic « Vérifier les mises à jour » arrivé pendant un contrôle automatique

$('verTxt').textContent = 'Version ' + chrome.runtime.getManifest().version;

function openGithub(url) {
  if (typeof url === 'string' && /^https:\/\/github\.com\//i.test(url)) {
    Promise.resolve(chrome.tabs.create({ url })).catch(() => {});
  }
}

function renderUpdate(r) {
  const banner = $('updateBanner');
  if (!r || r.status !== 'available') {
    banner.hidden = true;
    updateShown = null;
    return;
  }
  updateShown = { version: r.version, releaseUrl: r.releaseUrl, assetUrl: r.assetUrl };
  $('updateTitle').textContent = `Mise à jour disponible : v${r.version}`;
  $('updateText').textContent = `Version installée : ${r.current}. Installe la version ${r.version} pour être à jour.`;
  $('updateGet').textContent = r.assetUrl ? 'Télécharger la mise à jour' : 'Voir la version sur GitHub';
  $('updateNotes').hidden = !r.assetUrl || !r.releaseUrl; // sans archive directe, le bouton principal ouvre déjà la release
  banner.hidden = false;
}

async function refreshUpdate(manual = false) {
  const btn = $('checkUpdate');
  if (updateBusy) {
    if (manual && !updateQueued) { // le contrôle manuel part dès que le contrôle automatique en cours se termine
      updateQueued = true;
      btn.disabled = true;
      btn.textContent = 'Vérification…';
    }
    return;
  }
  updateBusy = true;
  if (manual) { btn.disabled = true; btn.textContent = 'Vérification…'; }
  try {
    if (typeof MTLUPDATE === 'undefined') {
      renderUpdate(null);
      if (manual) setNote('✖ Contrôle de version indisponible');
      return;
    }
    const r = await MTLUPDATE.check({ force: manual });
    // « Plus tard » masque le bandeau tant que la même version reste la dernière ; un contrôle manuel le réaffiche.
    const hidden = !manual && r.status === 'available' && (await MTLUPDATE.dismissed()) === r.version;
    renderUpdate(r.status === 'available' && !hidden ? r : null);
    if (manual) {
      setNote(
        r.status === 'available' ? `✔ Mise à jour disponible : v${r.version}`
        : r.status === 'current' ? `✔ Extension à jour (v${r.current})`
        : r.status === 'none' ? '✔ Aucune version publiée pour le moment.'
        : r.status === 'unconfigured' ? '⚠ Dépôt GitHub non configuré : contrôle automatique désactivé.'
        : `⚠ Vérification impossible : ${r.error || ''}`
      );
    }
  } catch (e) {
    renderUpdate(null);
    if (manual) setNote('✖ Vérification impossible : ' + (e?.message || e));
  } finally {
    updateBusy = false;
    if (manual) { btn.disabled = false; btn.textContent = 'Vérifier les mises à jour'; }
    if (updateQueued) {
      updateQueued = false;
      refreshUpdate(true).catch(() => {});
    }
  }
}

$('updateGet').onclick = () => openGithub(updateShown?.assetUrl || updateShown?.releaseUrl || '');
$('updateNotes').onclick = () => openGithub(updateShown?.releaseUrl || '');
$('updateLater').onclick = async () => {
  const version = updateShown?.version;
  renderUpdate(null);
  if (version && typeof MTLUPDATE !== 'undefined') await MTLUPDATE.dismiss(version);
};
$('checkUpdate').onclick = () => refreshUpdate(true);
refreshUpdate(false).catch(() => {});

// Onglet caché : on arrête les contrôles périodiques ; au retour, on relit tout de suite.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    clearTimeout(stateTimer); stateTimer = 0;
    clearTimeout(modelPollTimer); modelPollTimer = 0;
    clearTimeout(packPollTimer); packPollTimer = 0;
    return;
  }
  refreshState().catch(() => {});
  refreshModel().catch(() => {});
  refreshPacks().catch(() => {});
});
