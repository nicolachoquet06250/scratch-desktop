# Scratch Embed

Vitrine en français du Web Component `<scratch-editor>`. La branche `website` héberge le site statique Astro, Vue et TypeScript. Le code de l’éditeur reste sur `develop`.

Le sélecteur de thème propose Clair, Système et Sombre. Par défaut, la vitrine suit les couleurs du système en temps réel. Le choix manuel est enregistré dans le navigateur. L’éditeur intégré conserve ses couleurs propres.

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

## Tests automatisés

Après `npm ci`, installer Chromium avec `npx playwright install chromium` si nécessaire. Sur Linux, la configuration accepte aussi `/usr/bin/chromium`. Pour indiquer un autre exécutable, définir `CHROMIUM_PATH`.

| Commande | Contrôles |
| --- | --- |
| `npm test` | Tests unitaires et composants Vue avec Vitest et jsdom |
| `npm run test:coverage` | Même suite avec couverture V8 et rapport HTML dans `coverage/index.html` |
| `npm run test:e2e` | Compilation puis tests Playwright sous Chromium sur le port local 4397 |
| `npm run test:all` | Contrôle des types, couverture et tests de bout en bout |

Vitest impose 100 % par fichier pour les instructions, branches, fonctions et lignes de tous les fichiers TypeScript et Vue sous `src/`. Le script de démarrage de l’éditeur se trouve dans `src/editor.ts`. Les pages et le balisage Astro sont vérifiés dans le navigateur. Les styles et le code tiers téléchargé depuis le CDN ne font pas partie de cette mesure.

Le parcours d’export et de restauration utilise le vrai composant et nécessite un accès réseau à jsDelivr. Les tests de panne et de navigation mobile simulent les réponses GitHub et CDN. Les tests de thème vérifient le suivi du système, le choix manuel et le fonctionnement sans stockage local. En cas d’échec, Playwright conserve les traces sous `test-results/`.

## Vérification manuelle

- Ouvrir la démo avec WebGL activé et vérifier la version affichée ainsi que le chargement du script depuis jsDelivr.
- Cliquer sur le drapeau vert, déplacer le personnage, puis recharger après la sauvegarde automatique.
- Passer en plein écran, en sortir et exporter un fichier .sb3.
- Tester la copie des exemples HTML, Vue et React et déplier les sections de la référence API.
- Bloquer l’API GitHub dans les outils de développement et vérifier que le script chargé utilise `@latest`.

Projet indépendant de la Scratch Foundation. Voir `LICENSE` et `TRADEMARK`.

## GitHub Pages et référencement

Le workflow [website.yml](.github/workflows/website.yml) s’exécute sur les pushes et les pull requests ciblant `website`. Il vérifie les types et la couverture, compile Astro avec `BASE_PATH=/scratch-desktop/`, puis exécute Playwright sur cette compilation. Pour reproduire ces vérifications localement, exécuter `BASE_PATH=/scratch-desktop/ npm run test:all`.

Les pull requests ne déploient rien. Sur un push vers `website`, le workflow transmet le dossier `dist/` testé à GitHub Pages via les actions officielles. Seul le job de déploiement peut écrire sur Pages et demander un jeton OIDC. Dans les paramètres du dépôt, la source de Pages doit être **GitHub Actions**. Aucune branche de publication supplémentaire ni aucun secret personnel ne sont nécessaires.

La page canonique est [Scratch Embed](https://nicolachoquet06250.github.io/scratch-desktop/). Elle contient des données structurées WebApplication et une carte Open Graph et X de 1 200 × 630 pixels. Seule la page d’accueil est référencée dans le [sitemap](https://nicolachoquet06250.github.io/scratch-desktop/sitemap.xml). La page interne de l’éditeur porte la directive `noindex`.

GitHub Pages sert le fichier du projet à `/scratch-desktop/robots.txt`. Les moteurs recherchent `/robots.txt` à la racine du domaine. Pour y annoncer le sitemap, ajouter sa directive `Sitemap` au fichier du site racine si celui-ci est administré séparément, ou soumettre directement le sitemap dans Google Search Console.
