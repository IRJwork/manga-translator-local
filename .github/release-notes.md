Extension de navigateur qui traduit les mangas, manhwas et webtoons directement dans la page, avec une IA locale (LM Studio ou Ollama). Pas encore publiée sur les magasins : utilise les archives ci-dessous.

### Télécharger

| Navigateur | Archive |
| --- | --- |
| Firefox 140+ (ordinateur) | `manga-translator-local-firefox-vX.Y.Z.zip` |
| Firefox pour Android 142+ | via addons.mozilla.org une fois publiée (paquet signé) ; pas l'archive `.zip` |
| Chrome, Edge, Brave, Opera (Chromium 116+, ordinateur) | `manga-translator-local-chrome-vX.Y.Z.zip` |

### Installer

- **Firefox (temporaire, archive non signée)** : ouvre `about:debugging#/runtime/this-firefox` → « Charger un module complémentaire temporaire… » → choisis le `.zip` téléchargé. L'extension reste active jusqu'à la fermeture de Firefox. Pour une installation permanente non signée : Firefox Developer Edition, Nightly ou ESR, `xpinstall.signatures.required` à `false` dans `about:config`, puis `about:addons` → roue dentée → « Installer un module à partir d'un fichier… » (renommer le `.zip` en `.xpi` si besoin).
- **Firefox pour Android** : l'archive `.zip` non signée ne s'installe pas durablement sur Android. Une fois l'extension publiée sur addons.mozilla.org, installe-la depuis cette fiche (paquet signé par Mozilla, mises à jour gérées par Firefox).
- **Chrome / Edge / Brave / Opera** : décompresse le `.zip` dans un dossier, ouvre `chrome://extensions` (ou `edge://extensions`, `brave://extensions`, `opera://extensions`), active le « Mode développeur », clique sur « Charger l'extension non empaquetée » et choisis le dossier contenant `manifest.json`. Garde ce dossier en place ; pour mettre à jour, remplace son contenu puis clique sur « Actualiser ».

### Première utilisation

Ouvre le popup de l'extension et télécharge le modèle de détection (obligatoire, environ 168 Mo), puis les modèles OCR utiles. Lance LM Studio ou Ollama avec ton modèle de traduction (sur cet ordinateur ou sur une autre machine de ton réseau local), ouvre une page de lecture et clique sur « Démarrer ». Pour un serveur réseau, saisis son adresse sous « Serveur de traduction » et accepte la demande de permission (**Autoriser ce serveur** dans le popup, ou au clic sur « Démarrer »).

### English

Download the archive for your browser above. **Firefox 140+**: open `about:debugging#/runtime/this-firefox` → *Load Temporary Add-on…* → choose the downloaded `.zip` (temporary until Firefox closes; for a permanent unsigned install use Developer Edition, Nightly or ESR with `xpinstall.signatures.required=false` in `about:config`). **Chrome / Edge / Brave / Opera**: extract the `.zip`, open `chrome://extensions`, enable *Developer mode*, click *Load unpacked* and pick the extracted folder containing `manifest.json`. Then open the extension popup, download the required detector model, and click *Start* on a reading page with LM Studio or Ollama running (on the same computer or on another machine of your local network; for a network server, enter its address under *Translation server* and allow the server when the popup asks). **Firefox for Android 142+**: the unsigned `.zip` cannot be installed permanently on Android; once the extension is published on addons.mozilla.org, install it from there (signed package).
