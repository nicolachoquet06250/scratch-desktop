const assert = require('node:assert/strict');
const test = require('node:test');

const {installDragAndDrop} = require('../../src/web/dragAndDrop.mjs');

const dragEvent = (type, file) => {
    const event = new Event(type, {cancelable: true});
    event.dataTransfer = {
        types: ['Files'],
        files: file ? [file] : [],
        dropEffect: 'none'
    };
    return event;
};

test('disconnect/reconnect does not duplicate drop imports', () => {
    const element = new EventTarget();
    const overlay = {hidden: true};
    const imported = [];
    const options = {
        getOverlay: () => overlay,
        onFile: file => imported.push(file.name)
    };

    // First connection, then disconnection, then reconnection of the
    // same element: exactly the lifecycle connected/disconnectedCallback
    // drive in scratch-editor-element.js.
    let uninstall = installDragAndDrop(element, options);
    uninstall();
    uninstall = installDragAndDrop(element, options);

    element.dispatchEvent(dragEvent('dragenter'));
    assert.equal(overlay.hidden, false);
    element.dispatchEvent(dragEvent('drop', {name: 'projet.sb3'}));
    assert.deepEqual(imported, ['projet.sb3']);
    assert.equal(overlay.hidden, true);

    // After the final disconnect, drops do nothing at all.
    uninstall();
    element.dispatchEvent(dragEvent('drop', {name: 'autre.sb3'}));
    assert.deepEqual(imported, ['projet.sb3']);
});

test('dragleave only hides the overlay at depth zero', () => {
    const element = new EventTarget();
    const overlay = {hidden: true};
    const uninstall = installDragAndDrop(element, {
        getOverlay: () => overlay,
        onFile: () => {}
    });

    element.dispatchEvent(dragEvent('dragenter'));
    element.dispatchEvent(dragEvent('dragenter'));
    element.dispatchEvent(dragEvent('dragleave'));
    assert.equal(overlay.hidden, false);
    element.dispatchEvent(dragEvent('dragleave'));
    assert.equal(overlay.hidden, true);
    uninstall();
});
