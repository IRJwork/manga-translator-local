// Aiguillage des lecteurs de texte : envoie la lecture des bulles au moteur choisi dans le popup.
//   ocr       -> Tesseract (livré avec l'extension)
//   paddle    -> PaddleOCR (12 langues)
//   mangaocr  -> manga-ocr (japonais seulement)
//   auto      -> meilleur lecteur local disponible selon la langue, avec repli sur les suivants
//   hybrid    -> traité par offscreen.js : OCR local (auto) puis relecture Vision des bulles douteuses
// Le mode « vision » (le modèle lit les images) ne passe pas par ici.
// Chaque lecteur explicite est utilisé tel quel : une panne est signalée. En mode Auto, les lecteurs de secours
// prennent le relais quand le lecteur préféré échoue.
// À charger après ocr-langs.js, ocr-local.js, paddle-ocr.js, manga-ocr.js, ocr-models.js.
globalThis.MTL_READERS = (() => {
  const warned = new Set();
  const availCache = new Map(); // mode|langue|sens -> { at, ok } : évite de relire le stockage à chaque page
  const AVAIL_TTL_MS = 10000;

  const ENGINES = {
    ocr: {
      mod: () => globalThis.MTL_OCR,
      run: (m, bmp, regs, o) => m.readAll(bmp, regs, o),
      warm: (m, o) => m.preload(o.lang, o.direction, o.concurrency)
    },
    paddle: {
      mod: () => globalThis.MTL_PADDLE,
      run: (m, bmp, regs, o) => m.readAll(bmp, regs, o),
      warm: (m, o) => m.preload(o.lang, o.direction, o.concurrency)
    },
    mangaocr: {
      mod: () => globalThis.MTL_MANGAOCR,
      run: (m, bmp, regs, o) => m.readAll(bmp, regs, { minConf: o.minConf, concurrency: o.concurrency, signal: o.signal }),
      warm: (m) => m.preload()
    }
  };

  // Si la langue réglée n'est pas gérée par le lecteur (réglage venu de la page d'options), on le dit une fois
  function langFor(mode, lang) {
    const supported = globalThis.MTL_LANGS?.READER_LANGS[mode];
    if (!supported || !lang || supported.includes(lang)) return lang;
    const key = mode + ':' + lang;
    if (!warned.has(key)) {
      warned.add(key);
      console.warn(`[MTL] Le lecteur « ${mode} » ne gère pas la langue « ${lang} » (langues gérées : ${supported.join(', ')}). ` +
        `« ${supported[0]} » est utilisée : choisis une autre langue ou un autre lecteur.`);
    }
    return supported[0];
  }

  // Résultat normalisé : { texts, failures, scores (0-100), failed (par bulle) }.
  // Les lecteurs sans score (mocks, anciens lecteurs) reçoivent 100 si un texte est lu, 0 sinon.
  function normalizeResult(result, n) {
    const r = result || {};
    const texts = new Array(n).fill('');
    const failed = new Array(n).fill(false);
    const scores = new Array(n).fill(0);
    for (let i = 0; i < n; i++) {
      texts[i] = typeof r.texts?.[i] === 'string' ? r.texts[i] : '';
      failed[i] = !!r.failed?.[i];
      scores[i] = Array.isArray(r.scores)
        ? Math.max(0, Math.min(100, Number(r.scores[i]) || 0))
        : (texts[i] ? 100 : 0);
    }
    const failures = Number.isFinite(r.failures) ? r.failures : failed.filter(Boolean).length;
    return { ...r, texts, scores, failed, failures };
  }

  async function engineAvailable(mode, lang, direction) {
    if (!ENGINES[mode]?.mod()) return false;
    const packs = globalThis.MTLPACKS;
    if (!packs?.info || !packs?.neededPacks || !globalThis.MTL_LANGS?.READER_LANGS) return true;
    const key = `${mode}|${lang}|${direction || 'auto'}`;
    const hit = availCache.get(key);
    if (hit && Date.now() - hit.at < AVAIL_TTL_MS) return hit.ok;
    let ok = true;
    try {
      const ids = packs.neededPacks(mode, lang, direction);
      const infos = await packs.info(ids);
      ok = infos.every((i) => i.installed || i.bundled);
    } catch {
      ok = true; // stockage ou manifeste illisible : on essaie quand même, l'erreur réelle remontera
    }
    availCache.set(key, { at: Date.now(), ok });
    return ok;
  }

  // Lecteurs locaux à essayer, dans l'ordre, pour un mode composite (auto / hybrid)
  async function resolve(mode, lang, direction) {
    if (mode !== 'auto' && mode !== 'hybrid') return [mode];
    const chain = globalThis.MTL_LANGS?.autoChain ? globalThis.MTL_LANGS.autoChain(lang) : ['paddle', 'ocr'];
    const out = [];
    for (const m of chain) if (await engineAvailable(m, lang, direction)) out.push(m);
    return out;
  }

  async function runEngine(mode, bitmap, regions, opts) {
    const e = ENGINES[mode];
    if (!e) throw new Error('lecteur inconnu : ' + mode);
    const m = e.mod();
    if (!m) throw new Error(`le lecteur « ${mode} » n'est pas chargé (script manquant dans offscreen.html ?)`);
    return e.run(m, bitmap, regions, { ...opts, lang: langFor(mode, opts.lang) });
  }

  // Même contrat que les lecteurs : renvoie { texts, failures, scores, failed }.
  // opts : { minConf, lang, direction: 'auto' | 'vertical' | 'horizontal' (japonais), concurrency (bulles lues en parallèle), signal }
  async function readAll(mode, bitmap, regions, opts = {}) {
    if (mode === 'auto' || mode === 'hybrid') {
      const cands = await resolve(mode, opts.lang, opts.direction);
      if (!cands.length) {
        const label = globalThis.MTL_LANGS?.LABELS?.[opts.lang] || opts.lang || '';
        throw new Error(`OCR local : aucun lecteur disponible pour « ${label} » (modèles non installés : ouvre le popup pour les télécharger)`);
      }
      let lastErr;
      for (const m of cands) {
        try {
          return normalizeResult(await runEngine(m, bitmap, regions, opts), regions.length);
        } catch (e) {
          if (e?.name === 'AbortError' || opts.signal?.aborted) throw e;
          lastErr = e;
          console.warn(`[MTL] Auto : le lecteur « ${m} » a échoué, essai du suivant :`, e?.message || e);
        }
      }
      throw lastErr || new Error('OCR local : aucun lecteur disponible');
    }
    return normalizeResult(await runEngine(mode, bitmap, regions, opts), regions.length);
  }

  // Charge le moteur à l'avance. Ne produit jamais d'erreur : elle apparaîtra à la lecture.
  function warm(mode, lang, direction, concurrency) {
    try {
      const e = ENGINES[mode];
      const m = e?.mod();
      return m ? Promise.resolve(e.warm(m, { lang: langFor(mode, lang), direction, concurrency })).catch(() => {}) : Promise.resolve();
    } catch {
      return Promise.resolve();
    }
  }

  async function preload(mode, lang, direction, concurrency) {
    try {
      if (mode === 'auto' || mode === 'hybrid') {
        const cands = await resolve(mode, lang, direction);
        if (cands.length) await warm(cands[0], lang, direction, concurrency);
        return;
      }
      await warm(mode, lang, direction, concurrency);
    } catch { /* le préchargement ne doit jamais échouer */ }
  }

  // Les packs ont changé (téléchargement, suppression) : on oublie la disponibilité connue
  function reset() {
    availCache.clear();
  }

  return { readAll, preload, reset, resolve };
})();
