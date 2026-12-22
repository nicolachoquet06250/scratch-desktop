#!/usr/bin/env bash
# Publish a built web component (dist/web) to an orphan version branch
# named version/<major>.<minor>.<patch>, with the build contents at the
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

Serve this branch root over HTTP and embed:

\`\`\`html
<script src="/scratch-editor.js"></script>
<scratch-editor project-id="mon-projet" locale="fr"></scratch-editor>
\`\`\`

This branch is regenerated on every publication; do not commit to it.
EOF

cd "$DIST_DIR"
rm -rf .git
git init -q
git checkout -q --orphan "version/$VERSION"
git add -A
git -c user.name='github-actions[bot]' \
    -c user.email='41898282+github-actions[bot]@users.noreply.github.com' \
    commit -q -m "build(web): publish version $VERSION [skip ci]"
git push --force "$REMOTE_URL" "HEAD:refs/heads/version/$VERSION"
echo "Published version/$VERSION from $SOURCE_COMMIT"
