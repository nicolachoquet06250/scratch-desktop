/**
 * Entry point of the embedded web build. Loading this bundle defines the
 * <scratch-editor> custom element; see docs/web-embedded.md.
 */
import defineScratchEditor, {ScratchEditorElement} from './scratch-editor-element';

defineScratchEditor();

export {defineScratchEditor, ScratchEditorElement};
export default defineScratchEditor;
