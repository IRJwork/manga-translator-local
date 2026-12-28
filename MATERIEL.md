# Matériel et configuration

[README français](README.fr.md) · [English README](README.md) · [Galerie avant / après](DEMO.md)

Cette fiche rassemble ce qu'il faut savoir sur le matériel : la configuration sur laquelle la version 1.0.0 a réellement été construite et contrôlée, la configuration minimale pour faire tourner l'extension, les tailles à prévoir et quelques réglages utiles quand la mémoire est juste.

> Les besoins en RAM et en VRAM dépendent surtout du **modèle de traduction** choisi dans LM Studio ou Ollama, pas de l'extension elle-même. Les chiffres ci-dessous sont des repères pratiques : seul ce qui est indiqué dans « Ce qui a été vérifié avec cette configuration » a été testé pour cette version.

## Ce qui consomme des ressources

| Élément | Où il tourne | Ressource principale |
|---|---|---|
| Détection des bulles (ONNX Runtime Web, WebAssembly) | dans le navigateur | processeur et RAM |
| Lecture OCR locale (manga-ocr, PaddleOCR, Tesseract) | dans le navigateur | processeur et RAM ; modèles téléchargés à la demande |
| Lettrage des bulles (six polices WOFF2 embarquées, texte ajusté) | dans le navigateur | négligeable |
| Modèle de traduction (LM Studio ou Ollama) | ton serveur de traduction (cet ordinateur ou le réseau local) | RAM et VRAM, surtout en mode Vision |

- **Aucune carte graphique n'est nécessaire pour les modes OCR** (Auto, Hybride côté OCR local, Tesseract, PaddleOCR, manga-ocr) : le texte est lu dans le navigateur, puis le modèle de traduction ne reçoit que du texte. N'importe quel modèle de traduction adapté aux langues visées convient.
- **Les modes Vision et Hybride font aussi lire les images par le modèle** : il faut un modèle multimodal (capable de vision). Un GPU dédié est fortement conseillé pour la vitesse ; à défaut, le modèle tourne sur le processeur et la RAM système, en étant plus lent.
- Les polices et les moteurs (ONNX Runtime Web, Tesseract.js) sont inclus dans l'extension : aucun téléchargement n'est nécessaire pour le lettrage.

## Configuration testée

Configuration réelle de la machine qui a servi à construire, contrôler et tester cette version :

| Élément | Détail |
|---|---|
| Système | Windows 11 Professionnel, version 10.0.26300 (64 bits) |
| Processeur | Intel Core i5-14450HX — 10 cœurs, 16 threads |
| Mémoire | 16 Go (15,7 Go visibles par le système) |
| Graphique | NVIDIA GeForce RTX 3050 6 Go (Laptop GPU) + Intel UHD Graphics |
| Navigateurs | Chrome 159.0.8154.113 et Firefox 162.0.2 |
| Outils de construction | Node.js 22.21.0, npm 10.9.4 |
| Extension | version 1.0.0 — environ 23 Mo décompressée, archive d'environ 7 Mo |

**Ce qui a été vérifié avec cette configuration**

- `npm test` : les tests unitaires passent (28 tests sur 28, dont les tests des polices, des langues et lots OCR, de la page d'options, du mode Auto/Hybride, du renforcement du prompt, du contrôle de version, du serveur LAN et de Firefox Android, et des outils de construction).
- `node tools/build.mjs all --zip` et `node tools/check.mjs all` : les paquets Chrome et Firefox sont construits et contrôlés sans erreur, archives `.zip` comprises.
- Chrome sans interface (headless) : chargement des 20 fichiers WOFF2 sous une CSP `font-src 'none'`, chargement des polices `FontFace` par le script de contenu, changement de police à chaud et repli sur la police par défaut.
- Firefox : le paquet est construit et contrôlé ; il n'y a pas eu de test de traduction de bout en bout dans Firefox pour cette fiche.
- Firefox pour Android : la prise en charge est déclarée dans le manifeste (`gecko_android` 142+) et le code du popup, des permissions et des règles DNR est couvert par les tests unitaires, mais l'extension n'a été ni installée ni essayée sur un appareil ou un émulateur Android pour cette version.

**Ce qui n'a pas été mesuré**

- Le temps de traduction par page, la mémoire crête et l'occupation réelle de la VRAM sur de vrais scans. Ces valeurs dépendent du modèle, de sa quantification, du contexte, de la taille des planches et du mode de lecture ; aucune campagne de mesure chiffrée n'a été réalisée pour cette version.

## Configuration minimale

Repères pour que l'extension **fonctionne** (pas des minima mesurés) :

| Composant | Minimum | Remarques |
|---|---|---|
| Navigateur | Chromium 116+ (Chrome, Edge, Brave, Opera) ou Firefox 140+ sur ordinateur ; Firefox pour Android 142+ via AMO | versions minimales exigées par les manifestes (`manifests/`) ; Chrome pour Android ne gère pas les extensions |
| Système | Windows 10/11, macOS ou Linux 64 bits récents | seul Windows 11 64 bits a servi aux tests de cette version |
| Processeur | 64 bits (x86-64 ou ARM64), 2 cœurs | la détection et l'OCR tournent dans le navigateur (WebAssembly) ; plus de cœurs aident au parallélisme |
| Mémoire | 8 Go de RAM | suffisant pour naviguer, lire l'OCR et faire tourner un petit modèle texte ; 16 Go recommandés dès qu'on utilise la vision |
| Carte graphique | aucune pour les modes OCR | 6 Go de VRAM recommandés pour la vision, à défaut le modèle tourne sur processeur/RAM (plus lent) |
| Espace disque | environ 0,4 Go pour l'extension et tous les lots OCR | plus 2,5 à 6 Go pour un modèle de traduction quantifié en 4 bits (voir les tailles) |
| Serveur de traduction | LM Studio ou Ollama, sur cet ordinateur ou sur le réseau local | un modèle texte suffit pour les modes OCR ; un modèle vision est requis pour Vision et Hybride ; une adresse hors localhost demande une permission explicite |
| Node.js | 18+ pour construire depuis les sources | inutile pour utiliser une archive déjà construite ; `npm install` ne sert qu'aux tests |

## Configuration recommandée

- **16 Go de RAM**, un processeur 4 cœurs ou plus et un SSD.
- **6 à 8 Go de VRAM dédiés** si tu veux utiliser Vision ou Hybride avec un modèle multimodal 4 bits de 4 à 8 milliards de paramètres. Avec 8 Go ou plus, la marge est plus confortable ; avec 4 Go, vise un modèle vision plus petit ou accepte un débordement sur la RAM système.
- En dessous de 6 Go de VRAM (ou sans GPU), tout reste possible : privilégie les modes OCR (Auto, manga-ocr, PaddleOCR, Tesseract), qui n'envoient que du texte au modèle.

La configuration testée (i5-14450HX, 16 Go de RAM, RTX 3050 6 Go) constitue une bonne base pour l'ensemble des modes, y compris Vision. Pour des modèles plus gros (plus de 8 milliards de paramètres, quantifications plus lourdes ou grands contextes), 32 Go de RAM et 12 à 16 Go de VRAM apportent une marge supplémentaire, sans être nécessaires au fonctionnement de l'extension.

## Choisir son mode et son modèle

| Usage | Mode de lecture conseillé | Type de modèle | GPU | Remarque |
|---|---|---|---|---|
| Manga japonais | `manga-ocr` ou **Auto** | texte | non | Auto essaie `manga-ocr -> PaddleOCR -> Tesseract` |
| Manhwa, webtoon, comics, langues européennes | **Auto**, PaddleOCR ou Tesseract | texte | non | Auto essaie `PaddleOCR -> Tesseract` |
| Bulles propres mais OCR local hésitant | **Hybride** | vision | recommandé | l'OCR local lit d'abord ; le modèle relit les bulles vides, en échec ou sous 70 % de confiance |
| Pages difficiles, OCR local insuffisant | **Vision** | vision | recommandé | le modèle lit directement les extraits de bulles |
| Essai rapide ou machine modeste | **Tesseract** | texte | non | lecteur le plus léger ; il faut tout de même le détecteur de bulles |

- **Modèle texte** : n'importe quel modèle de traduction ou d'instruction adapté aux langues source et cible, lancé dans LM Studio ou Ollama (ou un serveur compatible OpenAI). Le popup signale les modèles « texte seulement ».
- **Modèle vision** : il doit accepter les images. LM Studio signale les modèles VLM (vision) et Ollama indique la capacité `vision` ; le popup regroupe alors les « Modèles vision (recommandés) ».
- **Quantification** : pour 6 Go de VRAM, une quantification 4 bits (par exemple Q4) est un bon compromis. La taille exacte et la quantification sont affichées pour chaque modèle dans LM Studio ou Ollama ; le popup reprend ces informations quand le serveur les fournit.
- **Contexte** : un contexte trop long augmente la mémoire utilisée, surtout avec des images. En cas de manque de mémoire, baisse d'abord la longueur de contexte du modèle dans LM Studio/Ollama, puis choisis un modèle plus petit.

## Téléchargements et espace disque

| Élément | Poids indicatif | Remarque |
|---|---|---|
| Paquet de l'extension (décompressé) | environ 23 Mo | archive `.zip` d'environ 7 Mo ; polices, moteurs et code inclus |
| Détecteur de bulles | environ 168 Mo | requis dans tous les modes ; téléchargé une fois depuis le popup, vérifié par SHA-256 |
| manga-ocr (japonais) | environ 140 Mo | ONNX ; pack `mangaocr` |
| PaddleOCR (tous les groupes) | environ 51 Mo | détecteur de lignes + alphabets latin, slave, chinois/japonais et coréen |
| Tesseract (5 fichiers de langue) | environ 12 Mo | `eng`, `jpn`, `jpn_vert`, `kor`, `vie` |
| Tous les lots OCR | environ 194 Mo | en plus du détecteur |
| Modèle de traduction en 4 bits | environ 2,5 à 5,5 Go | 4B : souvent 2,5 à 3,5 Go ; 7–8B : souvent 4,5 à 5,5 Go selon le modèle et la quantification |
| Total avec tous les lots OCR et un modèle 7–8B | environ 6 Go | prévoir 8 à 10 Go libres pour le cache, les mises à jour et les modèles |

Les lots OCR sont téléchargés **à la demande** : tu ne récupères que ce qui est utile à tes langues (`mangaocr`, `paddle-*`, `tess-*`). Le dossier `dev-models/` du dépôt contient des modèles locaux de développement et n'est jamais livré dans les archives.

## Réglages utiles quand la mémoire est juste

- Dans **Options avancées → Profils**, le profil **Économe** (infobulle « Peu de RAM et de VRAM ») limite le parallélisme : 1 page traitée à la fois, 1 bulle lue à la fois, 4 pages en avance, 4 bulles par planche et 100 pages en cache.
- Reviens au profil **Équilibré** (valeurs par défaut) dès que la mémoire le permet.
- Si des pages échouent ou que le navigateur ralentit : baisse encore `ocrConcurrency` (bulles lues en parallèle), `maxInflight` (pages traitées en parallèle), `cropSize` (taille des extraits envoyés en Vision) ou `batchMax` (bulles par planche).
- Les changements de réglages s'appliquent aux pages **pas encore traduites** : pour retraduire la page affichée, utilise **Retirer** dans le popup puis **Démarrer**.
- En cas de manque de VRAM, LM Studio ou Ollama peut déporter une partie du modèle sur le processeur : la traduction continue, mais elle est plus lente. Réduire la taille du modèle ou passer en modes OCR est souvent plus efficace que d'insister.

## Vérifier sa propre configuration

- **Navigateur** : `chrome://version` (Chrome/Edge/Brave/Opera) ou `about:support` (Firefox) pour la version.
- **Node.js** (uniquement pour construire depuis les sources) : `node -v` (18 ou plus) et `npm -v`.
- **GPU NVIDIA** : `nvidia-smi` affiche les modèles et la mémoire ; « À propos de ce Mac » sur macOS, `lscpu` et `free -h` sous Linux.
- **PowerShell (Windows)** : `Get-CimInstance Win32_Processor | Select-Object Name`, `Get-CimInstance Win32_VideoController | Select-Object Name`, `(Get-CimInstance Win32_OperatingSystem).TotalVisibleMemorySize`.
- **Modèle** : la mémoire maximale utilisable est avant tout celle de ton modèle ; choisis-le d'abord, puis adapte les réglages si besoin.

## English

This page gathers hardware notes for **Manga Translator Local 1.0.0**. The extension itself is light: bubble detection and local OCR run in the browser (ONNX Runtime Web / WebAssembly, CPU and RAM) and the bundled fonts use no network. The translation model in LM Studio or Ollama is what uses RAM and VRAM, especially in Vision and Hybrid modes.

**Tested setup** (used to build, check and test this version):

| Item | Value |
|---|---|
| OS | Windows 11 Pro, version 10.0.26300 (64-bit) |
| CPU | Intel Core i5-14450HX — 10 cores, 16 threads |
| RAM | 16 GB (15.7 GB usable) |
| GPU | NVIDIA GeForce RTX 3050 6 GB Laptop GPU + Intel UHD Graphics |
| Browsers | Chrome 159.0.8154.113, Firefox 162.0.2 |
| Build tools | Node.js 22.21.0, npm 10.9.4 |
| Extension | 1.0.0 — about 23 MB unpacked, about 7 MB zipped |

Verified on this machine: `npm test` (28/28), `node tools/build.mjs all --zip`, `node tools/check.mjs all`, and headless Chrome checks for the 20 bundled WOFF2 files under a `font-src 'none'` CSP, font loading and hot switching. Translation speed, peak memory and real VRAM usage were **not** benchmarked; Firefox was built and checked but not exercised end to end. Firefox for Android support is declared in the manifest and covered by unit tests, but was neither installed nor tried on a device or emulator for this version.

**Minimum and recommended (practical guidance, not measured limits):**

- **Browser**: Chromium 116+ (Chrome, Edge, Brave, Opera) or Firefox 140+ on a computer (64-bit OS); Firefox for Android 142+ is distributed through addons.mozilla.org.
- **RAM**: 8 GB minimum for reading, OCR and a small text model; 16 GB recommended for Vision/Hybrid.
- **GPU**: not required for OCR modes (the model receives text only). A vision-capable model is required for Vision and Hybrid; 6–8 GB of VRAM is recommended for a 4-bit 4B–8B vision model. Without a suitable GPU, the model can run on CPU/RAM at the cost of speed.
- **Storage**: about 0.4 GB for the extension and all OCR packs, plus 2.5–6 GB for a 4-bit translation model (4B: about 2.5–3.5 GB; 7–8B: about 4.5–5.5 GB). Allow 8–10 GB free in total.
- **Downloads**: the detector is about 168 MB (required in every mode); manga-ocr about 140 MB; all PaddleOCR packs about 51 MB; Tesseract language files about 12 MB; all OCR packs together about 194 MB on top of the detector. Only the packs you need are downloaded.
- **Node.js 18+** is only needed to build from source or run tests, not to use a built package.
- **Low-memory tip**: choose the *Économe* preset in Advanced options (1 page and 1 bubble at a time, smaller batches and cache); changes apply to pages not translated yet.

Sizes, tested-versus-unmeasured details and per-mode advice are in the French sections above. See also the [before/after gallery](DEMO.md) and the [French README](README.fr.md) / [English README](README.md).
