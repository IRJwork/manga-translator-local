// Modèles des lecteurs de texte (PaddleOCR, manga-ocr, données de langue de Tesseract) : téléchargés à la demande
// depuis le popup, vérifiés par empreinte SHA-256, puis gardés dans le stockage privé de l'extension
// (OPFS, ou IndexedDB si le navigateur ne sait pas écrire en flux). Seules des DONNÉES sont téléchargées :
// le code (Tesseract.js, ort) reste dans le paquet.
// Les adresses, tailles et empreintes viennent de ocr-models.manifest.json (généré par tools/make-manifest.mjs).
// Partagé par le moteur (qui télécharge et lit), le popup (qui affiche l'état) et les lecteurs.
globalThis.MTLPACKS ??= (() => {
  const MANIFEST_URL = chrome.runtime.getURL('assets/ocr-models.manifest.json');
  const ORIGINS = ['https://huggingface.co/*', 'https://*.huggingface.co/*', 'https://*.hf.co/*', 'https://raw.githubusercontent.com/*'];
  const TESS_CACHE = 'mtl'; // préfixe des clés dans le cache de Tesseract.js (même valeur que cachePath dans ocr-local.js)

  // Lots : ce dont chaque lecteur a besoin. La liste des fichiers peut dépendre du manifeste (vocabulaire de manga-ocr).
  const PACKS = {
    'paddle-det': { label: 'PaddleOCR · détecteur de lignes', files: ['paddle/det.onnx'] },
    'paddle-latin': { label: 'PaddleOCR · alphabet latin', files: ['paddle/rec-latin.onnx', 'paddle/dict-latin.txt'] },
    'paddle-eslav': { label: 'PaddleOCR · russe', files: ['paddle/rec-eslav.onnx', 'paddle/dict-eslav.txt'] },
    'paddle-zhja': { label: 'PaddleOCR · chinois et japonais', files: ['paddle/rec-zh-ja.onnx', 'paddle/dict-zh-ja.txt'] },
    'paddle-korean': { label: 'PaddleOCR · coréen', files: ['paddle/rec-ko.onnx', 'paddle/dict-ko.txt'] },
    mangaocr: {
      label: 'manga-ocr · japonais',
      files: (m) => ['mangaocr/encoder_model.onnx', 'mangaocr/decoder_model.onnx', m.files['mangaocr/vocab.txt'] ? 'mangaocr/vocab.txt' : 'mangaocr/tokenizer.json']
    },
    'tess-eng': { label: 'Tesseract · anglais', files: ['tesseract/eng.traineddata'] },
    'tess-jpn': { label: 'Tesseract · japonais', files: ['tesseract/jpn.traineddata', 'tesseract/jpn_vert.traineddata'] },
    'tess-kor': { label: 'Tesseract · coréen', files: ['tesseract/kor.traineddata'] },
    'tess-vie': { label: 'Tesseract · vietnamien', files: ['tesseract/vie.traineddata'] }
  };

  // Lots nécessaires pour un lecteur et une langue.
  // Auto et Hybride commencent par le meilleur lecteur local de la langue (les autres lecteurs sont des secours : le
  // popup vérifie leur disponibilité et le moteur les essaie dans l'ordre de AUTO_CHAIN).
  function neededPacks(reader, lang, direction) {
    if (reader === 'auto' || reader === 'hybrid') {
      const chain = globalThis.MTL_LANGS?.autoChain?.(lang) || ['paddle', 'ocr'];
      return neededPacks(chain[0], lang, direction);
    }
    if (reader === 'mangaocr') return ['mangaocr'];
    if (reader === 'ocr') return ['tess-' + (['jpn', 'kor', 'vie'].includes(lang) ? lang : 'eng')];
    if (reader === 'paddle') {
      if (globalThis.MTL_LANGS?.VIA_TESSERACT?.includes(lang)) return ['tess-' + lang]; // langue lue par Tesseract : pas de modèle PaddleOCR
      const ids = ['paddle-det', 'paddle-' + (globalThis.MTL_LANGS?.PADDLE_GROUP[lang] ?? 'latin')];
      if (lang === 'jpn' && direction !== 'horizontal') ids.push('tess-jpn'); // colonnes verticales : confiées à Tesseract
      return ids;
    }
    return [];
  }

  // Tous les lots d'un lecteur (pour afficher ou supprimer ce qui est installé)
  const FAMILY_PREFIX = { paddle: 'paddle-', mangaocr: 'mangaocr', ocr: 'tess-' };
  const family = (reader) => (FAMILY_PREFIX[reader] ? Object.keys(PACKS).filter((id) => id.startsWith(FAMILY_PREFIX[reader])) : []);

  // ---------- Manifeste ----------
  let manifestP;
  const manifest = () => (manifestP ??= fetch(MANIFEST_URL).then(async (r) => {
    if (!r.ok) return { files: {}, absent: true }; // version de développement sans manifeste : seuls les fichiers de lib/ servent
    const m = await r.json();
    if (!m || typeof m.files !== 'object') throw new Error('manifeste invalide');
    return m;
  }).catch((e) => { manifestP = undefined; throw e; }));

  const packFiles = (id, m) => {
    const f = PACKS[id].files;
    return typeof f === 'function' ? f(m) : f;
  };

  // Fichier de développement placé dans assets/models/ (non téléchargé)
  const bundledUrl = (id) => chrome.runtime.getURL(id.startsWith('tesseract/') ? 'assets/models/tesseract/' + id.slice(10) : 'assets/models/' + id);
  // Un fichier est-il réellement dans l'extension ? On lit ses premiers octets : un test HEAD ou le seul code de réponse ne
  // suffisent pas (Firefox peut répondre « 200 OK » pour un fichier absent), il faut recevoir au moins un octet.
  async function probe(url) {
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok || !res.body) return false;
      const reader = res.body.getReader();
      try {
        const { value } = await reader.read();
        return (value?.length ?? 0) > 0;
      } finally {
        reader.cancel().catch(() => {}); // on n'a besoin que du début du fichier
      }
    } catch {
      return false;
    }
  }
  const bundledMemo = new Map();
  const hasBundledFile = (id) => {
    if (!bundledMemo.has(id)) bundledMemo.set(id, probe(bundledUrl(id)));
    return bundledMemo.get(id);
  };

  // Le moteur de Tesseract.js est du CODE : il doit rester dans le paquet (seules ses données de langue se téléchargent).
  // Renvoie la liste des fichiers du moteur qui manquent dans lib/tesseract/.
  const TESS_CODE = ['tesseract.min.js', 'worker.min.js', 'tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js'];
  let codeP;
  const codeMissing = () => (codeP ??= Promise.all(TESS_CODE.map(async (f) => ((await probe(chrome.runtime.getURL('lib/tesseract/' + f))) ? null : 'lib/tesseract/' + f)))
    .then((l) => l.filter(Boolean)));

  const toHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  const fname = (id) => id.replace(/[^A-Za-z0-9._-]/g, '__');

  // ---------- Support 1 : OPFS (écriture en flux) ----------
  const opfsDir = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('mtl-ocr', { create: true });
  const opfs = {
    async readMeta(id) {
      const d = await opfsDir();
      return JSON.parse(await (await (await d.getFileHandle(fname(id) + '.meta.json')).getFile()).text());
    },
    async writeMeta(id, meta) {
      const d = await opfsDir();
      const w = await (await d.getFileHandle(fname(id) + '.meta.json', { create: true })).createWritable();
      await w.write(JSON.stringify(meta));
      await w.close();
    },
    async dropMeta(id) { await (await opfsDir()).removeEntry(fname(id) + '.meta.json').catch(() => {}); },
    async clear(id) {
      const d = await opfsDir();
      await d.removeEntry(fname(id) + '.meta.json').catch(() => {});
      await d.removeEntry(fname(id)).catch(() => {});
    },
    async write(id, stream, signal) { // l'ancien fichier n'est plus considéré installé pendant l'écriture (meta supprimée avant)
      const d = await opfsDir();
      const handle = await d.getFileHandle(fname(id), { create: true });
      const writable = await handle.createWritable();
      await stream.pipeTo(writable, { signal });
      return handle.getFile();
    },
    async getFile(id) { return (await (await opfsDir()).getFileHandle(fname(id))).getFile(); }
  };

  // ---------- Support 2 : IndexedDB (repli) ----------
  const idbOpen = () => new Promise((resolve, reject) => {
    const r = indexedDB.open('mtl-ocr', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('files');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  async function idbRun(mode, fn) {
    const db = await idbOpen();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction('files', mode);
        const req = fn(tx.objectStore('files'));
        tx.oncomplete = () => resolve(req?.result);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  }
  const idb = {
    async readMeta(id) { return (await idbRun('readonly', (s) => s.get('meta:' + id))) ?? null; },
    writeMeta: (id, meta) => idbRun('readwrite', (s) => s.put(meta, 'meta:' + id)),
    dropMeta: (id) => idbRun('readwrite', (s) => s.delete('meta:' + id)),
    async clear(id) { await idb.dropMeta(id).catch(() => {}); await idbRun('readwrite', (s) => s.delete('file:' + id)).catch(() => {}); },
    write: (id, stream) => new Response(stream).blob(), // en mémoire jusqu'à la vérification
    commit: (id, blob) => idbRun('readwrite', (s) => s.put(blob, 'file:' + id)),
    async getFile(id) { return (await idbRun('readonly', (s) => s.get('file:' + id))) ?? null; }
  };

  const OPFS_OK = typeof navigator !== 'undefined' && typeof navigator.storage?.getDirectory === 'function' &&
                  typeof globalThis.FileSystemFileHandle?.prototype?.createWritable === 'function';
  const backend = OPFS_OK ? opfs : idb;

  // ---------- Cache de Tesseract.js ----------
  // Tesseract.js 5.1.1 lit ses données de langue dans IndexedDB (base « keyval-store », table « keyval », clé
  // « <cachePath>/<langue>.traineddata ») avant d'aller les chercher sur le réseau. On y dépose les données vérifiées.
  const kvOpen = () => new Promise((resolve, reject) => {
    const r = indexedDB.open('keyval-store');
    r.onupgradeneeded = () => r.result.createObjectStore('keyval');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  async function kvRun(mode, fn) {
    const db = await kvOpen();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction('keyval', mode);
        const req = fn(tx.objectStore('keyval'));
        tx.oncomplete = () => resolve(req?.result);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  }
  const tessKey = (lang) => `${TESS_CACHE}/${lang}.traineddata`;

  // ---------- Lecture ----------
  // Fichier installé et vérifié ? true ; absent ou différent du manifeste : false ; lecture impossible
  // (stockage occupé, erreur passagère) : null, c'est-à-dire « on ne sait pas » : ce n'est PAS un « absent ».
  // Un « oui » est gardé 60 s en mémoire pour ne pas solliciter le stockage à chaque question du popup.
  const okCache = new Map();
  // Chaque page (moteur, popup, options) a sa propre mémoire mais partage le stockage : quand l'une installe ou supprime,
  // elle prévient les autres, qui oublient ce qu'elles croyaient savoir. (BroadcastChannel marche aussi dans le document
  // offscreen, qui n'a pas accès à chrome.storage.)
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('mtl-ocr-models') : null;
  if (channel) {
    channel.onmessage = () => okCache.clear();
    channel.unref?.(); // sans effet dans un navigateur, évite de retenir un processus Node (tests)
  }
  const tellOthers = () => channel?.postMessage('changed');
  const isMissing = (e) => ['NotFoundError', 'SyntaxError', 'TypeMismatchError'].includes(e?.name); // absent, ou meta illisible
  async function isInstalled(id, entry) {
    if (!entry) return false;
    const c = okCache.get(id);
    if (c && c.sha === entry.sha256 && Date.now() - c.at < 60000) return true;
    try {
      const meta = await backend.readMeta(id);
      if (!meta || meta.sha256 !== entry.sha256 || meta.size !== entry.size) return false;
      const file = await backend.getFile(id);
      if (!file || file.size !== meta.size) return false;
      okCache.set(id, { sha: entry.sha256, at: Date.now() });
      return true;
    } catch (e) {
      return isMissing(e) ? false : null;
    }
  }

  // Octets d'un fichier installé et vérifié, ou null (jamais d'erreur : le lecteur essaie alors assets/models/)
  async function readFile(id) {
    try {
      const m = await manifest();
      let ok = await isInstalled(id, m.files[id]);
      if (ok === null) { // stockage occupé : un second essai avant de renoncer
        await new Promise((r) => setTimeout(r, 300));
        ok = await isInstalled(id, m.files[id]);
      }
      if (ok !== true) return null;
      return new Uint8Array(await (await backend.getFile(id)).arrayBuffer());
    } catch {
      return null;
    }
  }

  // Dépose les données d'une langue dans le cache de Tesseract.js. Renvoie false si elles ne sont pas installées.
  async function ensureTesseract(lang) {
    const bytes = await readFile(`tesseract/${lang}.traineddata`);
    if (!bytes) return false;
    const key = tessKey(lang);
    const cur = await kvRun('readonly', (s) => s.get(key)).catch(() => undefined);
    if (cur && cur.byteLength === bytes.byteLength) return true;
    await kvRun('readwrite', (s) => s.put(bytes, key));
    return true;
  }

  // ---------- État des lots ----------
  async function info(ids) {
    const m = await manifest();
    return Promise.all(ids.map(async (id) => {
      const files = packFiles(id, m);
      const entries = files.map((f) => m.files[f]);
      const known = entries.every(Boolean);
      let installed = known, bundled = true, unsure = false, size = 0;
      for (let i = 0; i < files.length; i++) {
        size += entries[i]?.size ?? 0;
        if (installed) {
          const r = await isInstalled(files[i], entries[i]);
          if (r === null) { unsure = true; installed = false; } else if (!r) installed = false;
        }
        if (bundled && !(await hasBundledFile(files[i]))) bundled = false;
      }
      // absent : pas de manifeste dans l'extension ; unknownFiles : fichiers que le manifeste ne connaît pas
      // unsure : le stockage n'a pas pu être lu (ne pas conclure « non installé »)
      return { id, label: PACKS[id].label, installed, bundled, known, size, unsure, absent: !!m.absent, unknownFiles: files.filter((f, i) => !entries[i]) };
    }));
  }

  // ---------- Téléchargement ----------
  const st = { state: 'idle', packs: [], received: 0, total: 0, current: '', error: '', runs: 0 }; // runs : téléchargements terminés (les pages s'en servent pour relire le stockage)
  let abort = null;
  const busy = () => st.state === 'downloading' || st.state === 'verifying';

  async function downloadFile(id, entry, signal) {
    st.current = id;
    const res = await fetch(entry.url, { signal });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} (${id})`);
    const oldMeta = await backend.readMeta(id).catch(() => null);
    await backend.dropMeta(id).catch(() => {}); // pendant l'écriture, le fichier n'est pas considéré comme installé
    let refused = false;
    try {
      // Empreinte calculée au fil du téléchargement (sha256.js) : pas de relecture du fichier entier en mémoire à la fin,
      // qui gelait la page pendant la « vérification » des gros modèles. Sans sha256.js : ancienne méthode.
      const hasher = globalThis.MTLSha256 ? new MTLSha256() : null;
      let got = 0;
      const counter = new TransformStream({
        transform(chunk, controller) {
          got += chunk.byteLength;
          if (got > entry.size) throw new Error('fichier plus grand que prévu');
          hasher?.update(chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk));
          st.received += chunk.byteLength;
          controller.enqueue(chunk);
        }
      });
      const file = await backend.write(id, res.body.pipeThrough(counter), signal);
      st.state = 'verifying';
      if (file.size !== entry.size || got !== entry.size) { refused = true; throw new Error(`taille différente (${id}) : fichier refusé`); }
      const hash = hasher ? hasher.hex() : toHex(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()));
      if (hash !== entry.sha256) { refused = true; throw new Error(`empreinte SHA-256 différente (${id}) : fichier refusé`); }
      await backend.commit?.(id, file);
      await backend.writeMeta(id, { sha256: hash, size: file.size, source: entry.url, at: Date.now() });
      okCache.set(id, { sha: hash, at: Date.now() });
      st.state = 'downloading';
    } catch (e) {
      okCache.delete(id);
      if (refused) await backend.clear(id).catch(() => {});
      else if (oldMeta) await backend.writeMeta(id, oldMeta).catch(() => {}); // interruption : l'ancien fichier reste utilisable
      throw e;
    }
  }

  async function run(ids, signal) {
    okCache.clear(); // ne jamais se fier à la mémoire pour décider quoi télécharger : on relit le stockage réel
    const m = await manifest();
    const todo = [];
    for (const id of ids) {
      if (!PACKS[id]) throw new Error('lot inconnu : ' + id);
      for (const f of packFiles(id, m)) {
        const e = m.files[f];
        if (!e || !e.url || !e.sha256 || !e.size) throw new Error(`manifeste incomplet : ${f} (lance tools/make-manifest.mjs)`);
        if (!(await isInstalled(f, e)) && !todo.includes(f)) todo.push(f);
      }
    }
    st.total = todo.reduce((n, f) => n + m.files[f].size, 0);
    for (const f of todo) {
      if (!/^https:\/\//.test(m.files[f].url)) throw new Error(`adresse refusée (${f})`); // seul https est accepté
      await downloadFile(f, m.files[f], signal);
    }
    navigator.storage?.persist?.()?.catch(() => {});
  }

  function finish(outcome, err) {
    st.state = outcome === 'error' ? 'error' : 'idle'; // une annulation voulue n'est pas un échec : la bannière revient à la normale
    st.error = outcome === 'error' ? (err?.message || String(err)) : '';
    st.current = '';
    st.runs++;
    tellOthers();
    abort = null;
    globalThis.mtlKeepAlive?.(false);
    api.onEvent?.(outcome);
  }

  // Lance le téléchargement des lots (en arrière-plan : l'avancement se lit avec state())
  function start(ids) {
    if (busy()) return false;
    abort = new AbortController();
    Object.assign(st, { state: 'downloading', packs: [...ids], received: 0, total: 0, current: '', error: '' });
    globalThis.mtlKeepAlive?.(true);
    run(ids, abort.signal).then(() => finish('done'), (e) => finish(e?.name === 'AbortError' ? 'cancel' : 'error', e));
    return true;
  }

  const cancel = () => abort?.abort();
  const state = () => ({ ...st });

  // Supprime les fichiers des lots (et les copies déposées dans le cache de Tesseract.js)
  async function remove(ids) {
    const m = await manifest();
    okCache.clear();
    for (const id of ids) {
      for (const f of packFiles(id, m)) {
        okCache.delete(f);
        await backend.clear(f).catch(() => {});
        if (f.startsWith('tesseract/')) {
          await kvRun('readwrite', (s) => s.delete(tessKey(f.slice(10).replace('.traineddata', '')))).catch(() => {});
        }
      }
    }
    tellOthers();
  }

  const api = { ORIGINS, PACKS, neededPacks, family, invalidate: () => okCache.clear(), codeMissing, manifest, info, readFile, ensureTesseract, start, cancel, state, remove, onEvent: null };
  return api;
})();
