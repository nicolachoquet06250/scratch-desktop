#!/usr/bin/env bash
# Publish a built web component (dist/web) to an orphan vX.Y.Z branch
# named v<major>.<minor>.<patch>, with the build contents at the
# branch root. The branch is regenerated and force-pushed on every
# publication so build history (~100 MiB per build) never accumulates.
#
# In the same gesture, a tag with the SAME name vX.Y.Z is force-pushed
# onto the exact same build commit, and a GitHub Release for that tag
# is created or updated (title "scratch-editor vX.Y.Z", description =
# the generated branch README, asset = scratch-editor-vX.Y.Z.zip with
# the published build). Branch and tag sharing a name is safe here
# precisely because they always point at the same commit and move
# together on every republication: the npm install line
# github:...#vX.Y.Z resolves to the build either way, never to the
# develop sources. The release step needs gh + GITHUB_REPOSITORY +
# GITHUB_TOKEN (all provided by GitHub Actions with the automatic
# token, no custom secret); without them it is skipped with a clear
# message and the branch/tag publication still succeeds.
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

Cette version est aussi publiée en GitHub Release \`v$VERSION\` (tag du
même nom que cette branche, sur le même commit de build) avec ce
README en description et le build en pièce jointe
\`scratch-editor-v$VERSION.zip\`.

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

DIST_ABS="$(cd "$DIST_DIR" && pwd)"

cd "$DIST_DIR"
rm -rf .git
git init -q
git checkout -q --orphan "v$VERSION"
git add -A
git -c user.name='github-actions[bot]' \
    -c user.email='41898282+github-actions[bot]@users.noreply.github.com' \
    commit -q -m "build(web): publish version $VERSION [skip ci]"
git push --force "$REMOTE_URL" "HEAD:refs/heads/v$VERSION"
# Same-name tag on the same build commit, moved in force together
# with the branch on every republication (see header). Pushing the
# tag cannot retrigger CI: the workflow push trigger is limited to
# the develop branch.
git tag -f "v$VERSION" HEAD
git push --force "$REMOTE_URL" "refs/tags/v$VERSION"
echo "Published v$VERSION from $SOURCE_COMMIT"

# GitHub Release for the vX.Y.Z tag: description is the generated
# branch README verbatim, asset is a zip of the published build.
# Idempotent: first publication creates the release, republication
# edits title/notes and replaces the asset (--clobber). Skipped
# cleanly outside GitHub Actions (local runs, tests) when gh, the
# repository or the token are missing.
if ! command -v gh >/dev/null 2>&1; then
    echo "Skipping GitHub Release v$VERSION: gh not found in PATH"
elif [ -z "${GITHUB_REPOSITORY:-}" ]; then
    echo "Skipping GitHub Release v$VERSION: GITHUB_REPOSITORY not set"
elif [ -z "${GH_TOKEN:-}" ] && [ -z "${GITHUB_TOKEN:-}" ]; then
    echo "Skipping GitHub Release v$VERSION: no GH_TOKEN/GITHUB_TOKEN"
else
    # gh reads GH_TOKEN; the workflow passes the automatic token as
    # GITHUB_TOKEN.
    export GH_TOKEN="${GH_TOKEN:-$GITHUB_TOKEN}"
    ZIP_DIR="$(mktemp -d)"
    ZIP_PATH="$ZIP_DIR/scratch-editor-v$VERSION.zip"
    # Zip the published build contents (no .git, no sourcemaps: they
    # were removed above). zip is preinstalled on ubuntu runners;
    # fall back to python3 elsewhere.
    if command -v zip >/dev/null 2>&1; then
        (cd "$DIST_ABS" && zip -qr "$ZIP_PATH" \
            scratch-editor.js chunks static extension-worker.js \
            index.html README.md package.json .nojekyll)
    else
        (cd "$DIST_ABS" && python3 -m zipfile -c "$ZIP_PATH" \
            scratch-editor.js chunks static extension-worker.js \
            index.html README.md package.json .nojekyll)
    fi
    if gh release view "v$VERSION" --repo "$GITHUB_REPOSITORY" \
            >/dev/null 2>&1; then
        gh release edit "v$VERSION" --repo "$GITHUB_REPOSITORY" \
            --title "scratch-editor v$VERSION" \
            --notes-file "$DIST_ABS/README.md"
        gh release upload "v$VERSION" "$ZIP_PATH" \
            --repo "$GITHUB_REPOSITORY" --clobber
        echo "Updated GitHub Release v$VERSION (README notes, zip asset)"
    else
        # The tag was just pushed on the build commit, so gh attaches
        # the release to it as-is (no --target: never let it create
        # the tag from develop).
        gh release create "v$VERSION" "$ZIP_PATH" \
            --repo "$GITHUB_REPOSITORY" \
            --title "scratch-editor v$VERSION" \
            --notes-file "$DIST_ABS/README.md"
        echo "Created GitHub Release v$VERSION (README notes, zip asset)"
    fi
    rm -rf "$ZIP_DIR"
fi
