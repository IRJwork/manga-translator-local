// Lecteur PaddleOCR (PP-OCRv5) : détecte les lignes de texte dans chaque bulle, puis les lit.
// Tourne avec ONNX Runtime (ort), déjà chargé par le moteur : pas de nouvelle bibliothèque, pas de réseau.
// Les modèles et les dictionnaires sont dans assets/models/paddle/ (ou téléchargés dans le stockage privé).
// Langues (code -> modèle de lecture) :
//   latin  : anglais, français, portugais, italien, indonésien, turc
//   eslav  : russe
//   zhja   : chinois, japonais
//   korean : coréen
// Le japonais vertical est confié à Tesseract (MTL_OCR) quand il est disponible, car PaddleOCR lit mal les
// colonnes de caractères droits. À charger après ocr-local.js (il réutilise son nettoyage d'image et de texte).
globalThis.MTL_PADDLE = (() => {
  const BASE = chrome.runtime.getURL('assets/models/paddle/');
  const DET_FILE = 'det.onnx';
  const GROUPS = {
    latin: { rec: 'rec-latin.onnx', dict: 'dict-latin.txt' },
    eslav: { rec: 'rec-eslav.onnx', dict: 'dict-eslav.txt' },
    zhja: { rec: 'rec-zh-ja.onnx', dict: 'dict-zh-ja.txt' },
    korean: { rec: 'rec-ko.onnx', dict: 'dict-ko.txt' }
  };
  const GROUP_OF = MTL_LANGS.PADDLE_GROUP; // table partagée avec le gestionnaire de modèles (ocr-models.js)
  const LANGS = Object.keys(GROUP_OF);
  // Nettoyage du texte : on réutilise celui de Tesseract, qui connaît trois familles d'écriture
  const CLEAN_AS = { latin: 'eng', eslav: 'eng', zhja: 'jpn', korean: 'kor' };
  const DET = { minSide: 64, maxSide: 960, thresh: 0.3, boxThresh: 0.6, unclip: 1.5 }; // réglages PaddleOCR
  const REC_H = 48, REC_MAX_W = 1600;
  const MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225];
  const MAX_SIDE = 2200;
  const cache = new Map(); // nom -> promesse (session ou dictionnaire), créée une seule fois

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
  const createSession = (bytes, opts, label = 'PaddleOCR') =>
    ortLock(() => ort.InferenceSession.create(bytes, opts), { timeoutMs: 120000, label: `${label} (chargement)` });
  const runSession = (session, feeds, signal, label = 'PaddleOCR') =>
    ortLock(() => session.run(feeds), { signal, timeoutMs: 90000, label: `${label} (inférence)` });

  const memo = (key, make) => {
    if (!cache.has(key)) {
      cache.set(key, make().catch((e) => {
        cache.delete(key); // retenté à la page suivante
        throw new Error('PaddleOCR indisponible : ' + (e?.message || e) + '');
      }));
    }
    return cache.get(key);
  };

  // Modèle téléchargé depuis le popup (stockage privé), sinon fichier de développement dans assets/models/paddle/
  async function fetchBytes(file) {
    const stored = await globalThis.MTLPACKS?.readFile('paddle/' + file);
    if (stored) return stored;
    const res = await fetch(BASE + file);
    const bytes = res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
    if (!bytes?.length) throw new Error(`modèles non installés : ouvre le popup et télécharge les modèles du lecteur (${file})`);
    return bytes;
  }

  const getDet = () => memo('det', async () => {
    const session = await createSession(await fetchBytes(DET_FILE), { executionProviders: ['wasm'] }, 'PaddleOCR détecteur');
    console.log('[MTL] PaddleOCR : détecteur de lignes prêt', session.inputNames, session.outputNames);
    return session;
  });

  const getRec = (group) => memo('rec:' + group, async () => {
    const f = GROUPS[group];
    const session = await createSession(await fetchBytes(f.rec), { executionProviders: ['wasm'] }, `PaddleOCR lecteur ${group}`);
    const lines = new TextDecoder().decode(await fetchBytes(f.dict)).split('\n').map((l) => l.replace(/\r$/, ''));
    if (lines.length && lines[lines.length - 1] === '') lines.pop(); // fin de fichier, pas un caractère
    console.log(`[MTL] PaddleOCR : lecteur ${group} prêt (${lines.length} caractères)`, session.inputNames, session.outputNames);
    return { session, lines, chars: null, height: REC_H };
  });

  // Les classes du modèle sont : [blanc] + dictionnaire + [espace]. On vérifie que le dictionnaire correspond.
  function charsetFor(rec, classes) {
    if (rec.chars) return rec.chars;
    const n = rec.lines.length;
    if (classes === n + 2) rec.chars = ['', ...rec.lines, ' '];
    else if (classes === n + 1) rec.chars = ['', ...rec.lines];
    else throw new Error(`le dictionnaire ne correspond pas au modèle (${classes} classes pour ${n} caractères)`);
    return rec.chars;
  }

  // ---------- Préparation de l'image (même principe que l'OCR Tesseract) ----------
  function prepare(bitmap, [x0, y0, x1, y1], cjk) {
    const pad = 4;
    const sx = Math.max(0, Math.floor(x0 - pad)), sy = Math.max(0, Math.floor(y0 - pad));
    const sw = Math.min(bitmap.width, Math.ceil(x1 + pad)) - sx;
    const sh = Math.min(bitmap.height, Math.ceil(y1 + pad)) - sy;
    if (sw < 4 || sh < 4) return null;
    const longSide = Math.max(sw, sh);
    let scale = cjk ? (longSide < 300 ? 3 : longSide < 700 ? 2 : 1) : (longSide < 200 ? 3 : longSide < 500 ? 2 : 1);
    scale = Math.min(scale, MAX_SIDE / longSide);
    const w = Math.max(4, Math.round(sw * scale)), h = Math.max(4, Math.round(sh * scale));

    const inner = new OffscreenCanvas(w, h);
    const ictx = inner.getContext('2d', { willReadFrequently: true });
    ictx.imageSmoothingQuality = 'high';
    ictx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, w, h);
    const img = ictx.getImageData(0, 0, w, h);
    MTL_OCR.internals.enhance(img.data, w * h);

    const m = 12;
    const out = new OffscreenCanvas(w + 2 * m, h + 2 * m);
    const octx = out.getContext('2d');
    octx.fillStyle = '#fff';
    octx.fillRect(0, 0, out.width, out.height);
    octx.putImageData(img, m, m);
    return out;
  }

  // ---------- Détection des lignes (DB) ----------
  function detSize(w, h) {
    let r = 1;
    const mn = Math.min(w, h), mx = Math.max(w, h);
    if (mn < DET.minSide) r = DET.minSide / mn;      // les petits extraits sont agrandis
    if (mx * r > DET.maxSide) r = DET.maxSide / mx;  // les grands sont réduits
    const to32 = (v) => Math.max(32, Math.round((v * r) / 32) * 32);
    return [to32(w), to32(h)];
  }

  function detInput(canvas, rw, rh) {
    const c = new OffscreenCanvas(rw, rh);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(canvas, 0, 0, canvas.width, canvas.height, 0, 0, rw, rh);
    const d = ctx.getImageData(0, 0, rw, rh).data;
    const n = rw * rh, f = new Float32Array(3 * n);
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) f[k * n + i] = (d[i * 4 + k] / 255 - MEAN[k]) / STD[k];
    return new ort.Tensor('float32', f, [1, 3, rh, rw]);
  }

  // Carte de probabilité -> boîtes de lignes [x0, y0, x1, y1, score] (rectangles alignés, élargis comme PaddleOCR).
  function dbBoxes(prob, w, h, { thresh, boxThresh, unclip }) {
    const seen = new Uint8Array(w * h), stack = new Int32Array(w * h), boxes = [];
    for (let s = 0; s < w * h; s++) {
      if (seen[s] || prob[s] <= thresh) continue;
      let sp = 0, minx = w, miny = h, maxx = 0, maxy = 0, cnt = 0, sum = 0;
      stack[sp++] = s;
      seen[s] = 1;
      while (sp) {
        const p = stack[--sp], x = p % w, y = (p / w) | 0;
        cnt++;
        sum += prob[p];
        if (x < minx) minx = x;
        if (x > maxx) maxx = x;
        if (y < miny) miny = y;
        if (y > maxy) maxy = y;
        if (x > 0 && !seen[p - 1] && prob[p - 1] > thresh) { seen[p - 1] = 1; stack[sp++] = p - 1; }
        if (x < w - 1 && !seen[p + 1] && prob[p + 1] > thresh) { seen[p + 1] = 1; stack[sp++] = p + 1; }
        if (y > 0 && !seen[p - w] && prob[p - w] > thresh) { seen[p - w] = 1; stack[sp++] = p - w; }
        if (y < h - 1 && !seen[p + w] && prob[p + w] > thresh) { seen[p + w] = 1; stack[sp++] = p + w; }
      }
      const bw = maxx - minx + 1, bh = maxy - miny + 1, score = sum / cnt;
      if (Math.min(bw, bh) < 3 || score < boxThresh) continue;
      const d = (bw * bh * unclip) / (2 * (bw + bh)); // distance d'élargissement de PaddleOCR (aire x ratio / périmètre)
      const x0 = Math.max(0, minx - d), y0 = Math.max(0, miny - d), x1 = Math.min(w, maxx + 1 + d), y1 = Math.min(h, maxy + 1 + d);
      if (Math.min(x1 - x0, y1 - y0) < 5) continue;
      boxes.push([x0, y0, x1, y1, score]);
    }
    return boxes;
  }

  // Ordre de lecture : lignes de haut en bas, puis de gauche à droite dans une même ligne
  function orderRows(boxes) {
    const bs = boxes.map((b) => ({ b, cy: (b[1] + b[3]) / 2, h: b[3] - b[1] })).sort((p, q) => p.cy - q.cy);
    const rows = [];
    for (const it of bs) {
      const row = rows[rows.length - 1];
      if (row && Math.abs(it.cy - row.cy) < 0.5 * Math.min(it.h, row.h)) row.items.push(it);
      else rows.push({ cy: it.cy, h: it.h, items: [it] });
    }
    return rows.map((r) => r.items.sort((p, q) => p.b[0] - q.b[0]).map((it) => it.b));
  }

  // ---------- Lecture d'une ligne (CTC) ----------
  function recInput(canvas, [x0, y0, x1, y1], H) {
    const pad = 2;
    const sx = Math.max(0, Math.floor(x0 - pad)), sy = Math.max(0, Math.floor(y0 - pad));
    const sw = Math.min(canvas.width, Math.ceil(x1 + pad)) - sx, sh = Math.min(canvas.height, Math.ceil(y1 + pad)) - sy;
    if (sw < 2 || sh < 2) return null;
    const vertical = sh >= 1.5 * sw; // ligne verticale : tournée de 90° vers la gauche, comme le fait PaddleOCR
    const lw = vertical ? sh : sw, lh = vertical ? sw : sh;
    const tw = Math.min(REC_MAX_W, Math.max(16, Math.ceil((H * lw) / lh)));
    const c = new OffscreenCanvas(tw, H);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, tw, H);
    ctx.imageSmoothingQuality = 'high';
    if (vertical) {
      ctx.setTransform(0, -H / sw, tw / sh, 0, 0, H);
      ctx.drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
    } else {
      ctx.drawImage(canvas, sx, sy, sw, sh, 0, 0, tw, H);
    }
    const d = ctx.getImageData(0, 0, tw, H).data;
    const n = tw * H, f = new Float32Array(3 * n);
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) f[k * n + i] = (d[i * 4 + k] / 255 - 0.5) / 0.5;
    return new ort.Tensor('float32', f, [1, 3, H, tw]);
  }

  function ctcDecode(data, T, C, chars) {
    let prev = 0, text = '', sum = 0, cnt = 0;
    for (let t = 0; t < T; t++) {
      const o = t * C;
      let best = 0, bp = -1;
      for (let c = 0; c < C; c++) {
        const v = data[o + c];
        if (v > bp) { bp = v; best = c; }
      }
      if (best !== 0 && best !== prev) { text += chars[best] ?? ''; sum += bp; cnt++; }
      prev = best;
    }
    return { text, score: cnt ? sum / cnt : 0 };
  }

  // Lit une ligne. Si le modèle attend une autre hauteur d'image que 48 (certains exports : 32), ort le dit dans
  // son message d'erreur : on lit la hauteur attendue, on la retient pour ce modèle et on recommence une fois.
  async function recognizeLine(rec, canvas, box, signal) {
    throwIfAborted(signal);
    for (let attempt = 0; attempt < 2; attempt++) {
      throwIfAborted(signal);
      const input = recInput(canvas, box, rec.height);
      if (!input) return null;
      try {
        const out = await runSession(rec.session, { [rec.session.inputNames[0]]: input }, signal, 'PaddleOCR ligne');
        throwIfAborted(signal);
        const ot = out[rec.session.outputNames[0]];
        const T = ot.dims[ot.dims.length - 2], C = ot.dims[ot.dims.length - 1];
        return ctcDecode(ot.data, T, C, charsetFor(rec, C));
      } catch (e) {
        if (signal?.aborted) throw e;
        const m = /index:\s*2\s+Got:\s*\d+\s+Expected:\s*(\d+)/i.exec(e?.message || '');
        if (attempt === 0 && m && +m[1] !== rec.height) {
          rec.height = +m[1];
          console.log(`[MTL] PaddleOCR : le lecteur attend des lignes de ${rec.height} px de haut`);
          continue;
        }
        throw e;
      }
    }
    return null;
  }

  // ---------- Une zone de texte ----------
  async function readRegion(bitmap, box, lang, signal) {
    throwIfAborted(signal);
    const group = GROUP_OF[lang];
    const canvas = prepare(bitmap, box, group === 'zhja' || group === 'korean');
    if (!canvas) return { text: '', score: 0, lines: 0 };
    const [det, rec] = await raceSignal(Promise.all([getDet(), getRec(group)]), signal);
    throwIfAborted(signal);

    const [rw, rh] = detSize(canvas.width, canvas.height);
    const dout = await runSession(det, { [det.inputNames[0]]: detInput(canvas, rw, rh) }, signal, 'PaddleOCR détection de lignes');
    throwIfAborted(signal);
    const pt = dout[det.outputNames[0]];
    const H = pt.dims[pt.dims.length - 2], W = pt.dims[pt.dims.length - 1];
    const kx = canvas.width / W, ky = canvas.height / H;
    const boxes = dbBoxes(pt.data, W, H, DET).map(([a, b, c, d, s]) => [a * kx, b * ky, c * kx, d * ky, s]);

    const rows = [];
    const scores = [];
    for (const row of orderRows(boxes)) {
      throwIfAborted(signal);
      const parts = [];
      for (const b of row) {
        throwIfAborted(signal);
        const r = await recognizeLine(rec, canvas, b, signal);
        if (r && r.text.trim()) { parts.push(r.text); scores.push(r.score); }
      }
      if (parts.length) rows.push(parts.join(group === 'zhja' ? '' : ' ')); // pas d'espaces entre caractères chinois ou japonais
    }
    const score = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : 0;
    return { text: MTL_OCR.internals.cleanText(rows.join('\n'), CLEAN_AS[group]), score, lines: rows.length };
  }

  function cancelError() {
    const e = new Error('PaddleOCR annulé');
    e.name = 'AbortError';
    return e;
  }

  function throwIfAborted(signal) {
    if (signal?.aborted) throw cancelError();
  }

  // Attend une promesse partagée (chargement de modèle) sans bloquer la page annulée.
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

  // Même contrat que MTL_OCR.readAll : renvoie { texts, failures, scores, failed }.
  // options : { minConf (0-100), lang: eng fra spa por ita ind tur rus zho jpn kor (vie : lu par Tesseract), direction: 'auto' | 'vertical' | 'horizontal' (japonais), concurrency, signal }
  async function readAll(bitmap, regions, { minConf = 45, lang = 'eng', direction = 'auto', concurrency, signal } = {}) {
    throwIfAborted(signal);
    // Langues que le modèle latin de PaddleOCR ne peut pas écrire (vietnamien) : lues par Tesseract
    if (MTL_LANGS.VIA_TESSERACT.includes(lang)) {
      if (!globalThis.MTL_OCR) throw new Error(`la langue « ${lang} » est lue par Tesseract : le script ocr-local.js n'est pas chargé`);
      return MTL_OCR.readAll(bitmap, regions, { minConf, lang, concurrency, signal });
    }
    if (!LANGS.includes(lang)) lang = 'eng';
    const texts = new Array(regions.length).fill('');
    const scores = new Array(regions.length).fill(0);
    const failed = new Array(regions.length).fill(false);
    let failures = 0, lastError = '';
    const limit = Math.max(1, Math.min(6, Math.floor(Number(concurrency)) || 1));

    await mapLimit(regions, limit, async (region, i) => {
      throwIfAborted(signal);
      try {
        const box = region.box;
        if (lang === 'jpn' && globalThis.MTL_OCR?.internals.modelFor('jpn', direction, box) === 'jpn_vert') {
          const r = await MTL_OCR.readAll(bitmap, [region], { minConf, lang: 'jpn', direction: 'vertical', concurrency: limit, signal });
          throwIfAborted(signal);
          texts[i] = r.texts[0] || '';
          scores[i] = Number(r.scores?.[0]) || 0;
          failed[i] = !!r.failed?.[0];
          failures += r.failures || 0;
          return;
        }
        const t0 = Date.now();
        const r = await readRegion(bitmap, box, lang, signal);
        throwIfAborted(signal);
        const score = Math.max(0, Math.min(100, (Number(r.score) || 0) * 100));
        scores[i] = score;
        const ok = score >= minConf && /[\p{L}\p{N}]/u.test(r.text);
        texts[i] = ok ? r.text : '';
        console.log(`[MTL] OCR PaddleOCR ${lang} (${Math.round(score)} %, ${r.lines} ligne(s), ${Date.now() - t0} ms) :`,
          ok ? r.text : `(ignoré) ${JSON.stringify(r.text)}`);
      } catch (e) {
        if (signal?.aborted) throw e;
        failures++;
        failed[i] = true;
        lastError = e?.message || String(e);
        console.warn('[MTL] OCR PaddleOCR, zone ignorée :', lastError);
      }
    });
    throwIfAborted(signal);
    if (regions.length && failures === regions.length) throw new Error('OCR PaddleOCR : lecture impossible (' + lastError + ')');
    return { texts, failures, scores, failed };
  }

  // Libère les modèles chargés en mémoire (après une suppression des fichiers)
  function reset() {
    for (const p of cache.values()) p.then((v) => (v?.session ?? v)?.release?.()).catch(() => {});
    cache.clear();
  }

  function preload(lang = 'eng', direction = 'auto', limit) {
    if (MTL_LANGS.VIA_TESSERACT.includes(lang)) return globalThis.MTL_OCR ? MTL_OCR.preload(lang, direction, limit) : Promise.resolve();
    if (!LANGS.includes(lang)) lang = 'eng';
    if (lang === 'jpn' && direction !== 'horizontal' && globalThis.MTL_OCR && globalThis.Tesseract) {
      MTL_OCR.preload('jpn', 'vertical', limit).catch(() => {}); // colonnes verticales : Tesseract
    }
    return Promise.all([getDet(), getRec(GROUP_OF[lang])]);
  }

  return { readAll, preload, reset, internals: { dbBoxes, orderRows, ctcDecode, detSize, GROUP_OF } };
})();
