# Composants tiers

Le code de ce projet est publié sous **licence MIT** (voir `LICENSE`). Les composants tiers ci-dessous conservent leurs propres licences et ne sont pas couverts par la licence MIT du projet. Ce document doit être relu avant chaque publication : la colonne « Vérifié » indique ce qui a été contrôlé et comment ; ce qui n'est pas vérifié est signalé « à vérifier ».

## Embarqués dans l'extension (`vendor/`)

| Composant         | Version                                           | Licence     | Vérifié                                                                                                                        |
| ----------------- | ------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------ |
| ONNX Runtime Web  | 1.31.1                                            | MIT         | oui : fichier LICENSE du dépôt officiel `microsoft/onnxruntime`, inclus dans `lib/onnxruntime-web/LICENSE-onnxruntime-web.txt` |
| Tesseract.js      | 5.1.1                                             | Apache-2.0  | oui : métadonnées npm, licence incluse dans `lib/tesseract/LICENSE-tesseract.js.md`                                            |
| tesseract.js-core | 5.1.1                                             | Apache-2.0  | oui : métadonnées npm, licence incluse dans `lib/tesseract/LICENSE-tesseract.js-core.txt`                                      |
| Comic Neue        | Google Fonts (`google/fonts`, `ofl/comicneue`)    | SIL OFL 1.1 | oui : `OFL.txt` du dépôt, copié dans `lib/fonts/OFL-comic-neue.txt`                                                            |
| Balsamiq Sans     | Google Fonts (`google/fonts`, `ofl/balsamiqsans`) | SIL OFL 1.1 | oui : `OFL.txt` du dépôt, copié dans `lib/fonts/OFL-balsamiq-sans.txt`                                                         |
| Comic Relief      | Google Fonts (`google/fonts`, `ofl/comicrelief`)  | SIL OFL 1.1 | oui : `OFL.txt` du dépôt, copié dans `lib/fonts/OFL-comic-relief.txt`                                                          |
| Patrick Hand      | Google Fonts (`google/fonts`, `ofl/patrickhand`)  | SIL OFL 1.1 | oui : `OFL.txt` du dépôt, copié dans `lib/fonts/OFL-patrick-hand.txt`                                                          |
| Shantell Sans     | Google Fonts (`google/fonts`, `ofl/shantellsans`) | SIL OFL 1.1 | oui : `OFL.txt` du dépôt, copié dans `lib/fonts/OFL-shantell-sans.txt`                                                         |
| Bangers           | Google Fonts (`google/fonts`, `ofl/bangers`)      | SIL OFL 1.1 | oui : `OFL.txt` du dépôt, copié dans `lib/fonts/OFL-bangers.txt`                                                               |

Les fichiers repris, leurs tailles et leurs empreintes SHA-256 sont listés dans `vendor/VERSIONS.md`. Les six polices sont embarquées hors ligne : leurs sous-ensembles WOFF2 sont intégrés dans `src/content/fonts.js` (API `FontFace`), les originaux et leurs licences restent dans `vendor/fonts/`. Les polices Anime Ace BB (Blambot) et CC Wild Words (Comicraft) ne sont **pas** embarquées : leurs licences ne permettent pas la redistribution dans un projet MIT ; les polices ci-dessus sont des équivalents libres.

## Téléchargés à la demande (jamais embarqués dans le paquet)

Adresses figées sur un commit et empreintes SHA-256 : `data/ocr-models.manifest.json`.

| Composant                                                                          | Source                                               | Licence annoncée              | Vérifié                                                                                                                                                               |
| ---------------------------------------------------------------------------------- | ---------------------------------------------------- | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Données de langue Tesseract (`tessdata_fast`)                                      | github.com/tesseract-ocr/tessdata_fast               | Apache-2.0                    | oui : fichier LICENSE du dépôt                                                                                                                                        |
| Dictionnaires PaddleOCR                                                            | github.com/PaddlePaddle/PaddleOCR                    | Apache-2.0                    | oui : fichier LICENSE du dépôt                                                                                                                                        |
| Modèles PP-OCRv5 convertis en ONNX (détecteur, lecteurs latin et chinois-japonais) | huggingface.co/nakamura196/ppocrv5-mobile-web-onnx   | Apache-2.0 d'après la fiche   | **à vérifier** (conversion communautaire)                                                                                                                             |
| Modèles PP-OCRv5 convertis en ONNX (russe, coréen)                                 | huggingface.co/monkt/paddleocr-onnx                  | Apache-2.0 d'après la fiche   | **à vérifier** (conversion communautaire)                                                                                                                             |
| manga-ocr (2025), export ONNX                                                      | huggingface.co/l0wgear/manga-ocr-2025-onnx           | modèle d'origine : Apache-2.0 | dépôt d'origine `kha-white/manga-ocr` : oui ; **l'export ONNX ne déclarait pas de licence propre** quand il a été consulté : à vérifier, ou refaire l'export soi-même |
| Détecteur de bulles `ogkalu/comic-text-and-bubble-detector`                        | huggingface.co/ogkalu/comic-text-and-bubble-detector | Apache-2.0 d'après la fiche   | **à vérifier**                                                                                                                                                        
