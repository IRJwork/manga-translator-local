#!/usr/bin/env node
// Télécharge les modèles dans dev-models/ pour travailler hors ligne (avec « npm run build -- --with-models »).
// Mêmes contrôles que l'extension : adresse figée sur un commit, taille exacte, empreinte SHA-256 (data/ocr-models.manifest.json).
// Usage : node tools/fetch-models.mjs [--only paddle/,tesseract/eng] [--force]
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, readSync, openSync, closeSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function hashFile(file) {
  const h = createHash('sha256'), fd = openSync(file, 'r'), buf = Buffer.alloc(1 << 20);
  try { for (let n; (n = readSync(fd, buf, 0, buf.length, null)) > 0;) h.update(buf.subarray(0, n)); } finally { closeSync(fd); }
  return h.digest('hex');
}

async function download(entry, dest, fetchFn) {
  const url = new URL(entry.url);
  const local = ['localhost', '127.0.0.1'].includes(url.hostname); // http n'est toléré que vers la machine locale (tests)
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) throw new Error(`adresse refusée : ${entry.url}`);
  const res = await fetchFn(entry.url);
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
  mkdirSync(dirname(dest), { recursive: true });
  const part = dest + '.part', out = createWriteStream(part), h = createHash('sha256');
  let size = 0;
  try {
    for await (const chunk of res.body) {
      size += chunk.length;
      if (size > entry.size) throw new Error('fichier plus grand que prévu');
      h.update(chunk);
      if (!out.write(chunk)) await once(out, 'drain');
    }
    out.end(); await once(out, 'close');
    if (size !== entry.size) throw new Error(`taille ${size} au lieu de ${entry.size}`);
    if (h.digest('hex') !== entry.sha256) throw new Error('empreinte SHA-256 différente : fichier refusé');
    renameSync(part, dest);
  } catch (e) {
    out.destroy(); rmSync(part, { force: true });
    throw e;
  }
}

export async function fetchModels({ root = ROOT, only = [], force = false, fetchFn = fetch, log = console.log } = {}) {
  const manifest = JSON.parse(readFileSync(join(root, 'data/ocr-models.manifest.json'), 'utf8'));
  const ids = Object.keys(manifest.files).filter((id) => !only.length || only.some((p) => id.startsWith(p)));
  const result = { downloaded: [], kept: [], failed: [] };
  for (const id of ids) {
    const entry = manifest.files[id], dest = join(root, 'dev-models', id);
    if (!force && existsSync(dest) && statSync(dest).size === entry.size && hashFile(dest) === entry.sha256) { result.kept.push(id); log(`  déjà là        ${id}`); continue; }
    try { await download(entry, dest, fetchFn); result.downloaded.push(id); log(`  téléchargé     ${id}  (${(entry.size / 1048576).toFixed(1)} Mo)`); }
    catch (e) { result.failed.push({ id, error: e.message }); log(`  ÉCHEC          ${id} : ${e.message}`); }
  }
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const i = args.indexOf('--only');
  const only = i >= 0 ? (args[i + 1] ?? '').split(',').filter(Boolean) : [];
  const r = await fetchModels({ only, force: args.includes('--force') });
  console.log(`\n${r.downloaded.length} téléchargé(s), ${r.kept.length} déjà présent(s), ${r.failed.length} échec(s)`);
  process.exit(r.failed.length ? 1 : 0);
}
