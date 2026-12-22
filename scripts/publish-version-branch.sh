#!/usr/bin/env bash
# Publish a built web component (dist/web) to an orphan vX.Y.Z branch
# named v<major>.<minor>.<patch>, with the build contents at the
# branch root. The branch is regenerated and force-pushed on every
# publication so build history (~100 MiB per build) never accumulates.
#
# Usage: publish-version-branch.sh <dist-dir> <version> <remote-url> [source-commit]
set -euo pipefail

DIST_DIR="${1:?dist directory required}"
VERSION="${2:?version required}"
REMOTE_URL="${3:?remote url required}"
SOURCE_COMMIT="${4:-unknown}"

if ! printf '%s' "$VERSION" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+$'; then
    echo "Invalid version '$VERSION': expected major.minor.patch" >&2
    exit 1
fi
if [ ! -f "$DIST_DIR/index.html" ] || [ ! -f "$DIST_DIR/scratch-editor.js" ]; then
    echo "No web build found in $DIST_DIR (index.html / scratch-editor.js missing)" >&2
    exit 1
fi

# Sourcemaps are large (scratch-editor.js.map alone is ~24 MiB) and only
# useful while debugging the bundle; keep the published branch lean.
rm -f "$DIST_DIR"/*.map
# Let GitHub Pages serve chunks/ and static/ exactly as built.
touch "$DIST_DIR/.nojekyll"

cat > "$DIST_DIR/README.md" <<EOF
# scratch-editor web component — version $VERSION

Prebuilt embedded web component, published by CI from \`dist/web/\`.

- Version: $VERSION (from package.json)
- Source commit: $SOURCE_COMMIT
- Published: $(date -u +%Y-%m-%dT%H:%M:%SZ)

## Installation

Ajoutez cette ligne dans les \`dependencies\` du \`package.json\` de votre
projet :

\`\`\`json
"scratch-editor": "github:nicolachoquet06250/scratch-desktop#v$VERSION"
\`\`\`

Ou, en ligne de commande :

\`\`\`bash
npm install github:nicolachoquet06250/scratch-desktop#v$VERSION
\`\`\`

Puis importez le package une fois dans votre page ou votre bundle ; il
définit l'élément \`<scratch-editor>\` :

\`\`\`js
import 'scratch-editor';
\`\`\`

\`\`\`html
<scratch-editor project-id="mon-projet" locale="fr"></scratch-editor>
\`\`\`

Attention aux assets : chargé par un \`<script>\` classique, le bundle
résout \`static/\`, \`chunks/\` et \`extension-worker.js\` par rapport à
sa propre URL. Mais importé dans un bundle module (Vite, webpack…),
\`document.currentScript\` est null : les assets sont alors résolus par
rapport à l'URL de la page, pas du bundle. Servez donc ces dossiers par
rapport à la page (typiquement à la racine du site), ou pointez
explicitement l'élément vers le dossier du build servi :

\`\`\`html
<scratch-editor project-id="mon-projet" locale="fr"
                base-path="/scratch/"
                asset-base-url="/scratch/static/fetched/"></scratch-editor>
\`\`\`

Ou servez directement le contenu de cette branche et chargez le script
tel quel :

\`\`\`html
<script src="/scratch-editor.js"></script>
<scratch-editor project-id="mon-projet" locale="fr"></scratch-editor>
\`\`\`

This branch is regenerated on every publication; do not commit to it.
EOF

# Minimal package.json so the version branch installs cleanly as a git
# dependency (npm needs a package.json at the branch root). The bundle is
# a prebuilt IIFE that defines <scratch-editor> as a side effect, so no
# prepare/postinstall script is needed.
cat > "$DIST_DIR/package.json" <<EOF
{
  "name": "scratch-editor",
  "version": "$VERSION",
  "description": "Scratch editor as an embedded web component (<scratch-editor>) with IndexedDB project storage, prebuilt from nicolachoquet06250/scratch-desktop.",
  "license": "AGPL-3.0-only",
  "repository": {
    "type": "git",
    "url": "git+https://github.com/nicolachoquet06250/scratch-desktop.git"
  },
  "main": "./scratch-editor.js",
  "exports": {
    ".": "./scratch-editor.js",
    "./scratch-editor.js": "./scratch-editor.js",
    "./package.json": "./package.json"
  },
  "sideEffects": true,
  "files": [
    "scratch-editor.js",
    "chunks",
    "static",
    "extension-worker.js",
    "index.html",
    "README.md"
  ]
}
EOF

cd "$DIST_DIR"
rm -rf .git
git init -q
git checkout -q --orphan "v$VERSION"
git add -A
git -c user.name='github-actions[bot]' \
    -c user.email='41898282+github-actions[bot]@users.noreply.github.com' \
    commit -q -m "build(web): publish version $VERSION [skip ci]"
git push --force "$REMOTE_URL" "HEAD:refs/heads/v$VERSION"
echo "Published v$VERSION from $SOURCE_COMMIT"
