// Tests du serveur de traduction sur réseau local et de la compatibilité Firefox Android :
// helpers d'adresse/permission, manifestes, interface du popup, traductions et règles DNR des arrière-plans.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function loadConfig() {
  const ctx = { URL };
  vm.createContext(ctx);
  vm.runInContext(read('src/shared/config.js'), ctx, { filename: 'config.js' });
  return ctx.MTL;
}

function loadI18n() {
  const ctx = {
    chrome: { i18n: { getUILanguage: () => 'en-US' }, storage: { onChanged: { addListener() {} } } },
    localStorage: { getItem: () => null, setItem() {} },
    location: { protocol: 'chrome-extension:' },
    navigator: { language: 'en-US' }
  };
  vm.createContext(ctx);
  vm.runInContext(read('src/shared/i18n.js'), ctx, { filename: 'i18n.js' });
  return ctx.MTLI;
}

test('serveur : adresses locales, réseau local, motifs de permission et erreurs', () => {
  const { serverInfo } = loadConfig();

  const local = serverInfo('  http://localhost:1234/  ');
  assert.deepEqual(
    { ok: local.ok, base: local.base, origin: local.origin, hostname: local.hostname, pattern: local.pattern, covered: local.covered, needsPermission: local.needsPermission },
    { ok: true, base: 'http://localhost:1234', origin: 'http://localhost:1234', hostname: 'localhost', pattern: 'http://localhost/*', covered: true, needsPermission: false }
  );
  const loop = serverInfo('http://127.0.0.1:11434');
  assert.equal(loop.ok, true);
  assert.equal(loop.pattern, 'http://127.0.0.1/*');
  assert.equal(loop.covered, true);
  assert.equal(loop.needsPermission, false);

  // Réseau local : le port est retiré du motif (les motifs de permission couvrent tous les ports)
  const lan = serverInfo('http://192.168.1.50:1234/');
  assert.equal(lan.ok, true);
  assert.equal(lan.base, 'http://192.168.1.50:1234');
  assert.equal(lan.origin, 'http://192.168.1.50:1234');
  assert.equal(lan.hostname, '192.168.1.50');
  assert.equal(lan.pattern, 'http://192.168.1.50/*');
  assert.equal(lan.covered, false);
  assert.equal(lan.needsPermission, true);

  const named = serverInfo('https://Ollama.Local:11434');
  assert.equal(named.ok, true);
  assert.equal(named.hostname, 'ollama.local');
  assert.equal(named.origin, 'https://ollama.local:11434');
  assert.equal(named.pattern, 'https://ollama.local/*');
  assert.equal(named.needsPermission, true);

  const badMsg = 'Adresse de serveur invalide : utilise une adresse http:// ou https:// complète.';
  for (const bad of ['', '   ', 'localhost:1234', '192.168.1.50:1234', 'ftp://192.168.1.50', 'file:///tmp/x', 'javascript:alert(1)', 'http://']) {
    const r = serverInfo(bad);
    assert.equal(r.ok, false, 'refusé : ' + JSON.stringify(bad));
    assert.equal(r.error, badMsg);
  }
  const v6 = serverInfo('http://[::1]:11434');
  assert.equal(v6.ok, false);
  assert.equal(v6.error, "Adresse IPv6 non prise en charge : utilise l'adresse IPv4 ou le nom de machine du serveur.");
});

test('Android : manifeste Firefox (gecko_android 142, données déclarées) et permissions LAN', () => {
  const ff = JSON.parse(read('manifests/firefox.json'));
  const ch = JSON.parse(read('manifests/chrome.json'));
  const bss = ff.browser_specific_settings;
  assert.equal(bss.gecko.strict_min_version, '140.0');
  assert.deepEqual(bss.gecko.data_collection_permissions, { required: ['none'] });
  assert.equal(bss.gecko_android.strict_min_version, '142.0');
  assert.ok(bss.gecko_android.strict_min_version > bss.gecko.strict_min_version);
  assert.ok(ff.commands['toggle-original'], 'raccourci clavier conservé pour le bureau (ignoré sur Android)');
  assert.equal(ch.commands['toggle-original'].suggested_key.default, 'Alt+O');
  for (const [name, m] of [['firefox', ff], ['chrome', ch]]) {
    assert.deepEqual(m.host_permissions, ['http://localhost/*', 'http://127.0.0.1/*'], name + ' : serveur local déjà autorisé');
    assert.deepEqual(m.optional_host_permissions, ['<all_urls>'], name + ' : origine du serveur LAN demandée à l\'exécution');
    assert.ok(m.permissions.includes('declarativeNetRequest'), name + ' : règles DNR');
  }
  const scripts = ff.background.scripts;
  assert.ok(scripts.indexOf('src/shared/config.js') >= 0 && scripts.indexOf('src/shared/config.js') < scripts.indexOf('src/background/background.js'));
  assert.equal(ff.options_ui.page, 'src/options/options.html');
});

test('Android : popup responsive, config chargée, demande d\'accès au serveur synchrone dans le clic, Alt+O masqué', () => {
  const html = read('src/ui/popup/popup.html');
  const js = read('src/ui/popup/popup.js');
  const content = read('src/content/content.js');
  const opts = read('src/ui/options/options.js');

  assert.ok(html.includes('<meta name="viewport" content="width=device-width, initial-scale=1">'));
  // Bureau : largeur fixe 360 px, sans unité vw/vh (100vw rétrécit un popup auto-dimensionné) ni media query tactile globale
  const baseBody = html.slice(html.indexOf('body{\n    margin:0;'), html.indexOf('}', html.indexOf('body{\n    margin:0;')) + 1);
  assert.match(baseBody, /width:360px/);
  assert.ok(!/\d(vw|vh)/.test(baseBody), 'pas de vw/vh dans la règle body de bureau : ' + baseBody);
  assert.ok(!html.includes('@media (pointer:coarse)'), 'la mise en page mobile ne doit pas dépendre de la media query tactile');
  assert.ok(/html\.android body\{width:100%;max-width:520px;margin:0 auto\}/.test(html), 'largeur mobile limitée à la classe .android');
  assert.ok(html.includes('.android .kbd-hint{display:none!important}'));
  assert.ok(html.includes('<span class="kbd-hint">Alt+O : original / traduction</span>'));

  const order = ['../shared/config.js', '../shared/i18n.js', '../shared/update.js', '../models/ocr-models.js', '"popup.js"']
    .map((s) => html.indexOf(s));
  assert.ok(order.every((i) => i >= 0) && order.every((i, k) => k === 0 || i > order[k - 1]), 'ordre des scripts du popup : ' + order.join(', '));
  for (const id of ['serverBanner', 'serverTitle', 'serverText', 'serverAllow']) assert.ok(html.includes('id="' + id + '"'), 'popup : #' + id);

  // Le clic « Autoriser ce serveur » appelle permissions.request() immédiatement (exigence Firefox), sans await avant
  const allow = js.slice(js.indexOf("$('serverAllow').onclick"), js.indexOf("chrome.permissions.onRemoved"));
  assert.ok(allow.includes('chrome.permissions.request({ origins: [info.pattern] })'), 'demande pour le motif du serveur');
  assert.ok(allow.indexOf('chrome.permissions.request') < allow.indexOf('await'), 'request synchrone dans le gestionnaire de clic');
  assert.ok(js.includes('chrome.permissions.contains({ origins: [info.pattern] })'), 'vérifie la permission avant de lister les modèles');
  assert.ok(js.includes("await chrome.runtime.sendMessage({ type: 'MTL_LOCAL_RULE', baseUrl: info.base })"));
  assert.ok(js.includes("if (server.needsPermission) origins.push(server.pattern);"), 'Démarrer demande aussi l\'origine du serveur');
  assert.ok(js.includes("chrome.permissions.contains({ origins: [server.pattern] })"), 'vérifie l\'accès au serveur après la demande');
  assert.ok(js.includes('/Android/i.test(navigator.userAgent)') && js.includes("getPlatformInfo?.()"));
  assert.ok(js.includes('markAndroid') && js.includes('classList.add(\'android\')'));
  assert.ok(content.includes('/Android/i.test(navigator.userAgent) ? "Maintenir : voir l\'original"'));
  assert.ok(opts.includes("autorise le serveur dans le popup"));
  assert.ok(opts.includes('MTL.serverInfo(base.baseUrl)'), "options : même validation d'adresse que le popup");
  assert.ok(opts.includes('!info.covered &&'), 'options : demande de confirmation pour un serveur hors localhost');
});

test('serveur LAN et Android : traductions français -> anglais', () => {
  const tr = loadI18n().tr;
  assert.equal(tr('Accès au serveur requis'), 'Server access required');
  assert.equal(tr('Autoriser ce serveur'), 'Allow this server');
  assert.equal(tr("Afficher l'original ou la traduction"), 'Show the original or the translation');
  assert.equal(tr("Le serveur http://192.168.1.50:1234 n'est pas sur cet ordinateur : autorise l'extension à lui parler pour lister les modèles et traduire."),
    'The server http://192.168.1.50:1234 is not on this computer: allow the extension to talk to it to list models and translate.');
  assert.equal(tr("Demande d'accès au serveur…"), 'Requesting server access…');
  assert.equal(tr('✔ Accès au serveur autorisé'), '✔ Server access granted');
  assert.equal(tr("⚠ Accès au serveur refusé : l'extension ne peut pas l'utiliser."), '⚠ Server access denied: the extension cannot use it.');
  assert.equal(tr('⚠ La demande d\'accès au serveur a échoué : permission denied'), '⚠ The server access request failed: permission denied');
  assert.equal(tr('⚠ Accès aux sites et au serveur refusé : la traduction ne peut pas démarrer.'), '⚠ Site and server access denied: translation cannot start.');
  assert.equal(tr("⚠ Adresse IPv6 non prise en charge : utilise l'adresse IPv4 ou le nom de machine du serveur."),
    '⚠ IPv6 address not supported: use the server\'s IPv4 address or machine name.');
  assert.equal(tr('Adresse de serveur invalide : utilise une adresse http:// ou https:// complète.'), 'Invalid server address: use a full http:// or https:// address.');
  assert.equal(tr('✔ Réglages importés ✓ · autorise le serveur dans le popup'), '✔ Settings imported ✓ · allow the server in the popup');
  assert.equal(tr("Maintenir : voir l'original"), 'Hold: show the original');
  assert.equal(tr('Serveur compatible OpenAI'), 'OpenAI-compatible server');
  assert.equal(tr('Traduction locale · Serveur compatible OpenAI'), 'Local translation · OpenAI-compatible server');
  assert.equal(tr('Serveur compatible OpenAI · 2 modèles'), 'OpenAI-compatible server · 2 models');
  assert.equal(tr('LM Studio, Ollama ou tout serveur compatible OpenAI, sur cet ordinateur ou sur ton réseau local.'),
    'LM Studio, Ollama or any OpenAI-compatible server, on this computer or on your local network.');
});

// ---------- Arrière-plans : règles DNR pour le serveur local et le serveur LAN autorisé ----------
function makeDnr() {
  const rules = new Map();
  return {
    rules,
    api: {
      updateSessionRules: async ({ removeRuleIds = [], addRules = [] }) => {
        for (const id of removeRuleIds) rules.delete(id);
        for (const r of addRules) rules.set(r.id, JSON.parse(JSON.stringify(r)));
      },
      getSessionRules: async () => [...rules.values()].map((r) => JSON.parse(JSON.stringify(r)))
    }
  };
}

function loadBackground(rel, { storage = {}, granted = new Set() } = {}) {
  const dnr = makeDnr();
  const listeners = {};
  const noop = () => {};
  const state = { storage: { ...storage }, granted: new Set(granted) };
  const chrome = {
    runtime: {
      id: 'ext-id',
      getURL: (p) => 'chrome-extension://abcdefghijklmnop/' + (p || ''),
      onMessage: { addListener: (fn) => { listeners.message = fn; } },
      getPlatformInfo: async () => ({ os: 'linux' }),
      getContexts: async () => [{}],
      sendMessage: async () => ({ state: 'idle' })
    },
    action: { setBadgeText: async () => {}, setBadgeBackgroundColor: async () => {} },
    tabs: {
      onRemoved: { addListener: noop }, onUpdated: { addListener: noop },
      query: async () => [], get: async () => ({}), sendMessage: async () => {}
    },
    commands: { onCommand: { addListener: noop } },
    permissions: {
      contains: async ({ origins }) => origins.every((o) => state.granted.has(o) || state.granted.has('<all_urls>')),
      onAdded: { addListener: noop }
    },
    storage: {
      local: { get: async (d = {}) => ({ ...d, ...state.storage }) },
      session: { get: async () => ({}), set: async () => {}, remove: async () => {} }
    },
    declarativeNetRequest: dnr.api,
    scripting: { executeScript: async () => {} }
  };
  const ctx = { chrome, console, URL, setTimeout, clearTimeout, Promise, Date };
  vm.createContext(ctx);
  vm.runInContext(read(rel), ctx, { filename: rel });
  return { ctx, dnr, state, listeners, call: (code) => vm.runInContext(code, ctx) };
}

for (const rel of ['src/background/chrome/background.js', 'src/background/firefox/background-firefox.js']) {
  test('règles DNR (' + rel + ') : serveur local, serveur LAN autorisé, refusé puis changement de serveur', async () => {
    const b = loadBackground(rel, { storage: { baseUrl: 'http://localhost:1234' } });

    // Serveur par défaut : localhost et 127.0.0.1
    await b.call("setReferer('https://lecteur.example/')");
    await b.call('ensureLocalRule()');
    let r1 = b.dnr.rules.get(1), r3 = b.dnr.rules.get(3);
    assert.ok(r1 && r3, 'règles 1 et 3 posées');
    assert.equal(r1.action.requestHeaders[0].value, 'https://lecteur.example/');
    assert.ok(r1.condition.excludedRequestDomains.includes('localhost') && r1.condition.excludedRequestDomains.includes('127.0.0.1'));
    assert.ok(r1.condition.excludedRequestDomains.includes('huggingface.co') && r1.condition.excludedRequestDomains.includes('api.github.com'));
    assert.deepEqual(r3.condition.requestDomains, ['localhost', '127.0.0.1']);
    assert.equal(r3.condition.initiatorDomains.length, 1);
    assert.equal(r3.action.requestHeaders[0].header, 'Origin');
    assert.equal(r3.action.requestHeaders[0].operation, 'remove');

    // Serveur LAN configuré mais permission pas encore accordée : l'Origin n'est retiré que pour le local
    b.state.storage.baseUrl = 'http://192.168.1.50:1234';
    await b.call('ensureLocalRule()');
    r3 = b.dnr.rules.get(3);
    assert.deepEqual(r3.condition.requestDomains, ['localhost', '127.0.0.1'], 'serveur non autorisé : pas visé par la règle');
    r1 = b.dnr.rules.get(1);
    assert.ok(r1.condition.excludedRequestDomains.includes('192.168.1.50'), 'le Referer de la page n\'est jamais envoyé au serveur LAN');

    // Permission accordée pour le serveur LAN : Origin retiré et règle Referer mise à jour
    b.state.granted.add('http://192.168.1.50/*');
    await b.call('ensureLocalRule()');
    r3 = b.dnr.rules.get(3);
    assert.deepEqual(r3.condition.requestDomains, ['localhost', '127.0.0.1', '192.168.1.50']);
    r1 = b.dnr.rules.get(1);
    assert.ok(r1.condition.excludedRequestDomains.includes('192.168.1.50'));

    // Changement de serveur (passé en paramètre du message popup) : ancien hôte retiré, nouveau ajouté
    b.state.granted.add('http://10.0.0.9/*');
    const resp = await new Promise((resolve) => {
      const keep = b.listeners.message({ type: 'MTL_LOCAL_RULE', baseUrl: 'http://10.0.0.9:11434' }, { id: 'ext-id' }, resolve);
      assert.equal(keep, true);
    });
    assert.equal(resp.ok, true);
    r3 = b.dnr.rules.get(3);
    assert.deepEqual(r3.condition.requestDomains, ['localhost', '127.0.0.1', '10.0.0.9']);
    r1 = b.dnr.rules.get(1);
    assert.ok(r1.condition.excludedRequestDomains.includes('10.0.0.9'));
    assert.ok(!r1.condition.excludedRequestDomains.includes('192.168.1.50'));
    assert.equal(r1.action.requestHeaders[0].value, 'https://lecteur.example/');

    // ENSURE_OFFSCREEN : Referer de la page lue + règles à jour depuis le stockage
    b.state.storage.baseUrl = 'http://10.0.0.9:11434';
    const ensured = await new Promise((resolve) => {
      b.listeners.message({ type: 'ENSURE_OFFSCREEN' }, { id: 'ext-id', url: 'https://manga.example/chapitre/1' }, resolve);
    });
    assert.equal(ensured.ok, true);
    r1 = b.dnr.rules.get(1);
    assert.equal(r1.action.requestHeaders[0].value, 'https://manga.example/');
    assert.ok(r1.condition.excludedRequestDomains.includes('10.0.0.9'));
    r3 = b.dnr.rules.get(3);
    assert.deepEqual(r3.condition.requestDomains, ['localhost', '127.0.0.1', '10.0.0.9']);

    // Origine des messages : jamais lue dans le message (adresse https conservée), et serveur distant aussi couvert
    assert.ok(r3.condition.requestDomains.every((h) => /^[a-z0-9.\[\]:-]+$/i.test(h)));
  });
}
