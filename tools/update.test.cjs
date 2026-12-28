// Tests du contrôle de version (src/shared/update.js) : versions SemVer, lecture des releases GitHub,
// cache local, erreurs réseau, « Plus tard » et traductions FR / EN.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const UPDATE_SRC = fs.readFileSync(path.join(ROOT, 'src/shared/update.js'), 'utf8');
const I18N_SRC = fs.readFileSync(path.join(ROOT, 'src/shared/i18n.js'), 'utf8');
const PLACEHOLDER_LINE = "const REPO = 'OWNER/REPO';";
const REPO = 'demo-owner/manga-translator-local';
const CONFIGURED_SRC = UPDATE_SRC.replace(PLACEHOLDER_LINE, `const REPO = '${REPO}';`);
assert.notEqual(CONFIGURED_SRC, UPDATE_SRC, 'le placeholder OWNER/REPO est présent dans update.js');

const UA_CHROME = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const UA_FIREFOX = 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0';

// Charge update.js dans un contexte isolé avec un stockage local et un fetch simulés
function setup({ src = CONFIGURED_SRC, current = '1.0.0', fetch, store = {}, ua = UA_CHROME } = {}) {
  const storage = { ...store };
  const calls = { fetch: [] };
  const chrome = {
    runtime: { getManifest: () => ({ version: current }) },
    storage: {
      local: {
        get: async (keys) => {
          if (typeof keys === 'string') return { [keys]: storage[keys] };
          const out = {};
          for (const [k, d] of Object.entries(keys || {})) out[k] = k in storage ? storage[k] : d;
          return out;
        },
        set: async (obj) => { Object.assign(storage, obj); }
      }
    }
  };
  const ctx = {
    chrome, console, AbortController, setTimeout, clearTimeout, navigator: { userAgent: ua }
  };
  if (fetch) {
    ctx.fetch = (...args) => { calls.fetch.push(args); return fetch(...args); };
  }
  vm.createContext(ctx);
  vm.runInContext(src, ctx, { filename: 'update.js' });
  return { U: ctx.MTLUPDATE, storage, calls };
}

const headers = (h = {}) => ({ get: (k) => h[k.toLowerCase()] ?? null });
const res = (status, body, h = {}) => ({ ok: status >= 200 && status < 300, status, headers: headers(h), json: async () => body });

function release(tag = 'v1.1.0', extra = {}) {
  const base = `https://github.com/${REPO}/releases/download/${tag}`;
  return {
    tag_name: tag, draft: false, prerelease: false, published_at: '2026-12-20T10:00:00Z',
    html_url: `https://github.com/${REPO}/releases/tag/${tag}`,
    assets: [
      { name: `manga-translator-local-chrome-${tag}.zip`, browser_download_url: `${base}/manga-translator-local-chrome-${tag}.zip` },
      { name: `manga-translator-local-firefox-${tag}.zip`, browser_download_url: `${base}/manga-translator-local-firefox-${tag}.zip` },
      { name: 'notes.txt', browser_download_url: 'https://example.com/notes.zip' }
    ],
    ...extra
  };
}

test('update : comparaison des versions (SemVer, préfixe v, pré-versions, métadonnées)', () => {
  const { U } = setup({ fetch: async () => res(500, {}) });
  assert.equal(U.isNewer('1.0.1', '1.0.0'), true);
  assert.equal(U.isNewer('1.10.0', '1.9.9'), true);
  assert.equal(U.isNewer('v2.0.0', '1.99.99'), true);
  assert.equal(U.isNewer('1.0.0', '1.0.0'), false);
  assert.equal(U.isNewer('0.9.9', '1.0.0'), false);
  assert.equal(U.isNewer('1.0.0', '1.0.0-beta.1'), true);
  assert.equal(U.isNewer('1.0.0-beta.1', '1.0.0'), false);
  assert.equal(U.isNewer('1.0.0-beta.10', '1.0.0-beta.2'), true);
  assert.equal(U.isNewer('1.0.0-alpha.beta', '1.0.0-alpha.1'), true);
  assert.equal(U.isNewer('1.0.0-alpha.1', '1.0.0-alpha.beta'), false);
  assert.equal(U.isNewer('1.0.0+build.5', '1.0.0'), false);
  assert.equal(U.isNewer('pas une version', '1.0.0'), false);
  assert.equal(U.isNewer('1.0.0', 'n’importe quoi'), false);
  assert.equal(U.compareVersions('1.0.0', '1.0.0+build'), 0);
  assert.equal(U.compareVersions('1.0.0-rc.1', '1.0.0'), -1);
  assert.equal(U.compareVersions('1.0.0', '1.0.0-rc.1'), 1);
  assert.equal(U.parseVersion('v2.3.4-beta.1+abc').pre, 'beta.1');
  assert.deepEqual([...U.parseVersion('v2.3.4-beta.1+abc').nums], [2, 3, 4]);
  assert.equal(U.parseVersion(''), null);
  assert.throws(() => U.compareVersions('1.x', '1.0.0'), /version illisible/);
});

test('update : lecture d’une release GitHub et choix de l’archive du navigateur', () => {
  const { U } = setup({ fetch: async () => res(500, {}) });
  const r = U.parseRelease(release('v1.2.0'));
  assert.equal(r.version, '1.2.0');
  assert.equal(r.tag, 'v1.2.0');
  assert.equal(r.releaseUrl, `https://github.com/${REPO}/releases/tag/v1.2.0`);
  assert.equal(r.publishedAt, '2026-12-20T10:00:00Z');
  assert.match(r.assets.chrome, /chrome-v1\.2\.0\.zip$/);
  assert.match(r.assets.firefox, /firefox-v1\.2\.0\.zip$/);
  assert.equal(U.assetFor(r, UA_FIREFOX), r.assets.firefox);
  assert.equal(U.assetFor(r, UA_CHROME), r.assets.chrome);
  assert.equal(U.assetFor(r, ''), r.assets.chrome);

  // Seules les URL github.com sont reprises ; une release sans archive laisse l’URL vide
  const bad = U.parseRelease(release('v1.2.0', {
    html_url: 'https://evil.example/release',
    assets: [
      { name: 'x-chrome.zip', browser_download_url: 'https://evil.example/chrome.zip' },
      { name: 'x-firefox.zip', browser_download_url: 'https://raw.githubusercontent.com/x/y/firefox.zip' },
      { name: 'lien.html', browser_download_url: `https://github.com/${REPO}/releases/download/v1.2.0/page.html` }
    ]
  }));
  assert.equal(bad.releaseUrl, `https://github.com/${REPO}/releases/tag/v1.2.0`);
  assert.equal(bad.assets.chrome, '');
  assert.equal(bad.assets.firefox, '');

  assert.throws(() => U.parseRelease(release('nightly')), /réponse de GitHub illisible/);
  assert.throws(() => U.parseRelease(release('v1.2.0', { prerelease: true })), (e) => e.code === 'none');
  assert.throws(() => U.parseRelease(null), /réponse de GitHub illisible/);
  assert.throws(() => U.parseRelease({ tag_name: '' }), /réponse de GitHub illisible/);
});

test('update : paquet sans dépôt GitHub configuré (placeholder OWNER/REPO)', async () => {
  let called = 0;
  const { U, storage } = setup({ src: UPDATE_SRC, fetch: async () => { called++; return res(200, release()); } });
  assert.equal(U.configured(), false);
  const r = await U.check();
  assert.equal(r.ok, false);
  assert.equal(r.status, 'unconfigured');
  assert.equal(r.current, '1.0.0');
  assert.equal(called, 0, 'aucune requête réseau');
  assert.deepEqual(Object.keys(storage), []);
  assert.equal(U.parseRelease(release('v1.1.0', { html_url: 'https://evil.example/release' })).releaseUrl, '', 'sans dépôt, pas d’URL de repli');
});

test('update : nouvelle version détectée, cache 24 h, contrôle forcé et cache expiré', async () => {
  const { U, storage, calls } = setup({ fetch: async () => res(200, release('v1.1.0')) });
  const r1 = await U.check();
  assert.equal(r1.ok, true);
  assert.equal(r1.status, 'available');
  assert.equal(r1.current, '1.0.0');
  assert.equal(r1.version, '1.1.0');
  assert.equal(r1.cached, false);
  assert.match(r1.assetUrl, /chrome-v1\.1\.0\.zip$/);
  assert.equal(calls.fetch.length, 1);
  assert.equal(calls.fetch[0][0], `https://api.github.com/repos/${REPO}/releases/latest`);
  assert.equal(calls.fetch[0][1].credentials, 'omit');
  assert.equal(calls.fetch[0][1].cache, 'no-store');
  assert.equal(storage.updateCheck.version, '1.1.0');
  assert.equal(typeof storage.updateCheck.checkedAt, 'number');

  const r2 = await U.check();
  assert.equal(r2.status, 'available');
  assert.equal(r2.cached, true);
  assert.equal(calls.fetch.length, 1, 'le cache frais évite une nouvelle requête');

  const r3 = await U.check({ force: true });
  assert.equal(r3.cached, false);
  assert.equal(calls.fetch.length, 2, 'le contrôle manuel ignore le cache');

  storage.updateCheck.checkedAt = Date.now() - U.CACHE_MS - 1;
  await U.check();
  assert.equal(calls.fetch.length, 3, 'le cache expiré déclenche une requête');

  // Firefox reçoit l’archive Firefox (bureau et Android : même paquet)
  const ff = setup({ ua: UA_FIREFOX, fetch: async () => res(200, release('v1.1.0')) });
  assert.match((await ff.U.check()).assetUrl, /firefox-v1\.1\.0\.zip$/);
  const UA_FIREFOX_ANDROID = 'Mozilla/5.0 (Android 15; Mobile; rv:142.0) Gecko/142.0 Firefox/142.0';
  const ffa = setup({ ua: UA_FIREFOX_ANDROID, fetch: async () => res(200, release('v1.1.0')) });
  assert.match((await ffa.U.check()).assetUrl, /firefox-v1\.1\.0\.zip$/);
  assert.equal(ffa.U.assetFor(ffa.U.parseRelease(release('v1.1.0')), UA_FIREFOX_ANDROID), `https://github.com/${REPO}/releases/download/v1.1.0/manga-translator-local-firefox-v1.1.0.zip`);
});

test('update : extension à jour, release absente ou dépôt introuvable (404)', async () => {
  const same = setup({ current: '1.1.0', fetch: async () => res(200, release('v1.1.0')) });
  const r = await same.U.check();
  assert.equal(r.ok, true);
  assert.equal(r.status, 'current');
  assert.equal(r.current, '1.1.0');
  assert.equal(r.version, '1.1.0');

  const ahead = setup({ current: '2.0.0', fetch: async () => res(200, release('v1.1.0')) });
  assert.equal((await ahead.U.check()).status, 'current', 'version locale plus récente que la dernière release');

  let n = 0;
  const none = setup({ fetch: async () => { n++; return res(404, { message: 'Not Found' }); } });
  const rn = await none.U.check();
  assert.equal(rn.ok, true);
  assert.equal(rn.status, 'none');
  assert.equal(rn.cached, false);
  const rn2 = await none.U.check();
  assert.equal(rn2.status, 'none');
  assert.equal(rn2.cached, true);
  assert.equal(n, 1, 'l’absence de release est mise en cache');
});

test('update : erreurs réseau, limite de l’API GitHub, timeout et réponse illisible', async () => {
  const errorOf = async (fetch) => (await setup({ fetch }).U.check());
  assert.equal((await errorOf(async () => { throw new TypeError('fetch failed'); })).error, 'connexion à GitHub impossible');
  assert.equal((await errorOf(async () => { const e = new Error('aborted'); e.name = 'AbortError'; throw e; })).error, 'GitHub ne répond pas (délai dépassé)');
  assert.match((await errorOf(async () => res(403, {}, { 'x-ratelimit-remaining': '0' }))).error, /limite de l'API GitHub atteinte/);
  assert.match((await errorOf(async () => res(429, {}))).error, /limite de l'API GitHub atteinte/);
  assert.equal((await errorOf(async () => res(403, {}, { 'x-ratelimit-remaining': '58' }))).error, 'GitHub a répondu HTTP 403');
  assert.equal((await errorOf(async () => res(502, {}))).error, 'GitHub a répondu HTTP 502');
  assert.equal((await errorOf(async () => res(200, null))).error, 'réponse de GitHub illisible');
  assert.equal((await errorOf(async () => ({ ok: true, status: 200, headers: headers(), json: async () => { throw new SyntaxError('bad'); } }))).error, 'réponse de GitHub illisible');

  // Le signal d’annulation est bien transmis au fetch (délai de 8 s)
  let signal;
  const slow = setup({ fetch: async (_url, opts) => { signal = opts.signal; return res(200, release()); } });
  await slow.U.check();
  assert.ok(signal && typeof signal.aborted === 'boolean' && signal.aborted === false);
});

test('update : échec hors ligne — cache conservé en automatique, erreur signalée en manuel', async () => {
  let online = true;
  const s = setup({ fetch: async () => { if (!online) throw new TypeError('fetch failed'); return res(200, release('v1.2.0')); } });
  assert.equal((await s.U.check()).status, 'available');
  online = false;
  s.storage.updateCheck.checkedAt = Date.now() - s.U.CACHE_MS - 1; // cache expiré
  const auto = await s.U.check();
  assert.equal(auto.ok, true);
  assert.equal(auto.status, 'available');
  assert.equal(auto.cached, true);
  assert.equal(auto.version, '1.2.0');
  const forced = await s.U.check({ force: true });
  assert.equal(forced.ok, false);
  assert.equal(forced.status, 'error');
  assert.equal(forced.error, 'connexion à GitHub impossible');
  assert.equal(s.storage.updateCheck.version, '1.2.0', 'un échec n’écrase pas le cache valide');

  const fresh = setup({ fetch: async () => { throw new TypeError('fetch failed'); } });
  const r = await fresh.U.check();
  assert.equal(r.ok, false);
  assert.equal(r.status, 'error');
});

test('update : « Plus tard » mémorise la version masquée', async () => {
  const { U, storage } = setup({ fetch: async () => res(200, release()) });
  assert.equal(await U.dismissed(), '');
  await U.dismiss('1.2.3');
  assert.equal(storage.updateDismissed, '1.2.3');
  assert.equal(await U.dismissed(), '1.2.3');
});

test('update : le popup et les options chargent update.js avant leur script et exposent les contrôles', () => {
  const popup = fs.readFileSync(path.join(ROOT, 'src/ui/popup/popup.html'), 'utf8');
  const options = fs.readFileSync(path.join(ROOT, 'src/ui/options/options.html'), 'utf8');
  const popupJs = fs.readFileSync(path.join(ROOT, 'src/ui/popup/popup.js'), 'utf8');
  const optionsJs = fs.readFileSync(path.join(ROOT, 'src/ui/options/options.js'), 'utf8');
  assert.ok(popup.includes('../shared/update.js') && popup.indexOf('../shared/update.js') < popup.indexOf('"popup.js"'), 'popup : update.js avant popup.js');
  assert.ok(options.includes('../shared/update.js') && options.indexOf('../shared/update.js') < options.indexOf('"options.js"'), 'options : update.js avant options.js');
  for (const id of ['updateBanner', 'updateTitle', 'updateText', 'updateGet', 'updateNotes', 'updateLater']) {
    assert.ok(popup.includes(`id="${id}"`), `popup : #${id}`);
  }
  for (const id of ['checkUpdate', 'verTxt', 'updateBanner', 'updateGet', 'updateNotes', 'updateLater']) {
    assert.ok(popupJs.includes(`$('${id}')`), `popup.js utilise #${id}`);
  }
  for (const id of ['updSection', 'updStatus', 'updDetail', 'updGet', 'updNotes', 'updCheck']) {
    assert.ok(options.includes(`id="${id}"`), `options : #${id}`);
  }
  for (const id of ['updStatus', 'updDetail', 'updGet', 'updNotes', 'updCheck']) {
    assert.ok(optionsJs.includes(`$('${id}')`), `options.js utilise #${id}`);
  }
});

test('update : textes bilingues du contrôle de version (FR -> EN)', () => {
  const ctx = {
    chrome: { i18n: { getUILanguage: () => 'en-US' }, storage: { onChanged: { addListener() {} } } },
    localStorage: { getItem: () => null, setItem() {} },
    location: { protocol: 'chrome-extension:' },
    navigator: { language: 'en-US' }
  };
  vm.createContext(ctx);
  vm.runInContext(I18N_SRC, ctx, { filename: 'i18n.js' });
  const tr = ctx.MTLI.tr;
  assert.equal(tr('Mise à jour disponible : v1.2.0'), 'Update available: v1.2.0');
  assert.equal(tr('Version installée : 1.0.0. Installe la version 1.2.0 pour être à jour.'), 'Installed version: 1.0.0. Install version 1.2.0 to stay up to date.');
  assert.equal(tr('✔ Mise à jour disponible : v1.2.0'), '✔ Update available: v1.2.0');
  assert.equal(tr('✔ Extension à jour (v1.0.0)'), '✔ Extension is up to date (v1.0.0)');
  assert.equal(tr('Version 1.0.0 · à jour'), 'Version 1.0.0 · up to date');
  assert.equal(tr('⚠ Vérification impossible : GitHub a répondu HTTP 403'), '⚠ Unable to check: GitHub responded HTTP 403');
  assert.equal(tr('⚠ Vérification impossible : connexion à GitHub impossible'), '⚠ Unable to check: could not connect to GitHub');
  assert.equal(tr('⚠ Vérification impossible : limite de l\'API GitHub atteinte, réessaie plus tard'), '⚠ Unable to check: GitHub API rate limit reached, try again later');
  assert.equal(tr('Télécharger la mise à jour'), 'Download the update');
  assert.equal(tr('Voir la version sur GitHub'), 'View the release on GitHub');
  assert.equal(tr('Notes de version'), 'Release notes');
  assert.equal(tr('Plus tard'), 'Later');
  assert.equal(tr('Vérifier les mises à jour'), 'Check for updates');
  assert.equal(tr('Mises à jour'), 'Updates');
  assert.equal(tr('Vérification…'), 'Checking…');
  assert.equal(tr('Vérification de la dernière version publiée sur GitHub…'), 'Checking the latest version published on GitHub…');
  assert.equal(tr('Tu as la dernière version publiée sur GitHub Releases.'), 'You have the latest version published on GitHub Releases.');
  assert.equal(tr('Aucune release publiée pour le moment.'), 'No release has been published yet.');
  assert.equal(tr('✔ Aucune version publiée pour le moment.'), '✔ No version has been published yet.');
  assert.equal(tr('Dépôt GitHub non configuré : contrôle automatique désactivé.'), 'GitHub repository not configured: automatic check disabled.');
  assert.equal(tr('Vérification automatique impossible pour le moment (hors ligne ?).'), 'Automatic check unavailable right now (offline?).');
  assert.equal(tr('Ce paquet ne connaît pas son dépôt GitHub : la vérification automatique est désactivée.'), 'This build does not know its GitHub repository: automatic update checks are disabled.');
  assert.equal(tr("La vérification interroge l'API GitHub (api.github.com) au plus une fois par 24 h ; aucune donnée personnelle n'est envoyée."),
    'The check queries the GitHub API (api.github.com) at most once every 24 hours; no personal data is sent.');
});
