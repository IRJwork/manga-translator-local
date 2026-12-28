MTLI.start();
const $ = (id) => document.getElementById(id);
const { SCHEMA, DEFAULTS, PRESETS, normalize, isFont } = MTL;
const EXPORT_KEYS = ['baseUrl', 'model', 'targetLang', 'glossary', 'fontScale', 'fontFamily'];

let values = { ...DEFAULTS };
let saveTimer;
const controls = new Map(); // clé -> { set(valeur), row }

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function flash(text = 'Enregistré ✓', error = false) {
  const s = $('saved');
  s.textContent = text;
  s.className = 'saved show' + (error ? ' err' : '');
  clearTimeout(flash.t);
  flash.t = setTimeout(() => (s.className = 'saved'), 1800);
}

function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    await chrome.storage.local.set({ advanced: normalize(values) });
    flash();
  }, 250);
}

// Profil actif : tous ses réglages correspondent aux valeurs courantes (« Équilibré » = valeurs par défaut)
function markPresets() {
  const cur = normalize(values);
  document.querySelectorAll('[data-preset]').forEach((b) => {
    const p = PRESETS[b.dataset.preset] || {};
    const target = normalize({ ...DEFAULTS, ...p });
    const keys = Object.keys(p).length ? Object.keys(p) : Object.keys(DEFAULTS);
    const active = keys.every((k) => target[k] === cur[k]);
    b.classList.toggle('active', active);
    b.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
}

// Applique une valeur (limites respectées), met à jour le contrôle, puis enregistre
function setValue(key, v, save = true) {
  const n = normalize({ ...values, [key]: v })[key];
  values[key] = n;
  const c = controls.get(key);
  c.set(n);
  c.row.classList.toggle('modified', n !== DEFAULTS[key]);
  markPresets();
  if (save) persist();
}

function buildRow(s) {
  const row = el('div', 'row');
  const label = el('div', 'label');
  const lang = MTLI.lang();
  label.append(el('b', '', MTL.text(s, 'label', lang)), el('span', 'hint', MTL.text(s, 'hint', lang)));
  const ctl = el('div', 'ctl');
  let set;

  if (s.type === 'bool') {
    const cb = Object.assign(document.createElement('input'), { type: 'checkbox' });
    cb.onchange = () => setValue(s.key, cb.checked);
    set = (v) => { cb.checked = v; };
    ctl.append(cb);
  } else if (s.type === 'select') {
    const sel = document.createElement('select');
    s.options.forEach((o) => sel.append(new Option(MTL.optionLabel(s, o, lang), o.value)));
    sel.onchange = () => setValue(s.key, sel.value);
    set = (v) => { sel.value = v; };
    ctl.append(sel);
  } else {
    const step = s.step ?? (s.type === 'int' ? 1 : 0.05);
    const range = Object.assign(document.createElement('input'), { type: 'range', min: s.min, max: s.max, step });
    const num = Object.assign(document.createElement('input'), { type: 'number', min: s.min, max: s.max, step });
    range.oninput = () => { num.value = range.value; setValue(s.key, Number(range.value)); };
    num.onchange = () => setValue(s.key, Number(num.value));
    set = (v) => {
      range.value = v; num.value = v;
      range.style.setProperty('--p', `${Math.min(100, Math.max(0, ((v - s.min) / (s.max - s.min)) * 100))}%`);
    };
    ctl.append(range, num);
    if (s.unit) ctl.append(el('span', 'hint', s.unit));
  }

  const reset = el('button', 'reset', '↺');
  reset.title = MTLI.tr(`Valeur par défaut : ${s.type === 'bool' ? (s.def ? 'oui' : 'non') : s.def}`);
  reset.onclick = () => setValue(s.key, s.def);
  ctl.append(reset);

  row.append(label, ctl);
  controls.set(s.key, { set, row });
  return row;
}

function build() {
  for (const group of [...new Set(SCHEMA.map((s) => s.group))]) {
    const sec = el('section', 'group');
    sec.append(el('h2', '', MTL.groupName(group, MTLI.lang())));
    SCHEMA.filter((s) => s.group === group).forEach((s) => sec.append(buildRow(s)));
    $('groups').append(sec);
  }
}

const refreshAll = () => SCHEMA.forEach((s) => setValue(s.key, values[s.key], false));

MTLI.onChange(() => {
  $('groups').replaceChildren();
  controls.clear();
  build();
  refreshAll();
});

// ---------- Profils ----------
document.querySelectorAll('[data-preset]').forEach((b) => {
  b.onclick = () => {
    values = normalize({ ...DEFAULTS, ...PRESETS[b.dataset.preset] });
    refreshAll();
    persist();
  };
});
$('resetAll').onclick = () => {
  values = { ...DEFAULTS };
  refreshAll();
  persist();
};

// ---------- Cache ----------
function openDb() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open('mtl-cache', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('pages');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function countPages() {
  const db = await openDb();
  const n = await new Promise((res) => {
    const rq = db.transaction('pages').objectStore('pages').count();
    rq.onsuccess = () => res(rq.result);
    rq.onerror = () => res(0);
  });
  db.close();
  return n;
}

async function refreshCache() {
  try {
    const n = await countPages();
    const est = await navigator.storage?.estimate?.();
    const mb = est?.usage ? ` · environ ${Math.round(est.usage / 1048576)} Mo utilisés par l'extension` : '';
    $('cacheInfo').textContent = `${n} page${n > 1 ? 's' : ''} en cache${mb}`;
  } catch {
    $('cacheInfo').textContent = 'Cache indisponible';
  }
}

$('purge').onclick = () => {
  const req = indexedDB.deleteDatabase('mtl-cache');
  req.onsuccess = () => {
    chrome.runtime.sendMessage({ type: 'PURGE_CACHE' }).catch(() => {});
    flash('Cache vidé ✓');
    refreshCache();
  };
  req.onerror = () => flash('✖ Impossible de vider le cache', true);
  req.onblocked = () => flash('… en attente de la fermeture du cache');
};

// ---------- Sauvegarde, import, diagnostic ----------
// Un fichier importé ne peut pas envoyer tes extraits de pages vers un serveur inconnu sans que tu le saches
function validImport(base) {
  const out = {};
  if (typeof base.baseUrl === 'string') {
    const info = MTL.serverInfo(base.baseUrl);
    if (!info.ok) throw new Error(info.error);
    if (!info.covered && !confirm(MTLI.tr(`Ce fichier envoie les extraits de pages vers ${info.origin}. Continuer ?`))) {
      throw new Error('import annulé');
    }
    out.baseUrl = info.base;
  }
  if (typeof base.model === 'string') out.model = base.model.slice(0, 200);
  if (typeof base.targetLang === 'string') out.targetLang = base.targetLang.slice(0, 60);
  if (typeof base.glossary === 'string') out.glossary = base.glossary.slice(0, 4000);
  if (isFont(base.fontFamily)) out.fontFamily = base.fontFamily;
  const fs = Number(base.fontScale);
  if (Number.isFinite(fs)) out.fontScale = String(Math.min(1.2, Math.max(0.6, fs)));
  return out;
}



$('export').onclick = async () => {
  const base = await chrome.storage.local.get(EXPORT_KEYS);
  const data = { app: 'manga-translator-local', version: 1, settings: base, advanced: normalize(values) };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = Object.assign(document.createElement('a'), {
    href: URL.createObjectURL(blob),
    download: 'manga-translator-reglages.json'
  });
  a.click();
  URL.revokeObjectURL(a.href);
};

$('import').onchange = async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (data.app !== 'manga-translator-local') throw new Error('fichier non reconnu');
    const base = validImport(Object.fromEntries(EXPORT_KEYS.filter((k) => k in (data.settings || {})).map((k) => [k, data.settings[k]])));
    values = normalize(data.advanced);
    await chrome.storage.local.set({ ...base, advanced: values });
    refreshAll();
    const info = MTL.serverInfo(base.baseUrl);
    const needsGrant = info.ok && info.needsPermission &&
      !(await chrome.permissions.contains({ origins: [info.pattern] }).catch(() => false));
    flash(needsGrant ? 'Réglages importés ✓ · autorise le serveur dans le popup' : 'Réglages importés ✓');
  } catch (err) {
    flash('✖ ' + err.message, true);
  }
  e.target.value = '';
};

$('diag').onclick = async () => {
  const m = chrome.runtime.getManifest();
  const s = await chrome.storage.local.get(['baseUrl', 'model', 'targetLang']);
  const n = await countPages().catch(() => '?');
  const text = [
    `Manga Translator ${m.version}`,
    navigator.userAgent,
    `Serveur : ${s.baseUrl} · modèle : ${s.model || '(automatique)'} · langue : ${s.targetLang}`,
    `Cache : ${n} page(s)`,
    `Réglages avancés : ${JSON.stringify(normalize(values))}`
  ].join('\n');
  try {
    await navigator.clipboard.writeText(text);
    flash('Diagnostic copié ✓');
  } catch {
    flash('✖ Copie impossible', true);
  }
};

$('reload').onclick = () => chrome.runtime.reload();

// ---------- Démarrage ----------
(async () => {
  build();
  const { advanced } = await chrome.storage.local.get({ advanced: {} });
  values = normalize(advanced);
  refreshAll();
  refreshCache();

  const { uiLang } = await chrome.storage.local.get({ uiLang: 'auto' });
  $('uiLang').value = uiLang;
  $('uiLang').onchange = () => chrome.storage.local.set({ uiLang: $('uiLang').value });
})();

// ---------- Modèle de détection ----------
$('mdlSha').textContent = MTLMODEL.SHA256;
let importing = false;
const mo = (n) => `${Math.round(n / 1048576)} Mo`;

async function modelStatus() {
  let st = null;
  try {
    st = await Promise.race([
      chrome.runtime.sendMessage({ type: 'MODEL_STATUS' }),
      new Promise((r) => setTimeout(() => r(null), 800))
    ]);
  } catch {
    st = null;
  }
  return st ?? { state: 'idle', received: 0, total: MTLMODEL.APPROX_SIZE, error: '', ...(await MTLMODEL.info()) };
}

let modelBusy = false;
let modelFlight = false;
let modelAgain = false;
let modelPollTimer = 0;

// Contrôle rapide pendant un téléchargement, lent au repos, complètement en pause quand l'onglet est caché.
function scheduleModelPoll() {
  if (modelPollTimer) clearTimeout(modelPollTimer);
  modelPollTimer = 0;
  if (document.hidden || importing) return;
  modelPollTimer = setTimeout(() => {
    modelPollTimer = 0;
    if (!document.hidden) refreshModel().catch(() => {});
  }, modelBusy ? 800 : 3000);
}

async function refreshModel() {
  if (importing) return;
  if (modelFlight) { modelAgain = true; return; }
  modelFlight = true;
  try {
    const st = await modelStatus();
    const busy = st.state === 'downloading' || st.state === 'verifying';
    modelBusy = busy;
    const pct = st.total ? Math.min(100, Math.round((st.received / st.total) * 100)) : 0;
    $('mdlStatus').textContent = st.state === 'downloading' ? `Téléchargement du modèle… ${pct} %`
      : st.state === 'verifying' ? 'Vérification du modèle…'
      : st.installed ? 'Modèle installé'
      : st.bundled ? "Modèle embarqué dans l'extension" : 'Modèle non installé';
    $('mdlDetail').textContent = busy ? `${mo(st.received)} / ${mo(st.total)}`
      : st.state === 'error' ? st.error
      : st.installed ? `Fichier vérifié (SHA-256) · ${mo(st.size)}` : '';
    $('mdlGet').textContent = st.installed ? 'Re-télécharger' : 'Télécharger';
    $('mdlGet').hidden = busy;
    $('mdlCancel').hidden = !busy || st.state === 'verifying';
    $('mdlDel').disabled = !st.installed || busy;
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

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (modelPollTimer) clearTimeout(modelPollTimer);
    modelPollTimer = 0;
  } else {
    refreshModel().catch(() => {});
  }
});

$('mdlGet').onclick = async () => {
  const ok = await chrome.permissions.request({ origins: MTLMODEL.ORIGINS }).catch(() => false);
  if (!ok) return flash("✖ Accès à huggingface.co refusé", true);
  await chrome.runtime.sendMessage({ type: 'ENSURE_OFFSCREEN' }).catch(() => {});
  await chrome.runtime.sendMessage({ type: 'MODEL_DOWNLOAD' }).catch(() => {});
  refreshModel();
};
$('mdlCancel').onclick = () => chrome.runtime.sendMessage({ type: 'MODEL_CANCEL' }).catch(() => {});

// Import d'un fichier local : écrit directement dans le stockage de l'extension, avec la même vérification
$('mdlFile').onchange = async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  importing = true;
  try {
    await MTLMODEL.importFile(file, ({ phase, received, total }) => {
      $('mdlStatus').textContent = phase === 'verify' ? 'Vérification du modèle…' : 'Import en cours…';
      $('mdlDetail').textContent = received != null ? `${mo(received)} / ${mo(total)}` : '';
    });
    await chrome.runtime.sendMessage({ type: 'MODEL_WARMUP' }).catch(() => {});
    flash('Modèle importé ✓');
  } catch (err) {
    flash('✖ ' + err.message, true);
  }
  importing = false;
  e.target.value = '';
  refreshModel();
};

$('mdlDel').onclick = async () => {
  const r = await chrome.runtime.sendMessage({ type: 'MODEL_DELETE' }).catch(() => null);
  if (!r?.ok) await MTLMODEL.remove(); // pas de document de traduction actif
  flash('Modèle supprimé ✓');
  refreshModel();
};

refreshModel().catch(() => {});

chrome.storage.onChanged.addListener((ch, area) => {
  if (area !== 'local' || !ch.advanced?.newValue) return;
  const incoming = normalize(ch.advanced.newValue);
  if (JSON.stringify(incoming) === JSON.stringify(normalize(values))) return; // c'est notre propre écriture
  values = incoming;
  refreshAll();
});

// ---------- Mises à jour de l'extension ----------
let updShown = null; // { version, releaseUrl, assetUrl } de la mise à jour proposée
let updBusy = false;
let updQueued = false; // clic « Vérifier les mises à jour » arrivé pendant le contrôle automatique

function openGithub(url) {
  if (typeof url === 'string' && /^https:\/\/github\.com\//i.test(url)) {
    Promise.resolve(chrome.tabs.create({ url })).catch(() => {});
  }
}

function showUpdate(r, manual = false) {
  const cur = chrome.runtime.getManifest().version;
  const status = $('updStatus'), detail = $('updDetail'), get = $('updGet'), notes = $('updNotes');
  updShown = null;
  get.hidden = true;
  notes.hidden = true;
  status.textContent = `Version ${cur}`;
  if (!r) return;
  if (r.status === 'available') {
    updShown = { version: r.version, releaseUrl: r.releaseUrl, assetUrl: r.assetUrl };
    status.textContent = `Mise à jour disponible : v${r.version}`;
    detail.textContent = `Version installée : ${cur}. Installe la version ${r.version} pour être à jour.`;
    get.hidden = false;
    get.textContent = r.assetUrl ? 'Télécharger la mise à jour' : 'Voir la version sur GitHub';
    notes.hidden = !(r.assetUrl && r.releaseUrl);
  } else if (r.status === 'current') {
    status.textContent = `Version ${cur} · à jour`;
    detail.textContent = 'Tu as la dernière version publiée sur GitHub Releases.';
  } else if (r.status === 'none') {
    detail.textContent = 'Aucune release publiée pour le moment.';
  } else if (r.status === 'unconfigured') {
    detail.textContent = 'Ce paquet ne connaît pas son dépôt GitHub : la vérification automatique est désactivée.';
  } else {
    detail.textContent = manual
      ? `⚠ Vérification impossible : ${r.error || ''}`
      : 'Vérification automatique impossible pour le moment (hors ligne ?).';
  }
}

async function refreshUpdate(manual = false) {
  const btn = $('updCheck');
  if (updBusy) {
    if (manual && !updQueued) { // le contrôle manuel part dès que le contrôle automatique en cours se termine
      updQueued = true;
      btn.disabled = true;
      btn.textContent = 'Vérification…';
    }
    return;
  }
  updBusy = true;
  if (manual) { btn.disabled = true; btn.textContent = 'Vérification…'; }
  try {
    const r = typeof MTLUPDATE === 'undefined'
      ? { ok: false, status: 'error', error: 'module de mise à jour absent', current: chrome.runtime.getManifest().version }
      : await MTLUPDATE.check({ force: manual });
    showUpdate(r, manual);
  } catch (e) {
    showUpdate({ status: 'error', error: e?.message || String(e) }, true);
  } finally {
    updBusy = false;
    if (manual) { btn.disabled = false; btn.textContent = 'Vérifier les mises à jour'; }
    if (updQueued) {
      updQueued = false;
      refreshUpdate(true).catch(() => {});
    }
  }
}

$('updGet').onclick = () => openGithub(updShown?.assetUrl || updShown?.releaseUrl || '');
$('updNotes').onclick = () => openGithub(updShown?.releaseUrl || '');
$('updCheck').onclick = () => refreshUpdate(true);
refreshUpdate(false).catch(() => {});