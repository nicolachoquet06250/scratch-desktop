import bindAll from 'lodash.bindall';
import omit from 'lodash.omit';
import PropTypes from 'prop-types';
import React from 'react';
import {connect} from 'react-redux';

import {
    GUIComponent,
    LoadingStates,
    defaultProjectId,
    onLoadedProject,
    openLoadingProject,
    closeLoadingProject,
    requestNewProject,
    requestProjectUpload,
    selectLocale,
    setProjectId
} from '@scratch/scratch-gui';

import {ScratchIndexedDB} from './indexedDb.mjs';
import {installIndexedDBStorage} from './IndexedDBStorageHelper.mjs';
import {AutosaveScheduler} from './autosave.mjs';
import {ProjectSession} from './projectSession.mjs';
import {loadSb3FromDb, saveSb3ToDb} from './sb3.mjs';

const AUTOSAVE_DELAY_MS = 2000;
const noop = () => {};

/**
 * Higher-order component adding embedded-web logic to the GUI: projects
 * and assets live in IndexedDB instead of Electron files / a server.
 * This is the web counterpart of ScratchDesktopGUIHOC, without ipc,
 * telemetry or native dialogs.
 * @param {React.Component} WrappedComponent - a GUI-like component to wrap.
 * @returns {React.Component} - a component similar to GUI with web logic added.
 */
const ScratchWebGUIHOC = function (WrappedComponent) {
    class ScratchWebGUIComponent extends React.Component {
        constructor (props) {
            super(props);
            bindAll(this, [
                'handleProjectChanged',
                'handleStorageInit',
                'handleUpdateProjectTitle',
                'saveProject',
                'exportSb3',
                'importSb3',
                'loadProject',
                'clearProjectId'
            ]);
            this.db = new ScratchIndexedDB({dbName: props.dbName});
            this.ready = false;
            this.initialDone = false;
            this.readyPromise = new Promise(resolve => {
                this.resolveReady = resolve;
            });
            this.state = {projectTitle: ''};
            // Saves, switches, imports and exports all run through this
            // one queue, in call order: a save can never serialize the VM
            // after a switch replaced its contents, a stale save cannot
            // move the active project id back, and a rejected save does
            // not poison later saves. See projectSession.js.
            this.session = new ProjectSession({
                initialProjectId: props.projectId || null,
                ready: () => this.readyPromise,
                serialize: () => this.props.vm.saveProjectSb3(),
                persist: (id, title, sb3) => saveSb3ToDb(this.db, id, title, sb3),
                onSave: ({projectId, record}) => {
                    if (this.props.onSave) {
                        this.props.onSave({projectId, updatedAt: record.updatedAt});
                    }
                },
                onTitleChange: title => this.setState({projectTitle: title})
            });
            this.autosave = new AutosaveScheduler({
                delayMs: AUTOSAVE_DELAY_MS,
                isEnabled: () => this.props.autosave && !!this.session.currentProjectId,
                // Changes before readiness are the initial load itself,
                // not user edits; changes after readiness (including in
                // a scratch-ready handler) must survive the suppression
                // window and be saved when it ends.
                canTrack: () => this.ready,
                save: () => this.saveProject(),
                onError: error => this.reportError(error)
            });
            this.autosave.setSuppressed(true, {trackChanges: true});

            if (props.registerApi) {
                props.registerApi({
                    vm: props.vm,
                    db: this.db,
                    saveProject: this.saveProject,
                    exportSb3: this.exportSb3,
                    importSb3: this.importSb3,
                    loadProject: this.loadProject,
                    getProjectId: () => this.session.currentProjectId,
                    clearProjectId: () => this.clearProjectId(),
                    getTitle: () => this.session.title,
                    setTitle: title => this.handleUpdateProjectTitle(title)
                });
            }

            if (props.locale) {
                // The GUI reads its locale from redux; the locale prop alone
                // is not an input (LocalizationHOC only reports changes).
                props.onSelectLocale(props.locale);
            }
            this.props.onLoadingStarted();
            // Queued like every other operation, so an early save/load
            // call cannot interleave with the initial load.
            this.initialLoad = this.session.enqueue(() => this.loadInitialProject());
        }
        componentDidMount () {
            // scratch-vm re-emits the runtime PROJECT_CHANGED event on the VM.
            this.props.vm.addListener('PROJECT_CHANGED', this.handleProjectChanged);
        }
        componentDidUpdate (prevProps) {
            if (this.props.locale && this.props.locale !== prevProps.locale) {
                this.props.onSelectLocale(this.props.locale);
            }
            this.checkShowing();
        }
        componentWillUnmount () {
            this.props.vm.removeListener('PROJECT_CHANGED', this.handleProjectChanged);
            this.autosave.cancel();
        }
        checkShowing () {
            // Ready means the GUI state machine reached a SHOWING state:
            // before that the default project may not be in the VM yet, and
            // saving would capture an empty project.
            if (this.ready || !this.initialDone) {
                return;
            }
            const showing = this.props.loadingState === 'SHOWING_WITH_ID' ||
                this.props.loadingState === 'SHOWING_WITHOUT_ID';
            if (!showing) {
                return;
            }
            this.ready = true;
            setTimeout(() => {
                this.autosave.setSuppressed(false);
            }, 500);
            this.resolveReady();
            if (this.props.onReady) {
                this.props.onReady({
                    projectId: this.session.currentProjectId,
                    loadedFromDb: this.loadedFromDb
                });
            }
        }
        async loadInitialProject () {
            try {
                if (this.session.currentProjectId) {
                    const loaded = await loadSb3FromDb(this.db, this.session.currentProjectId);
                    if (loaded) {
                        this.session.setTitle(loaded.project.title || '');
                        this.props.onHasInitialProject(true, this.props.loadingState);
                        await this.props.vm.loadProject(loaded.sb3);
                        this.finishLoading(true);
                        return;
                    }
                }
                // No stored project (yet): start from the default project,
                // exactly like the desktop app without an initial file. The
                // first autosave creates the IndexedDB record.
                this.props.onHasInitialProject(false, this.props.loadingState);
                this.finishLoading(false);
            } catch (error) {
                this.props.onHasInitialProject(false, this.props.loadingState);
                this.finishLoading(false);
                this.reportError(error);
            }
        }
        finishLoading (loadedFromDb) {
            this.loadedFromDb = loadedFromDb;
            this.props.onLoadingCompleted();
            if (loadedFromDb) {
                // Explicit state: this.props.loadingState may not have caught
                // up with the requestProjectUpload dispatch yet, and
                // onLoadedProject returns undefined for other states.
                this.props.onLoadedProject('LOADING_VM_FILE_UPLOAD', true);
            }
            this.initialDone = true;
            this.checkShowing();
            // Safety net: never leave API callers waiting forever if the
            // GUI state machine does not reach a SHOWING state.
            setTimeout(() => {
                if (!this.ready) {
                    this.ready = true;
                    this.autosave.setSuppressed(false);
                    this.resolveReady();
                    if (this.props.onReady) {
                        this.props.onReady({
                            projectId: this.session.currentProjectId,
                            loadedFromDb: this.loadedFromDb
                        });
                    }
                }
            }, 15000);
        }
        reportError (error) {
            if (this.props.onError) {
                this.props.onError(error);
            } else {
                // eslint-disable-next-line no-console
                console.error('scratch-editor:', error);
            }
        }
        handleStorageInit (storageInstance) {
            installIndexedDBStorage(storageInstance, this.db, {
                assetBaseUrl: this.props.assetBaseUrl
            });
        }
        handleUpdateProjectTitle (newTitle) {
            this.session.setTitle(newTitle);
            this.scheduleAutosave();
        }
        handleProjectChanged () {
            if (this.props.onChange) {
                this.props.onChange({projectId: this.session.currentProjectId});
            }
            this.scheduleAutosave();
        }
        scheduleAutosave () {
            this.autosave.schedule();
        }
        clearProjectId () {
            // No project id anymore: drop the pending debounced save and
            // clear the session target behind any in-flight save, so
            // later edits do not autosave over the previous project.
            this.autosave.cancel();
            return this.session.clearProjectId();
        }
        flushPendingAutosave () {
            // A debounced autosave still pending when the user switches
            // or imports must be queued before that operation, while the
            // VM still holds the outgoing project.
            return this.autosave.flush();
        }
        /**
         * Save the current project to IndexedDB: project.json (the code)
         * and every asset as separate records.
         * @param {string} [projectId] - id to save under; defaults to the current one.
         * @returns {Promise<object>} the stored project record.
         */
        saveProject (projectId) {
            return this.session.save(projectId);
        }
        /**
         * @returns {Promise<Blob>} the current project as a .sb3 file.
         */
        exportSb3 () {
            return this.session.exportProject();
        }
        /**
         * Replace the current project with .sb3 contents.
         * @param {Blob|ArrayBuffer|Uint8Array} data - .sb3 data.
         * @param {object} [options] - {title, projectId} for the imported project.
         * @returns {Promise<string>} the IndexedDB id it was saved under, if any.
         */
        importSb3 (data, options = {}) {
            const flushed = this.flushPendingAutosave();
            return this.session.importProject(async () => {
                const buffer = data instanceof Blob ? await data.arrayBuffer() : data;
                this.autosave.setSuppressed(true);
                try {
                    // vm.loadProject validates (.sb/.sb2/.sb3) before replacing
                    // the current project, so an invalid file leaves it intact.
                    await this.props.vm.loadProject(buffer);
                } finally {
                    this.autosave.setSuppressed(false);
                }
            }, {
                title: options.title,
                projectId: options.projectId,
                autosave: this.props.autosave,
                // Abort the import if saving the outgoing project failed,
                // instead of destroying its only in-memory copy.
                beforeReplace: () => flushed
            });
        }
        /**
         * Load a project by IndexedDB id, or import .sb3 data.
         * @param {string|Blob|ArrayBuffer|Uint8Array} idOrSb3 - project id or .sb3 data.
         * @returns {Promise<boolean>} false when no project exists under that id.
         */
        async loadProject (idOrSb3) {
            if (typeof idOrSb3 !== 'string') {
                await this.importSb3(idOrSb3);
                return true;
            }
            const flushed = this.flushPendingAutosave();
            return this.session.load(
                idOrSb3,
                async id => {
                    const loaded = await loadSb3FromDb(this.db, id);
                    if (!loaded) {
                        return null;
                    }
                    return {title: loaded.project.title || '', data: loaded.sb3};
                },
                async sb3 => {
                    this.autosave.setSuppressed(true);
                    try {
                        await this.props.vm.loadProject(sb3);
                    } finally {
                        this.autosave.setSuppressed(false);
                    }
                },
                // Abort the switch if saving the outgoing project failed.
                () => flushed
            );
        }
        render () {
            const childProps = omit(this.props, Object.keys(ScratchWebGUIComponent.propTypes));
            return (<WrappedComponent
                canEditTitle
                canModifyCloudData={false}
                canSave={false}
                isEmbedded
                onProjectTelemetryEvent={noop}
                onStorageInit={this.handleStorageInit}
                onUpdateProjectTitle={this.handleUpdateProjectTitle}
                platform="WEB"
                projectTitle={this.state.projectTitle}

                // allow passed-in props to override any of the above
                {...childProps}
            />);
        }
    }

    ScratchWebGUIComponent.propTypes = {
        assetBaseUrl: PropTypes.string,
        autosave: PropTypes.bool,
        dbName: PropTypes.string,
        loadingState: PropTypes.oneOf(LoadingStates),
        locale: PropTypes.string,
        onSelectLocale: PropTypes.func,
        onChange: PropTypes.func,
        onError: PropTypes.func,
        onHasInitialProject: PropTypes.func,
        onLoadedProject: PropTypes.func,
        onLoadingCompleted: PropTypes.func,
        onLoadingStarted: PropTypes.func,
        onReady: PropTypes.func,
        onSave: PropTypes.func,
        projectId: PropTypes.string,
        registerApi: PropTypes.func,
        vm: GUIComponent.WrappedComponent.propTypes.vm
    };
    ScratchWebGUIComponent.defaultProps = {
        autosave: true
    };
    const mapStateToProps = state => ({
        loadingState: state.scratchGui.projectState.loadingState,
        vm: state.scratchGui.vm
    });
    const mapDispatchToProps = dispatch => {
        // Several project-state action creators return undefined when the
        // transition is not valid from the given state; dispatching that
        // throws, so guard every dispatch.
        const safeDispatch = action => {
            if (action) {
                dispatch(action);
            }
        };
        return ({
            onLoadingStarted: () => safeDispatch(openLoadingProject()),
            onLoadingCompleted: () => safeDispatch(closeLoadingProject()),
            onHasInitialProject: (hasInitialProject, loadingState) => {
                if (hasInitialProject) {
                    return safeDispatch(requestProjectUpload(loadingState));
                }
                return safeDispatch(setProjectId(defaultProjectId));
            },
            onLoadedProject: (loadingState, loadSuccess) =>
                safeDispatch(onLoadedProject(loadingState, false, loadSuccess)),
            onRequestNewProject: () => safeDispatch(requestNewProject(false)),
            onSelectLocale: locale => safeDispatch(selectLocale(locale))
        });
    };

    return connect(mapStateToProps, mapDispatchToProps)(ScratchWebGUIComponent);
};

export default ScratchWebGUIHOC;
