/**
 * Minimal promise-based IndexedDB layer for the embedded web editor.
 *
 * Two object stores:
 * - `projects`: one record per project. `projectJson` holds the project
 *   code (the contents of `project.json` inside a .sb3 file) and
 *   `assetIds` lists the keys of its assets.
 * - `assets`: one record per asset (costume, sound, backdrop...), keyed
 *   by its md5ext file name (for example `abc123....svg`), with the raw
 *   bytes in `data`.
 *
 * Keeping the code and each asset as separate records (instead of one
 * opaque .sb3 blob) means a single changed costume only rewrites that
 * asset, and other tools on the same origin can inspect or reuse them.
 */

const DB_VERSION = 1;
const PROJECTS_STORE = 'projects';
const ASSETS_STORE = 'assets';

const toUint8Array = data => {
    if (data instanceof Uint8Array) {
        return data;
    }
    if (data instanceof ArrayBuffer) {
        return new Uint8Array(data);
    }
    if (ArrayBuffer.isView(data)) {
        return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    }
    if (typeof data === 'string') {
        return new TextEncoder().encode(data);
    }
    throw new TypeError('Asset data must be a Uint8Array, ArrayBuffer or string');
};

class ScratchIndexedDB {
    /**
     * @param {object} [options] - options.
     * @param {string} [options.dbName] - IndexedDB database name.
     * @param {IDBFactory} [options.indexedDB] - IndexedDB factory, injectable for tests.
     */
    constructor (options = {}) {
        this.dbName = options.dbName || 'scratch-embedded';
        this.indexedDB = options.indexedDB ||
            (typeof indexedDB === 'undefined' ? null : indexedDB);
        this._dbPromise = null;
    }

    _open () {
        if (!this.indexedDB) {
            return Promise.reject(new Error('IndexedDB is not available in this browser'));
        }
        if (!this._dbPromise) {
            this._dbPromise = new Promise((resolve, reject) => {
                const request = this.indexedDB.open(this.dbName, DB_VERSION);
                request.onupgradeneeded = () => {
                    const db = request.result;
                    if (!db.objectStoreNames.contains(PROJECTS_STORE)) {
                        db.createObjectStore(PROJECTS_STORE, {keyPath: 'id'});
                    }
                    if (!db.objectStoreNames.contains(ASSETS_STORE)) {
                        db.createObjectStore(ASSETS_STORE, {keyPath: 'key'});
                    }
                };
                request.onsuccess = () => resolve(request.result);
                request.onerror = () => reject(request.error);
                request.onblocked = () => reject(new Error(
                    `Opening IndexedDB database "${this.dbName}" is blocked by another connection`
                ));
            });
        }
        return this._dbPromise;
    }

    async _request (storeName, mode, run) {
        const db = await this._open();
        return new Promise((resolve, reject) => {
            const transaction = db.transaction(storeName, mode);
            const store = transaction.objectStore(storeName);
            let request;
            try {
                request = run(store);
            } catch (error) {
                reject(error);
                return;
            }
            transaction.oncomplete = () => resolve(request ? request.result : void 0);
            transaction.onerror = () => reject(transaction.error);
            transaction.onabort = () => reject(transaction.error || new Error('IndexedDB transaction aborted'));
        });
    }

    /**
     * Store (or replace) a project record. The code lives in `projectJson`.
     * @param {object} project - {id, title, projectJson, assetIds}.
     * @returns {Promise<object>} the stored record, with `updatedAt` set.
     */
    async putProject (project) {
        if (!project || !project.id) {
            throw new TypeError('putProject requires a project with an id');
        }
        const record = {
            id: String(project.id),
            title: project.title || '',
            projectJson: typeof project.projectJson === 'string' ?
                project.projectJson : JSON.stringify(project.projectJson),
            assetIds: Array.from(project.assetIds || []),
            updatedAt: Date.now()
        };
        await this._request(PROJECTS_STORE, 'readwrite', store => store.put(record));
        return record;
    }

    /**
     * @param {string} id - project id.
     * @returns {Promise<object|null>} the project record, or null.
     */
    async getProject (id) {
        const record = await this._request(PROJECTS_STORE, 'readonly', store => store.get(String(id)));
        return record || null;
    }

    /**
     * @returns {Promise<Array<object>>} project summaries, most recently updated first.
     */
    async listProjects () {
        const records = await this._request(PROJECTS_STORE, 'readonly', store => store.getAll());
        return (records || [])
            .map(record => ({
                id: record.id,
                title: record.title,
                assetIds: record.assetIds,
                updatedAt: record.updatedAt
            }))
            .sort((a, b) => b.updatedAt - a.updatedAt);
    }

    /**
     * Delete a project record. Its assets are left in place because assets
     * are content-addressed (md5) and may be shared by other projects.
     * @param {string} id - project id.
     * @returns {Promise<void>}
     */
    async deleteProject (id) {
        await this._request(PROJECTS_STORE, 'readwrite', store => store.delete(String(id)));
    }

    /**
     * Store (or replace) one asset.
     * @param {object} asset - {key, assetId, dataFormat, assetType, data}.
     *   `key` defaults to `${assetId}.${dataFormat}`.
     * @returns {Promise<object>} the stored record, with `updatedAt` set.
     */
    async putAsset (asset) {
        if (!asset || (!asset.key && !asset.assetId)) {
            throw new TypeError('putAsset requires an asset with a key or an assetId');
        }
        const key = asset.key || (asset.dataFormat ? `${asset.assetId}.${asset.dataFormat}` : asset.assetId);
        const record = {
            key: String(key),
            assetId: asset.assetId ? String(asset.assetId) : String(key).replace(/\.[^.]*$/, ''),
            dataFormat: asset.dataFormat || null,
            assetType: asset.assetType || null,
            data: toUint8Array(asset.data),
            updatedAt: Date.now()
        };
        await this._request(ASSETS_STORE, 'readwrite', store => store.put(record));
        return record;
    }

    /**
     * @param {string} key - asset key (md5ext) or asset id.
     * @param {string} [dataFormat] - when given and `key` has no extension, appended.
     * @returns {Promise<object|null>} the asset record (data as Uint8Array), or null.
     */
    async getAsset (key, dataFormat) {
        const candidates = [String(key)];
        if (dataFormat && !String(key).endsWith(`.${dataFormat}`)) {
            candidates.push(`${key}.${dataFormat}`);
        }
        for (const candidate of candidates) {
            const record = await this._request(ASSETS_STORE, 'readonly', store => store.get(candidate));
            if (record) {
                return {...record, data: toUint8Array(record.data)};
            }
        }
        return null;
    }

    /**
     * @param {string} key - asset key.
     * @returns {Promise<void>}
     */
    async deleteAsset (key) {
        await this._request(ASSETS_STORE, 'readwrite', store => store.delete(String(key)));
    }

    /**
     * Save a whole project: code record plus every asset record.
     * @param {object} bundle - {id, title, projectJson, assets: [{key, assetId, dataFormat, data}]}.
     * @returns {Promise<object>} the stored project record.
     */
    async saveProjectBundle (bundle) {
        const assets = bundle.assets || [];
        for (const asset of assets) {
            await this.putAsset(asset);
        }
        return this.putProject({
            id: bundle.id,
            title: bundle.title,
            projectJson: bundle.projectJson,
            assetIds: assets.map(asset =>
                asset.key || (asset.dataFormat ? `${asset.assetId}.${asset.dataFormat}` : asset.assetId))
        });
    }

    /**
     * Load a whole project: code record plus every referenced asset record.
     * Missing assets are reported in `missingAssetIds` instead of throwing,
     * so the caller can decide whether the project is still usable.
     * @param {string} id - project id.
     * @returns {Promise<object|null>} {project, assets, missingAssetIds} or null.
     */
    async loadProjectBundle (id) {
        const project = await this.getProject(id);
        if (!project) {
            return null;
        }
        const assets = [];
        const missingAssetIds = [];
        for (const key of project.assetIds || []) {
            const asset = await this.getAsset(key);
            if (asset) {
                assets.push(asset);
            } else {
                missingAssetIds.push(key);
            }
        }
        return {project, assets, missingAssetIds};
    }
}

module.exports = {
    ScratchIndexedDB,
    toUint8Array,
    DB_VERSION,
    PROJECTS_STORE,
    ASSETS_STORE
};
