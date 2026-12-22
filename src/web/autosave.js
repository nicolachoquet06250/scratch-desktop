/**
 * Debounced autosave with a suppression window.
 *
 * Suppression exists so loading a project does not immediately autosave
 * it back. But edits made while suppression is still on (for example in
 * a scratch-ready handler, during the short window after readiness)
 * must not be lost: when tracking is enabled, schedule() calls during
 * suppression mark the project dirty and a save is scheduled as soon as
 * suppression ends.
 */
class AutosaveScheduler {
    /**
     * @param {object} options - scheduler callbacks.
     * @param {number} options.delayMs - debounce delay.
     * @param {function(): boolean} options.isEnabled - () => boolean, whether
     *   autosave currently applies (enabled and a project id is set).
     * @param {function(): boolean} [options.canTrack] - () => boolean, whether a
     *   change during suppression counts as a user edit worth saving
     *   (false while the initial project is still loading).
     * @param {function(): Promise} options.save - () => Promise, performs the save.
     * @param {function(object)} [options.onError] - called with save failures.
     * @param {object} [options.timers] - {setTimeout, clearTimeout}
     *   overrides, for tests.
     */
    constructor (options) {
        this._delayMs = options.delayMs;
        this._isEnabled = options.isEnabled;
        this._canTrack = options.canTrack || (() => true);
        this._save = options.save;
        this._onError = options.onError || (() => {});
        this._timers = options.timers || {setTimeout, clearTimeout};
        this._suppressed = false;
        this._trackWhileSuppressed = false;
        this._dirty = false;
        this._timeout = null;
    }

    /**
     * @returns {boolean} whether a debounced save is pending.
     */
    get pending () {
        return this._timeout !== null;
    }

    /**
     * Note a project change: schedule a debounced save, or remember the
     * change if suppression is on and tracking applies.
     */
    schedule () {
        if (!this._isEnabled()) {
            return;
        }
        if (this._suppressed) {
            if (this._trackWhileSuppressed && this._canTrack()) {
                this._dirty = true;
            }
            return;
        }
        if (this._timeout !== null) {
            this._timers.clearTimeout(this._timeout);
        }
        this._timeout = this._timers.setTimeout(() => {
            this._timeout = null;
            this._save().catch(error => this._onError(error));
        }, this._delayMs);
    }

    /**
     * Turn suppression on or off. Turning it off schedules a save if
     * tracked edits happened while it was on.
     * @param {boolean} suppressed - new suppression state.
     * @param {object} [options] - {trackChanges} while suppressing.
     */
    setSuppressed (suppressed, options = {}) {
        this._suppressed = suppressed;
        this._trackWhileSuppressed = suppressed && !!options.trackChanges;
        if (!suppressed && this._dirty) {
            this._dirty = false;
            this.schedule();
        }
    }

    /**
     * Run a pending debounced save immediately (before a project switch
     * or import replaces the VM contents).
     * @returns {Promise} resolves when the flushed save finished (or
     *   immediately when nothing was pending); rejects if it failed.
     */
    flush () {
        // Consume tracked dirty edits too: a change made during the
        // readiness suppression window has no pending timeout, but it
        // must still be queued before a switch/import replaces the
        // project, or it would be lost (and suppression ending during
        // the next load would save the wrong project instead).
        // Returns the save promise so the caller can abort the
        // replacement when saving the outgoing project fails; the
        // rejection is the caller's to handle, not onError's.
        if (this._timeout !== null || this._dirty) {
            if (this._timeout !== null) {
                this._timers.clearTimeout(this._timeout);
                this._timeout = null;
            }
            this._dirty = false;
            return this._save();
        }
        return Promise.resolve();
    }

    /**
     * Drop any pending save and tracked dirty state (project id removed,
     * or unmounting).
     */
    cancel () {
        if (this._timeout !== null) {
            this._timers.clearTimeout(this._timeout);
            this._timeout = null;
        }
        this._dirty = false;
    }
}

module.exports = {AutosaveScheduler};
