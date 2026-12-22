const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const test = require('node:test');
const {IDBFactory} = require('fake-indexeddb');

const {ScratchIndexedDB} = require('../../src/web/indexedDb.mjs');
const {packSb3, unpackSb3, saveSb3ToDb, loadSb3FromDb} = require('../../src/web/sb3.mjs');
const {IndexedDBStorageHelper, installIndexedDBStorage} =
    require('../../src/web/IndexedDBStorageHelper.mjs');

const hash = data => crypto.createHash('sha256').update(data)
    .digest('hex');
const newDb = () => new ScratchIndexedDB({dbName: 'test', indexedDB: new IDBFactory()});

const sampleProjectJson = JSON.stringify({
    targets: [{isStage: true, name: 'Stage', blocks: {}, costumes: [], sounds: []}],
    meta: {semver: '3.0.0'}
});
const sampleAssets = [
    {
        key: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.svg',
        assetId: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        dataFormat: 'svg',
        data: new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>')
    },
    {
        key: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.wav',
        assetId: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        dataFormat: 'wav',
        data: new Uint8Array([82, 73, 70, 70, 36, 0, 0, 0, 87, 65, 86, 69])
    }
];

test('projects and assets are stored as separate records', async () => {
    const db = newDb();
    await db.saveProjectBundle({
        id: 'demo',
        title: 'Demo',
        projectJson: sampleProjectJson,
        assets: sampleAssets
    });

    const project = await db.getProject('demo');
    assert.equal(project.title, 'Demo');
    assert.equal(project.projectJson, sampleProjectJson);
    assert.deepEqual(project.assetIds, sampleAssets.map(asset => asset.key));

    const asset = await db.getAsset(sampleAssets[0].assetId, 'svg');
    assert.equal(hash(asset.data), hash(sampleAssets[0].data));

    const listed = await db.listProjects();
    assert.equal(listed.length, 1);
    assert.equal(listed[0].id, 'demo');

    await db.deleteProject('demo');
    assert.equal(await db.getProject('demo'), null);
    // Assets survive project deletion: they are content-addressed and shared.
    assert.ok(await db.getAsset(sampleAssets[0].key));
});

test('sb3 round-trip through IndexedDB preserves code and assets', async () => {
    const db = newDb();
    const original = await packSb3(sampleProjectJson, sampleAssets);

    await saveSb3ToDb(db, 'round-trip', 'Round trip', original);
    const loaded = await loadSb3FromDb(db, 'round-trip');
    assert.ok(loaded);
    assert.deepEqual(loaded.missingAssetIds, []);

    const unpacked = await unpackSb3(loaded.sb3);
    assert.equal(unpacked.projectJson, sampleProjectJson);
    assert.equal(unpacked.assets.length, sampleAssets.length);
    for (const expected of sampleAssets) {
        const actual = unpacked.assets.find(asset => asset.key === expected.key);
        assert.ok(actual, `missing ${expected.key}`);
        assert.equal(hash(actual.data), hash(expected.data));
    }

    assert.equal(await loadSb3FromDb(db, 'does-not-exist'), null);
});

test('missing assets are reported, not hidden', async () => {
    const db = newDb();
    await db.putProject({
        id: 'broken',
        title: '',
        projectJson: sampleProjectJson,
        assetIds: ['cccccccccccccccccccccccccccccccc.png']
    });
    const loaded = await loadSb3FromDb(db, 'broken');
    assert.deepEqual(loaded.missingAssetIds, ['cccccccccccccccccccccccccccccccc.png']);
});

class FakeAsset {
    constructor (assetType, assetId, dataFormat, data, generateId) {
        this.assetType = assetType;
        this.assetId = assetId || (generateId ? 'generated-id' : null);
        this.dataFormat = dataFormat;
        this.data = data;
    }
}

const fakeStorage = () => ({
    Asset: FakeAsset,
    helpers: [],
    addHelper (helper, priority) {
        this.helpers.push({helper, priority});
    },
    store () {
        return Promise.reject(new Error('no web store'));
    },
    builtinHelper: {
        cached: [],
        _store (assetType, dataFormat, data, id) {
            this.cached.push(id);
        }
    }
});

test('storage helper loads from IndexedDB and store override writes to it', async () => {
    const db = newDb();
    const storage = fakeStorage();
    installIndexedDBStorage(storage, db);
    assert.equal(storage.helpers.length, 1);
    assert.equal(storage.helpers[0].priority, 50);

    const costumeType = {name: 'ImageVector', runtimeFormat: 'svg'};
    const data = new TextEncoder().encode('<svg/>');
    const response = await storage.store(costumeType, 'svg', data, 'dddddddddddddddddddddddddddddddd');
    assert.equal(response.status, 'ok');
    assert.equal(response.id, 'dddddddddddddddddddddddddddddddd');
    assert.deepEqual(storage.builtinHelper.cached, ['dddddddddddddddddddddddddddddddd']);

    const helper = new IndexedDBStorageHelper(storage, db);
    const loaded = await helper.load(costumeType, 'dddddddddddddddddddddddddddddddd', 'svg');
    assert.equal(hash(loaded.data), hash(data));

    assert.equal(await helper.load(costumeType, 'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee', 'svg'), null);
});

test('storage helper falls back to fetched static assets and caches them', async () => {
    const db = newDb();
    const storage = fakeStorage();
    const fetched = new TextEncoder().encode('<svg>fetched</svg>');
    const helper = new IndexedDBStorageHelper(storage, db, {
        assetBaseUrl: 'https://example.test/static/fetched/',
        fetch: url => {
            assert.equal(url, 'https://example.test/static/fetched/ffffffffffffffffffffffffffffffff.svg');
            return Promise.resolve({ok: true, arrayBuffer: () => Promise.resolve(fetched.buffer)});
        }
    });
    const loaded = await helper.load(
        {name: 'ImageVector'}, 'ffffffffffffffffffffffffffffffff', 'svg'
    );
    assert.equal(hash(loaded.data), hash(fetched));
    assert.ok(await db.getAsset('ffffffffffffffffffffffffffffffff.svg'));
});

test('imported sb3 is stored split, exported sb3 re-imports identically', async () => {
    const db = newDb();
    // Simulate importing a file: bytes in, split code + assets in IndexedDB.
    const importedFile = await packSb3(sampleProjectJson, sampleAssets);
    await saveSb3ToDb(db, 'imported', 'Imported', importedFile);

    // Simulate exporting: rebuild one .sb3 from the stored records...
    const exported = await loadSb3FromDb(db, 'imported');
    assert.ok(exported);

    // ...then re-importing that exported file under another id.
    await saveSb3ToDb(db, 'reimported', 'Reimported', exported.sb3);
    const bundle = await db.loadProjectBundle('reimported');
    assert.equal(bundle.project.projectJson, sampleProjectJson);
    assert.deepEqual(bundle.missingAssetIds, []);
    for (const expected of sampleAssets) {
        const actual = bundle.assets.find(asset => asset.key === expected.key);
        assert.ok(actual, `missing ${expected.key}`);
        assert.equal(hash(actual.data), hash(expected.data));
    }
});
