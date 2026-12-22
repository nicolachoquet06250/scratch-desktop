/**
 * scratch-storage helper backed by IndexedDB, plus the `store` override
 * that makes saving work.
 *
 * Why the override: in scratch-storage, `load()` tries every registered
 * helper by priority, but `store()` only ever calls the built-in web
 * helper (which POSTs/PUTs to a server). Registering a load-only helper
 * is therefore not enough to persist assets created in the editor
 * (paint editor, sound recorder...). `installIndexedDBStorage` wraps
 * `storage.store` so assets are written to IndexedDB first, and falls
 * back to the original implementation if IndexedDB fails.
 */

const assetTypeName = assetType => {
    if (!assetType) {
        return null;
    }
    return typeof assetType === 'string' ? assetType : (assetType.name || null);
};

class IndexedDBStorageHelper {
    /**
     * @param {object} storageInstance - the scratch-storage instance.
     * @param {object} db - ScratchIndexedDB instance.
     * @param {object} [options] - options.
     * @param {string} [options.assetBaseUrl] - base URL of a directory holding
     *   fetched media-library assets (md5ext file names), tried when an asset
     *   is not in IndexedDB. This mirrors the Electron helper, which reads
     *   the same files from disk.
     * @param {*} [options.fetch] - fetch implementation, injectable for tests.
     */
    constructor (storageInstance, db, options = {}) {
        this.parent = storageInstance;
        this.db = db;
        this.assetBaseUrl = options.assetBaseUrl || null;
        this.fetch = options.fetch ||
            (typeof fetch === 'undefined' ? null : fetch.bind(globalThis));
    }

    /**
     * Fetch an asset but don't process dependencies.
     * @param {object} assetType - type of asset to fetch.
     * @param {string} assetId - ID of the asset (md5 for most assets).
     * @param {string} dataFormat - file format / extension.
     * @returns {Promise<object|null>} the Asset, or null to let the next helper try.
     */
    async load (assetType, assetId, dataFormat) {
        const record = await this.db.getAsset(assetId, dataFormat);
        if (record) {
            return new this.parent.Asset(assetType, assetId, dataFormat, record.data);
        }
        if (this.assetBaseUrl && this.fetch && dataFormat) {
            try {
                const url = `${this.assetBaseUrl.replace(/\/?$/, '/')}${assetId}.${dataFormat}`;
                const response = await this.fetch(url);
                if (response && response.ok) {
                    const data = new Uint8Array(await response.arrayBuffer());
                    // Cache it so the project is self-contained in IndexedDB
                    // from then on, even if the static files go away.
                    await this.db.putAsset({
                        assetId,
                        dataFormat,
                        assetType: assetTypeName(assetType),
                        data
                    });
                    return new this.parent.Asset(assetType, assetId, dataFormat, data);
                }
            } catch {
                // Fall through: the next helper (web/CDN) gets its chance.
            }
        }
        return null;
    }
}

/**
 * Register the IndexedDB helper on a scratch-storage instance and wrap
 * `storage.store` so newly created assets land in IndexedDB.
 * @param {object} storageInstance - the scratch-storage instance.
 * @param {object} db - ScratchIndexedDB instance.
 * @param {object} [options] - forwarded to IndexedDBStorageHelper.
 * @returns {IndexedDBStorageHelper} the registered helper.
 */
const installIndexedDBStorage = (storageInstance, db, options = {}) => {
    const helper = new IndexedDBStorageHelper(storageInstance, db, options);
    // Built-in assets are priority 100, the web helper is -100: sit between
    // them so IndexedDB wins over the network but never shadows builtins.
    storageInstance.addHelper(helper, 50);

    if (!storageInstance.__indexedDbStoreInstalled) {
        storageInstance.__indexedDbStoreInstalled = true;
        const originalStore = storageInstance.store.bind(storageInstance);
        storageInstance.store = async (assetType, dataFormat, data, assetId) => {
            try {
                const format = dataFormat || (assetType && assetType.runtimeFormat);
                // Let scratch-storage compute the md5 id when none is given,
                // exactly like the web helper path would.
                const asset = new storageInstance.Asset(assetType, assetId, format, data, !assetId);
                const id = asset.assetId;
                await db.putAsset({
                    assetId: id,
                    dataFormat: format,
                    assetType: assetTypeName(assetType),
                    data
                });
                if (storageInstance.builtinHelper &&
                    typeof storageInstance.builtinHelper._store === 'function') {
                    storageInstance.builtinHelper._store(assetType, format, data, id);
                }
                return {id, status: 'ok'};
            } catch {
                return originalStore(assetType, dataFormat, data, assetId);
            }
        };
    }
    return helper;
};

module.exports = {IndexedDBStorageHelper, installIndexedDBStorage};
