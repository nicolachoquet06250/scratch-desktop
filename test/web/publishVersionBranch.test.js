const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const repoRoot = path.resolve(__dirname, '..', '..');

for (const version of ['3.32.0', '9.9.9']) {
    test(`version branch README and package.json follow version ${version}`, () => {
        const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scratch-publish-'));
        try {
            const dist = path.join(tmp, 'dist');
            fs.mkdirSync(path.join(dist, 'static'), {recursive: true});
            fs.mkdirSync(path.join(dist, 'chunks'), {recursive: true});
            fs.writeFileSync(path.join(dist, 'index.html'), '<html></html>\n');
            fs.writeFileSync(path.join(dist, 'scratch-editor.js'), '// bundle\n');
            fs.writeFileSync(path.join(dist, 'extension-worker.js'), '// worker\n');

            const remote = path.join(tmp, 'remote.git');
            execFileSync('git', ['init', '-q', '--bare', remote]);
            const output = execFileSync('bash', [
                path.join(repoRoot, 'scripts', 'publish-version-branch.sh'),
                dist,
                version,
                remote,
                'deadbeef'
            ], {
                encoding: 'utf8',
                env: {
                    ...process.env,
                    GITHUB_REPOSITORY: '',
                    GITHUB_TOKEN: '',
                    GH_TOKEN: ''
                }
            });
            assert.ok(output.includes('Skipping GitHub Release'),
                'release step skipped without repo/token, branch still ok');

            const readme = fs.readFileSync(path.join(dist, 'README.md'), 'utf8');
            assert.ok(readme.includes(
                `"scratch-editor": "github:nicolachoquet06250/scratch-desktop#v${version}"`
            ), 'README gives the package.json dependency line');
            assert.ok(readme.includes(
                `npm install github:nicolachoquet06250/scratch-desktop#v${version}`
            ), 'README gives the npm install command');
            assert.ok(readme.includes('document.currentScript'),
                'README documents the module bundle asset resolution');
            assert.ok(readme.includes('base-path='),
                'README documents explicit base-path configuration');

            const pkg = JSON.parse(
                fs.readFileSync(path.join(dist, 'package.json'), 'utf8')
            );
            assert.equal(pkg.name, 'scratch-editor');
            assert.equal(pkg.version, version);
            assert.equal(pkg.main, './scratch-editor.js');
            assert.equal(pkg.exports['.'], './scratch-editor.js');
            assert.equal(pkg.sideEffects, true);
            assert.equal(pkg.license, 'AGPL-3.0-only');
            for (const entry of [
                'scratch-editor.js', 'chunks', 'static',
                'extension-worker.js', 'index.html', 'README.md'
            ]) {
                assert.ok(pkg.files.includes(entry), `files includes ${entry}`);
            }
            assert.ok(!('scripts' in pkg), 'no prepare/postinstall needed');

            const branchFiles = execFileSync('git', [
                '--git-dir', remote, 'ls-tree', '--name-only', `v${version}`
            ], {encoding: 'utf8'}).split('\n');
            assert.ok(branchFiles.includes('package.json'));
            assert.ok(branchFiles.includes('README.md'));

            // Same-name tag on the exact same build commit as the
            // branch, so github:...#vX.Y.Z installs the build.
            const branchHead = execFileSync('git', [
                '--git-dir', remote, 'rev-parse', `refs/heads/v${version}`
            ], {encoding: 'utf8'}).trim();
            const tagHead = execFileSync('git', [
                '--git-dir', remote, 'rev-parse', `refs/tags/v${version}`
            ], {encoding: 'utf8'}).trim();
            assert.equal(tagHead, branchHead);
        } finally {
            fs.rmSync(tmp, {recursive: true, force: true});
        }
    });
}

// Fake gh: records every invocation (one line per call, args joined by
// spaces) in $FAKE_GH_LOG, copies --notes-file and *.zip arguments into
// $FAKE_GH_DIR for inspection, and answers `release view` according to
// $FAKE_GH_RELEASE_EXISTS (1 = release already there).
const fakeGh = `#!/usr/bin/env bash
echo "$*" >> "$FAKE_GH_LOG"
prev=""
for arg in "$@"; do
    if [ "$prev" = "--notes-file" ]; then
        cp "$arg" "$FAKE_GH_DIR/notes.md"
    fi
    case "$arg" in
        *.zip) cp "$arg" "$FAKE_GH_DIR/asset.zip" ;;
    esac
    prev="$arg"
done
if [ "$1 $2" = "release view" ]; then
    [ "$FAKE_GH_RELEASE_EXISTS" = "1" ] && exit 0 || exit 1
fi
exit 0
`;

const makeDist = tmp => {
    const dist = path.join(tmp, 'dist');
    fs.mkdirSync(path.join(dist, 'static'), {recursive: true});
    fs.mkdirSync(path.join(dist, 'chunks'), {recursive: true});
    fs.writeFileSync(path.join(dist, 'index.html'), '<html></html>\n');
    fs.writeFileSync(path.join(dist, 'scratch-editor.js'), '// bundle\n');
    fs.writeFileSync(path.join(dist, 'extension-worker.js'), '// worker\n');
    fs.writeFileSync(path.join(dist, 'scratch-editor.js.map'), '{}\n');
    return dist;
};

const publishWithFakeGh = (tmp, dist, remote, version, releaseExists) => {
    const bin = path.join(tmp, 'bin');
    const ghDir = path.join(tmp, 'gh');
    fs.mkdirSync(bin, {recursive: true});
    fs.mkdirSync(ghDir, {recursive: true});
    fs.writeFileSync(path.join(bin, 'gh'), fakeGh, {mode: 0o755});
    const log = path.join(ghDir, 'calls.log');
    const output = execFileSync('bash', [
        path.join(repoRoot, 'scripts', 'publish-version-branch.sh'),
        dist,
        version,
        remote,
        'deadbeef'
    ], {
        encoding: 'utf8',
        env: {
            ...process.env,
            PATH: `${bin}:${process.env.PATH}`,
            GITHUB_REPOSITORY: 'nicolachoquet06250/scratch-desktop',
            GITHUB_TOKEN: 'fake-token',
            GH_TOKEN: '',
            FAKE_GH_LOG: log,
            FAKE_GH_DIR: ghDir,
            FAKE_GH_RELEASE_EXISTS: releaseExists ? '1' : '0'
        }
    });
    return {output, calls: fs.readFileSync(log, 'utf8'), ghDir};
};

test('first publication creates the GitHub Release with README notes and zip', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scratch-release-'));
    try {
        const dist = makeDist(tmp);
        const remote = path.join(tmp, 'remote.git');
        execFileSync('git', ['init', '-q', '--bare', remote]);

        const {output, calls, ghDir} =
            publishWithFakeGh(tmp, dist, remote, '3.32.1', false);
        assert.ok(output.includes('Created GitHub Release v3.32.1'));
        assert.ok(calls.includes(
            'release view v3.32.1 ' +
            '--repo nicolachoquet06250/scratch-desktop'));
        assert.ok(calls.includes('release create v3.32.1 '), calls);
        assert.ok(calls.includes('scratch-editor-v3.32.1.zip'), calls);
        assert.ok(calls.includes('--title scratch-editor v3.32.1'), calls);
        assert.ok(calls.includes('--notes-file'), calls);
        assert.ok(!calls.includes('--target'),
            'tag already pushed on the build commit, never retargeted');

        // Release description is the generated branch README verbatim.
        const notes = fs.readFileSync(path.join(ghDir, 'notes.md'), 'utf8');
        const readme = fs.readFileSync(path.join(dist, 'README.md'), 'utf8');
        assert.equal(notes, readme);
        assert.ok(notes.includes('#v3.32.1'));

        // Zip asset holds the published build, no .git, no sourcemaps.
        const listing = execFileSync('python3', [
            '-m', 'zipfile', '-l', path.join(ghDir, 'asset.zip')
        ], {encoding: 'utf8'});
        for (const entry of [
            'scratch-editor.js', 'extension-worker.js', 'index.html',
            'README.md', 'package.json'
        ]) {
            assert.ok(listing.includes(entry), `zip includes ${entry}`);
        }
        assert.ok(!listing.includes('.git/'), 'zip has no .git');
        assert.ok(!listing.includes('.map'), 'zip has no sourcemaps');
    } finally {
        fs.rmSync(tmp, {recursive: true, force: true});
    }
});

test('republication moves branch+tag together and updates the release', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scratch-release-'));
    try {
        const dist = makeDist(tmp);
        const remote = path.join(tmp, 'remote.git');
        execFileSync('git', ['init', '-q', '--bare', remote]);

        publishWithFakeGh(tmp, dist, remote, '9.9.9', false);
        const firstHead = execFileSync('git', [
            '--git-dir', remote, 'rev-parse', 'refs/heads/v9.9.9'
        ], {encoding: 'utf8'}).trim();

        // New build contents, same version: branch and tag must both
        // move to the new commit, release edited + asset clobbered.
        fs.writeFileSync(
            path.join(dist, 'scratch-editor.js'), '// bundle v2\n');
        const {output, calls} =
            publishWithFakeGh(tmp, dist, remote, '9.9.9', true);
        assert.ok(output.includes('Updated GitHub Release v9.9.9'));
        assert.ok(calls.includes('release edit v9.9.9 '), calls);
        assert.ok(calls.includes('--title scratch-editor v9.9.9'), calls);
        assert.ok(calls.includes('release upload v9.9.9 '), calls);
        assert.ok(calls.includes('scratch-editor-v9.9.9.zip'), calls);
        assert.ok(calls.includes('--clobber'), calls);

        const branchHead = execFileSync('git', [
            '--git-dir', remote, 'rev-parse', 'refs/heads/v9.9.9'
        ], {encoding: 'utf8'}).trim();
        const tagHead = execFileSync('git', [
            '--git-dir', remote, 'rev-parse', 'refs/tags/v9.9.9'
        ], {encoding: 'utf8'}).trim();
        assert.notEqual(branchHead, firstHead);
        assert.equal(tagHead, branchHead);
    } finally {
        fs.rmSync(tmp, {recursive: true, force: true});
    }
});
