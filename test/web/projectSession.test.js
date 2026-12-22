const assert = require('node:assert/strict');
const test = require('node:test');

const {ProjectSession} = require('../../src/web/projectSession.mjs');

const deferred = () => {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return {promise, resolve, reject};
};
const tick = () => new Promise(resolve => {
    setTimeout(resolve, 0);
});
const bytes = text => new TextEncoder().encode(text);
const text = data => new TextDecoder().decode(data);

// A fake VM whose whole project is one string, plus an in-memory store
// standing in for IndexedDB.
const makeSession = (overrides = {}) => {
    const vm = {content: 'A'};
    const store = new Map();
    const session = new ProjectSession({
        initialProjectId: 'A',
        serialize: () => Promise.resolve(bytes(vm.content)),
        persist: (id, title, sb3) => {
            const record = {id, title, content: text(sb3), updatedAt: Date.now()};
            store.set(id, record);
            return Promise.resolve(record);
        },
        ...overrides
    });
    return {vm, store, session};
};

test('slow save of A cannot revert the active id or capture B after a switch', async () => {
    const gate = deferred();
    const persistStarted = deferred();
    const {vm, store, session} = makeSession({
        persist: async (id, title, sb3) => {
            persistStarted.resolve();
            await gate.promise;
            const record = {id, title, content: text(sb3), updatedAt: Date.now()};
            store.set(id, record);
            return record;
        }
    });

    // Save A; its IndexedDB write is still in flight...
    const saveA = session.save();
    await persistStarted.promise;

    // ...when the user switches to B.
    let applied = false;
    const loadB = session.load(
        'B',
        () => Promise.resolve({title: 'Bee', data: 'B'}),
        data => {
            applied = true;
            vm.content = data;
            return Promise.resolve();
        }
    );
    await tick();
    // The switch must wait for the save: the VM still holds A, and the
    // active id has not moved yet.
    assert.equal(applied, false);
    assert.equal(vm.content, 'A');
    assert.equal(session.currentProjectId, 'A');

    gate.resolve();
    await saveA;
    assert.equal(await loadB, true);

    // The stale save did not move the active id back to A, A's record
    // holds A's contents, and the VM now holds B.
    assert.equal(session.currentProjectId, 'B');
    assert.equal(store.get('A').content, 'A');
    assert.equal(vm.content, 'B');

    // A later autosave writes B's contents under B, not over A.
    vm.content = 'B edited';
    await session.save();
    assert.equal(store.get('B').content, 'B edited');
    assert.equal(store.get('A').content, 'A');
    assert.equal(session.currentProjectId, 'B');
});

test('save queued before a switch serializes the outgoing project', async () => {
    const {vm, store, session} = makeSession();

    // Both calls happen synchronously: the save must capture A even
    // though it only runs after the current tick.
    const saveA = session.save();
    const loadB = session.load(
        'B',
        () => Promise.resolve({title: 'Bee', data: 'B'}),
        data => {
            vm.content = data;
            return Promise.resolve();
        }
    );
    await saveA;
    assert.equal(await loadB, true);
    assert.equal(store.get('A').content, 'A');
    assert.equal(session.currentProjectId, 'B');
});

test('a rejected save does not poison the queue', async () => {
    let failuresLeft = 1;
    const {store, session} = makeSession({
        serialize: () => {
            if (failuresLeft > 0) {
                failuresLeft--;
                return Promise.reject(new Error('saveProjectSb3 exploded'));
            }
            return Promise.resolve(bytes('A'));
        }
    });

    // The caller of the failing save still receives the rejection...
    await assert.rejects(session.save(), /saveProjectSb3 exploded/);
    assert.equal(store.size, 0);

    // ...and the next save actually runs and writes.
    const record = await session.save();
    assert.equal(record.id, 'A');
    assert.equal(store.get('A').content, 'A');
});

test('a rejected IndexedDB write does not poison the queue either', async () => {
    let failuresLeft = 1;
    const {vm, store, session} = makeSession({
        persist: (id, title, sb3) => {
            if (failuresLeft > 0) {
                failuresLeft--;
                return Promise.reject(new Error('IndexedDB unavailable'));
            }
            const record = {id, title, content: text(sb3), updatedAt: Date.now()};
            store.set(id, record);
            return Promise.resolve(record);
        }
    });

    await assert.rejects(session.save(), /IndexedDB unavailable/);

    // A switch queued after the failure still happens, and saving the
    // new project works.
    assert.equal(await session.load(
        'B',
        () => Promise.resolve({title: 'Bee', data: 'B'}),
        data => {
            vm.content = data;
            return Promise.resolve();
        }
    ), true);
    await session.save();
    assert.equal(store.get('B').content, 'B');
    assert.equal(session.currentProjectId, 'B');
});

test('import during a slow save is serialized and persists without deadlock', async () => {
    const gate = deferred();
    const persistStarted = deferred();
    let persistCalls = 0;
    const {vm, store, session} = makeSession({
        persist: async (id, title, sb3) => {
            persistCalls++;
            if (persistCalls === 1) {
                persistStarted.resolve();
                await gate.promise;
            }
            const record = {id, title, content: text(sb3), updatedAt: Date.now()};
            store.set(id, record);
            return record;
        }
    });

    const saveA = session.save();
    await persistStarted.promise;
    const imported = session.importProject(
        () => {
            vm.content = 'imported';
            return Promise.resolve();
        },
        {title: 'Imported', autosave: true}
    );
    await tick();
    assert.equal(vm.content, 'A');

    gate.resolve();
    await saveA;
    assert.equal(await imported, 'A');
    assert.equal(store.get('A').content, 'imported');
    assert.equal(store.get('A').title, 'Imported');
    assert.equal(session.currentProjectId, 'A');
});

test('export queued around a switch returns the project in call order', async () => {
    const {vm, session} = makeSession();

    const exportA = session.exportProject();
    const loadB = session.load(
        'B',
        () => Promise.resolve({title: 'Bee', data: 'B'}),
        data => {
            vm.content = data;
            return Promise.resolve();
        }
    );
    const exportB = session.exportProject();

    assert.equal(text(await exportA), 'A');
    assert.equal(await loadB, true);
    assert.equal(text(await exportB), 'B');
});

test('loading a missing project leaves the active id untouched', async () => {
    const {session} = makeSession();
    assert.equal(await session.load('nope', () => Promise.resolve(null), () => Promise.resolve()), false);
    assert.equal(session.currentProjectId, 'A');
});

test('clearing the project id stops later autosaves under the old id', async () => {
    const gate = deferred();
    const persistStarted = deferred();
    const {store, session} = makeSession({
        persist: async (id, title, sb3) => {
            persistStarted.resolve();
            await gate.promise;
            const record = {id, title, content: text(sb3), updatedAt: Date.now()};
            store.set(id, record);
            return record;
        }
    });

    // In-flight save of A finishes under A; the clear queued behind it
    // then removes the save target.
    const saveA = session.save();
    await persistStarted.promise;
    const cleared = session.clearProjectId();
    gate.resolve();
    await saveA;
    await cleared;
    assert.equal(store.get('A').content, 'A');
    assert.equal(session.currentProjectId, null);

    // A later autosave (no explicit id) has nowhere to write...
    await assert.rejects(session.save(), /needs a project id/);
    // ...until a new id is explicitly saved under.
    await session.save('C');
    assert.equal(session.currentProjectId, 'C');
    assert.equal(store.get('C').content, 'A');
});

test('switch aborts when flushing the outgoing autosave fails', async () => {
    const {vm, session} = makeSession();
    let applied = false;
    await assert.rejects(session.load(
        'B',
        () => Promise.resolve({title: 'Bee', data: 'B'}),
        data => {
            applied = true;
            vm.content = data;
            return Promise.resolve();
        },
        () => Promise.reject(new Error('IndexedDB quota exceeded'))
    ), /quota exceeded/);
    assert.equal(applied, false);
    assert.equal(vm.content, 'A');
    assert.equal(session.currentProjectId, 'A');

    // The queue recovers: retrying the switch works.
    assert.equal(await session.load(
        'B',
        () => Promise.resolve({title: 'Bee', data: 'B'}),
        data => {
            vm.content = data;
            return Promise.resolve();
        },
        () => Promise.resolve()
    ), true);
    assert.equal(session.currentProjectId, 'B');
});

test('import aborts when flushing the outgoing autosave fails', async () => {
    const {vm, session} = makeSession();
    await assert.rejects(session.importProject(
        () => {
            vm.content = 'imported';
            return Promise.resolve();
        },
        {autosave: true, beforeReplace: () => Promise.reject(new Error('quota'))}
    ), /quota/);
    assert.equal(vm.content, 'A');
    assert.equal(session.currentProjectId, 'A');
});
