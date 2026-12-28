#!/usr/bin/env node
// Génère ocr-models.manifest.json : la liste des modèles que l'extension télécharge à la demande, avec pour chacun
// une adresse figée sur une révision précise du dépôt (commit), sa taille et son empreinte SHA-256.
// L'extension refuse tout fichier dont la taille ou l'empreinte ne correspond pas à ce manifeste.
//
// Usage (depuis la racine de l'extension, avec Node 18 ou plus) :
//   node tools/make-manifest.mjs                       tout régénérer (environ 400 Mo téléchargés, une fois)
//   node tools/make-manifest.mjs --only tesseract/     ne régénérer que les fichiers dont l'identifiant commence par…
//   node tools/make-manifest.mjs --out autre.json
// Ce script télécharge chaque fichier à l'adresse figée et calcule lui-même l'empreinte : le manifeste ne dépend
// donc d'aucun fichier local. Relis le résultat (git diff) avant de le publier : c'est lui qui fait foi.
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const HF = process.env.MTL_HF ?? 'https://huggingface.co';
const GH_API = process.env.MTL_GH_API ?? 'https://api.github.com';
const GH_RAW = process.env.MTL_GH_RAW ?? 'https://raw.githubusercontent.com';

const NAK = { host: 'hf', repo: 'nakamura196/ppocrv5-mobile-web-onnx' };   // détecteur et lecteurs PP-OCRv5 « mobile »
const MON = { host: 'hf', repo: 'monkt/paddleocr-onnx' };                  // lecteurs russe et coréen
const MGA = { host: 'hf', repo: 'l0wgear/manga-ocr-2025-onnx' };           // manga-ocr 2025
const PADDLE = { host: 'gh', repo: 'PaddlePaddle/PaddleOCR', ref: 'main' } // dictionnaires officiels
const TESS = { host: 'gh', repo: 'tesseract-ocr/tessdata_fast', ref: 'main' };
const dict = (name) => ({ ...PADDLE, paths: [`ppocr/utils/dict/${name}`] });

// id : nom du fichier dans l'extension. paths : chemins possibles dans le dépôt (le premier qui existe est retenu).
export const SOURCES = [
  { id: 'paddle/det.onnx', ...NAK, paths: ['PP-OCRv5_mobile_det.onnx'] },
  { id: 'paddle/rec-latin.onnx', ...NAK, paths: ['latin_PP-OCRv5_mobile_rec.onnx'] },
  { id: 'paddle/dict-latin.txt', ...dict('ppocrv5_latin_dict.txt') },
  { id: 'paddle/rec-eslav.onnx', ...MON, paths: ['languages/eslav/rec.onnx'] },
  { id: 'paddle/dict-eslav.txt', ...MON, paths: ['languages/eslav/dict.txt'] },
  { id: 'paddle/rec-zh-ja.onnx', ...NAK, paths: ['PP-OCRv5_mobile_rec.onnx'] },
  { id: 'paddle/dict-zh-ja.txt', ...dict('ppocrv5_dict.txt') },
  { id: 'paddle/rec-ko.onnx', ...MON, paths: ['languages/korean/rec.onnx'] },
  { id: 'paddle/dict-ko.txt', ...dict('ppocrv5_korean_dict.txt') },
  { id: 'mangaocr/encoder_model.onnx', ...MGA, paths: ['encoder_model.onnx', 'onnx/encoder_model.onnx'] },
  { id: 'mangaocr/decoder_model.onnx', ...MGA, paths: ['decoder_model.onnx', 'onnx/decoder_model.onnx'] },
  { id: 'mangaocr/vocab.txt', ...MGA, paths: ['vocab.txt'], optional: true },
  { id: 'mangaocr/tokenizer.json', ...MGA, paths: ['tokenizer.json'], skipIfPresent: 'mangaocr/vocab.txt' },
  { id: 'tesseract/eng.traineddata', ...TESS, paths: ['eng.traineddata'] },
  { id: 'tesseract/jpn.traineddata', ...TESS, paths: ['jpn.traineddata'] },
  { id: 'tesseract/jpn_vert.traineddata', ...TESS, paths: ['jpn_vert.traineddata'] },
  { id: 'tesseract/kor.traineddata', ...TESS, paths: ['kor.traineddata'] },
  { id: 'tesseract/vie.traineddata', ...TESS, paths: ['vie.traineddata'] }
];

// Révision (commit) actuelle du dépôt
export async function resolveRevision(src, fetchFn = fetch) {
  if (src.host === 'hf') {
    const r = await fetchFn(`${HF}/api/models/${src.repo}`);
    if (!r.ok) throw new Error(`dépôt introuvable : ${src.repo} (HTTP ${r.status})`);
    const sha = (await r.json()).sha;
    if (!/^[0-9a-f]{40}$/.test(sha ?? '')) throw new Error(`révision illisible pour ${src.repo}`);
    return sha;
  }
  if (/^[0-9a-f]{40}$/.test(src.ref ?? '')) return src.ref; // révision déjà figée à la main dans SOURCES
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'mtl-make-manifest' };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`; // évite la limite de l'API sans compte
  const r = await fetchFn(`${GH_API}/repos/${src.repo}/commits/${src.ref}`, { headers });
  if (r.status === 403 || r.status === 429) throw new Error('limite de l\'API GitHub atteinte : réessaie plus tard, ou définis GITHUB_TOKEN (un jeton sans droits suffit)');
  if (!r.ok) throw new Error(`dépôt introuvable : ${src.repo} (HTTP ${r.status})`);
  const sha = (await r.json()).sha;
  if (!/^[0-9a-f]{40}$/.test(sha ?? '')) throw new Error(`révision illisible pour ${src.repo}`);
  return sha;
}

const urlFor = (src, rev, path) => src.host === 'hf' ? `${HF}/${src.repo}/resolve/${rev}/${path}` : `${GH_RAW}/${src.repo}/${rev}/${path}`;

// Télécharge une adresse et renvoie { size, sha256 } (null si elle n'existe pas)
export async function hashUrl(url, fetchFn = fetch) {
  const r = await fetchFn(url);
  if (r.status === 404) return null;
  if (!r.ok || !r.body) throw new Error(`HTTP ${r.status} : ${url}`);
  const h = createHash('sha256');
  let size = 0;
  for await (const chunk of r.body) { h.update(chunk); size += chunk.length; }
  const declared = Number(r.headers.get('content-length'));
  // Content-Length compte les octets compressés (gzip) : on ne compare que pour une réponse non compressée
  if (declared && !r.headers.get('content-encoding') && declared !== size) throw new Error(`téléchargement incomplet (${size} octets sur ${declared}) : ${url}`);
  return { size, sha256: h.digest('hex') };
}

export async function buildManifest({ sources = SOURCES, only = [], previous = null, fetchFn = fetch, log = () => {} } = {}) {
  const files = { ...(previous?.files ?? {}) };
  const revs = new Map();
  const wanted = (id) => !only.length || only.some((p) => id.startsWith(p));
  for (const src of sources) {
    if (!wanted(src.id)) continue;
    if (src.skipIfPresent && files[src.skipIfPresent]) { delete files[src.id]; continue; }
    const key = `${src.host}:${src.repo}:${src.ref ?? ''}`;
    if (!revs.has(key)) revs.set(key, await resolveRevision(src, fetchFn));
    const rev = revs.get(key);
    let found = null;
    for (const path of src.paths) {
      const url = urlFor(src, rev, path);
      const h = await hashUrl(url, fetchFn);
      if (h) { found = { url, ...h }; break; }
    }
    if (!found) {
      if (src.optional) { delete files[src.id]; log(`  absent (facultatif) : ${src.id}`); continue; }
      throw new Error(`introuvable dans ${src.repo} : ${src.paths.join(' ou ')}`);
    }
    files[src.id] = { url: found.url, size: found.size, sha256: found.sha256 };
    log(`  ${src.id}  ${(found.size / 1048576).toFixed(1)} Mo  ${found.sha256.slice(0, 12)}…  @ ${rev.slice(0, 8)}`);
  }
  const sorted = Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b)));
  return { version: 1, generated: new Date().toISOString(), files: sorted };
}

// ---------- Ligne de commande ----------
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
  const out = opt('--out') ?? 'ocr-models.manifest.json';
  const only = (opt('--only') ?? '').split(',').filter(Boolean);
  let previous = null;
  if (only.length) previous = JSON.parse(await readFile(out, 'utf8').catch(() => 'null'));
  console.log(only.length ? `Mise à jour de : ${only.join(', ')}` : 'Génération complète du manifeste…');
  try {
    const manifest = await buildManifest({ only, previous, log: console.log });
    await writeFile(out, JSON.stringify(manifest, null, 2) + '\n');
    const total = Object.values(manifest.files).reduce((n, f) => n + f.size, 0);
    console.log(`\nOK : ${Object.keys(manifest.files).length} fichiers, ${(total / 1048576).toFixed(0)} Mo au total -> ${out}`);
  } catch (e) {
    console.error('\nÉchec :', e.message);
    process.exit(1);
  }
}
