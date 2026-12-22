# scratch-editor web component — version 3.33.0

Prebuilt embedded web component, published by CI from `dist/web/`.

- Version: 3.33.0 (from package.json)
- Source commit: 37d9dbc985806b5707fe0aa3b8b555d9fc7e8652
- Published: 2026-12-22T15:39:34Z

## Installation

Ajoutez cette ligne dans les `dependencies` du `package.json` de votre
projet :

```json
"scratch-editor": "github:nicolachoquet06250/scratch-desktop#v3.33.0"
```

Ou, en ligne de commande :

```bash
npm install github:nicolachoquet06250/scratch-desktop#v3.33.0
```

Puis importez le package une fois dans votre page ou votre bundle ; il
définit l'élément `<scratch-editor>` :

```js
import 'scratch-editor';
```

```html
<scratch-editor project-id="mon-projet" locale="fr"></scratch-editor>
```

Attention aux assets : chargé par un `<script>` classique, le bundle
résout `static/`, `chunks/` et `extension-worker.js` par rapport à
sa propre URL. Mais importé dans un bundle module (Vite, webpack…),
`document.currentScript` est null : les assets sont alors résolus par
rapport à l'URL de la page, pas du bundle. Servez donc ces dossiers par
rapport à la page (typiquement à la racine du site), ou pointez
explicitement l'élément vers le dossier du build servi :

```html
<scratch-editor project-id="mon-projet" locale="fr"
                base-path="/scratch/"
                asset-base-url="/scratch/static/fetched/"></scratch-editor>
```

Ou servez directement le contenu de cette branche et chargez le script
tel quel :

```html
<script src="/scratch-editor.js"></script>
<scratch-editor project-id="mon-projet" locale="fr"></scratch-editor>
```

Cette version est aussi publiée en GitHub Release `v3.33.0` (tag du
même nom que cette branche, sur le même commit de build) avec ce
README en description et le build en pièce jointe
`scratch-editor-v3.33.0.zip`.

This branch is regenerated on every publication; do not commit to it.
