console.log('[MTL] offscreen.js v5.1w chargé');

// ---------- Réglages ----------

const INPUT_SIZE = 640;          // taille d'entrée du détecteur   
const KEEP = new Set([0, 1, 2]); // 0 = contour de bulle, 1 = text_bubble, 2 = text_free
const TALL_RATIO = 1.7;          // hauteur/largeur au-delà de quoi l'image est découpée en tuiles
const TILE_RATIO = 1.4;          // hauteur d'une tuile = largeur × 1.4
const TILE_OVERLAP = 0.2;        // recouvrement entre tuiles                    
const CACHE_VERSION = 'g4';      // à changer si l'algorithme de placement change : invalide le cache disque
const BLOB_CACHE_MAX = 60;       // images pré-téléchargées gardées en mémoire                  // bulles par planche
const BATCH_MAX_H = 2200;        // hauteur maximale d'une planche (px)       
const DETECT_THREADS = 4;        // threads du détecteur (actifs seulement si l'isolation cross-origin est activée)  
const MAX_IMAGE_BYTES = 60e6; // au-delà, l'image est refusée
const MAX_PIXELS = 120e6; 

ort.env.wasm.wasmPaths = chrome.runtime.getURL('lib/onnxruntime-web/');
ort.env.wasm.numThreads = self.crossOriginIsolated ? DETECT_THREADS : 1;
console.log('[MTL] isolation cross-origin :', self.crossOriginIsolated, '→ threads :', ort.env.wasm.numThreads);

// ort-web (wasm) n'est pas réentrant : toutes les créations de session et inférences ONNX du moteur
// (détecteur de bulles, PaddleOCR, manga-ocr, préchargements) passent par ce verrou global unique.
// Sans lui, la détection de la page suivante peut s'exécuter en même temps que l'OCR de la page en cours
// et corrompre la pile wasm (blocage silencieux après quelques pages/chapitres).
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

const IMAGE_TIMEOUT_MS = 90000;  // téléchargement + décodage d'une image
const JOB_TIMEOUT_MS = 15 * 60000; // garde-fou d'une traduction complète (page orpheline, onglet fermé)
const DETECT_TIMEOUT_MS = 5 * 60000; // verrou de détection (une page haute peut avoir plusieurs tuiles)
const LLM_TIMEOUT_TASK_MS = 20 * 60000; // verrou OCR + traduction d'une page

const cache = new Map();   // mémoire : clé courte -> résultat
const pending = new Map(); // traductions en cours : memKey -> { memKey, waiters, ctl, reset, done, promise }
let history = [];          // dernières paires {text, translation}, gardées d'une page à l'autre

// ---------- Utilitaires ----------
const clean = (s) =>
  s.replace(/<think>[\s\S]*?<\/think>/g, '').replace(/^```\w*\n?|```$/g, '').trim();

const blobToDataUrl = (blob) =>
  new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = () => rej(r.error);
    r.readAsDataURL(blob);
  });

// File d'exécution : une tâche à la fois, dans l'ordre d'arrivée.
// Une tâche annulée (page quittée) ou trop longue est abandonnée pour ne pas bloquer les pages suivantes.
function makeLock(label, timeoutMs) {
  let tail = Promise.resolve();
  return (task, signal) => {
    const run = tail.then(async () => {
      throwIfAborted(signal);
      return withTimeout(
        Promise.resolve().then(task),
        timeoutMs,
        `${label} : délai dépassé (${Math.round(timeoutMs / 1000)} s)`,
        signal
      );
    });
    tail = run.catch(() => {});
    return run;
  };
}

async function mapLimit(list, limit, fn) {
  const out = new Array(list.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, list.length) }, async () => {
      while (next < list.length) {
        const i = next++;
        out[i] = await fn(list[i], i);
      }
    })
  );
  return out;
}

function cancelError() {
  const e = new Error('Traduction annulée');
  e.name = 'AbortError';
  return e;
}

function throwIfAborted(signal) {
  if (signal?.aborted) throw cancelError();
}

// Borne une opération (lecture d'image, décodage) sans laisser une promesse en attente pour toujours.
function withTimeout(promise, ms, message, signal) {
  throwIfAborted(signal);
  let timer, onAbort;
  const guard = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
    onAbort = () => reject(cancelError());
    signal?.addEventListener('abort', onAbort, { once: true });
  });
  const p = Promise.resolve(promise);
  p.catch(() => {}); // le garde peut gagner : le rejet tardif de p ne doit pas être non géré
  return Promise.race([p, guard]).finally(() => {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  });
}

// Empreinte courte du glossaire : un glossaire différent donne des traductions différentes dans le cache
const hash32 = (s) => {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
};

// ---------- Réglages avancés (page d'options) : rechargés à chaque page, depuis les réglages envoyés par la page ----------
let OCR_MODE,READER, OCR_MIN_CONF, BATCH_MAX, OCR_CONCURRENCY, CHUNK, MIN_SCORE, LLM_TIMEOUT_MS, CACHE_MAX, DB_MAX_ENTRIES, OCR_LANG, OCR_DIR;
let CROP_SIZE, TEMPERATURE, CONTEXT_LINES, PROMPT_BOOST, TRANSLATE_FREE, FINGERPRINT, ALLOW_LAN, CACHE_DAYS;

function applyAdvanced(raw) {
  const c = MTL.normalize(raw);
  OCR_MODE = c.ocrMode;
  READER = c.reader;
  OCR_MIN_CONF = c.ocrMinConf;
  BATCH_MAX = c.batchMax;
  OCR_CONCURRENCY = c.ocrConcurrency;
  CHUNK = c.chunk;
  MIN_SCORE = c.minScore;
  LLM_TIMEOUT_MS = c.llmTimeoutS * 1000;
  CACHE_MAX = c.cacheMax;
  DB_MAX_ENTRIES = c.dbMax;
  CROP_SIZE = c.cropSize;
  TEMPERATURE = c.temperature;
  CONTEXT_LINES = c.contextLines;
  PROMPT_BOOST = c.promptBoost;
  TRANSLATE_FREE = c.translateFree;
  ALLOW_LAN = c.allowLan;
  CACHE_DAYS = c.cacheDays;
  OCR_LANG = c.ocrLang;
  OCR_DIR = c.ocrJpnDirection;
  // Empreinte des réglages qui changent le résultat : d'autres réglages = une autre entrée de cache
  FINGERPRINT = hash32(JSON.stringify([c.minScore, c.translateFree, c.cropSize, c.temperature, c.ocrMode, c.batchMax, c.chunk, c.contextLines, c.promptBoost, c.reader, c.ocrMinConf, c.ocrLang, c.ocrJpnDirection]));
}
applyAdvanced({});

// ---------- Cache disque (IndexedDB) ----------
let dbP;
function getDb() {
  dbP ??= new Promise((resolve, reject) => {
    const r = indexedDB.open('mtl-cache', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('pages');
    r.onsuccess = () => {
      const db = r.result;
      db.onversionchange = () => { db.close(); dbP = undefined; }; // laisse le popup vider la base
      resolve(db);
    };
    r.onerror = () => { dbP = undefined; reject(r.error); };
  });
  return dbP;
}

function dbGet(key) {
  const raw = (async () => {
    try {
      const db = await getDb();
      return await new Promise((res) => {
        const rq = db.transaction('pages').objectStore('pages').get(key);
        rq.onsuccess = () => res(rq.result);
        rq.onerror = () => res(undefined);
      });
    } catch {
      return undefined;
    }
  })();
  // Base bloquée (ex. vidage en cours) : on ignore le cache plutôt que de bloquer toute la file
  return Promise.race([raw, new Promise((res) => setTimeout(() => res(undefined), 2000))]);
}

async function dbPut(key, value) {
  try {
    const db = await getDb();
    db.transaction('pages', 'readwrite').objectStore('pages').put(value, key);
  } catch { /* cache disque facultatif */ }
}

async function dbPrune() {
  try {
    const db = await getDb();
    const n = await new Promise((res) => {
      const rq = db.transaction('pages').objectStore('pages').count();
      rq.onsuccess = () => res(rq.result);
      rq.onerror = () => res(0);
    });
    if (n > DB_MAX_ENTRIES) {
      db.transaction('pages', 'readwrite').objectStore('pages').clear();
      console.log('[MTL] cache disque purgé (trop volumineux)');
    }
  } catch { /* ignoré */ }
}

// ---------- Téléchargement de l'image ----------
async function sha256(blob) {
  const d = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Adresses d'images autorisées : http(s) ou data:, jamais le réseau local (sauf option), jamais d'identifiants dans l'URL
function isSafeImageUrl(raw) {
  if (raw.startsWith('data:')) return true;
  let u;
  try { u = new URL(raw); } catch { return false; }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) return false;
  if (ALLOW_LAN) return true;
  const h = u.hostname.toLowerCase();
  if (h === 'localhost' || h.startsWith('[') || /\.(local|localhost|internal|lan|home|corp|intranet)$/.test(h)) return false;
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(h);
  if (m) {
    const a = +m[1], b = +m[2];
    if (a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) ||
        (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return false;
  }
  return true;
}

async function fetchBlob(url, signal) {
  if (!isSafeImageUrl(url)) throw new Error('Image refusée : adresse non autorisée');
  throwIfAborted(signal);
  let timedOut = false;
  const ctl = new AbortController();
  const onAbort = () => ctl.abort();
  if (signal?.aborted) ctl.abort();
  else signal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => { timedOut = true; ctl.abort(); }, IMAGE_TIMEOUT_MS);
  try {
    const failed = (e) => {
      if (signal?.aborted) return cancelError();
      if (timedOut) return new Error(`Image inaccessible : délai dépassé (${IMAGE_TIMEOUT_MS / 1000} s)`);
      return new Error(`Image inaccessible : ${e?.message || e}`);
    };
    let res;
    try {
      res = await fetch(url, { signal: ctl.signal });
    } catch (e) {
      throw failed(e);
    }
    if (res.ok) {
      if (Number(res.headers.get('content-length')) > MAX_IMAGE_BYTES) throw new Error('Image refusée : fichier trop volumineux');
      let blob;
      try {
        blob = await res.blob();
      } catch (e) {
        throw failed(e);
      }
      if (blob.size > MAX_IMAGE_BYTES) throw new Error('Image refusée : fichier trop volumineux');
      return blob;
    }
    let host = '';
    try { host = new URL(url).host; } catch { /* adresse non standard */ }
    const server = res.headers.get('server');
    throw new Error(`Image inaccessible (HTTP ${res.status}) ${host}${server ? ` server=${server}` : ''}`);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

async function loadImage(url, signal) {
  const blob = await fetchBlob(url, signal);
  throwIfAborted(signal);
  let bitmap;
  try {
    bitmap = await withTimeout(createImageBitmap(blob), 30000, 'Image illisible : délai dépassé', signal);
  } catch (e) {
    if (e?.name === 'AbortError') throw e;
    throw new Error(`Image illisible : ${e?.message || e}`);
  }
  if (bitmap.width * bitmap.height > MAX_PIXELS) {
    bitmap.close();
    throw new Error('Image refusée : dimensions trop grandes');
  }
  const hash = await sha256(blob);
  throwIfAborted(signal);
  return { bitmap, hash };
}



// ---------- Détection des bulles ----------
// ---------- Modèle de détection : installé par l'utilisateur (voir model.js) ----------
const modelState = { state: 'idle', received: 0, total: 0, error: '' }; // idle | downloading | verifying | error
let dlAbort = null;
let sessionPromise;

async function loadModelBytes() {
  const file = await MTLMODEL.getFile();
  if (file) return new Uint8Array(await file.arrayBuffer());
  try { // modèle embarqué dans le paquet (version de développement)
    const res = await fetch(chrome.runtime.getURL('assets/models/detector.onnx'));
    if (res.ok) return new Uint8Array(await res.arrayBuffer());
  } catch { /* absent */ }
  if (modelState.state === 'downloading' || modelState.state === 'verifying') {
    const pct = modelState.total ? Math.round((modelState.received / modelState.total) * 100) : 0;
    throw new Error(`Téléchargement du modèle de détection en cours (${modelState.state === 'verifying' ? 'vérification' : pct + ' %'})`);
  }
  throw new Error('Modèle de détection absent : ouvre le popup › Télécharger le modèle');
}

function getSession() {
  sessionPromise ??= loadModelBytes()
    .then((bytes) => ortLock(
      () => ort.InferenceSession.create(bytes, { executionProviders: ['wasm'] }),
      { timeoutMs: 120000, label: 'Détecteur ONNX (chargement)' }
    ))
    .then((s) => {
      console.log('[MTL] détecteur chargé', s.inputNames, s.outputNames);
      if (s.inputNames.some((n) => /input_ids|attention_mask/.test(n))) {
        throw new Error(`Le fichier du modèle n'est pas un détecteur d'images (inputs : ${s.inputNames})`);
      }
      return s;
    })
    .catch((e) => {
      sessionPromise = undefined;
      throw e;
    });
  return sessionPromise;
}

// Chrome : le document offscreen prévient le service worker par un message. Firefox : le moteur est dans la même page.
function notifyModelEvent(state) {
  if (globalThis.mtlModelEvent) globalThis.mtlModelEvent(state);
  else chrome.runtime.sendMessage({ type: 'MODEL_EVENT', state }).catch(() => {});
}

MTLPACKS.onEvent = (outcome) => {
  MTL_READERS.reset?.(); // un téléchargement peut rendre disponibles de nouveaux lecteurs (mode Auto)
  notifyModelEvent(outcome);
};

async function startDownload() {
  if (modelState.state === 'downloading' || modelState.state === 'verifying') return;
  dlAbort = new AbortController();
  Object.assign(modelState, { state: 'downloading', received: 0, total: MTLMODEL.APPROX_SIZE, error: '' });
  globalThis.mtlKeepAlive?.(true);
  let outcome = 'error';
  try {
    await MTLMODEL.download({
      signal: dlAbort.signal,
      onProgress: ({ phase, received, total }) => {
        modelState.state = phase === 'verify' ? 'verifying' : 'downloading';
        if (received != null) modelState.received = received;
        if (total) modelState.total = total;
      }
    });
    modelState.state = 'idle';
    sessionPromise = undefined;
    outcome = 'done';
    warmup(); // charge le détecteur tout de suite
  } catch (e) {
    const cancelled = e.name === 'AbortError';
    modelState.state = 'error';
    modelState.error = cancelled ? 'téléchargement annulé' : (e.message || String(e));
    outcome = cancelled ? 'cancel' : 'error';
  } finally {
    dlAbort = null;
    globalThis.mtlKeepAlive?.(false);
    notifyModelEvent(outcome);
  }
}

async function removeModel() {
  const session = await sessionPromise?.catch(() => null);
  await session?.release?.();
  sessionPromise = undefined;
  await MTLMODEL.remove();
  modelState.state = 'idle';
}

const area = ([x0, y0, x1, y1]) => Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
function inter(a, b) {
  const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
  const h = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
  return w > 0 && h > 0 ? w * h : 0;
}

// Fusionne les doublons issus du recouvrement des tuiles (même classe uniquement)
function mergeRegions(list) {
  const kept = [];
  for (const r of [...list].sort((a, b) => area(b.box) - area(a.box))) {
    if (!kept.some((k) => k.cls === r.cls && inter(r.box, k.box) / area(r.box) > 0.6)) kept.push(r);
  }
  return kept;
}

let feedIdx = -1; // ordre des inputs qui fonctionne, mémorisé après le 1er essai

// Détecte sur la bande [sy, sy+sh] ; les boîtes sont renvoyées en coordonnées de l'image entière
async function runDetector(session, bitmap, sy, sh, signal) {
  throwIfAborted(signal);
  const W = bitmap.width;
  const canvas = new OffscreenCanvas(INPUT_SIZE, INPUT_SIZE);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, sy, W, sh, 0, 0, INPUT_SIZE, INPUT_SIZE);
  const { data } = ctx.getImageData(0, 0, INPUT_SIZE, INPUT_SIZE);

  const plane = INPUT_SIZE * INPUT_SIZE;
  const input = new Float32Array(3 * plane); // CHW, RGB, 0..1
  for (let i = 0; i < plane; i++) {
    input[i] = data[i * 4] / 255;
    input[plane + i] = data[i * 4 + 1] / 255;
    input[2 * plane + i] = data[i * 4 + 2] / 255;
  }
  const img = new ort.Tensor('float32', input, [1, 3, INPUT_SIZE, INPUT_SIZE]);
  const size = new ort.Tensor('int64', BigInt64Array.from([BigInt(W), BigInt(sh)]), [1, 2]);

  const [a, b] = session.inputNames;
  const feeds = [{ [a]: size, [b]: img }, { [a]: img, [b]: size }];
  let out;
  if (feedIdx >= 0) {
    out = await ortLock(() => session.run(feeds[feedIdx]), { signal, timeoutMs: 90000, label: 'Détecteur ONNX (inférence)' });
  } else {
    const errors = [];
    for (let i = 0; i < feeds.length && !out; i++) {
      try {
        out = await ortLock(() => session.run(feeds[i]), { signal, timeoutMs: 90000, label: 'Détecteur ONNX (inférence)' });
        feedIdx = i;
      } catch (e) {
        if (signal?.aborted || e?.name === 'AbortError' || /délai dépassé/i.test(e?.message || '')) {
          if (signal?.aborted) throw cancelError();
          throw e;
        }
        errors.push(e.message);
      }
    }
    if (!out) throw new Error(`inputs=[${session.inputNames}] | ${errors.join(' | ')}`);
  }
  throwIfAborted(signal);

  const labels = out.labels.data, boxes = out.boxes.data, scores = out.scores.data;
  const regions = [];
  for (let i = 0; i < scores.length; i++) {
    const cls = Number(labels[i]);
    if (scores[i] < MIN_SCORE || !KEEP.has(cls)) continue;
    const x0 = Math.max(0, boxes[i * 4]), y0 = Math.max(0, boxes[i * 4 + 1]);
    const x1 = Math.min(W, boxes[i * 4 + 2]), y1 = Math.min(sh, boxes[i * 4 + 3]);
    if (x1 - x0 < 12 || y1 - y0 < 12) continue;
    regions.push({ box: [x0, y0 + sy, x1, y1 + sy], cls, score: scores[i] });
  }
  return regions;
}

async function detect(bitmap, signal) {
  throwIfAborted(signal);
  const session = await getSession();
  throwIfAborted(signal);
  const { width: W, height: H } = bitmap;
  let regions = [];

  if (H / W <= TALL_RATIO) {
    regions = await runDetector(session, bitmap, 0, H, signal);
  } else {
    const th = Math.round(W * TILE_RATIO);
    const step = Math.round(th * (1 - TILE_OVERLAP));
    for (let y = 0; ; y += step) {
      throwIfAborted(signal);
      const sy = Math.min(y, H - th);
      regions.push(...(await runDetector(session, bitmap, sy, th, signal)));
      if (sy + th >= H) break;
    }
    regions = mergeRegions(regions);
  }
  return regions;
}

// Ordre de lecture : manga = droite→gauche ; image haute (webtoon) = gauche→droite
function sortReading(regions, W, H) {
  const tall = H / W > TALL_RATIO;
  const band = tall ? W * 0.25 : H * 0.12;
  return regions.sort((a, b) => {
    const ra = Math.round(a.box[1] / band), rb = Math.round(b.box[1] / band);
    return ra - rb || (tall ? a.box[0] - b.box[0] : b.box[0] - a.box[0]);
  });
}

// ---------- Affinage : rattachement aux bulles, zones d'affichage, séparation des voisins, couleurs ----------
const containment = (a, b) => inter(a, b) / Math.max(1, area(a)); // part de a qui se trouve dans b
const union = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];

// Deux zones de texte qui se recouvrent fortement ne forment qu'une seule zone (on garde la plus fiable)
function dedupeTexts(texts) {
  const out = [];
  for (const t of [...texts].sort((a, b) => b.score - a.score)) {
    if (!out.some((k) => inter(t.box, k.box) / Math.min(area(t.box), area(k.box)) > 0.6)) out.push(t);
  }
  return out;
}

// Retire le recouvrement entre zones d'affichage voisines, sans jamais empiéter sur le texte d'origine (core)
function separate(items) {
  const GAP = 2;
  for (let pass = 0; pass < 3; pass++) {
    let changed = false;
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const a = items[i], b = items[j];
        const ox = Math.min(a.render[2], b.render[2]) - Math.max(a.render[0], b.render[0]);
        const oy = Math.min(a.render[3], b.render[3]) - Math.max(a.render[1], b.render[1]);
        if (ox <= 0 || oy <= 0) continue;
        changed = true;
        const horizontal = ox <= oy;                     // on sépare selon l'axe où le recouvrement est le plus faible
        const [lo, hi] = horizontal ? [0, 2] : [1, 3];   // bords concernés (x0/x1 ou y0/y1)
        const ca = (a.render[lo] + a.render[hi]) / 2, cb = (b.render[lo] + b.render[hi]) / 2;
        const [first, second] = ca <= cb ? [a, b] : [b, a];
        const need = (horizontal ? ox : oy) + GAP;
        const room1 = first.render[hi] - first.core[hi];  // jusqu'où le bord lointain de la 1re peut reculer
        const room2 = second.core[lo] - second.render[lo]; // jusqu'où le bord proche de la 2e peut avancer
        let t1 = Math.min(need / 2, Math.max(0, room1));
        const t2 = Math.min(need - t1, Math.max(0, room2));
        t1 = Math.min(need - t2, Math.max(0, room1));     // si la 2e n'a plus de marge, la 1re compense
        first.render[hi] -= t1;
        second.render[lo] += t2;
      }
    }
    if (!changed) break;
  }
}

// Couleur de fond mesurée juste autour du texte (médiane d'un anneau de pixels)
// Couleurs de fond mesurées juste autour du texte (médianes d'un anneau de pixels) : fond uni ou dégradé vertical
function sampleBg(bitmap, [x0, y0, x1, y1]) {
  const m = 3, t = 2; // anneau situé entre 3 et 5 px autour du texte
  const sx = Math.max(0, Math.floor(x0 - m - t)), sy = Math.max(0, Math.floor(y0 - m - t));
  const sw = Math.min(bitmap.width, Math.ceil(x1 + m + t)) - sx;
  const sh = Math.min(bitmap.height, Math.ceil(y1 + m + t)) - sy;
  if (sw < 2 || sh < 2) return { bg: '#fff', fg: '#000' };
  const scale = Math.min(1, 96 / Math.max(sw, sh));
  const cw = Math.max(6, Math.round(sw * scale)), ch = Math.max(6, Math.round(sh * scale));
  const ctx = new OffscreenCanvas(cw, ch).getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, cw, ch);
  const { data } = ctx.getImageData(0, 0, cw, ch);
  const ring = Math.max(1, Math.round(t * scale));
  const all = [[], [], []], top = [[], [], []], bot = [[], [], []];
  const push = (set, i) => { set[0].push(data[i]); set[1].push(data[i + 1]); set[2].push(data[i + 2]); };
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      if (x >= ring && x < cw - ring && y >= ring && y < ch - ring) continue; // intérieur = texte
      const i = (y * cw + x) * 4;
      push(all, i);
      if (y < ring) push(top, i);
      else if (y >= ch - ring) push(bot, i);
    }
  }
  const med = (set) => set.map((a) => a.sort((p, q) => p - q)[a.length >> 1]);
  const css = (c) => `rgb(${c[0]},${c[1]},${c[2]})`;
  const lumOf = (c) => (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255;
  const mid = med(all);
  if (mid.every((v) => v > 236)) return { bg: '#fff', fg: '#000' };
  const a = med(top), b = med(bot);
  const gradient = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > 28
    ? `linear-gradient(${css(a)}, ${css(b)})` : null;
  const lum = gradient ? (lumOf(a) + lumOf(b)) / 2 : lumOf(mid);
  return { bg: css(mid), bg2: gradient, fg: lum > 0.55 ? '#111' : '#fff' };
}

// Zones brutes du détecteur -> zones de lecture (box = texte d'origine) et d'affichage (render)
function refine(regions, bitmap) {
  const { width: W, height: H } = bitmap;
  const bubbles = regions.filter((r) => r.cls === 0);
  const texts = dedupeTexts(regions.filter((r) => r.cls === 1 || (r.cls === 2 && TRANSLATE_FREE)));

  // 1. Chaque texte est rattaché à la plus petite bulle qui le contient
  const byHost = new Map();
  const out = [];
  for (const t of texts) {
    const host = bubbles
      .filter((b) => containment(t.box, b.box) > 0.7)
      .sort((a, b) => area(a.box) - area(b.box))[0];
    if (!host) {
      out.push({ ...t, host: null });
      continue;
    }
    if (!byHost.has(host)) byHost.set(host, []);
    byHost.get(host).push(t);
  }

  // 2. Plusieurs lignes détectées dans la même bulle : une seule zone (si elles sont groupées)
  for (const [host, ts] of byHost) {
    const u = ts.reduce((acc, t) => union(acc, t.box), ts[0].box);
    const sum = ts.reduce((s, t) => s + area(t.box), 0);
    if (ts.length > 1 && area(u) <= 3 * sum) {
      out.push({ box: u, cls: 1, score: Math.max(...ts.map((t) => t.score)), host: host.box });
    } else {
      for (const t of ts) out.push({ ...t, host: ts.length === 1 ? host.box : null });
    }
  }

  // 3. Zone d'affichage : texte + rectangle inscrit de la bulle (~70 %), avec une marge pour masquer les bords du texte
  for (const r of out) {
    if (r.host && area(r.host) > 5 * area(r.box)) r.host = null; // bulle démesurée : ignorée
    let [x0, y0, x1, y1] = r.box;
    if (r.host) {
      const [bx0, by0, bx1, by1] = r.host;
      const cx = (bx0 + bx1) / 2, cy = (by0 + by1) / 2;
      const hw = ((bx1 - bx0) * 0.7) / 2, hh = ((by1 - by0) * 0.7) / 2;
      x0 = Math.max(bx0, Math.min(x0, cx - hw));
      y0 = Math.max(by0, Math.min(y0, cy - hh));
      x1 = Math.min(bx1, Math.max(x1, cx + hw));
      y1 = Math.min(by1, Math.max(y1, cy + hh));
    }
    const pad = Math.min(10, Math.max(2, 0.05 * Math.min(x1 - x0, y1 - y0)));
    r.core = r.box;
    r.render = [Math.max(0, x0 - pad), Math.max(0, y0 - pad), Math.min(W, x1 + pad), Math.min(H, y1 + pad)];
    r.free = r.cls === 2 && !r.host; // texte hors bulle : halo léger pour se fondre dans le dessin
  }

  // 4. Les zones voisines ne se recouvrent plus, puis couleurs de fond
  separate(out);
  for (const r of out) Object.assign(r, sampleBg(bitmap, r.core));
  return out;
}

// ---------- Découpe des bulles ----------
const SHEET_GAP = 34; // bande réservée au numéro, au-dessus de chaque extrait

function cropRect(bitmap, [x0, y0, x1, y1]) {
  const padX = (x1 - x0) * 0.05, padY = (y1 - y0) * 0.05;
  const sx = Math.max(0, x0 - padX), sy = Math.max(0, y0 - padY);
  const sw = Math.min(bitmap.width, x1 + padX) - sx;
  const sh = Math.min(bitmap.height, y1 + padY) - sy;
  const scale = Math.min(3, Math.max(0.5, CROP_SIZE / Math.max(sw, sh))); // agrandit les petits extraits
  return { sx, sy, sw, sh, cw: Math.round(sw * scale), ch: Math.round(sh * scale) };
}

async function crop(bitmap, box) {
  const { sx, sy, sw, sh, cw, ch } = cropRect(bitmap, box);
  const c = new OffscreenCanvas(cw, ch);
  c.getContext('2d').drawImage(bitmap, sx, sy, sw, sh, 0, 0, cw, ch);
  return blobToDataUrl(await c.convertToBlob({ type: 'image/jpeg', quality: 0.92 }));
}

// Planche : plusieurs extraits empilés dans une seule image, chacun précédé de son numéro
async function makeSheet(bitmap, boxes) {
  const rects = boxes.map((b) => cropRect(bitmap, b));
  const W = Math.max(160, ...rects.map((r) => r.cw)) + 12;
  const H = rects.reduce((h, r) => h + SHEET_GAP + r.ch, 0) + 6;
  const c = new OffscreenCanvas(W, H);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = 'bottom';
  ctx.font = 'bold 24px Arial, sans-serif';
  let y = 0;
  rects.forEach((r, i) => {
    ctx.fillStyle = '#d00';
    ctx.fillText(`#${i + 1}`, 6, y + SHEET_GAP - 6);
    ctx.drawImage(bitmap, r.sx, r.sy, r.sw, r.sh, 6, y + SHEET_GAP, r.cw, r.ch);
    ctx.strokeStyle = '#999';
    ctx.beginPath();
    ctx.moveTo(0, y + 1);
    ctx.lineTo(W, y + 1);
    ctx.stroke();
    y += SHEET_GAP + r.ch;
  });
  return blobToDataUrl(await c.convertToBlob({ type: 'image/jpeg', quality: 0.9 }));
}

// Répartit les bulles en planches (indices), en respectant le nombre et la hauteur maximum
function planGroups(bitmap, regions) {
  const groups = [];
  let cur = [], h = 0;
  regions.forEach((r, i) => {
    const ch = cropRect(bitmap, r.box).ch + SHEET_GAP;
    if (cur.length && (cur.length >= BATCH_MAX || h + ch > BATCH_MAX_H)) {
      groups.push(cur);
      cur = [];
      h = 0;
    }
    cur.push(i);
    h += ch;
  });
  if (cur.length) groups.push(cur);
  return groups;
}

// ---------- LM Studio et Ollama ----------
const serverLabel = (s) => (/:11434\b/.test(s.baseUrl) ? 'Ollama' : 'LM Studio');

async function chat(settings, body, signal) {
  const label = serverLabel(settings);
  throwIfAborted(signal);
  const ctl = new AbortController();
  const onAbort = () => ctl.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; ctl.abort(); }, LLM_TIMEOUT_MS);
  const timeoutError = () => new Error(`${label} : délai dépassé (${LLM_TIMEOUT_MS / 1000} s)`);
  try {
    let res;
    try {
      res = await fetch(`${settings.baseUrl.replace(/\/$/, '')}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...(settings.model && { model: settings.model }), temperature: TEMPERATURE, ...body }),
        signal: ctl.signal
      });
    } catch (e) {
      if (signal?.aborted) throw cancelError();
      throw timedOut || e.name === 'AbortError' ? timeoutError() : new Error(`${label} injoignable : ${e.message}`);
    }
    if (!res.ok) throw new Error(`${label} : HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
    const data = await res.json();
    throwIfAborted(signal);
    return clean(data.choices?.[0]?.message?.content ?? '');
  } catch (e) {
    if (signal?.aborted) throw cancelError();
    throw timedOut || e.name === 'AbortError' ? timeoutError() : e;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

// OCR d'une seule bulle
async function ocr(settings, dataUrl, signal) {
  const text = await chat(settings, {
    max_tokens: 300,
    messages: [{
      role: 'user',
      content: [
        {
          type: 'text',
          text: "Transcris exactement le texte écrit dans cette bulle de manga, sans le traduire ni le commenter. " +
                "Réponds uniquement avec le texte. S'il n'y a aucun texte lisible, réponds EMPTY."
        },
        { type: 'image_url', image_url: { url: dataUrl } }
      ]
    }]
  }, signal);
  return text === 'EMPTY' ? '' : text;
}

// OCR de plusieurs bulles en une seule requête (planche numérotée)
async function ocrSheet(settings, sheetUrl, n, signal) {
  const content = await chat(settings, {
    max_tokens: 150 * n + 80,
    messages: [{
      role: 'user',
      content: [
        {
          type: 'text',
          text: `Cette image contient ${n} extraits de bulles de manga, numérotés de #1 à #${n} (numéro en rouge au-dessus de chaque extrait). ` +
                `Pour chaque extrait, transcris exactement le texte écrit, sans le traduire ni le commenter ("" s'il n'y a aucun texte lisible). ` +
                `Réponds uniquement en JSON.`
        },
        { type: 'image_url', image_url: { url: sheetUrl } }
      ]
    }],
    response_format: {
      type: 'json_schema',
      json_schema: {
        name: 'ocr',
        strict: true,
        schema: {
          type: 'object',
          properties: {
            items: {
              type: 'array',
              items: {
                type: 'object',
                properties: { n: { type: 'integer' }, text: { type: 'string' } },
                required: ['n', 'text']
              }
            }
          },
          required: ['items']
        }
      }
    }
  }, signal);
  const json = content.match(/\{[\s\S]*\}/)?.[0];
  if (!json) throw new Error('planche illisible : ' + content.slice(0, 80));
  const items = JSON.parse(json).items ?? [];
  return new Map(items.filter((t) => Number.isInteger(t.n)).map((t) => [t.n, String(t.text ?? '').trim()]));
}

// "LM Studio ne répond plus" : on remonte l'erreur. Toute autre erreur reste locale à la bulle ou à la planche.
const isAvailabilityError = (e) => /injoignable|délai dépassé/i.test(e.message);

// Mode Hybride : une bulle lue par l'OCR local sous ce seuil de confiance (%), vide ou en échec est relue par le modèle.
const HYBRID_MIN_SCORE = 70;

// Lecture par le modèle vision d'une sélection de bulles (indices d'origine dans `regions`).
// Renvoie { texts: Map(index -> texte), failed: Set(index), lastError }.
async function readVision(settings, bitmap, regions, idxs, signal) {
  const texts = new Map();
  const failed = new Set();
  const singles = [];
  let lastError = '';

  if (OCR_MODE === 'batch' && idxs.length > 1) {
    const sub = idxs.map((i) => regions[i]);
    await mapLimit(planGroups(bitmap, sub), OCR_CONCURRENCY, async (localIdxs) => {
      throwIfAborted(signal);
      try {
        const sheet = await makeSheet(bitmap, localIdxs.map((k) => sub[k].box));
        throwIfAborted(signal);
        const got = await ocrSheet(settings, sheet, localIdxs.length, signal);
        throwIfAborted(signal);
        localIdxs.forEach((k, j) => {
          const ri = idxs[k];
          if (got.has(j + 1)) texts.set(ri, got.get(j + 1));
          else singles.push(ri); // le modèle a oublié ce numéro
        });
      } catch (e) {
        if (signal?.aborted) throw e;
        if (isAvailabilityError(e)) throw e;
        console.warn('[MTL] planche refusée, repli bulle par bulle :', e.message);
        singles.push(...localIdxs.map((k) => idxs[k]));
      }
    });
  } else {
    singles.push(...idxs);
  }

  if (singles.length) {
    console.log(`[MTL] OCR bulle par bulle : ${singles.length}`);
    await mapLimit(singles, OCR_CONCURRENCY, async (ri) => {
      throwIfAborted(signal);
      try {
        const dataUrl = await crop(bitmap, regions[ri].box);
        throwIfAborted(signal);
        const text = await ocr(settings, dataUrl, signal);
        texts.set(ri, text);
      } catch (e) {
        if (signal?.aborted) throw e;
        if (isAvailabilityError(e)) throw e;
        failed.add(ri);
        lastError = e.message;
        console.warn('[MTL] bulle ignorée :', e.message);
      }
    });
  }
  throwIfAborted(signal);
  return { texts, failed, lastError };
}

// Mode Hybride : OCR local (meilleur lecteur disponible, comme Auto), puis relecture Vision des bulles vides,
// en échec ou peu sûres (confiance locale < HYBRID_MIN_SCORE). Si l'OCR local est indisponible ou échoue,
// toutes les bulles passent par le modèle : le mode reste utilisable même sans modèle local installé.
async function ocrHybrid(settings, bitmap, regions, signal) {
  const n = regions.length;
  const texts = new Array(n).fill('');
  const scores = new Array(n).fill(0);
  const failed = new Array(n).fill(false);
  let localError = '';
  try {
    const r = await MTL_READERS.readAll('auto', bitmap, regions, {
      minConf: OCR_MIN_CONF, lang: OCR_LANG, direction: OCR_DIR, concurrency: OCR_CONCURRENCY, signal
    });
    throwIfAborted(signal);
    for (let i = 0; i < n; i++) {
      texts[i] = r.texts?.[i] || '';
      scores[i] = Number(r.scores?.[i]) || 0;
      failed[i] = !!r.failed?.[i];
    }
  } catch (e) {
    if (signal?.aborted || e?.name === 'AbortError') throw e;
    localError = e?.message || String(e);
    console.warn('[MTL] OCR local (hybride) indisponible, relecture Vision :', localError);
  }

  const retry = [];
  for (let i = 0; i < n; i++) {
    if (!texts[i] || failed[i] || scores[i] < HYBRID_MIN_SCORE) retry.push(i);
  }
  if (!retry.length) return { texts, failures: 0, scores, failed };

  console.log(`[MTL] Hybride : relecture Vision de ${retry.length}/${n} bulle(s)` + (localError ? ' (OCR local indisponible)' : ''));
  const vr = await readVision(settings, bitmap, regions, retry, signal);
  for (const i of retry) {
    const vt = vr.texts.has(i) ? vr.texts.get(i) : '';
    if (vt) { // le modèle a lu quelque chose : il remplace la lecture locale douteuse
      texts[i] = vt;
      failed[i] = false;
    } else if (texts[i]) { // le modèle n'a rien donné (EMPTY ou erreur) : on garde le texte local
      failed[i] = false;
    } else { // rien du tout : échec seulement si la lecture Vision a échoué (une page vide n'est pas une panne)
      failed[i] = vr.failed.has(i);
    }
  }
  const failures = failed.filter(Boolean).length;
  if (failures && texts.every((t) => !t)) {
    throw new Error(`${serverLabel(settings)} : lecture impossible (${(vr.lastError || localError || 'erreur').slice(0, 120)})`);
  }
  return { texts, failures, scores, failed };
}

// Lit toutes les bulles d'une page :
//   vision : par planches, avec repli bulle par bulle
//   auto / hybrid : OCR local (Auto), avec relecture Vision des bulles douteuses en Hybride
//   autres lecteurs locaux : lecture directe
// Renvoie aussi le nombre de bulles dont la lecture a échoué (un résultat avec échecs n'est pas mémorisé).
async function ocrAll(settings, bitmap, regions, signal) {
  throwIfAborted(signal);
  if (READER === 'hybrid') return ocrHybrid(settings, bitmap, regions, signal);
  if (READER === 'auto' || READER !== 'vision') {
    return MTL_READERS.readAll(READER, bitmap, regions, {
      minConf: OCR_MIN_CONF, lang: OCR_LANG, direction: OCR_DIR, concurrency: OCR_CONCURRENCY, signal
    });
  }
  const got = await readVision(settings, bitmap, regions, regions.map((_, i) => i), signal);
  const texts = new Array(regions.length).fill('');
  for (const [i, text] of got.texts) texts[i] = text;
  const failures = got.failed.size;

  // Aucune bulle lue ET des erreurs : LM Studio ne fonctionne pas (modèle absent, refus…), ce n'est pas une page vide
  if (failures && texts.every((t) => !t)) {
    throw new Error(`${serverLabel(settings)} : lecture impossible (${(got.lastError || '').slice(0, 120)})`);
  }
  return { texts, failures };
}

// Renforcement du prompt (désactivable dans les options) : consignes ajoutées au même appel et contexte borné.
// Aucun appel supplémentaire au modèle ; désactivé, le prompt et le contexte restent ceux d'origine.
const BOOST_CONTEXT_CHARS = 1600;       // taille maximale du JSON "previous" envoyé
const BOOST_CONTEXT_ITEM_CHARS = 320;  // troncature d'un texte ou d'une traduction dans le contexte
const BOOST_RULES =
  `\nRègles renforcées :\n` +
  `- Traduis chaque élément de "items" exactement une fois, dans l'ordre, sans traduire ni recopier "previous".\n` +
  `- Reprends les noms, termes, pronoms et registres déjà choisis dans "previous" et le glossaire.\n` +
  `- Corrige seulement les erreurs d'OCR évidentes grâce au contexte, sans inventer de contenu ni ajouter de note.\n` +
  `- Reste concis et naturel pour que la traduction tienne dans la bulle.\n`;

function promptContext(previous) {
  if (!PROMPT_BOOST) return previous;
  const out = [];
  let used = 2; // []
  for (let i = previous.length - 1; i >= 0; i--) {
    const p = previous[i] || {};
    const entry = {
      text: String(p.text ?? '').slice(0, BOOST_CONTEXT_ITEM_CHARS),
      translation: String(p.translation ?? '').slice(0, BOOST_CONTEXT_ITEM_CHARS)
    };
    if (!entry.text || !entry.translation) continue;
    const size = JSON.stringify(entry).length + (out.length ? 1 : 0);
    if (out.length && used + size > BOOST_CONTEXT_CHARS) break;
    out.unshift(entry);
    used += size;
    if (used >= BOOST_CONTEXT_CHARS) break;
  }
  return out;
}

async function translateChunk(settings, chunk, previous, signal) {
  const notes = (settings.glossary || '').trim().slice(0, 1500);
  const content = await chat(settings, {
    max_tokens: Math.min(2500, 100 * chunk.length + 120), // évite une génération sans fin
    messages: [
      {
        role: 'system',
        content:
          `Tu es un traducteur de manga professionnel. Tu reçois du JSON : "previous" = dernières répliques déjà traduites ` +
          `(contexte uniquement, ne les retraduis pas) et "items" = textes à traduire, dans l'ordre de lecture. ` +
          `Traduis chaque item en ${settings.targetLang} de façon naturelle et concise (ça doit tenir dans une bulle), ` +
          `en gardant la cohérence des noms, du ton et des pronoms. Corrige les erreurs d'OCR évidentes grâce au contexte. ` +
          (PROMPT_BOOST ? BOOST_RULES : '') +
          (notes ? `Consignes et glossaire du lecteur, à respecter strictement :\n${notes}\n` : '') +
          `Réponds uniquement en JSON.`
      },
      {
        role: 'user',
        content: JSON.stringify({ previous: promptContext(previous), items: chunk.map(({ id, text }) => ({ id, text })) })
      }
    ],
    response_format: {
      type: 'json_schema',
      json_schema: {
        name: 'translations',
        strict: true,
        schema: {
          type: 'object',
          properties: {
            translations: {
              type: 'array',
              items: {
                type: 'object',
                properties: { id: { type: 'integer' }, translation: { type: 'string' } },
                required: ['id', 'translation']
              }
            }
          },
          required: ['translations']
        }
      }
    }
  }, signal);
  const json = content.match(/\{[\s\S]*\}/)?.[0];
  if (!json) throw new Error('Traduction illisible : ' + content.slice(0, 120));
  const list = JSON.parse(json).translations ?? [];
  const ids = new Set(chunk.map((c) => c.id));
  const byId = list.every((t) => ids.has(t.id));
  // Si le modèle renumérote (1, 2, 3…), on retombe sur l'ordre des éléments
  return new Map(
    list.map((t, i) => [byId ? t.id : chunk[i]?.id, String(t.translation)]).filter(([id]) => id !== undefined)
  );
}

async function translateAll(settings, items, signal) {
  const result = new Map();
  for (let i = 0; i < items.length; i += CHUNK) {
    throwIfAborted(signal);
    const chunk = items.slice(i, i + CHUNK);
    const map = await translateChunk(settings, chunk, (CONTEXT_LINES ? history.slice(-CONTEXT_LINES) : []), signal); // contexte : 6 dernières répliques
    throwIfAborted(signal);
    for (const it of chunk) {
      if (!map.has(it.id)) continue;
      result.set(it.id, map.get(it.id));
      history.push({ text: it.text, translation: map.get(it.id) });
    }
    history = history.slice(-Math.max(10, CONTEXT_LINES));
  }
  return result;
}

// ---------- Pipeline ----------
// Boîte en pixels -> 0..1000 (la zone d'affichage est déjà agrandie et séparée de ses voisines)
function toNorm([x0, y0, x1, y1], { width: W, height: H }) {
  const n = (v, max) => Number(Math.max(0, Math.min(1000, (v / max) * 1000)).toFixed(2));
  return [n(x0, W), n(y0, H), n(x1, W), n(y1, H)];
}

function remember(key, result, t0) {
  cache.set(key, result);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
  console.log(`[MTL] ${result.bubbles.length} bulle(s) en ${((performance.now() - t0) / 1000).toFixed(1)} s`);
  return result;
}

const detectLock = makeLock('Détection', DETECT_TIMEOUT_MS); // étape 1 : détection (CPU)
const llmLock = makeLock('OCR et traduction', LLM_TIMEOUT_TASK_MS); // étape 2 : OCR + traduction (LM Studio), dans l'ordre des pages

// Repli si l'affinage échoue : zones de texte seules, légèrement agrandies, sans contour de bulle
function rawZones(regions, { width: W, height: H }) {
  return regions.filter((r) => r.cls !== 0).map((r) => {
    const [x0, y0, x1, y1] = r.box;
    const p = Math.min(8, 0.04 * Math.min(x1 - x0, y1 - y0) + 2);
    return {
      ...r, host: null, core: r.box, free: r.cls === 2, bg: '#fff', fg: '#000',
      render: [Math.max(0, x0 - p), Math.max(0, y0 - p), Math.min(W, x1 + p), Math.min(H, y1 + p)]
    };
  });
}

// Résultat renvoyé mais non mémorisé (vide, partiel ou obtenu après des erreurs)
function finish(result, t0) {
  console.log(`[MTL] ${result.bubbles.length} bulle(s) en ${((performance.now() - t0) / 1000).toFixed(1)} s (non mémorisé)`);
  return result;
}

// ---------- Tâches de traduction, annulation et demandes en attente ----------
// pending : clé mémoire -> tâche en cours { memKey, ctl, waiters, reset, done, promise }
// requests : reqId -> { reqId, job, owner, clientId, reply } (une page peut annuler sa demande)
// Un même travail demandé deux fois est partagé ; il n'est annulé que lorsque plus aucune demande ne l'attend.
function abortJob(job, reason) {
  if (!job.reason) job.reason = reason || 'Traduction annulée';
  try { job.ctl.abort(); } catch { /* déjà annulé */ }
  if (pending.get(job.memKey) === job) pending.delete(job.memKey);
}

function getJob(url, settings, reset, keyHint) {
  applyAdvanced(settings.advanced);
  const gh = hash32(settings.glossary || '');
  const useDisk = !settings.incognito && CACHE_DAYS > 0; // jamais de cache disque en navigation privée
  const memKey = `${settings.targetLang}|${gh}|${FINGERPRINT}|${keyHint || url}`;
  if (cache.has(memKey)) {
    if (reset) history = []; // nouveau chapitre même si la page vient du cache mémoire
    return { memKey, result: cache.get(memKey) };
  }
  const existing = pending.get(memKey);
  if (existing && !existing.done) {
    // Vidage immédiat : la tâche en cours a peut-être déjà passé son propre contrôle de reset.
    if (reset) { history = []; existing.reset = true; }
    return { memKey, job: existing };
  }
  if (READER !== 'vision') MTL_READERS.preload(READER, OCR_LANG, OCR_DIR, OCR_CONCURRENCY); // charge le moteur pendant la détection

  const job = {
    memKey, ctl: new AbortController(), waiters: new Set(), reset: !!reset,
    done: false, reason: '', timer: 0, promise: null
  };
  job.timer = setTimeout(() => abortJob(job, 'Traduction abandonnée : délai dépassé'), JOB_TIMEOUT_MS);
  job.promise = runJob(job, url, settings, gh, useDisk)
    .catch((e) => {
      if (e?.name === 'AbortError' && job.reason) {
        const err = new Error(job.reason);
        err.cancelled = true;
        throw err;
      }
      throw e;
    })
    .finally(() => {
      job.done = true;
      clearTimeout(job.timer);
      if (pending.get(memKey) === job) pending.delete(memKey);
      globalThis.mtlKeepAlive?.(false);
    });
  job.promise.catch(() => {}); // lu par les demandeurs ; évite un rejet non géré s'il n'y en a plus
  pending.set(memKey, job);
  return { memKey, job };
}

async function runJob(job, url, settings, gh, useDisk) {
  const signal = job.ctl.signal;
  const t0 = performance.now();
  globalThis.mtlKeepAlive?.(true); // Firefox : garde la page d'arrière-plan éveillée pendant la traduction
  const imgP = loadImage(url, signal); // Le téléchargement démarre tout de suite, hors du verrou de détection
  imgP.catch(() => {});
  let bitmap, dbKey, stored;
  try {
    const img = await imgP;
    throwIfAborted(signal);
    bitmap = img.bitmap;

    const regions = await detectLock(async () => {
      throwIfAborted(signal);
      dbKey = `${CACHE_VERSION}|${settings.targetLang}|${settings.model || 'auto'}|${gh}|${FINGERPRINT}|${img.hash}`;
      stored = useDisk ? await dbGet(dbKey) : undefined;
      throwIfAborted(signal);
      if (stored && Date.now() - (stored.savedAt ?? 0) > CACHE_DAYS * 86400000) stored = undefined; // entrée trop ancienne
      if (stored && !stored.bubbles?.length) stored = undefined; // un résultat vide n'est jamais une réponse fiable
      if (stored) return [];                                       // déjà traduite lors d'une lecture précédente
      const ratio = bitmap.width / bitmap.height;
      if (bitmap.width < 300 || bitmap.height < 200 || ratio > 4) return null; // placeholder, icône, bandeau…
      const raw = await detect(bitmap, signal);
      throwIfAborted(signal);
      let zones;
      try {
        zones = refine(raw, bitmap);
      } catch (e) {
        console.warn('[MTL] affinage ignoré, zones brutes utilisées :', e);
        zones = rawZones(raw, bitmap);
      }
      return sortReading(zones, bitmap.width, bitmap.height);
    }, signal);
    throwIfAborted(signal);

    if (stored) {
      console.log('[MTL] cache disque ✔');
      return remember(job.memKey, stored, t0);
    }
    if (!regions) return remember(job.memKey, { bubbles: [], skipped: true }, t0);
    console.log(`[MTL] détection : ${regions.length} zone(s) en ${((performance.now() - t0) / 1000).toFixed(1)} s`);
    if (!regions.length) return finish({ bubbles: [] }, t0); // page sans texte : pas mémorisée

    const out = await llmLock(async () => {
      throwIfAborted(signal);
      if (job.reset) { history = []; job.reset = false; } // nouveau chapitre ou nouvelle lecture
      console.log(`[MTL] → LM Studio (OCR ${OCR_MODE})`);
      const { texts, failures } = await ocrAll(settings, bitmap, regions, signal);
      throwIfAborted(signal);
      const items = [];
      regions.forEach((r, i) => {
        if (texts[i]) items.push({ ...r, id: items.length, text: texts[i] });
      });
      if (!items.length) return { bubbles: [], reliable: false };

      const translations = await translateAll(settings, items, signal);
      throwIfAborted(signal);
      const bubbles = items
        .filter((it) => translations.has(it.id))
        .map((it) => ({
          box: toNorm(it.render, bitmap),
          translation: translations.get(it.id),
          bg: it.bg,
          bg2: it.bg2,
          fg: it.fg,
          free: it.free
        }));
      return { bubbles, reliable: failures === 0 && bubbles.length === items.length };
    }, signal);
    throwIfAborted(signal);

    const result = { bubbles: out.bubbles };
    // On ne mémorise que les résultats complets et non vides
    if (out.reliable && result.bubbles.length) {
      if (useDisk) dbPut(dbKey, { ...result, savedAt: Date.now() });
      return remember(job.memKey, result, t0);
    }
    return finish(result, t0);
  } finally {
    bitmap?.close();
  }
}

// Demandes reçues (par requête de page) : permet d'annuler immédiatement une page quittée ou dépassée.
const requests = new Map(); // reqId -> { reqId, job, owner, clientId, reply }
const lastClients = new Map(); // onglet+cadre -> dernier clientId vu (une page rechargée annule les tâches de l'ancienne)
let anonReq = 0;

function ownerOf(sender, clientId) {
  const tab = sender?.tab?.id;
  return tab != null ? `tab:${tab}:${sender.frameId ?? 0}` : `client:${clientId || 'anon'}`;
}

function cancelRequest(reqId, reason) {
  const r = requests.get(reqId);
  if (!r) return;
  requests.delete(reqId);
  r.reply({ ok: false, error: reason, cancelled: true });
  const job = r.job;
  if (!job || job.done) return;
  job.waiters.delete(reqId);
  if (!job.waiters.size) abortJob(job, reason); // plus personne n'attend ce travail
}

function cancelWhere(pred, reason) {
  for (const r of [...requests.values()]) if (pred(r)) cancelRequest(r.reqId, reason);
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'OFFSCREEN_TRANSLATE') {
    const owner = ownerOf(sender, msg.clientId);
    if (msg.clientId) {
      const prev = lastClients.get(owner);
      if (prev && prev !== msg.clientId) cancelWhere((r) => r.owner === owner, 'Page rechargée');
      lastClients.set(owner, msg.clientId);
    }
    const reqId = msg.reqId || `auto:${++anonReq}`;
    if (requests.has(reqId)) cancelRequest(reqId, 'Demande remplacée');
    let replied = false;
    const reply = (payload) => {
      if (replied) return;
      replied = true;
      requests.delete(reqId);
      try { sendResponse(payload); } catch { /* page fermée */ }
    };
    // Promise.resolve().then : même une exception synchrone produit toujours une réponse
    Promise.resolve().then(() => {
      const found = getJob(msg.url, msg.settings || {}, msg.reset, msg.key);
      if ('result' in found) return reply({ ok: true, ...found.result });
      const job = found.job;
      job.waiters.add(reqId);
      requests.set(reqId, { reqId, job, owner, clientId: msg.clientId || '', reply });
      job.promise.then(
        (r) => { job.waiters.delete(reqId); reply({ ok: true, ...r }); },
        (e) => {
          job.waiters.delete(reqId);
          if (e?.name !== 'AbortError' && !e?.cancelled) console.error('[MTL]', e);
          reply({ ok: false, error: e?.message || String(e) });
        }
      );
    }).catch((e) => {
      console.error('[MTL]', e);
      reply({ ok: false, error: e?.message || String(e) });
    });
    return true;
  }
  if (msg.type === 'OFFSCREEN_CANCEL') {
    cancelRequest(msg.reqId, 'Traduction annulée (page quittée)');
    sendResponse({ ok: true });
    return;
  }
  if (msg.type === 'OFFSCREEN_CANCEL_CLIENT') {
    if (msg.clientId) {
      cancelWhere((r) => r.clientId === msg.clientId, 'Page quittée');
      const owner = ownerOf(sender, msg.clientId);
      if (lastClients.get(owner) === msg.clientId) lastClients.delete(owner);
    }
    sendResponse({ ok: true });
    return;
  }
  if (msg.type === 'PURGE_CACHE') {
    cache.clear();
    history = [];
    sendResponse({ ok: true });
    return;
  }
  if (msg.type === 'MODEL_STATUS') {
    MTLMODEL.info().then((i) => sendResponse({ ...modelState, ...i }));
    return true;
  }
  if (msg.type === 'MODEL_DOWNLOAD') {
    startDownload();
    sendResponse({ ok: true });
    return;
  }
  if (msg.type === 'PACK_STATE') { sendResponse(MTLPACKS.state()); return; }
  if (msg.type === 'PACK_DOWNLOAD') { MTLPACKS.start(msg.packs || []); sendResponse({ ok: true }); return; }
  if (msg.type === 'PACK_CANCEL') { MTLPACKS.cancel(); sendResponse({ ok: true }); return; }
    if (msg.type === 'PACK_RESET') {
    globalThis.MTL_PADDLE?.reset();
    globalThis.MTL_MANGAOCR?.reset();
    globalThis.MTL_OCR?.reset();
    MTL_READERS.reset?.();
    sendResponse({ ok: true });
    return;
  }
  if (msg.type === 'MODEL_CANCEL') {
    dlAbort?.abort();
    sendResponse({ ok: true });
    return;
  }
  if (msg.type === 'MODEL_WARMUP') {
    sessionPromise = undefined;
    warmup();
    sendResponse({ ok: true });
    return;
  }
  if (msg.type === 'MODEL_DELETE') {
    removeModel()
      .then(() => sendResponse({ ok: true }))
      .catch((e) => sendResponse({ ok: false, error: e.message }));
    return true;
  }
});

self.addEventListener('unhandledrejection', (e) => console.error('[MTL] rejet non géré :', e.reason));

// Préchauffage : charge le modèle et fait une première inférence à vide
async function warmup() {
  let bmp;
  try {
    const session = await getSession();
    const c = new OffscreenCanvas(INPUT_SIZE, INPUT_SIZE);
    c.getContext('2d').fillRect(0, 0, 8, 8);
    bmp = await createImageBitmap(c);
    await detectLock(() => runDetector(session, bmp, 0, INPUT_SIZE));
    console.log('[MTL] détecteur prêt');
  } catch (e) {
    console.warn('[MTL] préchauffage :', e.message);
  } finally {
    bmp?.close();
  }
}

// Chrome : le document offscreen charge le détecteur dès sa création. Firefox : l'arrière-plan l'appelle à la demande
// (une page d'événements est déchargée après un moment d'inactivité et rechargée au message suivant).
let engineAwake = false;
globalThis.engineWake = () => {
  if (!engineAwake) {
    engineAwake = true;
    dbPrune();
  }
  if (!sessionPromise) warmup();
};
if (!globalThis.MTL_EVENT_PAGE) globalThis.engineWake();