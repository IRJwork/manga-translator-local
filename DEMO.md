# Galerie : avant / après traduction

[README français](README.fr.md) · [English README](README.md) · [Matériel et configuration](MATERIEL.md)

Cette galerie montre le résultat de l'extension **directement dans la page** : à gauche la page d'origine, à droite la même page avec les bulles traduites et redessinées par-dessus.

> **Images de démonstration.** Les captures sont stockées dans [`docs/imgs/`](docs/imgs/)
>
> Les aperçus illustrent le rendu ; le résultat réel dépend de la qualité de la page, du lecteur OCR, du modèle de traduction et de la police choisis.

## 1. Manga — Anglais → français

| Avant | Après |
|:-----:|:-----:|
| ![Manga noir et blanc avant traduction](docs/imgs/demo-manga-avant_eng1.png) | ![Le même manga avec les bulles traduites en français](docs/imgs/demo-manga-apres_fr1.png) |
| *Avant — bulles d'origine* | *Après — bulles traduites en français dans la page* |

| Avant | Après |
|:-----:|:-----:|
| ![Manga noir et blanc avant traduction](docs/imgs/demo-manga-avant_eng2.png) | ![Le même manga avec les bulles traduites en français](docs/imgs/demo-manga-apres_fr2.png) |
| *Avant — bulles d'origine* | *Après — bulles traduites en français dans la page* |

**Recette de la capture**

| Élément | Valeur conseillée |
|---|---|
| Type de page | Manga noir et blanc, lecture japonaise |
| Lecteur de texte | `Hybride` |
| Ce que l'après doit montrer | Les bulles remplacées par leur traduction, le texte ajusté à la place disponible et le fond de la bulle échantillonné sur la page |

## 2. Webtoon — Anglais → français

| Avant | Après |
|:-----:|:-----:|
| ![Webtoon couleur avant traduction](docs/imgs/demo-webtoon-avant_eng1.png) | ![Le même webtoon avec les bulles traduites en français](docs/imgs/demo-webtoon-apres_fr1.png) |
| *Avant — dialogue d'origine* | *Après — dialogue traduit en français* |

| Avant | Après |
|:-----:|:-----:|
| ![Webtoon couleur avant traduction](docs/imgs/demo-webtoon-avant_eng2.png) | ![Le même webtoon avec les bulles traduites en français](docs/imgs/demo-webtoon-apres_fr2.png) |
| *Avant — dialogue d'origine* | *Après — dialogue traduit en français* |

**Recette de la capture**

| Élément | Valeur conseillée |
|---|---|
| Type de page | Webtoon couleur, bande verticale |
| Lecteur de texte | `Auto` (PaddleOCR pour le coréen, avec repli sur Tesseract si les lots manquent) |
| Ce que l'après doit montrer | Plusieurs bulles d'une même planche traduites, y compris sur un webtoon long |

## 3. Comics — anglais → français

| Avant | Après |
|:-----:|:-----:|
| ![Comics en anglais avant traduction](docs/imgs/demo-comics-avant_eng1.png) | ![Le même comics avec les bulles et l'onomatopée traduites en français](docs/imgs/demo-comics-apres_fr1.png) |
| *Avant — bulles et onomatopée en anglais* | *Après — traduction française et onomatopée adaptée* |

| Avant | Après |
|:-----:|:-----:|
| ![Comics en anglais avant traduction](docs/imgs/demo-comics-avant_eng2.png) | ![Le même comics avec les bulles et l'onomatopée traduites en français](docs/imgs/demo-comics-apres_fr2.png) |
| *Avant — bulles et onomatopée en anglais* | *Après — traduction française et onomatopée adaptée* |

**Recette de la capture**

| Élément | Valeur conseillée |
|---|---|
| Type de page | Comics couleur, scène d'action |
| Langue d'origine | Anglais |
| Lecteur de texte | `Auto` (PaddleOCR pour l'anglais) ou `Vision` avec un modèle compatible |
| Option utile | « Traduire le texte hors bulle » (activée par défaut) pour les onomatopées posées sur le dessin |

## Polices disponibles

Le sélecteur **Police du texte** du popup propose huit choix. Les six premières sont des polices libres (SIL OFL 1.1) **embarquées dans l'extension** : aucun CDN n'est contacté. Les deux dernières utilisent les polices système.

| Clé | Libellé dans le popup | Police | Style et usage conseillé |
|---|---|---|---|
| `comic` | Manga (style BD) | Comic Neue | Dialogue courant, style BD classique (choix par défaut) |
| `balsamiq` | Lettrage comics (Balsamiq) | Balsamiq Sans | Bulles de comics, lettrage propre et lisible |
| `relief` | Bulle BD (Comic Relief) | Comic Relief | BD ronde, bulles de dialogue expressives |
| `hand` | Manuscrite (Patrick Hand) | Patrick Hand | Récits, notes, ton intime |
| `shantell` | Comics moderne (Shantell Sans) | Shantell Sans | Webtoons et comics contemporains |
| `bangers` | Titres et onomatopées (Bangers) | Bangers | Titres, onomatopées, dialogues énergiques (capitales) |
| `sans` | Sans-serif nette | Polices système | Lisibilité maximale |
| `serif` | Serif de lecture | Georgia / Times New Roman | Texte narratif |

Les polices commerciales Anime Ace BB (Blambot) et CC Wild Words (Comicraft) ne sont pas distribuées dans le projet, car leur licence ne permet pas la redistribution dans un dépôt MIT ; les polices ci-dessus sont des équivalents libres. Détails des licences : [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Les captures sont réservées à la documentation du dépôt : elles ne sont pas copiées dans `dist/` ni dans les archives de l'extension.

## English

This gallery shows the extension at work directly on a page: original page on the left, translated page on the right.

The capture recipes above are only suggestions: the manga demo uses Japanese with `manga-ocr` (or `Auto`), the webtoon demo uses Korean with `Auto`, and the comics demo uses English with a lively display font (`bangers`). All six bundled lettering fonts are free (SIL OFL 1.1) and work offline. The commercial Anime Ace BB and CC Wild Words fonts are not redistributed. Actual results depend on the page, the OCR reader, the local translation model and the selected font.
