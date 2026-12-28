// Chrome : l'arrière-plan est un service worker (sans DOM). Le moteur de traduction (offscreen.js) tourne
// dans un document offscreen, créé à la demande par ensureOffscreen(). Tous les écouteurs sont enregistrés
// tout de suite, de façon synchrone.

// Identifiant interne de l'extension dans les URL
const SELF = new URL(chrome.runtime.getURL('')).hostname;

// L'origine de la page est recalculée à partir de l'expéditeur du message, jamais lue dans le message
const pageOrigin = (sender) => {
  try {
    const u = new URL(sender.url || '');
    return /^https?:$/.test(u.protocol) ? u.origin : '';
  } catch {
    return '';
  }
};

// Les écouteurs d'événements sont enregistrés en premier, de façon synchrone.
let creating;

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return; // seuls les messages de cette extension sont traités

  if (msg.type === 'MODEL_DOWNLOAD') { // simple observation : la réponse vient du document offscreen
    setGlobalBadge('↓', '#f59e0b');
    return;
  }
  if (msg.type === 'MODEL_EVENT') { // envoyé par le document offscreen à la fin d'un téléchargement
    if (!sender.url?.startsWith(chrome.runtime.getURL('src/offscreen/offscreen.html'))) return;
    if (msg.state === 'done') {
      setGlobalBadge('✓', '#22c55e');
      setTimeout(() => setGlobalBadge('', ''), 6000);
    } else if (msg.state === 'error') {
      setGlobalBadge('!', '#ef4444');
    } else {
      setGlobalBadge('', '');
    }
    return;
  }

  if (msg.type === 'MTL_HEALTH') { // le popup vérifie que le service worker répond
    sendResponse({ ok: true });
    return;
  }
  if (msg.type === 'MTL_LOCAL_RULE') { // le popup l'installe avant de lister les modèles
    ensureLocalRule(msg.baseUrl)
      .then(() => sendResponse({ ok: true }))
      .catch((e) => sendResponse({ ok: false, error: e.message }));
    return true;
  }
  // Badge de l'icône, par onglet (ON / II / !)
  if (msg.type === 'MTL_BADGE') {
    const tabId = sender.tab?.id;
    if (tabId != null) {
      chrome.action.setBadgeText({ tabId, text: String(msg.text || '').slice(0, 4) }).catch(() => {});
      if (msg.color) chrome.action.setBadgeBackgroundColor({ tabId, color: msg.color }).catch(() => {});
    }
    return;
  }
  if (msg.type === 'ALLOW_CORS') {
    allowCors(sender, msg.host)
      .then(() => sendResponse({ ok: true }))
      .catch((e) => sendResponse({ ok: false, error: e.message }));
    return true;
  }
  if (msg.type !== 'ENSURE_OFFSCREEN') return; // nom conservé : la page de traduction envoie le même message partout
  (async () => {
    const origin = pageOrigin(sender);
    if (origin) await setReferer(origin + '/').catch((e) => console.warn('[MTL] Referer :', e.message));
    await ensureLocalRule().catch((e) => console.warn('[MTL] règle locale :', e.message));
    await ensureOffscreen();
  })()
    .then(() => sendResponse({ ok: true }))
    .catch((e) => sendResponse({ ok: false, error: e.message }));
  return true;
});

// Raccourci clavier : afficher l'original / la traduction (absent du manifest : on ignore sans planter)
chrome.commands?.onCommand?.addListener(async (command) => {
  if (command !== 'toggle-original') return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id) chrome.tabs.sendMessage(tab.id, { type: 'MTL_TOGGLE' }).catch(() => {});
});

// Les règles de lecture directe d'un onglet disparaissent quand il est fermé ou rechargé
async function purgeCorsRules(tabId) {
  const rules = await chrome.declarativeNetRequest.getSessionRules();
  const ids = rules.filter((r) => r.id >= 100 && r.condition.tabIds?.includes(tabId)).map((r) => r.id);
  if (ids.length) await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: ids });
}
chrome.tabs.onRemoved.addListener((tabId) => purgeCorsRules(tabId).catch(() => {}));
chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.status === 'loading') purgeCorsRules(tabId).catch(() => {});
});

// ---------- Document offscreen ----------
async function hasDoc() {
  const ctx = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
  return ctx.length > 0;
}

// Crée le document offscreen une seule fois, même si plusieurs demandes arrivent en même temps,
// et attend que son écouteur de messages soit prêt (scripts chargés) avant de rendre la main.
function ensureOffscreen() {
  creating ??= (async () => {
    if (!(await hasDoc())) {
      try {
        await chrome.offscreen.createDocument({
          url: 'src/offscreen/offscreen.html',
          reasons: ['WORKERS'],
          justification: 'Exécuter le moteur de traduction (ONNX Runtime Web et lecteurs OCR) hors écran'
        });
      } catch (e) {
        if (!/single offscreen/i.test(e?.message || String(e))) throw e; // déjà créé par un autre appel : tout va bien
      }
    }
    for (let i = 0; i < 50; i++) {
      const r = await chrome.runtime.sendMessage({ type: 'PACK_STATE' }).catch(() => null);
      if (r) return;
      await new Promise((res) => setTimeout(res, 100));
    }
    throw new Error('le document offscreen ne répond pas');
  })().finally(() => { creating = undefined; });
  return creating;
}

const REFERER_EXCLUDED = ['localhost', '127.0.0.1', 'huggingface.co', 'hf.co', 'raw.githubusercontent.com', 'github.com', 'api.github.com'];

// Serveur de modèle configuré : hôte et motif de permission (les motifs de permission ignorent le port)
function parseServer(raw) {
  try {
    const u = new URL(String(raw ?? ''));
    if (!/^https?:$/.test(u.protocol) || !u.hostname) return null;
    const hostname = u.hostname.toLowerCase();
    return { hostname, pattern: `${u.protocol}//${hostname}/*`, local: hostname === 'localhost' || hostname === '127.0.0.1' };
  } catch { return null; }
}
async function readServer(baseUrl) {
  let raw = baseUrl;
  if (raw == null) {
    try { ({ baseUrl: raw } = await chrome.storage.local.get({ baseUrl: 'http://localhost:1234' })); } catch { return null; }
  }
  return parseServer(raw);
}
const refererExcluded = (serverHost) => {
  const list = [...REFERER_EXCLUDED];
  if (serverHost && !list.includes(serverHost)) list.push(serverHost);
  return list;
};

// Les téléchargements d'images faits par l'extension partent avec le Referer du site lu,
// sauf vers les serveurs de modèles, le contrôle de version et le serveur de traduction (localhost, réseau local ou distant).
async function writeRefererRule(referer, excluded) {
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [1, 2],
    addRules: [{
      id: 1,
      priority: 1,
      action: { type: 'modifyHeaders', requestHeaders: [{ header: 'Referer', operation: 'set', value: referer }] },
      condition: { initiatorDomains: [SELF], excludedRequestDomains: excluded, resourceTypes: ['xmlhttprequest'] }
    }]
  });
}
async function setReferer(referer, baseUrl) {
  const server = await readServer(baseUrl);
  await writeRefererRule(referer, refererExcluded(server?.hostname || ''));
}

// Hôtes dont l'Origin est retiré : localhost/127.0.0.1 et le serveur configuré s'il est autorisé.
// Sans permission d'hôte pour ce serveur, la règle ne doit pas le viser (elle serait refusée par le navigateur).
async function localHosts(baseUrl) {
  const server = await readServer(baseUrl);
  const hosts = ['localhost', '127.0.0.1'];
  if (server && !server.local) {
    const allowed = await chrome.permissions.contains({ origins: [server.pattern] }).catch(() => false);
    if (allowed) hosts.push(server.hostname);
  }
  return { hosts, server };
}

// Ollama (et d'autres serveurs locaux) refusent les requêtes qui portent l'origine d'une extension (HTTP 403).
// On retire l'en-tête Origin des requêtes que l'extension envoie elle-même vers le serveur (localhost, réseau local ou distant autorisé).
async function ensureLocalRule(baseUrl) {
  const { hosts, server } = await localHosts(baseUrl);
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [3],
    addRules: [{
      id: 3,
      priority: 1,
      action: { type: 'modifyHeaders', requestHeaders: [{ header: 'Origin', operation: 'remove' }] },
      condition: {
        initiatorDomains: [SELF],
        requestDomains: hosts,
        resourceTypes: ['xmlhttprequest']
      }
    }]
  });
  // Une règle Referer déjà posée (traduction en cours) exclut aussi le serveur courant
  try {
    const rules = await chrome.declarativeNetRequest.getSessionRules();
    const rule = rules.find((r) => r.id === 1);
    const value = rule?.action?.requestHeaders?.find((h) => h.header?.toLowerCase() === 'referer' && h.operation === 'set')?.value;
    if (!value) return;
    const excluded = refererExcluded(server?.hostname || '');
    const cur = rule.condition?.excludedRequestDomains || [];
    if (cur.length !== excluded.length || excluded.some((h) => !cur.includes(h))) await writeRefererRule(value, excluded);
  } catch { /* règle Referer absente ou illisible : sans effet sur la règle locale */ }
}

// Hôte public uniquement (ni localhost, ni réseau privé), sauf autorisation explicite dans les options
function isPublicHost(host, allowLan) {
  if (!host || host.length > 253 || !/^[a-z0-9.-]+$/i.test(host)) return false; // pas d'IPv6 ni de caractères spéciaux
  if (allowLan) return true;
  const h = host.toLowerCase();
  if (h === 'localhost' || /\.(local|localhost|internal|lan|home|corp|intranet)$/.test(h)) return false;
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(h);
  if (m) {
    const a = +m[1], b = +m[2];
    if (a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) ||
        (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return false;
  }
  return true;
}

// Lecture directe des images d'un CDN qui refuse l'extension : l'image est rechargée depuis la page.
// Portée minimale : images seulement, sans cookies, cet onglet seulement, hôte public seulement.
async function allowCors(sender, imageHost) {
  const tabId = sender.tab?.id;
  const origin = pageOrigin(sender);
  if (tabId == null || !origin) throw new Error('onglet non éligible');
  const { advanced = {} } = await chrome.storage.local.get('advanced');
  if (advanced.corsFallback === false) throw new Error('lecture directe désactivée dans les options');
  const host = String(imageHost || '').toLowerCase();
  if (!isPublicHost(host, advanced.allowLan === true)) throw new Error('adresse non autorisée');

  const pageHost = new URL(origin).hostname;
  const rules = await chrome.declarativeNetRequest.getSessionRules();
  const mine = rules.filter((r) => r.id >= 100);
  if (mine.some((r) => r.condition.requestDomains?.[0] === host && r.condition.tabIds?.[0] === tabId &&
                       r.condition.initiatorDomains?.[0] === pageHost)) return;
  if (mine.length >= 60) throw new Error('trop de règles actives');

  const id = Math.max(99, ...rules.map((r) => r.id)) + 1;
  await chrome.declarativeNetRequest.updateSessionRules({
    addRules: [{
      id,
      priority: 1,
      action: {
        type: 'modifyHeaders',
        responseHeaders: [
          { header: 'Access-Control-Allow-Origin', operation: 'set', value: origin },
          { header: 'Cross-Origin-Resource-Policy', operation: 'set', value: 'cross-origin' }
        ]
      },
      condition: { requestDomains: [host], initiatorDomains: [pageHost], resourceTypes: ['image'], tabIds: [tabId] }
    }]
  });
}

function setGlobalBadge(text, color) {
  chrome.action.setBadgeText({ text }).catch(() => {});
  if (color) chrome.action.setBadgeBackgroundColor({ color }).catch(() => {});
}

// ---------- Reprise après une demande de permission ----------
// Le navigateur ferme le popup pendant la demande : c'est donc le service worker qui termine l'action
// mise en attente par le popup.
async function injectAndSend(tabId, msg) {
  const ping = () => chrome.tabs.sendMessage(tabId, { type: 'MTL_STATUS' }).then((r) => !!r, () => false);
  if (!(await ping())) {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['src/shared/config.js', 'src/shared/i18n.js', 'src/content/fonts.js', 'src/content/content.js'] });
    for (let i = 0; i < 8 && !(await ping()); i++) await new Promise((r) => setTimeout(r, 150));
  }
  await chrome.tabs.sendMessage(tabId, msg);
}

// Envoie un message au moteur (document offscreen) en réessayant le temps qu'il soit prêt
async function sendToEngine(msg) {
  let last;
  for (let i = 0; i < 10; i++) {
    try {
      const r = await chrome.runtime.sendMessage(msg);
      if (r?.ok) return r;
      last = r;
    } catch (e) {
      last = e;
    }
    await new Promise((res) => setTimeout(res, 250));
  }
  throw new Error('moteur injoignable' + (last?.message ? ` : ${last.message}` : ''));
}

chrome.permissions.onAdded.addListener(async () => {
  const { pending } = await chrome.storage.session.get('pending');
  if (!pending || Date.now() - pending.at > 120000) return;
  await chrome.storage.session.remove('pending');
  try {
    if (pending.kind === 'start') {
      if (!(await chrome.permissions.contains({ origins: ['<all_urls>'] }))) return;
      await chrome.tabs.get(pending.tabId); // l'onglet existe encore (sinon : erreur ignorée)
      await injectAndSend(pending.tabId, { type: 'MTL_START' });
    } else if (pending.kind === 'model') {
      setGlobalBadge('↓', '#f59e0b');
      await ensureOffscreen();
      await sendToEngine({ type: 'MODEL_DOWNLOAD' });
    } else if (pending.kind === 'pack') {
      setGlobalBadge('\u2193', '#f59e0b');
      await ensureOffscreen();
      await sendToEngine({ type: 'PACK_DOWNLOAD', packs: pending.packs || [] });
    }
  } catch (e) {
    console.warn('[MTL] reprise après permission :', e.message);
  }
});
