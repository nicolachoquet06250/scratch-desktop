const assert = require('node:assert/strict');
const test = require('node:test');

const {AutosaveScheduler} = require('../../src/web/autosave.mjs');

const makeScheduler = (overrides = {}) => {
    const timers = new Map();
    let nextId = 1;
    const saves = [];
    const scheduler = new AutosaveScheduler({
        delayMs: 2000,
        isEnabled: () => true,
        save: () => {
            saves.push('save');
            return Promise.resolve();
        },
        timers: {
            setTimeout: callback => {
                const id = nextId++;
                timers.set(id, callback);
                return id;
            },
            clearTimeout: id => timers.delete(id)
        },
        ...overrides
    });
    const runTimers = () => {
        const callbacks = Array.from(timers.values());
        timers.clear();
        callbacks.forEach(callback => callback());
    };
    return {scheduler, saves, runTimers, timers};
};

test('edits during the readiness suppression window are saved when it ends', () => {
    let ready = false;
    const {scheduler, saves, runTimers} = makeScheduler({canTrack: () => ready});

    scheduler.setSuppressed(true, {trackChanges: true});
    // Initial-load changes, before readiness: not user edits.
    scheduler.schedule();
    scheduler.setSuppressed(false);
    runTimers();
    assert.deepEqual(saves, []);

    // Ready announced, suppression still on for its short window: an
    // edit in a scratch-ready handler must not be discarded.
    scheduler.setSuppressed(true, {trackChanges: true});
    ready = true;
    scheduler.schedule();
    runTimers();
    assert.deepEqual(saves, []);
    scheduler.setSuppressed(false);
    runTimers();
    assert.deepEqual(saves, ['save']);
});

test('changes during load/import suppression are not autosaved', () => {
    const {scheduler, saves, runTimers} = makeScheduler();
    scheduler.setSuppressed(true);
    scheduler.schedule();
    scheduler.setSuppressed(false);
    runTimers();
    assert.deepEqual(saves, []);
});

test('debounce, flush and cancel', () => {
    const {scheduler, saves, runTimers} = makeScheduler();

    scheduler.schedule();
    scheduler.schedule();
    runTimers();
    assert.deepEqual(saves, ['save']);

    scheduler.schedule();
    scheduler.flush();
    assert.deepEqual(saves, ['save', 'save']);
    runTimers();
    assert.deepEqual(saves, ['save', 'save']);

    scheduler.schedule();
    scheduler.cancel();
    runTimers();
    assert.deepEqual(saves, ['save', 'save']);
});

test('disabled autosave never schedules', () => {
    const {scheduler, saves, runTimers} = makeScheduler({isEnabled: () => false});
    scheduler.schedule();
    scheduler.setSuppressed(true, {trackChanges: true});
    scheduler.schedule();
    scheduler.setSuppressed(false);
    runTimers();
    assert.deepEqual(saves, []);
});

test('flush consumes dirty edits tracked during suppression', () => {
    const {scheduler, saves, runTimers} = makeScheduler();
    scheduler.setSuppressed(true, {trackChanges: true});
    scheduler.schedule();
    // Switch/import within the suppression window: flush must queue the
    // outgoing save even though no debounce timeout exists.
    scheduler.flush();
    assert.deepEqual(saves, ['save']);
    // Suppression ending during the next load must not save again.
    scheduler.setSuppressed(false);
    runTimers();
    assert.deepEqual(saves, ['save']);
});

test('flush propagates a failed outgoing save to the caller', async () => {
    const {scheduler} = makeScheduler({
        save: () => Promise.reject(new Error('IndexedDB quota exceeded'))
    });
    scheduler.setSuppressed(true, {trackChanges: true});
    scheduler.schedule();
    await assert.rejects(scheduler.flush(), /quota exceeded/);
    // Nothing pending anymore: a second flush resolves.
    await scheduler.flush();
});
