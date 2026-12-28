# Politique de confidentialité / Privacy policy

## English

**Manga Translator Local** works on your computer or on your local network. It has no account, no analytics and no telemetry, and the developers receive no data.

**What the extension does with your data**
- It reads the images of the pages you choose to translate, and processes them **locally**: bubble detection, optional local OCR (Tesseract, PaddleOCR or manga-ocr) and image placement all run in your browser.
- It sends the recognized text (or image crops, in *Vision* mode and for the bubbles re-read by the model in *Hybrid* mode) to the **model server you configure** — by default a server on your own computer (LM Studio or Ollama). You may point it to another machine on your local network (for example `http://192.168.1.50:1234`); the extension asks for your permission before contacting any address other than localhost. If you configure a remote server, your text or images go to that server and its operator's policy applies.
- It fetches images from the site you are reading when the browser page cannot give them directly (the same request your browser would make). Reading protected images is limited to images, without cookies, and to public hosts.

**Downloads you trigger**
When you click *Download*, the extension fetches the bubble detector model and OCR models/packs from **Hugging Face** and **raw.githubusercontent.com**. These servers see a normal web request (IP address, browser user agent). No page content or personal data is sent. Each file is checked against a size and SHA-256 fingerprint before use. Models are data; the extension's code is never downloaded.

**Update check**
When you open the popup or the options page (at most once every 24 hours; the *Check for updates* button also runs it), the extension asks the public GitHub API (`api.github.com`) for the latest published release of its GitHub repository. As with any web request, GitHub sees your IP address and browser user agent; no page content, settings or identifier is sent, and nothing is downloaded or installed automatically. The result (latest version seen, or "no release") and any version you chose to postpone are kept locally. To check whether a newer version exists, the extension only compares version numbers; the new archive is fetched by your browser only if you click the update button.

**What is stored on your device**
Your settings, a translation cache (memory, and optionally disk for a configurable number of days; disk cache is disabled in private browsing and can be turned off with 0 days), the downloaded models and the update-check result, all in the extension's private storage. You can delete the models from the popup or the options page, clear the cache from the options page or popup, and remove the rest by uninstalling the extension.

**Permissions**
- Access to the sites you read (`<all_urls>`, optional, requested when you start a translation): to read their images and display the translation.
- Access to `huggingface.co` and `raw.githubusercontent.com` (optional, requested when you click *Download*): to download models.
- `localhost` / `127.0.0.1` host access (required): to reach your local LM Studio or Ollama server.
- Host access to the translation server address you enter (optional, requested when you click **Allow this server** or **Start**): only for an address other than localhost, for example a machine on your local network. The permission can be revoked at any time in the browser's extension settings.
- Storage, active tab, scripting, `declarativeNetRequest` (session rules for image Referer/Origin headers, removed with the tab) and, on Chrome, `offscreen`: to keep your settings, work on the current page and run the local engine.

**Contact:** open an issue in the project repository. For a security vulnerability, use the private vulnerability report as described in `SECURITY.md`.

## Français

**Manga Translator Local** travaille sur ton ordinateur ou sur ton réseau local. Il n'y a ni compte, ni statistiques, ni télémétrie, et les développeurs ne reçoivent aucune donnée.

**Ce que l'extension fait de tes données**
- Elle lit les images des pages que tu choisis de traduire et les traite **localement** : détection des bulles, OCR local éventuel (Tesseract, PaddleOCR ou manga-ocr) et placement des bulles se font dans ton navigateur.
- Elle envoie le texte reconnu (ou des extraits d'image, en mode *Vision* et pour les bulles relues par le modèle en mode *Hybride*) au **serveur de modèle que tu configures** — par défaut un serveur sur ton propre ordinateur (LM Studio ou Ollama). Tu peux indiquer une autre machine de ton réseau local (par exemple `http://192.168.1.50:1234`) : l'extension demande ton accord avant de contacter toute adresse autre que localhost. Si tu configures un serveur distant, ton texte ou tes images y sont envoyés et la politique de son exploitant s'applique.
- Elle récupère des images auprès du site que tu lis quand la page ne peut pas les fournir directement (la même requête que ton navigateur). La lecture d'images protégées est limitée aux images, sans cookies, et aux hôtes publics.

**Téléchargements que tu déclenches**
Quand tu cliques sur *Télécharger*, l'extension récupère le modèle de détection des bulles et les modèles/lots OCR sur **Hugging Face** et **raw.githubusercontent.com**. Ces serveurs voient une requête web normale (adresse IP, agent utilisateur du navigateur). Aucun contenu de page ni donnée personnelle n'est envoyé. Chaque fichier est vérifié (taille + empreinte SHA-256) avant d'être utilisé. Les modèles sont des données ; le code de l'extension n'est jamais téléchargé.

**Contrôle des mises à jour**
À l'ouverture du popup ou de la page d'options (au plus une fois toutes les 24 h ; le bouton *Vérifier les mises à jour* le lance aussi), l'extension demande à l'API publique GitHub (`api.github.com`) la dernière release publiée de son dépôt GitHub. Comme pour toute requête web, GitHub voit ton adresse IP et l'agent utilisateur du navigateur ; aucun contenu de page, réglage ni identifiant n'est envoyé, et rien n'est téléchargé ni installé automatiquement. Le résultat (dernière version vue, ou « aucune release ») et la version que tu as choisi de reporter sont conservés localement. Pour savoir si une version plus récente existe, l'extension compare seulement des numéros de version ; la nouvelle archive n'est téléchargée par ton navigateur que si tu cliques sur le bouton de mise à jour.

**Ce qui est stocké sur ton appareil**
Tes réglages, un cache de traduction (en mémoire, et éventuellement sur disque pendant un nombre de jours réglable ; le cache disque est désactivé en navigation privée et peut être coupé en mettant 0 jour), les modèles téléchargés et le résultat du contrôle de version, dans le stockage privé de l'extension. Tu peux supprimer les modèles depuis le popup ou la page d'options, vider le cache depuis la page d'options ou le popup, et effacer le reste en désinstallant l'extension.

**Permissions**
- Accès aux sites que tu lis (`<all_urls>`, facultatif, demandé au démarrage d'une traduction) : lire leurs images et afficher la traduction.
- Accès à `huggingface.co` et `raw.githubusercontent.com` (facultatif, demandé au clic sur *Télécharger*) : télécharger les modèles.
- Accès aux hôtes `localhost` / `127.0.0.1` (obligatoire) : joindre ton serveur local LM Studio ou Ollama.
- Accès à l'hôte du serveur de traduction que tu saisis (facultatif, demandé au clic sur **Autoriser ce serveur** ou **Démarrer**) : uniquement pour une adresse autre que localhost, par exemple une machine de ton réseau local. La permission peut être retirée à tout moment dans les réglages des extensions du navigateur.
- Stockage, onglet actif, scripts, `declarativeNetRequest` (règles de session pour les en-têtes Referer/Origin des images, supprimées avec l'onglet) et, sur Chrome, `offscreen` : garder tes réglages, agir sur la page courante et faire tourner le moteur local.

**Contact :** ouvre un ticket dans le dépôt du projet. Pour une faille de sécurité, utilise le signalement privé décrit dans `SECURITY.md`.

**Email:** [rolandjunior799@gmail.com](mailto:rolandjunior799@gmail.com)
