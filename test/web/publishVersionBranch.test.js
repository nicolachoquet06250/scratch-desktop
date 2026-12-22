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
            execFileSync('bash', [
                path.join(repoRoot, 'scripts', 'publish-version-branch.sh'),
                dist,
                version,
                remote,
                'deadbeef'
            ], {encoding: 'utf8'});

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
        } finally {
            fs.rmSync(tmp, {recursive: true, force: true});
        }
    });
}
