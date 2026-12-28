// Contrôle de version : compare la version installée (manifeste) à la dernière release GitHub publiée.
// La requête part au plus une fois par 24 h à l'ouverture du popup ou des options (ou au clic « Vérifier les mises à jour »)
// et le résultat est mis en cache dans chrome.storage.local. Aucune donnée personnelle n'est envoyée : api.github.com voit
// une requête HTTP ordinaire (adresse IP, agent utilisateur).
globalThis.MTLUPDATE ??= (() => {
  // Dépôt GitHub qui publie les Releases (owner/repo). Au build, tools/build.mjs remplace ce placeholder par
  // MTL_GITHUB_REPO, GITHUB_REPOSITORY (GitHub Actions) ou le champ repository de package.json (voir tools/repo.mjs).
  const REPO = 'OWNER/REPO';
  const STORE_KEY = 'updateCheck';
  const DISMISS_KEY = 'updateDismissed';
  const CACHE_MS = 24 * 60 * 60 * 1000; // 24 h
  const TIMEOUT_MS = 8000;
  const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
  const NO_RELEASE = 'aucune release publiée (ou dépôt introuvable)';

  const configured = () => REPO_RE.test(REPO) && REPO.toUpperCase() !== 'OWNER/REPO';

  // « v1.10.0 » -> { nums: [1, 10, 0], pre: '' } ; null si la version est illisible
  function parseVersion(value) {
    const m = /^v?(\d+(?:\.\d+)*)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(String(value ?? '').trim());
    return m ? { nums: m[1].split('.').map(Number), pre: m[2] || '' } : null;
  }

  // Identifiants de pré-version SemVer : numérique < alphanumérique, comparaison numérique pour les nombres
  function comparePrerelease(a, b) {
    if (a === b) return 0;
    if (!a) return 1; // 1.0.0 > 1.0.0-beta
    if (!b) return -1;
    const pa = a.split('.'), pb = b.split('.');
    for (let i = 0, n = Math.max(pa.length, pb.length); i < n; i++) {
      if (pa[i] === undefined) return -1;
      if (pb[i] === undefined) return 1;
      const na = /^\d+$/.test(pa[i]), nb = /^\d+$/.test(pb[i]);
      if (na && nb) {
        const d = Number(pa[i]) - Number(pb[i]);
        if (d) return d < 0 ? -1 : 1;
      } else if (na !== nb) {
        return na ? -1 : 1;
      } else if (pa[i] !== pb[i]) {
        return pa[i] < pb[i] ? -1 : 1;
      }
    }
    return 0;
  }

  // Compare deux versions : < 0, 0 ou > 0 ; lève une erreur si l'une est illisible
  function compareVersions(a, b) {
    const pa = parseVersion(a), pb = parseVersion(b);
    if (!pa || !pb) throw new Error('version illisible');
    for (let i = 0, n = Math.max(pa.nums.length, pb.nums.length); i < n; i++) {
      const d = (pa.nums[i] ?? 0) - (pb.nums[i] ?? 0);
      if (d) return d < 0 ? -1 : 1;
    }
    return comparePrerelease(pa.pre, pb.pre);
  }

  const isNewer = (latest, current) => {
    try { return compareVersions(latest, current) > 0; } catch { return false; }
  };

  const httpsGithub = (url) => (typeof url === 'string' && /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\//i.test(url) ? url : '');

  // Réponse de /releases/latest -> { version, tag, releaseUrl, assets: { chrome, firefox }, publishedAt }
  function parseRelease(json) {
    if (!json || typeof json !== 'object') throw new Error('réponse de GitHub illisible');
    if (json.draft || json.prerelease) {
      const err = new Error(NO_RELEASE);
      err.code = 'none';
      throw err;
    }
    const tag = typeof json.tag_name === 'string' ? json.tag_name.trim() : '';
    const version = tag.replace(/^v/i, '');
    if (!parseVersion(version)) throw new Error('réponse de GitHub illisible');
    const releaseUrl = httpsGithub(json.html_url)
      || (configured() ? `https://github.com/${REPO}/releases/tag/${encodeURIComponent(tag)}` : '');
    const assets = (Array.isArray(json.assets) ? json.assets : [])
      .map((a) => ({ name: typeof a?.name === 'string' ? a.name : '', url: httpsGithub(a?.browser_download_url) }))
      .filter((a) => a.url && /\.zip$/i.test(a.name));
    const pick = (word) => assets.find((a) => a.name.toLowerCase().includes(word))?.url || '';
    return {
      version, tag, releaseUrl,
      assets: { chrome: pick('chrome'), firefox: pick('firefox') },
      publishedAt: typeof json.published_at === 'string' ? json.published_at : ''
    };
  }

  // Archive adaptée au navigateur courant (Firefox ou Chromium) parmi les assets de la release
  function assetFor(release, ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '') {
    return (release?.assets || {})[/Firefox\//i.test(ua) ? 'firefox' : 'chrome'] || '';
  }

  const fromEntry = (entry, current, cached) => {
    if (entry.none) return { ok: true, status: 'none', current, checkedAt: entry.checkedAt, cached };
    return {
      ok: true, status: isNewer(entry.version, current) ? 'available' : 'current', current,
      version: entry.version, tag: entry.tag, releaseUrl: entry.releaseUrl, assets: entry.assets || {},
      assetUrl: assetFor(entry), publishedAt: entry.publishedAt || '', checkedAt: entry.checkedAt, cached
    };
  };

  async function fetchLatest() {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
    let res;
    try {
      res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
        headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store', credentials: 'omit', signal: ctl.signal
      });
    } catch (e) {
      throw new Error(e?.name === 'AbortError' ? 'GitHub ne répond pas (délai dépassé)' : 'connexion à GitHub impossible');
    } finally {
      clearTimeout(timer);
    }
    if (res.status === 404) {
      const err = new Error(NO_RELEASE);
      err.code = 'none';
      throw err;
    }
    if (res.status === 403 || res.status === 429) {
      const remaining = res.headers?.get?.('x-ratelimit-remaining');
      if (res.status === 429 || remaining === '0') throw new Error("limite de l'API GitHub atteinte, réessaie plus tard");
      throw new Error(`GitHub a répondu HTTP ${res.status}`);
    }
    if (!res.ok) throw new Error(`GitHub a répondu HTTP ${res.status}`);
    let json;
    try { json = await res.json(); } catch { throw new Error('réponse de GitHub illisible'); }
    return parseRelease(json);
  }

  // options.force = true : outrepasse le cache (bouton « Vérifier les mises à jour »)
  async function check({ force = false } = {}) {
    const current = chrome.runtime.getManifest().version;
    if (!configured()) return { ok: false, status: 'unconfigured', current, error: 'dépôt GitHub non configuré' };

    let stored = {};
    try { stored = (await chrome.storage.local.get(STORE_KEY)) || {}; } catch { /* stockage indisponible : requête directe */ }
    const cache = stored[STORE_KEY];
    const now = Date.now();
    const fresh = cache && typeof cache.checkedAt === 'number' && cache.checkedAt <= now && now - cache.checkedAt < CACHE_MS;
    if (!force && fresh) return fromEntry(cache, current, true);

    try {
      const rel = await fetchLatest();
      const entry = { ...rel, checkedAt: Date.now() };
      try { await chrome.storage.local.set({ [STORE_KEY]: entry }); } catch { /* pas bloquant */ }
      return fromEntry(entry, current, false);
    } catch (e) {
      if (e?.code === 'none') {
        const entry = { none: true, checkedAt: Date.now() };
        try { await chrome.storage.local.set({ [STORE_KEY]: entry }); } catch { /* pas bloquant */ }
        return { ok: true, status: 'none', current, checkedAt: entry.checkedAt, cached: false };
      }
      // Échec automatique avec un ancien résultat en cache : on garde ce dernier sans déranger l'utilisateur.
      if (!force && cache) return fromEntry(cache, current, true);
      return { ok: false, status: 'error', current, error: String(e?.message || e) };
    }
  }

  // « Plus tard » : masque le bandeau pour cette version tant qu'aucune version plus récente n'est publiée.
  async function dismiss(version) {
    try { await chrome.storage.local.set({ [DISMISS_KEY]: String(version || '') }); } catch { /* pas bloquant */ }
  }
  async function dismissed() {
    try { return String((await chrome.storage.local.get({ [DISMISS_KEY]: '' }))[DISMISS_KEY] || ''); } catch { return ''; }
  }

  return { REPO, CACHE_MS, configured, parseVersion, compareVersions, isNewer, parseRelease, assetFor, check, dismiss, dismissed };
})();
