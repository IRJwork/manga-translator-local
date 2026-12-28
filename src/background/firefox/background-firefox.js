// Firefox : l'arrière-plan est une page d'événements (avec DOM). Le moteur de traduction (offscreen.js) y tourne
// directement : pas de document offscreen. Tous les écouteurs sont enregistrés tout de suite, de façon synchrone.

// Identifiant interne de l'extension dans les URL (un UUID dans Firefox, différent de l'identifiant du manifest)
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

// Garde la page d'arrière-plan éveillée pendant une traduction ou un téléchargement : une page d'événements
// est suspendue après un moment d'inactivité, et chaque appel d'API remet le compteur à zéro.
let keepCount = 0;
let keepTimer = 0;
globalThis.mtlKeepAlive = (on) => {
  keepCount = Math.max(0, keepCount + (on ? 1 : -1));
  if (keepCount && !keepTimer) {
    keepTimer = setInterval(() => chrome.runtime.getPlatformInfo().catch(() => {}), 20000);
  } else if (!keepCount && keepTimer) {
    clearInterval(keepTimer);
    keepTimer = 0;
  }
};

// Le moteur prévient ici quand le téléchargement du modèle se termine (badge de l'icône)
globalThis.mtlModelEvent = (state) => {
  if (state === 'done') {
    setGlobalBadge('✓', '#22c55e');
    setTimeout(() => setGlobalBadge('', ''), 6000);
  } else if (state === 'error') {
    setGlobalBadge('!', '#ef4444');
  } else {
    setGlobalBadge('', '');
  }
};

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return; // seuls les messages de cette extension sont traités

  if (msg.type === 'MTL_HEALTH') { // le popup vérifie que l'arrière-plan répond
    sendResponse({ ok: true });
    return;
  }
  if (msg.type === 'MTL_LOCAL_RULE') { // le popup l'installe avant de lister les modèles
    ensureLocalRule(msg.baseUrl)
      .then(() => sendResponse({ ok: true }))
      .catch((e) => sendResponse({ ok: false, error: e.message }));
    return true;
  }
  if (msg.type === 'MODEL_DOWNLOAD') { // simple observation : la réponse vient du moteur (même page)
    setGlobalBadge('↓', '#f59e0b');
    return;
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
    globalThis.engineWake?.(); // charge le détecteur (une page d'événements ne le garde pas en mémoire en permanence)
  })()
    .then(() => sendResponse({ ok: true }))
    .catch((e) => sendResponse({ ok: false, error: e.message }));
  return true;
});

// Raccourci clavier : afficher l'original / la traduction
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

// Retire l'en-tête Origin des requêtes que l'extension envoie elle-même vers le serveur (Ollama et d'autres le refusent sinon)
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
  if (!host || host.length > 253 || !/^[a-z0-9.-]+$/i.test(host)) return false;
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
// Le popup peut se fermer pendant la demande : c'est l'arrière-plan qui termine l'action mise en attente.
async function injectAndSend(tabId, msg) {
  const ping = () => chrome.tabs.sendMessage(tabId, { type: 'MTL_STATUS' }).then((r) => !!r, () => false);
  if (!(await ping())) {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['src/shared/config.js', 'src/shared/i18n.js', 'src/content/fonts.js', 'src/content/content.js'] });
    for (let i = 0; i < 8 && !(await ping()); i++) await new Promise((r) => setTimeout(r, 150));
  }
  await chrome.tabs.sendMessage(tabId, msg);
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
      globalThis.engineWake?.();
      startDownload(); // fonction de offscreen.js (même page) ; le résultat arrive par mtlModelEvent
    } else if (pending.kind === 'pack') {
      setGlobalBadge('\u2193', '#f59e0b');
      globalThis.engineWake?.();                    // Firefox ; sur Chrome, fais comme la branche 'model' : créer le document offscreen…
      MTLPACKS.start(pending.packs || []);          // Firefox : même page. Chrome : envoyer { type: 'PACK_DOWNLOAD', packs: pending.packs } au document offscreen
    }
  } catch (e) {
    console.warn('[MTL] reprise après permission :', e.message);
  }
});