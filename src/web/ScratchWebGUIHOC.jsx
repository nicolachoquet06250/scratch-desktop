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

import {ScratchIndexedDB} from './indexedDb';
import {installIndexedDBStorage} from './IndexedDBStorageHelper';
import {loadSb3FromDb, saveSb3ToDb} from './sb3';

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
                'loadProject'
            ]);
            this.db = new ScratchIndexedDB({dbName: props.dbName});
            this.currentProjectId = props.projectId || null;
            this.projectTitle = '';
            this.ready = false;
            this.initialDone = false;
            this.readyPromise = new Promise(resolve => {
                this.resolveReady = resolve;
            });
            this.suppressAutosave = true;
            this.autosaveTimeout = null;
            this.savePromise = Promise.resolve();
            this.state = {projectTitle: ''};

            if (props.registerApi) {
                props.registerApi({
                    vm: props.vm,
                    db: this.db,
                    saveProject: this.saveProject,
                    exportSb3: this.exportSb3,
                    importSb3: this.importSb3,
                    loadProject: this.loadProject,
                    getProjectId: () => this.currentProjectId,
                    getTitle: () => this.projectTitle,
                    setTitle: title => this.handleUpdateProjectTitle(title)
                });
            }

            if (props.locale) {
                // The GUI reads its locale from redux; the locale prop alone
                // is not an input (LocalizationHOC only reports changes).
                props.onSelectLocale(props.locale);
            }
            this.props.onLoadingStarted();
            this.initialLoad = this.loadInitialProject();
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
            if (this.autosaveTimeout) {
                clearTimeout(this.autosaveTimeout);
            }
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
                this.suppressAutosave = false;
            }, 500);
            this.resolveReady();
            if (this.props.onReady) {
                this.props.onReady({
                    projectId: this.currentProjectId,
                    loadedFromDb: this.loadedFromDb
                });
            }
        }
        async loadInitialProject () {
            try {
                if (this.currentProjectId) {
                    const loaded = await loadSb3FromDb(this.db, this.currentProjectId);
                    if (loaded) {
                        this.projectTitle = loaded.project.title || '';
                        this.setState({projectTitle: this.projectTitle});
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
                    this.suppressAutosave = false;
                    this.resolveReady();
                    if (this.props.onReady) {
                        this.props.onReady({
                            projectId: this.currentProjectId,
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
            this.projectTitle = newTitle;
            this.setState({projectTitle: newTitle});
            this.scheduleAutosave();
        }
        handleProjectChanged () {
            if (this.props.onChange) {
                this.props.onChange({projectId: this.currentProjectId});
            }
            this.scheduleAutosave();
        }
        scheduleAutosave () {
            if (!this.props.autosave || !this.currentProjectId || this.suppressAutosave) {
                return;
            }
            if (this.autosaveTimeout) {
                clearTimeout(this.autosaveTimeout);
            }
            this.autosaveTimeout = setTimeout(() => {
                this.saveProject().catch(error => this.reportError(error));
            }, AUTOSAVE_DELAY_MS);
        }
        /**
         * Save the current project to IndexedDB: project.json (the code)
         * and every asset as separate records.
         * @param {string} [projectId] - id to save under; defaults to the current one.
         * @returns {Promise<object>} the stored project record.
         */
        saveProject (projectId) {
            const id = projectId || this.currentProjectId;
            if (!id) {
                return Promise.reject(new Error(
                    'saveProject needs a project id: set the project-id attribute or pass one'
                ));
            }
            // Serialize saves so a slow autosave cannot overwrite a newer one.
            this.savePromise = this.savePromise.then(async () => {
                await this.readyPromise;
                const blob = await this.props.vm.saveProjectSb3();
                const sb3 = new Uint8Array(await blob.arrayBuffer());
                const record = await saveSb3ToDb(this.db, id, this.projectTitle, sb3);
                this.currentProjectId = id;
                if (this.props.onSave) {
                    this.props.onSave({projectId: id, updatedAt: record.updatedAt});
                }
                return record;
            });
            return this.savePromise;
        }
        /**
         * @returns {Promise<Blob>} the current project as a .sb3 file.
         */
        async exportSb3 () {
            await this.readyPromise;
            return this.props.vm.saveProjectSb3();
        }
        /**
         * Replace the current project with .sb3 contents.
         * @param {Blob|ArrayBuffer|Uint8Array} data - .sb3 data.
         * @param {object} [options] - {title, projectId} for the imported project.
         * @returns {Promise<string>} the IndexedDB id it was saved under, if any.
         */
        async importSb3 (data, options = {}) {
            await this.readyPromise;
            const buffer = data instanceof Blob ? await data.arrayBuffer() : data;
            this.suppressAutosave = true;
            try {
                // vm.loadProject validates (.sb/.sb2/.sb3) before replacing
                // the current project, so an invalid file leaves it intact.
                await this.props.vm.loadProject(buffer);
            } finally {
                this.suppressAutosave = false;
            }
            if (options.title) {
                this.projectTitle = options.title;
                this.setState({projectTitle: options.title});
            }
            if (this.props.autosave) {
                const id = this.currentProjectId || options.projectId;
                if (id) {
                    await this.saveProject(id);
                }
            }
            return this.currentProjectId;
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
            const loaded = await loadSb3FromDb(this.db, idOrSb3);
            if (!loaded) {
                return false;
            }
            this.currentProjectId = idOrSb3;
            this.projectTitle = loaded.project.title || '';
            this.setState({projectTitle: this.projectTitle});
            this.suppressAutosave = true;
            try {
                await this.props.vm.loadProject(loaded.sb3);
            } finally {
                this.suppressAutosave = false;
            }
            return true;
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
