# Scratch embedded — web component + IndexedDB

Ce fork ajoute un mode **embedded web** à scratch-desktop : l'éditeur
Scratch tourne dans une page web sous forme de web component
`<scratch-editor>`, et le projet (code + assets) est stocké dans
**IndexedDB**, sans serveur et sans Electron. Le mode desktop Electron
existant n'est pas modifié.

> Licence AGPL-3.0-only (voir `LICENSE`) et marque Scratch (voir
> `TRADEMARK`) : ce n'est pas un produit officiel de la Scratch
> Foundation, ne le présentez pas comme tel.

## Build

Le build web utilise **Vite** (`vite.config.web.mjs`) ; seul le build
Electron (desktop) reste en webpack, inchangé.

```bash
npm ci            # avec un npm récent (le lockfile exige npm >= 11)
npm run build:web # Vite, produit dist/web/
npm run start:web # Vite dev server, démo sur http://localhost:8601
npm test          # lint + tests unitaires web (IndexedDB, round-trip .sb3)
```

`dist/web/` doit être hébergé **en entier** : le bundle
`scratch-editor.js` (~16 Mio minifié, c'est l'éditeur complet) charge
`chunks/`, `extension-worker.js` et `static/` (médias des blocs,
bibliothèques costumes/sons, assets fetchés) par rapport à sa propre URL.

## Installation depuis la branche de version

Le CI publie le build sur une branche `vX.Y.Z`, où X.Y.Z est la version
lue dans `package.json` au moment du build. Cette branche contient un
`package.json` minimal : elle s'installe donc comme une dépendance git
npm. Ajoutez cette ligne dans les `dependencies` du `package.json` de
votre projet, en remplaçant X.Y.Z par la version voulue (par exemple
`v3.32.1` pour la version actuelle) :

```json
"scratch-editor": "github:nicolachoquet06250/scratch-desktop#vX.Y.Z"
```

Ou, en ligne de commande :

```bash
npm install github:nicolachoquet06250/scratch-desktop#vX.Y.Z
```

Le README de chaque branche de version contient cette même ligne avec
sa version exacte déjà remplie.

### Release GitHub automatique

Dans le même geste de publication, le CI crée ou met à jour une
**GitHub Release** pour la version publiée :

- un **tag `vX.Y.Z`**, du même nom que la branche de version, pointant
  sur **le même commit de build** que la branche. Branche et tag
  partagent donc un nom, sans ambiguïté dangereuse : ils désignent
  toujours le même commit et sont déplacés ensemble, en force, à
  chaque republication. La ligne
  `github:nicolachoquet06250/scratch-desktop#vX.Y.Z` installe ainsi
  toujours le build publié, jamais les sources de `develop`.
- titre `scratch-editor vX.Y.Z`, **description = le README généré de
  la branche** (ligne d'installation dynamique incluse) ;
- pièce jointe `scratch-editor-vX.Y.Z.zip` contenant le build publié
  (`scratch-editor.js`, `chunks/`, `static/`, `extension-worker.js`,
  `index.html`, `README.md`, `package.json`, sans sourcemaps), en
  plus des archives de code source que GitHub ajoute automatiquement
  pour le tag.

La publication est idempotente : première publication d'une version =
création de la release ; republication de la même version (branche
régénérée) = tag déplacé sur le nouveau commit de build, description
réécrite et zip remplacé. Tout passe par le token automatique de
GitHub Actions (`contents: write`), aucun secret à créer.

Puis importez le package une fois ; il définit l'élément
`<scratch-editor>` :

```js
import 'scratch-editor';
```

Attention aux assets : chargé par un `<script>` classique, le bundle
résout `static/`, `chunks/` et `extension-worker.js` par rapport à sa
propre URL. Mais importé dans un bundle module (Vite, webpack…),
`document.currentScript` est null : les assets sont alors résolus par
rapport à l'URL de la page, pas du bundle. Servez donc ces dossiers par
rapport à la page (typiquement à la racine du site), ou pointez
explicitement l'élément vers le dossier du build servi :

```html
<scratch-editor project-id="mon-projet" locale="fr"
                base-path="/scratch/"
                asset-base-url="/scratch/static/fetched/"></scratch-editor>
```

## Intégration dans une page

```html
<meta charset="utf-8">
<script src="/scratch/dist/web/scratch-editor.js"></script>

<scratch-editor project-id="mon-projet" locale="fr"
                style="display:block; height:100vh"></scratch-editor>
```

La page hôte doit être en UTF-8 (le bundle contient les traductions).
Donnez une hauteur à l'élément : l'éditeur a besoin d'environ
1024×640 px minimum (comme l'app desktop), en dessous il défile.

### Attributs

| Attribut | Rôle |
|---|---|
| `project-id` | Id IndexedDB du projet à ouvrir et autosauvegarder. Absent : projet par défaut, pas d'autosave. |
| `locale` | Langue de l'éditeur (`fr`, `en`, …). |
| `autosave` | Autosave débouncé (2 s) après chaque changement. `autosave="false"` pour désactiver. |
| `db-name` | Nom de la base IndexedDB (défaut `scratch-embedded`). |
| `show-import-export` | Barre d'outils import/export, affichée sauf `show-import-export="false"`. Le glisser-déposer reste actif dans tous les cas. |
| `asset-base-url` | Base URL des assets de la bibliothèque média (fichiers md5ext, ex. sortie de `npm run fetch`), essayée avant le réseau. Défaut : `static/fetched/` à côté du bundle. |
| `base-path` | Base path du dossier `static/` du bundle (défaut : dérivé de l'URL du bundle). |

### Import / export de fichiers Scratch

- **Bouton « Importer un projet Scratch »** : sélecteur de fichier
  acceptant `.sb3`, `.sb2` et `.sb` (scratch-vm charge les trois).
- **Glisser-déposer** : déposez un fichier `.sb3`/`.sb2`/`.sb`
  directement sur l'éditeur ; un overlay s'affiche pendant le drag.
- Le projet importé remplace le projet courant, prend le nom du fichier
  comme titre, et est enregistré dans IndexedDB sous le `project-id`
  courant (ou un id dérivé du nom du fichier si aucun `project-id`).
  Un fichier invalide est rejeté sans toucher au projet courant.
- **Bouton « Exporter en .sb3 »** : télécharge le projet courant en
  fichier `.sb3` nommé d'après son titre (sanitisé).

### Méthodes (toutes async)

```js
const editor = document.querySelector('scratch-editor');
await editor.loadProject('autre-projet'); // par id IndexedDB, ou .sb3 (Blob/ArrayBuffer)
await editor.saveProject();               // code + assets -> IndexedDB
const blob = await editor.exportSb3();    // Blob .sb3
await editor.downloadSb3();               // export + téléchargement navigateur
await editor.importSb3(blob);             // remplace le projet courant
await editor.importFile(file);            // idem, avec titre/id depuis le nom du fichier
const projets = await editor.listProjects();
await editor.deleteProject('autre-projet');
editor.vm;                                // instance scratch-vm (une fois prêt)
```

### Événements

`scratch-ready` (`{projectId, loadedFromDb}`), `scratch-change`,
`scratch-save` (`{projectId, updatedAt}`), `scratch-import`
(`{fileName, projectId}`), `scratch-export` (`{fileName}`),
`scratch-error` (`{error}`). Ils remontent (`bubbles`, `composed`).

## Schéma IndexedDB

Base `scratch-embedded` (configurable), deux object stores :

- **`projects`** (clé `id`) : `{id, title, projectJson, assetIds, updatedAt}`
  — `projectJson` est le **code** du projet (le `project.json` du .sb3),
  `assetIds` liste les clés de ses assets.
- **`assets`** (clé `key` = nom md5ext, ex. `abc123….svg`) :
  `{key, assetId, dataFormat, assetType, data, updatedAt}` — `data` est
  un `Uint8Array` avec les octets bruts de l'asset.

Le code et chaque asset sont donc des enregistrements séparés, pas un
blob .sb3 opaque : modifier un costume ne réécrit que cet asset, et les
assets (adressés par md5) sont partagés entre projets. À l'ouverture,
le .sb3 est reconstruit depuis ces enregistrements ; à la sauvegarde,
le .sb3 produit par la VM est découpé en code + assets. Les assets
créés dans l'éditeur (peinture, enregistrement sonore) passent aussi
par IndexedDB : `src/web/IndexedDBStorageHelper.js` enregistre un
helper scratch-storage pour la lecture et surcharge `storage.store`
(scratch-storage n'envoie les écritures qu'au helper web/serveur, un
helper seul ne suffirait pas).

Les assets de la bibliothèque Scratch absents d'IndexedDB sont cherchés
dans `static/fetched/` (si vous avez lancé `npm run fetch` et hébergé
le résultat), puis mis en cache dans IndexedDB ; à défaut, le
comportement web par défaut (CDN Scratch) s'applique.

## Limites honnêtes

- **Une seule instance par page** : scratch-gui/Blockly gardent un état
  global à la page. Un deuxième `<scratch-editor>` émet `scratch-error`
  au lieu de se monter.
- **Light DOM, pas de shadow DOM** : le CSS global de scratch-gui, les
  portails ReactModal et l'injection DOM de Blockly cassent dans un
  shadow root. Les styles de la page hôte peuvent donc influencer
  l'éditeur (et inversement).
- Le dossier `dist/web/` entier doit être hébergé ; le bundle seul ne
  suffit pas (chunks, worker d'extensions, `static/`).
- Extensions matérielles (micro:bit, LEGO, …) : non garanties en web
  (Web Bluetooth/USB selon le navigateur, pas de pont Electron).
- Pas de compte, pas de cloud, pas de partage : tout est local au
  navigateur (IndexedDB est lié à l'origine de la page).
- Le bouton natif « Enregistrer maintenant » de Scratch n'est pas
  activé (`canSave: false`, comme le desktop) : la sauvegarde passe par
  l'autosave IndexedDB, `saveProject()` et l'export .sb3.
