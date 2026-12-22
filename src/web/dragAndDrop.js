/**
 * Drag-and-drop file import for the <scratch-editor> element.
 *
 * Kept separate from the element so the listener lifecycle is testable:
 * install returns an uninstall function, and the element calls it from
 * disconnectedCallback. Without that, removing and reinserting the same
 * element would stack another set of listeners on it and every drop
 * would import (and save, and emit) once per past connection.
 */

/**
 * @param {EventTarget} target - element receiving drag events.
 * @param {object} options - callbacks.
 * @param {function(): object} options.getOverlay - returns the drop overlay element
 *   (or null); its `hidden` property is toggled while dragging files.
 * @param {function(object)} options.onFile - called once with the dropped file.
 * @returns {function()} uninstall - removes every installed listener.
 */
const installDragAndDrop = (target, {getOverlay, onFile}) => {
    let dragDepth = 0;
    const hasFiles = event =>
        event.dataTransfer && Array.from(event.dataTransfer.types || []).includes('Files');
    const setOverlayHidden = hidden => {
        const overlay = getOverlay();
        if (overlay) {
            overlay.hidden = hidden;
        }
    };
    const onDragEnter = event => {
        if (!hasFiles(event)) {
            return;
        }
        event.preventDefault();
        dragDepth++;
        setOverlayHidden(false);
    };
    const onDragOver = event => {
        if (!hasFiles(event)) {
            return;
        }
        // Required, otherwise the browser navigates to the dropped file.
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
    };
    const onDragLeave = () => {
        dragDepth = Math.max(0, dragDepth - 1);
        if (dragDepth === 0) {
            setOverlayHidden(true);
        }
    };
    const onDrop = event => {
        event.preventDefault();
        dragDepth = 0;
        setOverlayHidden(true);
        const file = event.dataTransfer && event.dataTransfer.files &&
            event.dataTransfer.files[0];
        if (file) {
            onFile(file);
        }
    };
    target.addEventListener('dragenter', onDragEnter);
    target.addEventListener('dragover', onDragOver);
    target.addEventListener('dragleave', onDragLeave);
    target.addEventListener('drop', onDrop);
    return () => {
        target.removeEventListener('dragenter', onDragEnter);
        target.removeEventListener('dragover', onDragOver);
        target.removeEventListener('dragleave', onDragLeave);
        target.removeEventListener('drop', onDrop);
    };
};

module.exports = {installDragAndDrop};
