# Scratch Embed

Vitrine en français du Web Component `<scratch-editor>`. La branche `website` héberge le site statique Astro, Vue et TypeScript. Le code de l’éditeur reste sur `develop`.

## Développement

Utiliser la version Node.js indiquée dans `.nvmrc`.

```sh
npm ci
npm run dev
```

`npm run check` lance les contrôles de types. `npm run build` génère le site dans `dist/`. `npm run preview` sert la compilation localement. Pour un hébergement dans un sous-répertoire, définir le chemin lors de la compilation, par exemple `BASE_PATH=/scratch-desktop/ npm run build`.

## Chargement

À chaque ouverture, la démo consulte la dernière release stable de `nicolachoquet06250/scratch-desktop` sur GitHub puis charge `scratch-editor.js` depuis jsDelivr avec le tag obtenu. Si l’API est indisponible ou si le script versionné ne se charge pas, elle utilise l’alias jsDelivr `@latest`. Cet alias peut refléter la version précédente pendant la mise à jour du cache CDN. Aucune recompilation du site n’est nécessaire à chaque release.

La page `editor/` isole les styles et l’état global de Scratch dans une iframe. Les workers classiques du bundle sont chargés depuis le même CDN. Au premier lancement, un exemple de blocs est ajouté au projet par défaut. Les modifications restent dans IndexedDB sur l’appareil.

## Vérification manuelle

- Ouvrir la démo avec WebGL activé et vérifier la version affichée ainsi que le chargement du script depuis jsDelivr.
- Cliquer sur le drapeau vert, déplacer le personnage, puis recharger après la sauvegarde automatique.
- Passer en plein écran, en sortir et exporter un fichier .sb3.
- Tester la copie des exemples HTML, Vue et React et déplier les sections de la référence API.
- Bloquer l’API GitHub dans les outils de développement et vérifier que le script chargé utilise `@latest`.

Projet indépendant de la Scratch Foundation. Voir `LICENSE` et `TRADEMARK`.
