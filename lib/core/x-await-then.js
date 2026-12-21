/**
 * x-await-then - Self-contained async rendering component
 *
 * Manages its own loading/resolved/error state internally.
 * When the promise resolves, it triggers its own re-render.
 * Parent components don't need to track async state at all.
 */
// Import directly from core modules to avoid circular dependency with framework.js
import { defineComponent } from './component.js';
import { Component } from './component-class.js';
import { html } from './template.js';

let warnedNoThenFn = false;

export class XAwaitThen extends Component {
    static props = {
        promise: null,      // Promise or immediate value
        // not `then`: a member named then makes the element a thenable (defineComponent warns)
        thenFn: null,       // Function: (data) => html`...` - what to render on success
        pending: null,      // Loading content (html template)
        catch: null         // Error content (function or html template)
    };  // trailing semicolon: keeps the field ASI-safe once the bundler minifies away the newline before constructor()

    constructor(props) {
        super(props);

        this.state = {
            status: 'pending',
            value: null,
            err: null
        };
        // At every disconnect, also one before mounted() ran, which gets no unmounted() (component.js)
        (this._onConnect || (this._onConnect = [])).push((connected) => { if (!connected) this._letGo(); });
    }

    /**
     * Track promise and subscribe to its resolution.
     * Uses non-reactive _trackedPromise to avoid extra renders.
     * Called on every render to detect prop changes.
     */
    _trackPromise() {
        const promise = this.props.promise;

        // Same promise reference - no action needed
        if (promise === this._trackedPromise) {
            return;
        }

        this._trackedPromise = promise;
        this._release();   // the previous promise may still be pending, and held by the app

        // Not a promise (including null/undefined) - treat as immediate value
        if (promise == null || typeof promise.then !== 'function') {
            // Value before status, same invariant as the async path below
            this.state.value = promise;
            this.state.err = null;
            this.state.status = 'resolved';
            return;
        }

        // New promise - reset to pending and subscribe
        this.state.status = 'pending';
        this.state.value = null;
        this.state.err = null;

        const tracked = promise;
        // The callbacks hold this box, not the element: a promise that never settles would
        // otherwise keep a removed element (and its subtree) alive. _letGo() empties it.
        const sub = this._sub = { el: this };
        promise.then(
            resolvedValue => {
                const el = sub.el;
                // Only update if this is still the current promise
                if (el && el._trackedPromise === tracked) {
                    // IMPORTANT: Set value BEFORE status to avoid render with null value
                    // The reactive system triggers re-render on each state change
                    el.state.value = resolvedValue;
                    el.state.status = 'resolved';
                }
            },
            error => {
                const el = sub.el;
                if (el && el._trackedPromise === tracked) {
                    // With no catch prop, nothing else will surface this - the
                    // component just renders empty. Don't fail silently.
                    if (el.props.catch == null) {
                        console.error(`[${el.tagName.toLowerCase()}] Promise rejected with no catch handler:`, error);
                    }
                    el.state.err = error;
                    el.state.status = 'rejected';
                }
            }
        );
    }

    _release() {
        if (this._sub) this._sub.el = null;
        this._sub = undefined;
    }

    _letGo() {
        // Still waiting: let go, and forget the promise so that the re-render at re-attach subscribes
        // again. Nothing else re-subscribes; x-await-then.test.js "the x-await-then element itself" pins it
        if (this._sub && this.state.status === 'pending') {
            this._release();
            this._trackedPromise = undefined;
        }
    }

    /**
     * Get the content to render based on current status
     */
    _getContent() {
        const { status, value, err } = this.state;
        const thenFn = this.props.thenFn;
        const pendingContent = this.props.pending;
        const catchFn = this.props.catch;

        if (status === 'pending') {
            return pendingContent || html``;
        }

        if (status === 'rejected') {
            if (typeof catchFn === 'function') {
                return catchFn(err);
            }
            return catchFn || html``;
        }

        // Resolved
        if (typeof thenFn === 'function') {
            try {
                return thenFn(value);
            } catch (err) {
                // If thenFn throws (e.g., accessing property on null),
                // show error content if available, otherwise re-throw
                if (typeof catchFn === 'function') {
                    return catchFn(err);
                }
                if (catchFn) {
                    return catchFn;
                }
                throw err;
            }
        }
        // A null promise is nothing to render yet (props set after connect), not the misuse
        if (!warnedNoThenFn && this.props.promise != null) {
            warnedNoThenFn = true;
            console.warn('[VDX] <x-await-then>: resolved with no then-fn, so it renders nothing. Since 1.3 the prop is then-fn (not then); awaitThen(promise, fn) sets it.');
        }
        return html``;
    }

    template() {
        // Check for promise changes on every render
        this._trackPromise();
        return this._getContent();
    }

    // No styles - renders to light DOM for easier composition
}

export default defineComponent('x-await-then', XAwaitThen);
