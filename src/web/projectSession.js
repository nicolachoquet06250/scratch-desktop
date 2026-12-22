/**
 * Serialized project session: every operation that reads or replaces the
 * project in the VM (save, load/switch, import, export) runs through one
 * queue, in call order.
 *
 * This maintains two invariants that a saves-only queue cannot:
 * - a save never serializes the VM after a project switch has replaced
 *   its contents, so project B's contents can never be written under
 *   project A's id (and a slow save of A cannot move the active project
 *   id back to A after switching to B);
 * - a rejected operation does not poison the queue: the caller still
 *   receives the rejection, but later operations run normally.
 */
class ProjectSession {
    /**
     * @param {object} options - session callbacks.
     * @param {string} [options.initialProjectId] - active project id at start.
     * @param {function(): Promise} [options.ready] - returns a promise resolved when
     *   the VM holds a real project that is safe to serialize.
     * @param {function(): Promise} options.serialize - returns the current VM project
     *   as a Blob (or Uint8Array) of .sb3 data.
     * @param {function(string, string, Uint8Array): Promise<object>} options.persist - (id, title, sb3Bytes) => Promise
     *   of the stored record.
     * @param {function(object)} [options.onSave] - called with {projectId, record}
     *   after each successful save.
     * @param {function(string)} [options.onTitleChange] - called with the new title
     *   whenever it changes through load/import/setTitle.
     */
    constructor (options) {
        this.currentProjectId = options.initialProjectId || null;
        this.title = '';
        this._ready = options.ready || (() => Promise.resolve());
        this._serialize = options.serialize;
        this._persist = options.persist;
        this._onSave = options.onSave || (() => {});
        this._onTitleChange = options.onTitleChange || (() => {});
        this._queue = Promise.resolve();
    }

    /**
     * Run an operation after every previously queued operation settles.
     * The returned promise carries the operation's own result or rejection;
     * the internal queue always recovers, so one failure cannot block or
     * silently skip later operations.
     * @param {function(): Promise} operation - async operation to run in order.
     * @returns {Promise} the operation's result.
     */
    enqueue (operation) {
        const result = this._queue.then(operation);
        this._queue = result.then(
            () => {},
            () => {}
        );
        return result;
    }

    /**
     * @param {string} title - new project title.
     */
    setTitle (title) {
        this.title = title;
        this._onTitleChange(title);
    }

    async _saveNow (projectId) {
        const id = projectId || this.currentProjectId;
        if (!id) {
            throw new Error(
                'saveProject needs a project id: set the project-id attribute or pass one'
            );
        }
        await this._ready();
        const serialized = await this._serialize();
        const sb3 = serialized instanceof Uint8Array ?
            serialized :
            new Uint8Array(await serialized.arrayBuffer());
        const record = await this._persist(id, this.title, sb3);
        // Safe inside the queue: no switch can interleave between the
        // serialization above and this assignment, so the active id can
        // never be moved back by a stale save.
        this.currentProjectId = id;
        this._onSave({projectId: id, record});
        return record;
    }

    /**
     * Save the current VM project under the given (or active) id.
     * @param {string} [projectId] - id to save under.
     * @returns {Promise<object>} the stored project record.
     */
    save (projectId) {
        return this.enqueue(() => this._saveNow(projectId));
    }

    /**
     * Clear the active project id (the host removed the project-id
     * attribute): queued behind any in-flight save, which still writes
     * under the old id, and later autosaves have no target until a new
     * id is loaded or saved under explicitly.
     * @returns {Promise<void>} resolves once the id is cleared.
     */
    clearProjectId () {
        return this.enqueue(() => {
            this.currentProjectId = null;
        });
    }

    /**
     * Switch the VM to another stored project. Queued behind any pending
     * save, so the save serializes the outgoing project before the switch
     * replaces it.
     * @param {string} projectId - id to load.
     * @param {function(string): Promise<object>} loader - (id) => Promise<{title, data}|null>.
     * @param {function(object): Promise} apply - loads data into the VM.
     * @param {function(): Promise} [beforeReplace] - awaited inside the
     *   queue before replacing the VM contents (e.g. flushing the
     *   outgoing autosave); if it rejects, the switch is aborted and the
     *   current project stays loaded.
     * @returns {Promise<boolean>} false when no project exists under that id.
     */
    load (projectId, loader, apply, beforeReplace) {
        return this.enqueue(async () => {
            if (beforeReplace) {
                await beforeReplace();
            }
            const loaded = await loader(projectId);
            if (!loaded) {
                return false;
            }
            await apply(loaded.data);
            this.currentProjectId = projectId;
            this.setTitle(loaded.title || '');
            return true;
        });
    }

    /**
     * Replace the VM project with imported data, then optionally persist
     * it under the active (or given) id. The persist runs inline inside
     * this queued operation, never as a nested queued save.
     * @param {function(): Promise} applyImport - () => Promise, loads the imported
     *   data into the VM; must reject without touching the VM on invalid
     *   input.
     * @param {object} [options] - {title, projectId, autosave}.
     * @returns {Promise<string>} the active project id after the import.
     */
    importProject (applyImport, options = {}) {
        return this.enqueue(async () => {
            await this._ready();
            if (options.beforeReplace) {
                await options.beforeReplace();
            }
            await applyImport();
            if (options.title) {
                this.setTitle(options.title);
            }
            if (options.autosave) {
                const id = this.currentProjectId || options.projectId;
                if (id) {
                    await this._saveNow(id);
                }
            }
            return this.currentProjectId;
        });
    }

    /**
     * Serialize the current VM project, queued so an export requested
     * around a switch returns the project that was active in call order.
     * @returns {Promise<Blob|Uint8Array>} the .sb3 data.
     */
    exportProject () {
        return this.enqueue(async () => {
            await this._ready();
            return this._serialize();
        });
    }
}

module.exports = {ProjectSession};
