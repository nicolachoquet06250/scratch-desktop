import React from 'react';
import {compose} from 'redux';
import {createRoot} from 'react-dom/client';
import GUI, {AppStateHOC} from '@scratch/scratch-gui';

import ScratchWebGUIHOC from './ScratchWebGUIHOC.jsx';
import {ScratchIndexedDB} from './indexedDb';
import styles from './scratch-editor.css';

/**
 * <scratch-editor> — the Scratch editor as an embeddable web component,
 * with the project code and its assets stored in IndexedDB.
 *
 * Attributes:
 * - project-id: IndexedDB id of the project to open / autosave under.
 * - locale: editor language (for example "fr").
 * - autosave: present (and not "false") to autosave on change. Default on
 *   when project-id is set; use autosave="false" to disable.
 * - db-name: IndexedDB database name (default "scratch-embedded").
 * - asset-base-url: base URL of fetched media-library assets (md5ext
 *   files), tried before the network when an asset is not in IndexedDB.
 * - base-path: base path of the bundle's static/ directory, forwarded to
 *   the GUI (default: derived from the bundle URL).
 * - show-import-export: import/export toolbar, shown unless "false".
 *   Drag-and-drop import stays active either way.
 *
 * Methods (all async): loadProject(idOrSb3), saveProject(id?),
 * exportSb3(), downloadSb3(), importSb3(blob), importFile(file),
 * listProjects(), deleteProject(id).
 * Property: vm (the scratch-vm instance, once ready).
 * Events: scratch-ready, scratch-change, scratch-save, scratch-import,
 * scratch-export, scratch-error.
 *
 * Import: toolbar button (file picker, .sb3/.sb2/.sb — scratch-vm loads
 * all three) or drag-and-drop onto the element. The imported project
 * replaces the current one, takes the file name as title, and is saved to
 * IndexedDB under the current project-id (or an id derived from the file
 * name when none is set). Export downloads the current project as .sb3.
 *
 * Light DOM on purpose: scratch-gui relies on global CSS, ReactModal
 * portals and Blockly DOM injection, all of which break inside a shadow
 * root. The element renders into a plain child container instead.
 *
 * One instance per page: scratch-gui/Blockly keep page-global state, so a
 * second connected <scratch-editor> reports an error instead of mounting.
 */

const WrappedGui = compose(
    AppStateHOC,
    ScratchWebGUIHOC
)(GUI);

let activeElement = null;

class ScratchEditorElement extends HTMLElement {
    static get observedAttributes () {
        return ['project-id', 'locale', 'show-import-export'];
    }
    constructor () {
        super();
        this._api = null;
        this._root = null;
        this._container = null;
        this._toolbar = null;
        this._overlay = null;
        this._dragDepth = 0;
        this._readyPromise = new Promise(resolve => {
            this._resolveReady = resolve;
        });
    }
    get vm () {
        return this._api ? this._api.vm : null;
    }
    get projectId () {
        return this.getAttribute('project-id');
    }
    set projectId (value) {
        if (value) {
            this.setAttribute('project-id', value);
        } else {
            this.removeAttribute('project-id');
        }
    }
    _db () {
        return new ScratchIndexedDB({dbName: this.getAttribute('db-name') || void 0});
    }
    _emit (type, detail) {
        this.dispatchEvent(new CustomEvent(type, {detail, bubbles: true, composed: true}));
    }
    connectedCallback () {
        if (activeElement && activeElement !== this) {
            const error = new Error(
                'Only one <scratch-editor> can be mounted per page ' +
                '(scratch-gui/Blockly keep page-global state)'
            );
            this._emit('scratch-error', {error});
            // eslint-disable-next-line no-console
            console.error(error.message);
            return;
        }
        activeElement = this;
        if (!this.style.position) {
            this.style.position = 'relative';
        }
        if (!this.style.display) {
            this.style.display = 'flex';
            this.style.flexDirection = 'column';
        }
        this._buildChrome();
        this._container = document.createElement('div');
        this._container.className = styles.root || 'scratch-editor-root';
        this.appendChild(this._container);
        this.appendChild(this._overlay);
        this._addDragAndDrop();
        GUI.setAppElement(this._container);
        this._root = createRoot(this._container);
        this._render();
    }
    disconnectedCallback () {
        if (this._root) {
            this._root.unmount();
            this._root = null;
        }
        if (this._container) {
            this._container.remove();
            this._container = null;
        }
        if (this._toolbar) {
            this._toolbar.remove();
            this._toolbar = null;
        }
        if (this._overlay) {
            this._overlay.remove();
            this._overlay = null;
        }
        if (activeElement === this) {
            activeElement = null;
        }
        this._api = null;
        this._readyPromise = new Promise(resolve => {
            this._resolveReady = resolve;
        });
    }
    attributeChangedCallback (name, oldValue, newValue) {
        if (!this._root || oldValue === newValue) {
            return;
        }
        if (name === 'show-import-export' && this._toolbar) {
            this._toolbar.style.display = newValue === 'false' ? 'none' : '';
        } else if (name === 'project-id' && newValue && this._api) {
            this.loadProject(newValue).catch(error => this._emit('scratch-error', {error}));
        } else if (name === 'locale') {
            this._render();
        }
    }

    _buildChrome () {
        const french = (this.getAttribute('locale') || '').startsWith('fr');
        this._toolbar = document.createElement('div');
        this._toolbar.className = styles.toolbar || 'scratch-editor-toolbar';
        if (this.getAttribute('show-import-export') === 'false') {
            this._toolbar.style.display = 'none';
        }
        const fileInput = document.createElement('input');
        fileInput.type = 'file';
        // scratch-vm loadProject accepts .sb (1.x), .sb2 and .sb3.
        fileInput.accept = '.sb3,.sb2,.sb';
        fileInput.hidden = true;
        fileInput.addEventListener('change', () => {
            const file = fileInput.files && fileInput.files[0];
            fileInput.value = '';
            if (file) {
                this.importFile(file).catch(error => this._emit('scratch-error', {error}));
            }
        });
        const importButton = document.createElement('button');
        importButton.type = 'button';
        importButton.textContent = french ? 'Importer un projet Scratch' : 'Import Scratch project';
        importButton.addEventListener('click', () => fileInput.click());
        const exportButton = document.createElement('button');
        exportButton.type = 'button';
        exportButton.textContent = french ? 'Exporter en .sb3' : 'Export as .sb3';
        exportButton.addEventListener('click', () => {
            this.downloadSb3().catch(error => this._emit('scratch-error', {error}));
        });
        this._toolbar.append(importButton, exportButton, fileInput);
        this.appendChild(this._toolbar);

        this._overlay = document.createElement('div');
        this._overlay.className = styles.dropOverlay || 'scratch-editor-drop-overlay';
        this._overlay.textContent = french ?
            'Déposez le fichier Scratch (.sb3, .sb2, .sb) pour l\'importer' :
            'Drop the Scratch file (.sb3, .sb2, .sb) to import it';
        this._overlay.hidden = true;
    }
    _addDragAndDrop () {
        const hasFiles = event =>
            event.dataTransfer && Array.from(event.dataTransfer.types || []).includes('Files');
        this.addEventListener('dragenter', event => {
            if (!hasFiles(event)) {
                return;
            }
            event.preventDefault();
            this._dragDepth++;
            this._overlay.hidden = false;
        });
        this.addEventListener('dragover', event => {
            if (!hasFiles(event)) {
                return;
            }
            // Required, otherwise the browser navigates to the dropped file.
            event.preventDefault();
            event.dataTransfer.dropEffect = 'copy';
        });
        this.addEventListener('dragleave', () => {
            this._dragDepth = Math.max(0, this._dragDepth - 1);
            if (this._dragDepth === 0) {
                this._overlay.hidden = true;
            }
        });
        this.addEventListener('drop', event => {
            event.preventDefault();
            this._dragDepth = 0;
            this._overlay.hidden = true;
            const file = event.dataTransfer && event.dataTransfer.files &&
                event.dataTransfer.files[0];
            if (file) {
                this.importFile(file).catch(error => this._emit('scratch-error', {error}));
            }
        });
    }
    /**
     * Import a Scratch file (.sb3/.sb2/.sb): load it, title it after the
     * file name, and save it to IndexedDB under the current project-id
     * (or an id derived from the file name when none is set). An invalid
     * file rejects and leaves the current project untouched.
     * @param {File} file - the file to import.
     * @returns {Promise<string>} the IndexedDB project id it was saved under.
     */
    async importFile (file) {
        const match = /^(.*)\.(sb3|sb2|sb)$/i.exec(file.name || '');
        if (!match) {
            throw new Error(`Unsupported file "${file.name}": expected a .sb3, .sb2 or .sb file`);
        }
        const title = match[1];
        const api = await this._whenReady();
        const projectId = await api.importSb3(file, {
            title,
            projectId: title.toLowerCase().replace(/[^a-z0-9]+/g, '-')
                .replace(/^-|-$/g, '') ||
                'imported-project'
        });
        this._emit('scratch-import', {fileName: file.name, projectId});
        return projectId;
    }
    /**
     * Download the current project as a .sb3 file, named after its title.
     * @returns {Promise<string>} the downloaded file name.
     */
    async downloadSb3 () {
        const api = await this._whenReady();
        const blob = await api.exportSb3();
        const base = (api.getTitle() || api.getProjectId() || 'scratch-project')
            .replace(/[\\/:*?"<>|]/g, '-').trim() || 'scratch-project';
        const fileName = `${base}.sb3`;
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = fileName;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
        this._emit('scratch-export', {fileName});
        return fileName;
    }
    _render () {
        const autosaveAttribute = this.getAttribute('autosave');
        /* eslint-disable no-undef, camelcase -- webpack runtime global */
        const bundleBase = typeof __webpack_public_path__ === 'string' && __webpack_public_path__ ?
            __webpack_public_path__ : './';
        /* eslint-enable no-undef, camelcase */
        this._root.render(React.createElement(WrappedGui, {
            projectId: this.getAttribute('project-id') || void 0,
            locale: this.getAttribute('locale') || void 0,
            autosave: autosaveAttribute !== 'false',
            dbName: this.getAttribute('db-name') || void 0,
            assetBaseUrl: this.getAttribute('asset-base-url') ||
                `${bundleBase}static/fetched/`,
            basePath: this.getAttribute('base-path') || bundleBase,
            registerApi: api => {
                this._api = api;
            },
            onReady: detail => {
                this._resolveReady(detail);
                this._emit('scratch-ready', detail);
            },
            onChange: detail => this._emit('scratch-change', detail),
            onSave: detail => this._emit('scratch-save', detail),
            onError: error => this._emit('scratch-error', {error})
        }));
    }
    async _whenReady () {
        await this._readyPromise;
        if (!this._api) {
            throw new Error('<scratch-editor> is not mounted');
        }
        return this._api;
    }
    /**
     * Load a project by IndexedDB id, or import .sb3 data.
     * @param {string|Blob|ArrayBuffer|Uint8Array} idOrSb3 - id or data.
     * @returns {Promise<boolean>} false when no stored project has that id.
     */
    async loadProject (idOrSb3) {
        const api = await this._whenReady();
        return api.loadProject(idOrSb3);
    }
    /**
     * Save the current project to IndexedDB (code + assets, separately).
     * @param {string} [projectId] - defaults to the project-id attribute.
     * @returns {Promise<object>} the stored project record.
     */
    async saveProject (projectId) {
        const api = await this._whenReady();
        return api.saveProject(projectId);
    }
    /**
     * @returns {Promise<Blob>} the current project as a .sb3 file.
     */
    async exportSb3 () {
        const api = await this._whenReady();
        return api.exportSb3();
    }
    /**
     * @param {Blob|ArrayBuffer|Uint8Array} data - .sb3 data to open.
     * @returns {Promise<void>}
     */
    async importSb3 (data) {
        const api = await this._whenReady();
        return api.importSb3(data);
    }
    /**
     * @returns {Promise<Array<object>>} stored project summaries.
     */
    listProjects () {
        return this._db().listProjects();
    }
    /**
     * @param {string} id - project id to delete (assets are kept, they may be shared).
     * @returns {Promise<void>}
     */
    deleteProject (id) {
        return this._db().deleteProject(id);
    }
}

/**
 * Define the <scratch-editor> element (idempotent).
 * @param {string} [tagName] - custom tag name, must contain a dash.
 * @returns {typeof ScratchEditorElement} the element class.
 */
const defineScratchEditor = (tagName = 'scratch-editor') => {
    if (typeof customElements !== 'undefined' && !customElements.get(tagName)) {
        customElements.define(tagName, ScratchEditorElement);
    }
    return ScratchEditorElement;
};

export {ScratchEditorElement, defineScratchEditor};
export default defineScratchEditor;
