// Lecteur OCR local : lit le texte des bulles avec Tesseract.js, sans modèle vision et sans réseau.
// Le moteur, le worker et les données de langue sont dans le paquet (lib/tesseract/ et assets/models/tesseract/ en développement).
// Langues : anglais ('eng'), japonais ('jpn', horizontal ou vertical) et coréen ('kor').
// À charger après lib/tesseract/tesseract.min.js, dans le moteur (document offscreen, ou page de fond sur Firefox).
globalThis.MTL_OCR = (() => {
  const BASE = chrome.runtime.getURL('lib/tesseract/');
  const LANG_BASE = chrome.runtime.getURL('assets/models/tesseract/');
  const MAX_SIDE = 2200; // plafond de taille d'un extrait après agrandissement (px)
  const LANGS = ['eng', 'vie', 'jpn', 'kor'];
  const WORKER_INIT_MS = 90000; // création d'un worker (chargement du moteur et des données de langue)
  const RECOGNIZE_MS = 45000;   // lecture d'une bulle : au-delà, le worker est considéré bloqué et remplacé
  // Un ou plusieurs workers par modèle, créés à la demande. Le nombre total de workers gardés en mémoire
  // ne dépasse pas le réglage « Lecture des bulles en parallèle ».
  const pools = new Map(); // modèle -> { slots: [{ busy, ready, p, lastUsed, removed }] }
  let slotCount = 0;
  let useSeq = 0;
  // File d'attente globale : toute libération (ou tout retrait) réveille tous les lecteurs en attente.
  // Un lecteur ne s'endort jamais sur le pool d'un autre modèle sans être réveillé quand la place se libère.
  // Chaque attente retient aussi le modèle demandé : on évite d'évincer le worker d'un modèle déjà attendu.
  const waiters = new Set(); // { key, done }

  function normalizeLimit(limit) {
    return Math.max(1, Math.min(6, Math.floor(Number(limit)) || 1));
  }

  function notify() {
    for (const w of [...waiters]) w.done();
  }

  function hasWaiter(key) {
    for (const w of waiters) if (w.key === key) return true;
    return false;
  }

  function waitForSlot(key, signal) {
    if (signal?.aborted) return Promise.resolve();
    return new Promise((resolve) => {
      const waiter = { key, done: () => {
        waiters.delete(waiter);
        signal?.removeEventListener('abort', waiter.done);
        resolve();
      } };
      waiters.add(waiter);
      signal?.addEventListener('abort', waiter.done, { once: true });
    });
  }

  function cancelError() {
    const e = new Error('OCR local annulé');
    e.name = 'AbortError';
    return e;
  }

  function throwIfAborted(signal) {
    if (signal?.aborted) throw cancelError();
  }

  // Attend une création de worker déjà lancée sans bloquer une page annulée.
  function raceSignal(promise, signal) {
    if (!signal) return Promise.resolve(promise);
    if (signal.aborted) { Promise.resolve(promise).catch(() => {}); return Promise.reject(cancelError()); }
    return new Promise((resolve, reject) => {
      const onAbort = () => { cleanup(); reject(cancelError()); };
      const cleanup = () => signal.removeEventListener('abort', onAbort);
      signal.addEventListener('abort', onAbort, { once: true });
      Promise.resolve(promise).then(
        (v) => { cleanup(); resolve(v); },
        (e) => { cleanup(); reject(e); }
      );
    });
  }

  function withTimeout(promise, ms, message, signal) {
    throwIfAborted(signal);
    let timer;
    let onAbort;
    const guard = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), ms);
      onAbort = () => reject(cancelError());
      signal?.addEventListener('abort', onAbort, { once: true });
    });
    const p = Promise.resolve(promise);
    p.catch(() => {}); // le garde peut gagner la course : le rejet tardif ne doit pas devenir non géré
    return Promise.race([p, guard]).finally(() => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    });
  }

  // ---------- Moteurs ----------
  function poolFor(key) {
    let pool = pools.get(key);
    if (!pool) pools.set(key, pool = { slots: [] });
    return pool;
  }

  function removeSlot(pool, slot, terminate) {
    const i = pool.slots.indexOf(slot);
    if (i < 0) return false;
    pool.slots.splice(i, 1);
    slotCount = Math.max(0, slotCount - 1);
    slot.removed = true;
    slot.busy = false;
    if (terminate) slot.p.then((w) => w.terminate()).catch(() => {});
    notify();
    return true;
  }

  function createSlot(key, pool, busy) {
    const slot = { busy, ready: false, p: null, lastUsed: ++useSeq, removed: false };
    const raw = (async () => {
      // Données de langue téléchargées depuis le popup : copiées dans le cache de Tesseract.js, qu'il lit avant
      // le réseau. Sinon il cherche assets/models/tesseract/ (version de développement).
      try {
        await globalThis.MTLPACKS?.ensureTesseract(key).catch(() => false);
        const w = await Tesseract.createWorker(key, Tesseract.OEM.LSTM_ONLY, {
          workerPath: BASE + 'worker.min.js',
          corePath: BASE,            // dossier : le bon fichier (avec ou sans SIMD) est choisi automatiquement
          langPath: LANG_BASE,
          cachePath: 'mtl',          // préfixe des clés du cache, le même que dans ocr-models.js
          gzip: false,               // les données de langue sont fournies non compressées
          workerBlobURL: false       // indispensable dans une extension : pas de worker créé depuis un blob:
        });
        try {
          await w.setParameters({
            tessedit_pageseg_mode: key === 'jpn_vert'
              ? Tesseract.PSM.SINGLE_BLOCK_VERT_TEXT // colonnes de texte vertical
              : Tesseract.PSM.SINGLE_BLOCK,          // une bulle = un bloc de texte
            preserve_interword_spaces: '1'
          });
        } catch (e) {
          try { w.terminate(); } catch { /* déjà arrêté */ }
          throw e;
        }
        console.log('[MTL] OCR local prêt (' + key + ')');
        return w;
      } catch (e) {
        const msg = String(e?.message || e);
        throw new Error(`OCR local indisponible (${key}) : ` + (/Network error while fetching/.test(msg)
          ? 'données de langue non installées : ouvre le popup et télécharge les modèles du lecteur' : msg));
      }
    })();
    // Tesseract.js peut rester bloqué au démarrage (chargement du worker ou des données) : on borne l'attente.
    // Si le worker finit par arriver après le délai, on l'arrête tout de suite pour ne pas le laisser orphelin.
    slot.p = withTimeout(raw, WORKER_INIT_MS, `OCR local : démarrage trop long (${key})`).catch((e) => {
      raw.then((w) => w.terminate()).catch(() => {});
      throw e;
    });
    // création ratée : le worker est retiré et sera retenté à la demande suivante
    slot.p.then(() => { slot.ready = true; notify(); }, () => removeSlot(pool, slot, false));
    slot.p.catch(() => {});
    pool.slots.push(slot);
    slotCount++;
    return slot;
  }

  // Réserve un worker pour ce modèle, en créant un autre si le réglage l'autorise.
  // Si le plafond est atteint et que ce modèle a déjà un worker occupé, on attend qu'il se libère au lieu
  // de détruire le worker d'un autre modèle (le japonais automatique alterne jpn et jpn_vert à chaque bulle).
  async function takeSlot(key, limit, signal) {
    const max = normalizeLimit(limit);
    for (;;) {
      throwIfAborted(signal);
      const pool = poolFor(key);
      const free = pool.slots.find((s) => !s.busy && !s.removed);
      if (free) {
        free.busy = true;
        free.lastUsed = ++useSeq;
        let worker;
        try {
          worker = await raceSignal(free.p, signal);
        } catch (e) {
          if (signal?.aborted && !free.removed) { free.busy = false; notify(); }
          throw e;
        }
        if (!free.removed) return { pool, slot: free, worker };
        try { worker?.terminate?.(); } catch { /* déjà arrêté */ }
        continue; // réinitialisation pendant la création : on repart sur une réserve neuve
      }
      if (slotCount < max) {
        const slot = createSlot(key, pool, true);
        slot.lastUsed = ++useSeq;
        let worker;
        try {
          worker = await raceSignal(slot.p, signal);
        } catch (e) {
          if (signal?.aborted && !slot.removed) { slot.busy = false; notify(); }
          throw e;
        }
        if (!slot.removed) return { pool, slot, worker };
        try { worker?.terminate?.(); } catch { /* déjà arrêté */ }
        continue; // réinitialisation pendant la création : on repart sur une réserve neuve
      }
      if (pool.slots.length > 0) { // ce modèle a des workers, tous occupés : attendre leur libération
        await waitForSlot(key, signal);
        continue;
      }
      // Aucun worker pour ce modèle : reprendre un worker inactif d'un autre modèle s'il y en a un.
      // On ne prend pas le worker d'un modèle qu'une autre lecture attend déjà.
      let evicted = false;
      for (const [k, p] of pools) {
        if (k === key || hasWaiter(k)) continue;
        const i = p.slots.findIndex((s) => !s.busy && s.ready && !s.removed);
        if (i >= 0) {
          const [old] = p.slots.splice(i, 1);
          slotCount = Math.max(0, slotCount - 1);
          old.removed = true;
          old.busy = false;
          old.p.then((w) => w.terminate()).catch(() => {});
          evicted = true;
          break;
        }
      }
      if (evicted) {
        notify();
        continue;
      }
      // Tous les workers autorisés sont occupés : attendre une libération (n'importe quel modèle)
      await waitForSlot(key, signal);
    }
  }

  async function withWorker(key, limit, signal, task) {
    throwIfAborted(signal);
    const lease = await takeSlot(key, limit, signal);
    let ok = false;
    try {
      const result = await withTimeout(
        Promise.resolve().then(() => task(lease.worker)),
        RECOGNIZE_MS,
        `OCR local : lecture trop longue (${key})`,
        signal
      );
      ok = true; // la lecture a abouti : le worker est sain même si la page est annulée juste après
      throwIfAborted(signal);
      return result;
    } finally {
      if (ok && !lease.slot.removed) {
        lease.slot.busy = false;
        lease.slot.lastUsed = ++useSeq;
        notify();
      } else {
        // Erreur, délai dépassé ou annulation : le worker est peut-être bloqué ou dans un état douteux.
        // On l'arrête (Tesseract.js termine le Web Worker immédiatement) et il sera recréé à la demande.
        removeSlot(lease.pool, lease.slot, true);
      }
    }
  }

  // Libère les workers en trop quand le réglage a baissé ou que plusieurs modèles coexistent
  function trimIdle(limit) {
    const max = normalizeLimit(limit);
    const idle = [];
    for (const [key, pool] of pools) {
      for (const slot of pool.slots) if (!slot.busy && slot.ready && !slot.removed) idle.push({ key, pool, slot });
    }
    idle.sort((a, b) => a.slot.lastUsed - b.slot.lastUsed); // on garde les plus récemment utilisés
    for (const { pool, slot } of idle) {
      if (slotCount <= max) break;
      removeSlot(pool, slot, true);
    }
    notify();
  }

  function resetWorkers() {
    const all = [...pools.values()];
    pools.clear();
    slotCount = 0;
    for (const pool of all) {
      // Les anciennes réserves sont détachées : un finally tardif ne doit pas décrémenter le compteur des nouvelles.
      for (const slot of pool.slots.splice(0)) {
        slot.removed = true;
        slot.busy = false;
        slot.p.then((w) => w.terminate()).catch(() => {});
      }
    }
    notify(); // les lectures en attente repartent sur une réserve neuve
  }

  // Modèles utiles pour une langue (pour le préchargement)
  function keysFor(lang, direction) {
    if (lang === 'kor') return ['kor'];
    if (lang === 'vie') return ['vie'];
    if (lang === 'jpn') return direction === 'vertical' ? ['jpn_vert'] : direction === 'horizontal' ? ['jpn'] : ['jpn_vert', 'jpn'];
    return ['eng'];
  }

  // Modèle à utiliser pour une zone. Japonais : la confiance de Tesseract ne permet PAS de choisir entre
  // horizontal et vertical (un mauvais choix donne du texte mélangé avec une confiance élevée), donc on
  // décide d'après la forme de la zone : plus haute que large = colonnes verticales.
  function modelFor(lang, direction, [x0, y0, x1, y1]) {
    if (lang === 'kor') return 'kor';
    if (lang === 'vie') return 'vie';
    if (lang !== 'jpn') return 'eng';
    if (direction === 'vertical') return 'jpn_vert';
    if (direction === 'horizontal') return 'jpn';
    return (y1 - y0) >= 1.1 * (x1 - x0) ? 'jpn_vert' : 'jpn';
  }

  // ---------- Préparation de l'image ----------
  // Niveaux de gris, étirement du contraste, et inversion si le fond est sombre (texte clair sur fond noir).
  // d = pixels RGBA, modifiés sur place. Renvoie true si l'image a été inversée.
  function enhance(d, n) {
    const gray = new Uint8Array(n);
    const hist = new Uint32Array(256);
    for (let i = 0; i < n; i++) {
      const g = (0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]) | 0;
      gray[i] = g;
      hist[g]++;
    }
    const pct = (p) => {
      let acc = 0;
      const target = n * p;
      for (let v = 0; v < 256; v++) {
        acc += hist[v];
        if (acc >= target) return v;
      }
      return 255;
    };
    const lo = pct(0.02), hi = pct(0.98), med = pct(0.5); // la médiane est le fond : le texte couvre moins de la moitié
    const invert = med < 110;
    const span = Math.max(40, hi - lo); // évite d'amplifier le bruit d'un extrait presque uni
    for (let i = 0; i < n; i++) {
      let v = Math.round(((gray[i] - lo) / span) * 255);
      v = v < 0 ? 0 : v > 255 ? 255 : v;
      if (invert) v = 255 - v;
      d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v;
      d[i * 4 + 3] = 255;
    }
    return invert;
  }

  // Extrait agrandi avec une marge claire (Tesseract lit mal un texte collé au bord de l'image)
  function prepare(bitmap, [x0, y0, x1, y1], cjk) {
    const pad = 4;
    const sx = Math.max(0, Math.floor(x0 - pad)), sy = Math.max(0, Math.floor(y0 - pad));
    const sw = Math.min(bitmap.width, Math.ceil(x1 + pad)) - sx;
    const sh = Math.min(bitmap.height, Math.ceil(y1 + pad)) - sy;
    if (sw < 4 || sh < 4) return null;

    const longSide = Math.max(sw, sh);
    // Les petits textes sont agrandis ; les caractères japonais et coréens, plus denses, un peu plus longtemps
    let scale = cjk ? (longSide < 300 ? 3 : longSide < 700 ? 2 : 1) : (longSide < 200 ? 3 : longSide < 500 ? 2 : 1);
    scale = Math.min(scale, MAX_SIDE / longSide);
    const w = Math.max(4, Math.round(sw * scale)), h = Math.max(4, Math.round(sh * scale));

    const inner = new OffscreenCanvas(w, h);
    const ictx = inner.getContext('2d', { willReadFrequently: true });
    ictx.imageSmoothingQuality = 'high';
    ictx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, w, h);
    const img = ictx.getImageData(0, 0, w, h);
    enhance(img.data, w * h);

    const m = 12; // marge blanche
    const out = new OffscreenCanvas(w + 2 * m, h + 2 * m);
    const octx = out.getContext('2d');
    octx.fillStyle = '#fff';
    octx.fillRect(0, 0, out.width, out.height);
    octx.putImageData(img, m, m);
    return out;
  }

  // ---------- Nettoyage du texte lu ----------
  const CJK = '[\\u3000-\\u30ff\\u31f0-\\u31ff\\u3400-\\u4dbf\\u4e00-\\u9fff\\uff00-\\uffef]';
  const CJK_GAP = new RegExp(`(${CJK})\\s+(?=${CJK})`, 'g');

  function cleanText(t, lang = 'eng') {
    let s = String(t ?? '')
      .replace(/-\s*\n\s*/g, lang === 'eng' ? '' : '-') // mot coupé en fin de ligne (anglais)
      .replace(/\s*\n\s*/g, ' ')
      .replace(/[_~`]+/g, ' ');
    if (lang === 'eng') s = s.replace(/\|/g, 'I');      // « I » majuscule souvent lu comme une barre verticale
    if (lang === 'jpn') s = s.replace(CJK_GAP, '$1');   // Tesseract met des espaces entre les caractères japonais
    return s.replace(/\s{2,}/g, ' ').trim();
  }

  // ---------- Lecture d'une page ----------
  // Au plus `limit` bulles en cours à la fois
  async function mapLimit(list, limit, fn) {
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(limit, list.length) }, async () => {
      while (next < list.length) {
        const i = next++;
        await fn(list[i], i);
      }
    }));
  }

  // regions : zones de texte du détecteur ({ box: [x0, y0, x1, y1] } en pixels de l'image).
  // options : { minConf, lang: 'eng' | 'jpn' | 'kor', direction: 'auto' | 'vertical' | 'horizontal' (japonais), concurrency, signal }
  // Renvoie { texts, failures, scores, failed } comme ocrAll : texts dans le même ordre ('' si rien de fiable n'est lu),
  // scores = confiance (0-100) de chaque bulle, failed[i] = lecture en erreur, failures = nombre de zones en échec
  // (une page avec échecs n'est pas mémorisée).
  async function readAll(bitmap, regions, { minConf = 45, lang = 'eng', direction = 'auto', concurrency = 1, signal } = {}) {
    throwIfAborted(signal);
    if (!LANGS.includes(lang)) lang = 'eng';
    const cjk = lang === 'jpn' || lang === 'kor'; // écritures denses : agrandies un peu plus longtemps
    const texts = new Array(regions.length).fill('');
    const scores = new Array(regions.length).fill(0);
    const failed = new Array(regions.length).fill(false);
    let failures = 0, lastError = '';
    const limit = normalizeLimit(concurrency);

    // Lecture du japonais automatique : regrouper les zones par modèle (vertical puis horizontal, ou le modèle
    // déjà chargé en premier) évite de détruire et recréer un worker à chaque bulle quand le parallélisme est à 1.
    // L'ordre d'exécution change, pas l'ordre des textes renvoyés (index i conservé).
    const items = regions.map((region, i) => ({ region, i, key: modelFor(lang, direction, region.box) }));
    if (lang === 'jpn' && direction === 'auto') {
      const loaded = (k) => ((pools.get(k)?.slots.length ?? 0) > 0 ? 0 : 1);
      items.sort((a, b) => loaded(a.key) - loaded(b.key) || a.key.localeCompare(b.key) || a.i - b.i);
    }

    try {
      await mapLimit(items, limit, async (item) => {
        throwIfAborted(signal);
        const { region, i, key } = item;
        try {
          const box = region.box;
          const canvas = prepare(bitmap, box, cjk);
          if (!canvas) return;
          const { data } = await withWorker(key, limit, signal, (worker) => worker.recognize(canvas));
          throwIfAborted(signal);
          const text = cleanText(data.text, lang === 'vie' ? 'eng' : lang); // le vietnamien s'écrit en alphabet latin : mêmes règles que l'anglais
          const conf = Math.max(0, Math.min(100, Number(data.confidence) || 0));
          scores[i] = conf;
          const ok = conf >= minConf && /[\p{L}\p{N}]/u.test(text);
          texts[i] = ok ? text : '';
          console.log(`[MTL] OCR local ${key} (${Math.round(conf)} %) :`, ok ? text : `(ignoré) ${JSON.stringify(text)}`);
        } catch (e) {
          if (signal?.aborted) throw e;
          failures++;
          failed[i] = true;
          lastError = e?.message || String(e);
          console.warn('[MTL] OCR local, zone ignorée :', lastError);
        }
      });
    } finally {
      trimIdle(limit);
    }
    throwIfAborted(signal);
    if (regions.length && failures === regions.length) {
      resetWorkers(); // le moteur est peut-être en panne : il sera recréé à la page suivante
      throw new Error('OCR local : lecture impossible (' + lastError + ')');
    }
    return { texts, failures, scores, failed };
  }

  // Charge à l'avance les moteurs utiles pour la langue choisie, sans dépasser le réglage de parallélisme
  function preload(lang = 'eng', direction = 'auto', limit) {
    const keys = keysFor(LANGS.includes(lang) ? lang : 'eng', direction);
    const max = limit == null ? keys.length : normalizeLimit(limit);
    const pending = [];
    for (const key of keys) {
      if (pending.length >= max) break;
      const pool = poolFor(key);
      if (!pool.slots.length && slotCount >= max) break;
      const slot = pool.slots[0] || createSlot(key, pool, false);
      pending.push(slot.p);
    }
    return Promise.all(pending);
  }

  return { readAll, preload, reset: resetWorkers, internals: { enhance, cleanText, modelFor, keysFor } };
})();
