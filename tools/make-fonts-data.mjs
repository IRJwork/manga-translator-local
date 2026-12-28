#!/usr/bin/env node
// Télécharge les polices libres embarquées (Google Fonts, SIL OFL 1.1), conserve les fichiers et leurs
// licences dans vendor/fonts/, puis génère src/content/fonts.js (données base64 chargées par content.js
// avec l'API FontFace, sans requête réseau et sans dépendre de la CSP de la page).
// Usage : node tools/make-fonts-data.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// Chaque police est choisie sous SIL OFL 1.1 (usage commercial et redistribution autorisés avec la licence).
// Les sous-ensembles sont ceux servis par Google Fonts ; seuls ceux utiles aux langues traduites sont gardés.
export const FONTS = [
  { id: 'comic', slug: 'comic-neue', repo: 'comicneue', alias: 'MTL Comic Neue', css: 'Comic+Neue:wght@700', subsets: ['latin'] },
  { id: 'balsamiq', slug: 'balsamiq-sans', repo: 'balsamiqsans', alias: 'MTL Balsamiq Sans', css: 'Balsamiq+Sans:wght@700', subsets: ['latin', 'latin-ext', 'cyrillic', 'cyrillic-ext'] },
  { id: 'relief', slug: 'comic-relief', repo: 'comicrelief', alias: 'MTL Comic Relief', css: 'Comic+Relief:wght@700', subsets: ['latin', 'latin-ext', 'cyrillic', 'greek'] },
  { id: 'hand', slug: 'patrick-hand', repo: 'patrickhand', alias: 'MTL Patrick Hand', css: 'Patrick+Hand', subsets: ['latin', 'latin-ext', 'vietnamese'] },
  { id: 'shantell', slug: 'shantell-sans', repo: 'shantellsans', alias: 'MTL Shantell Sans', css: 'Shantell+Sans:wght@700', subsets: ['latin', 'latin-ext', 'cyrillic', 'cyrillic-ext', 'vietnamese'] },
  { id: 'bangers', slug: 'bangers', repo: 'bangers', alias: 'MTL Bangers', css: 'Bangers', subsets: ['latin', 'latin-ext', 'vietnamese'] }
];

async function fetchOk(url, binary = false) {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`HTTP ${res.status} pour ${url}`);
  return binary ? Buffer.from(await res.arrayBuffer()) : await res.text();
}

function parseFaces(css) {
  const out = [];
  const re = /\/\*\s*([a-z0-9-]+)\s*\*\/\s*@font-face\s*\{([^}]+)\}/gi;
  for (const m of css.matchAll(re)) {
    const subset = m[1].toLowerCase();
    const block = m[2];
    const url = /url\(([^)]+)\)/.exec(block)?.[1];
    const range = /unicode-range:\s*([^;]+);/.exec(block)?.[1]?.trim();
    const weight = /font-weight:\s*([^;]+);/.exec(block)?.[1]?.trim() || '400';
    if (url) out.push({ subset, url, range, weight });
  }
  return out;
}

const data = {};
for (const font of FONTS) {
  const css = await fetchOk(`https://fonts.googleapis.com/css2?family=${font.css}&display=swap`);
  const available = parseFaces(css);
  const dir = join(ROOT, 'vendor', 'fonts', font.slug);
  mkdirSync(dir, { recursive: true });

  const faces = [];
  for (const subset of font.subsets) {
    const face = available.find((f) => f.subset === subset);
    if (!face) {
      console.warn(`  ${font.slug} : sous-ensemble absent de Google Fonts : ${subset}`);
      continue;
    }
    const file = `${font.slug}-${subset}.woff2`;
    const dest = join(dir, file);
    const bytes = await fetchOk(face.url, true);
    if (bytes.subarray(0, 4).toString('latin1') !== 'wOF2') throw new Error(`${font.slug}-${subset} : ce n'est pas un WOFF2`);
    writeFileSync(dest, bytes);
    faces.push({
      subset,
      range: face.range,
      src: `vendor/fonts/${font.slug}/${file}`,
      b64: bytes.toString('base64')
    });
    console.log(`  ${font.slug}/${file} : ${(bytes.length / 1024).toFixed(1)} Ko`);
  }
  const licPath = join(dir, 'OFL.txt');
  const lic = await fetchOk(`https://raw.githubusercontent.com/google/fonts/main/ofl/${font.repo}/OFL.txt`);
  if (!lic.includes('SIL OPEN FONT LICENSE')) throw new Error(`${font.slug} : licence OFL introuvable`);
  writeFileSync(licPath, lic);
  data[font.id] = { family: font.alias, faces };
}

const out = `// Fichier généré par tools/make-fonts-data.mjs — ne pas modifier à la main.
// Polices libres embarquées (SIL OFL 1.1) : fichiers et licences dans vendor/fonts/.
// Chaque entrée est enregistrée dans la page via l'API FontFace à partir des octets WOFF2 décodés,
// sans requête réseau : aucune ressource web accessible ni dépendance à la CSP de la page.
globalThis.MTL_FONT_DATA ??= ${JSON.stringify(data, null, 2)};
`;
writeFileSync(join(ROOT, 'src', 'content', 'fonts.js'), out);
const total = Object.values(data).reduce((n, f) => n + f.faces.length, 0);
console.log(`OK : ${FONTS.length} polices, ${total} fichiers WOFF2 -> src/content/fonts.js (${(out.length / 1024).toFixed(0)} Ko)`);
