// Modèle de détection de bulles : téléchargé une seule fois, vérifié par empreinte SHA-256, puis gardé dans le
// stockage privé de l'extension (OPFS, ou IndexedDB si le navigateur ne sait pas écrire en flux).
// Partagé par le moteur de traduction, le popup et la page d'options.
globalThis.MTLMODEL ??= (() => {
  const SOURCE = 'https://huggingface.co/ogkalu/comic-text-and-bubble-detector/resolve/main/detector.onnx';
  const SHA256 = '065744e91c0594ad8663aa8b870ce3fb27222942eded5a3cc388ce23421bd195';
  const APPROX_SIZE = 168481531; // taille indicative (barre de progression)
  const MAX_SIZE = 220e6;        // au-delà : fichier refusé
  const FILE = 'detector.onnx';
  const META = 'detector.meta.json'; // écrit seulement après vérification : sans lui, le fichier n'est pas considéré comme installé
  const ORIGINS = ['https://huggingface.co/*', 'https://*.huggingface.co/*', 'https://*.hf.co/*'];

  const toHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

  // ---------- Support 1 : OPFS (écriture en flux) ----------
  const opfs = {
    async dropMeta() {
      const dir = await navigator.storage.getDirectory();
      await dir.removeEntry(META).catch(() => {});
    },
    async clear() {
      const dir = await navigator.storage.getDirectory();
      await dir.removeEntry(META).catch(() => {});
      await dir.removeEntry(FILE).catch(() => {});
    },
    async write(stream, signal) { // le fichier précédent reste intact tant que l'écriture n'est pas terminée
      const dir = await navigator.storage.getDirectory();
      const handle = await dir.getFileHandle(FILE, { create: true });
      const writable = await handle.createWritable();
      await stream.pipeTo(writable, { signal });
      return handle.getFile();
    },
    async writeMeta(meta) {
      const dir = await navigator.storage.getDirectory();
      const w = await (await dir.getFileHandle(META, { create: true })).createWritable();
      await w.write(JSON.stringify(meta));
      await w.close();
    },
    async readMeta() {
      const dir = await navigator.storage.getDirectory();
      return JSON.parse(await (await (await dir.getFileHandle(META)).getFile()).text());
    },
    async getFile() {
      const dir = await navigator.storage.getDirectory();
      return (await dir.getFileHandle(FILE)).getFile();
    }
  };

  // ---------- Support 2 : IndexedDB (repli) ----------
  const idbOpen = () => new Promise((resolve, reject) => {
    const r = indexedDB.open('mtl-model', 1);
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
  const idbGet = (key) => idbRun('readonly', (s) => s.get(key));
  const idbPut = (key, val) => idbRun('readwrite', (s) => s.put(val, key));
  const idbDel = (key) => idbRun('readwrite', (s) => s.delete(key));

  const idb = {
    dropMeta: () => idbDel(META),
    async clear() { await idbDel(META).catch(() => {}); await idbDel(FILE).catch(() => {}); },
    write: (stream) => new Response(stream).blob(), // en mémoire jusqu'à la vérification
    commit: (blob) => idbPut(FILE, blob),
    writeMeta: (meta) => idbPut(META, meta),
    async readMeta() { return (await idbGet(META)) ?? null; },
    async getFile() { return (await idbGet(FILE)) ?? null; }
  };

  const OPFS_OK = typeof navigator.storage?.getDirectory === 'function' &&
                  typeof globalThis.FileSystemFileHandle?.prototype?.createWritable === 'function';
  const backend = OPFS_OK ? opfs : idb;

  // ---------- API ----------
  // Le fichier installé et vérifié, ou null
  async function getFile() {
    try {
      const meta = await backend.readMeta();
      if (meta?.sha256 !== SHA256) return null;
      const file = await backend.getFile();
      return file && file.size === meta.size ? file : null;
    } catch {
      return null;
    }
  }

  let bundledP; // modèle embarqué dans le paquet (version de développement) : testé une seule fois
  const hasBundled = () => (bundledP ??= (async () => {
    try {
      const r = await fetch(chrome.runtime.getURL('assets/models/detector.onnx'));
      if (!r.ok || !r.body) return false;
      const reader = r.body.getReader();
      const { value } = await reader.read(); // un vrai premier bloc de données : une réponse vide ne compte pas
      reader.cancel().catch(() => {});
      return (value?.length ?? 0) > 1000;
    } catch {
      return false;
    }
  })());
  
  async function info() {
    const file = await getFile();
    return { installed: !!file, size: file?.size ?? 0, bundled: await hasBundled() };
  }

  // Écrit un flux dans le stockage privé, vérifie l'empreinte, puis marque le fichier comme installé
  async function install(readable, source, onProgress, signal) {
    const oldMeta = await backend.readMeta().catch(() => null);
    await backend.dropMeta().catch(() => {}); // pendant l'écriture, le fichier n'est pas considéré comme installé
    let hashFailed = false;
    try {
            // Empreinte calculée au fil du téléchargement (sha256.js), sans relire le fichier entier en mémoire à la fin
      const hasher = globalThis.MTLSha256 ? new MTLSha256() : null;
      let received = 0;
      const counter = new TransformStream({
        transform(chunk, controller) {
          received += chunk.byteLength;
          if (received > MAX_SIZE) throw new Error('fichier plus grand que prévu');
          hasher?.update(chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk));
          onProgress?.({ phase: 'download', received });
          controller.enqueue(chunk);
        }
      });
      const file = await backend.write(readable.pipeThrough(counter), signal);

      onProgress?.({ phase: 'verify' });
      if (file.size !== received) { hashFailed = true; throw new Error('taille écrite différente de la taille reçue : fichier refusé'); }
      const hash = hasher ? hasher.hex() : toHex(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()));
      if (hash !== SHA256) {
        hashFailed = true;
        throw new Error('empreinte SHA-256 différente : fichier refusé');
      }
      await backend.commit?.(file);
      await backend.writeMeta({ sha256: hash, size: file.size, source, at: Date.now() });
      navigator.storage.persist?.()?.catch(() => {});
    } catch (e) {
      if (hashFailed) await backend.clear().catch(() => {});
      else if (oldMeta) await backend.writeMeta(oldMeta).catch(() => {}); // interruption : l'ancien modèle reste utilisable
      throw e;
    }
  }

  async function download({ onProgress, signal } = {}) {
    const res = await fetch(SOURCE, { signal });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    const total = Number(res.headers.get('content-length')) || APPROX_SIZE;
    await install(res.body, 'download', (p) => onProgress?.({ ...p, total }), signal);
  }

  async function importFile(file, onProgress) {
    await install(file.stream(), 'import', (p) => onProgress?.({ ...p, total: file.size }));
  }

  const remove = () => backend.clear();

  return { SOURCE, SHA256, APPROX_SIZE, ORIGINS, info, getFile, download, importFile, remove };
})();