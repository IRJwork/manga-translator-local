// Lecteur manga-ocr (japonais) : lit le texte d'une bulle entière, horizontal ou vertical, en une seule passe.
// Modèle « vision encoder-decoder » (encodeur d'image + décodeur de texte) au format ONNX, exécuté par ort,
// déjà chargé par le moteur : pas de nouvelle bibliothèque, pas de réseau.
// Fichiers dans assets/models/mangaocr/ : encoder_model.onnx, decoder_model.onnx (sans cache), vocab.txt (ou téléchargés).
// Contrairement aux autres lecteurs, il ne détecte pas les lignes : il reçoit la zone de texte du détecteur de bulles.
globalThis.MTL_MANGAOCR = (() => {
  const BASE = chrome.runtime.getURL('assets/models/mangaocr/');
  const SIZE = 224;          // taille d'entrée de l'encodeur (image écrasée en carré, comme à l'entraînement)
  const MAX_TOKENS = 96;     // longueur maximale du texte lu (le modèle d'origine va jusqu'à 300)
  const START = 2, EOS = 3;  // [CLS] démarre la génération, [SEP] la termine
  const LAST_SPECIAL = 4;    // [PAD] [UNK] [CLS] [SEP] [MASK] : jamais dans le texte
  let loadP;

  // ---------- Exécution ONNX sérialisée ----------
  // ort-web (wasm) n'est pas réentrant : deux appels simultanés à InferenceSession.create() ou session.run()
  // (détecteur de bulles, PaddleOCR, manga-ocr, préchargements) partagent la même pile wasm. Un seul verrou
  // global MTL_ORT_LOCK sérialise donc TOUTES les opérations ONNX du moteur, pas seulement celles d'un lecteur.
  // Les bulles peuvent être préparées en parallèle (réglage), mais chaque inférence passe par ce verrou.
  // Chaque opération est bornée dans le temps pour qu'une inférence bloquée ne gèle pas définitivement la file ;
  // une opération encore en attente quand sa page est quittée est ignorée.
  const ortLock = (globalThis.MTL_ORT_LOCK ??= (() => {
    let tail = Promise.resolve();
    const abortError = () => {
      const e = new Error('Opération ONNX annulée');
      e.name = 'AbortError';
      return e;
    };
    return (task, opts = {}) => {
      const { signal, timeoutMs = 90000, label = 'ONNX' } = typeof opts === 'number' ? { timeoutMs: opts } : opts;
      if (signal?.aborted) return Promise.reject(abortError());
      const run = tail.then(async () => {
        if (signal?.aborted) throw abortError();
        let timer;
        const guard = new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error(`${label} : délai dépassé (${Math.round(timeoutMs / 1000)} s)`)), timeoutMs);
        });
        const p = Promise.resolve().then(task);
        p.catch(() => {}); // si le délai gagne, le rejet tardif de la tâche ne doit pas être non géré
        try {
          return await Promise.race([p, guard]);
        } finally {
          clearTimeout(timer);
        }
      });
      tail = run.catch(() => {});
      if (!signal) return run;
      // Annulation pendant l'attente dans la file : le demandeur est libéré tout de suite, mais la tâche garde
      // sa place et vérifie l'annulation à son tour (aucun chevauchement des appels ONNX).
      return new Promise((resolve, reject) => {
        const onAbort = () => { cleanup(); reject(abortError()); };
        const cleanup = () => signal.removeEventListener('abort', onAbort);
        signal.addEventListener('abort', onAbort, { once: true });
        run.then(
          (v) => { cleanup(); resolve(v); },
          (e) => { cleanup(); reject(e); }
        );
      });
    };
  })());
  const createSession = (bytes, opts, label = 'manga-ocr') =>
    ortLock(() => ort.InferenceSession.create(bytes, opts), { timeoutMs: 120000, label: `${label} (chargement)` });
  const runSession = (session, feeds, signal, label = 'manga-ocr') =>
    ortLock(() => session.run(feeds), { signal, timeoutMs: 90000, label: `${label} (inférence)` });

  // Modèle téléchargé depuis le popup (stockage privé), sinon fichier de développement dans assets/models/mangaocr/
  async function fetchBytes(file) {
    const stored = await globalThis.MTLPACKS?.readFile('mangaocr/' + file);
    if (stored) return stored;
    const res = await fetch(BASE + file);
    const bytes = res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
    if (!bytes?.length) throw new Error(`modèles non installés : ouvre le popup et télécharge les modèles du lecteur (${file})`);
    return bytes;
  }

  // Vocabulaire : une ligne par jeton (vocab.txt), ou à défaut tokenizer.json
  // Texte d'un fichier : stockage privé d'abord, puis assets/models/mangaocr/ (développement) ; null s'il n'existe nulle part
  async function readText(file) {
    const stored = await globalThis.MTLPACKS?.readFile('mangaocr/' + file);
    if (stored) return new TextDecoder().decode(stored);
    const res = await fetch(BASE + file);
    const text = res.ok ? await res.text() : '';
    return text.length ? text : null; // un fichier vide n'est pas un vocabulaire
  }

  async function loadVocab() {
    const txt = await readText('vocab.txt');
    if (txt != null) {
      const lines = txt.split('\n').map((l) => l.replace(/\r$/, ''));
      if (lines.length && lines[lines.length - 1] === '') lines.pop();
      return lines;
    }
    const json = await readText('tokenizer.json');
    if (json == null) throw new Error('modèles non installés : ouvre le popup et télécharge les modèles du lecteur (vocab.txt)');
    const map = JSON.parse(json)?.model?.vocab;
    if (!map) throw new Error('tokenizer.json sans vocabulaire');
    const arr = [];
    for (const [tok, id] of Object.entries(map)) arr[id] = tok;
    return arr;
  }

  function load() {
    loadP ??= (async () => {
      const opts = { executionProviders: ['wasm'] };
      const [enc, dec, vocab] = await Promise.all([
        fetchBytes('encoder_model.onnx').then((b) => createSession(b, opts, 'manga-ocr encodeur')),
        fetchBytes('decoder_model.onnx').then((b) => createSession(b, opts, 'manga-ocr décodeur')),
        loadVocab()
      ]);
      const decIds = dec.inputNames.find((n) => /input_ids/.test(n));
      const decHidden = dec.inputNames.find((n) => /encoder_hidden_states/.test(n));
      if (!decIds || !decHidden || dec.inputNames.length !== 2) {
        throw new Error(`décodeur non pris en charge (entrées : ${dec.inputNames}) : il faut decoder_model.onnx, la version sans cache, pas « merged »`);
      }
      const names = {
        encIn: enc.inputNames[0], encOut: enc.outputNames[0],
        decIds, decHidden, decOut: dec.outputNames.includes('logits') ? 'logits' : dec.outputNames[0]
      };
      console.log('[MTL] manga-ocr prêt', names, `${vocab.length} jetons`);
      return { enc, dec, vocab, names };
    })().catch((e) => {
      loadP = undefined; // sera retenté à la page suivante
      throw new Error('manga-ocr indisponible : ' + (e?.message || e) + '');
    });
    return loadP;
  }

  // ---------- Image -> tenseur ----------
  // Niveaux de gris recopiés sur 3 canaux, écrasés en 224x224, normalisés entre -1 et 1 (réglages du modèle)
  function pixelValues(bitmap, [x0, y0, x1, y1]) {
    const pad = 3;
    const sx = Math.max(0, Math.floor(x0 - pad)), sy = Math.max(0, Math.floor(y0 - pad));
    const sw = Math.min(bitmap.width, Math.ceil(x1 + pad)) - sx, sh = Math.min(bitmap.height, Math.ceil(y1 + pad)) - sy;
    if (sw < 4 || sh < 4) return null;
    const c = new OffscreenCanvas(SIZE, SIZE);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, SIZE, SIZE);
    const d = ctx.getImageData(0, 0, SIZE, SIZE).data;
    const n = SIZE * SIZE, f = new Float32Array(3 * n);
    for (let i = 0; i < n; i++) {
      const g = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
      const v = (g / 255 - 0.5) / 0.5;
      f[i] = f[n + i] = f[2 * n + i] = v;
    }
    return new ort.Tensor('float32', f, [1, 3, SIZE, SIZE]);
  }

  // ---------- Génération du texte ----------
  // Comme no_repeat_ngram_size = 3 du modèle d'origine : interdit un jeton qui refermerait un trigramme déjà vu
  function bannedTokens(ids) {
    const banned = new Set();
    const n = ids.length;
    if (n < 3) return banned;
    const a = ids[n - 2], b = ids[n - 1];
    for (let i = 0; i <= n - 3; i++) if (ids[i] === a && ids[i + 1] === b) banned.add(ids[i + 2]);
    return banned;
  }

  function postProcess(s) {
    return s.replace(/\s+/g, '').replace(/…/g, '...').replace(/[・.]{2,}/g, (m) => '.'.repeat(m.length));
  }

  function cancelError() {
    const e = new Error('manga-ocr annulé');
    e.name = 'AbortError';
    return e;
  }

  function throwIfAborted(signal) {
    if (signal?.aborted) throw cancelError();
  }

  // Attend une promesse partagée (chargement du modèle) sans bloquer la page annulée.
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

  async function recognize(m, bitmap, box, signal) {
    throwIfAborted(signal);
    const input = pixelValues(bitmap, box);
    if (!input) return { text: '', score: 0, tokens: 0 };
    const hidden = (await runSession(m.enc, { [m.names.encIn]: input }, signal, 'manga-ocr encodeur'))[m.names.encOut];
    throwIfAborted(signal);

    const ids = [START];
    let sumP = 0, count = 0;
    for (let step = 0; step < MAX_TOKENS; step++) {
      throwIfAborted(signal); // page quittée : inutile de continuer à décoder des jetons
      const out = await runSession(m.dec, {
        [m.names.decIds]: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]),
        [m.names.decHidden]: hidden
      }, signal, 'manga-ocr décodeur');
      const lg = out[m.names.decOut];
      const V = lg.dims[lg.dims.length - 1], L = lg.dims[lg.dims.length - 2];
      const off = (L - 1) * V, data = lg.data;
      const banned = bannedTokens(ids);

      let best = -1, bestV = -Infinity, mx = -Infinity;
      for (let v = 0; v < V; v++) {
        const x = data[off + v];
        if (x > mx) mx = x;
        if (x > bestV && !banned.has(v) && (v > LAST_SPECIAL || v === EOS)) { bestV = x; best = v; }
      }
      if (best === EOS || best < 0) break;
      let z = 0;
      for (let v = 0; v < V; v++) z += Math.exp(data[off + v] - mx);
      sumP += Math.exp(bestV - mx) / z; // probabilité du jeton choisi
      count++;
      ids.push(best);
    }
    const text = ids.slice(1).map((id) => {
      const t = m.vocab[id] ?? '';
      return t.startsWith('##') ? t.slice(2) : t;
    }).join('');
    return { text: postProcess(text), score: count ? sumP / count : 0, tokens: count };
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

  // Même contrat que les autres lecteurs : renvoie { texts, failures, scores, failed }.
  // options : { minConf (0-100), concurrency, signal }
  async function readAll(bitmap, regions, { minConf = 45, concurrency = 1, signal } = {}) {
    throwIfAborted(signal);
    const texts = new Array(regions.length).fill('');
    const scores = new Array(regions.length).fill(0);
    const failed = new Array(regions.length).fill(false);
    let failures = 0, lastError = '';
    const limit = Math.max(1, Math.min(6, Math.floor(Number(concurrency)) || 1));
    await mapLimit(regions, limit, async (region, i) => {
      throwIfAborted(signal);
      try {
        const m = await raceSignal(load(), signal);
        throwIfAborted(signal);
        const t0 = Date.now();
        const r = await recognize(m, bitmap, region.box, signal);
        throwIfAborted(signal);
        const conf = Math.max(0, Math.min(100, (Number(r.score) || 0) * 100));
        scores[i] = conf;
        const ok = conf >= minConf && /[\p{L}\p{N}]/u.test(r.text);
        texts[i] = ok ? r.text : '';
        console.log(`[MTL] OCR manga-ocr (${Math.round(conf)} %, ${r.tokens} jeton(s), ${Date.now() - t0} ms) :`,
          ok ? r.text : `(ignoré) ${JSON.stringify(r.text)}`);
      } catch (e) {
        if (signal?.aborted) throw e;
        failures++;
        failed[i] = true;
        lastError = e?.message || String(e);
        console.warn('[MTL] OCR manga-ocr, zone ignorée :', lastError);
      }
    });
    throwIfAborted(signal);
    if (regions.length && failures === regions.length) throw new Error('OCR manga-ocr : lecture impossible (' + lastError + ')');
    return { texts, failures, scores, failed };
  }

  // Libère les modèles chargés en mémoire (après une suppression des fichiers)
  function reset() {
    loadP?.then((m) => { m.enc.release?.(); m.dec.release?.(); }).catch(() => {});
    loadP = undefined;
  }

  return { readAll, preload: load, reset, internals: { bannedTokens, postProcess, recognize } };
})();
