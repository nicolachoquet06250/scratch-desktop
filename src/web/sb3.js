/**
 * Convert between a .sb3 file (a zip holding `project.json` plus one file
 * per asset, named by md5ext) and the split representation stored in
 * IndexedDB: the project code on one side, each asset on the other.
 */
const JSZip = require('jszip');

const {toUint8Array} = require('./indexedDb');

const splitAssetKey = key => {
    const dot = key.lastIndexOf('.');
    if (dot <= 0) {
        return {assetId: key, dataFormat: null};
    }
    return {assetId: key.slice(0, dot), dataFormat: key.slice(dot + 1)};
};

/**
 * @param {Uint8Array|ArrayBuffer} sb3Data - raw .sb3 bytes.
 * @returns {Promise<{projectJson: string, assets: Array<object>}>}
 *   the project code and one record per asset.
 */
const unpackSb3 = async sb3Data => {
    const zip = await JSZip.loadAsync(toUint8Array(sb3Data));
    const projectFile = zip.file('project.json');
    if (!projectFile) {
        throw new Error('Invalid .sb3 file: project.json is missing');
    }
    const projectJson = await projectFile.async('string');
    const assets = [];
    const entries = Object.values(zip.files)
        .filter(entry => !entry.dir && entry.name !== 'project.json');
    for (const entry of entries) {
        const data = await entry.async('uint8array');
        const {assetId, dataFormat} = splitAssetKey(entry.name);
        assets.push({key: entry.name, assetId, dataFormat, data});
    }
    return {projectJson, assets};
};

/**
 * @param {string} projectJson - the project code.
 * @param {Array<object>} assets - asset records ({key, data}).
 * @returns {Promise<Uint8Array>} raw .sb3 bytes.
 */
const packSb3 = (projectJson, assets) => {
    const zip = new JSZip();
    zip.file('project.json', projectJson);
    for (const asset of assets || []) {
        zip.file(asset.key, toUint8Array(asset.data));
    }
    return zip.generateAsync({type: 'uint8array', compression: 'DEFLATE'});
};

/**
 * Save a .sb3 file into IndexedDB, split into code + assets.
 * @param {object} db - ScratchIndexedDB instance.
 * @param {string} id - project id.
 * @param {string} title - project title.
 * @param {Uint8Array|ArrayBuffer} sb3Data - raw .sb3 bytes.
 * @returns {Promise<object>} the stored project record.
 */
const saveSb3ToDb = async (db, id, title, sb3Data) => {
    const {projectJson, assets} = await unpackSb3(sb3Data);
    return db.saveProjectBundle({id, title, projectJson, assets});
};

/**
 * Rebuild a .sb3 file from the code + assets stored in IndexedDB.
 * @param {object} db - ScratchIndexedDB instance.
 * @param {string} id - project id.
 * @returns {Promise<object|null>} {sb3, project, missingAssetIds}, or null if unknown id.
 */
const loadSb3FromDb = async (db, id) => {
    const bundle = await db.loadProjectBundle(id);
    if (!bundle) {
        return null;
    }
    const sb3 = await packSb3(bundle.project.projectJson, bundle.assets);
    return {sb3, project: bundle.project, missingAssetIds: bundle.missingAssetIds};
};

module.exports = {unpackSb3, packSb3, saveSb3ToDb, loadSb3FromDb, splitAssetKey};
