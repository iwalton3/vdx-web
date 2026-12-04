/**
 * ClCodeRunner - an editable, tabbed, multi-file VDX project with a live preview.
 *
 * Give it a set of files (a component, maybe a store, and an index.html usage
 * page); it shows each as a tab you can edit and runs the whole project in a
 * sandboxed iframe (see ./vdx-sandbox.js). Rebuilding the preview per run gives
 * a fresh customElements registry, so edited components re-register cleanly.
 *
 * Props:
 *   files      - map { "App.js": "...", "index.html": "..." } or [{name, code}]
 *                (also accepts a JSON string, for use from static HTML)
 *   entry      - HTML entry filename (default: first *.html)
 *   activeFile - filename to open first (default: first file)
 *   previewLabel - label above the preview pane (default "Result")
 *   height     - editor height (default "360px")
 *   persistKey - if set, edits are saved to localStorage under this key
 *
 * @fires change - detail: { files } - fired (debounced) after an edit
 */
import { linked, resetLinked } from '../../lib/utils.js';
import { defineComponent, html, when, each, Component, boolProp, watch } from '../../lib/framework.js';
import { buildSandbox, normalizeFiles } from './vdx-sandbox.js';
import '../form/code-editor.js';
import '../form/input-text.js';
import '../button/button.js';
import '../overlay/dialog.js';

const RUN_DEBOUNCE_MS = 550;

const sameFiles = (a, b) => {
    const ka = Object.keys(a), kb = Object.keys(b);
    return ka.length === kb.length && ka.every(k => a[k] === b[k]);
};

export class ClCodeRunner extends Component {
    static props = {
        files: null,
        entry: '',
        activeFile: '',
        previewLabel: 'Result',
        height: '320px',          // editor height (ignored when fill)
        previewHeight: '380px',   // preview pane height
        fill: false,              // fill the container height; editor flexes, preview stays previewHeight
        allowAddFiles: false,     // show + / × to add and remove files
        persistKey: ''
    }

    // The working set (this._code) is the user's value of `files`: every edit,
    // add and remove writes it, so a changed prop replaces it and Reset drops
    // it. The runner initialises once - a move keeps the working set (L-POP) -
    // and persistKey is read once (L-MODE).

    constructor(props) {
        super(props);
        this._persistKey = props.persistKey;
        this.state = {
            // The user's files and open tab, until the page changes the props
            files: linked(() => this.props.files),
            activeFile: linked(() => this.props.activeFile),
            fileNames: [], active: '', addOpen: false, addName: '', addError: ''
        };
        this._code = {};
        this._timer = null;
        this._blobUrls = [];
    }

    mounted() {
        this._frame = this.refs.frame;
        this._editor = this.refs.editor;
        this._dark = document.body.classList.contains('dark');
        this._themeObserver = new MutationObserver(() => {
            const dark = document.body.classList.contains('dark');
            if (dark !== this._dark) { this._dark = dark; this.run(); }
        });
        this._themeObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });
        if (!this._started) {
            this._started = true;
            this._init(this.state.files);
        } else if (!this._sync()) {
            // A move re-rendered the editor and the preview: refill them
            this._showInEditor(this._code[this.state.active] || '');
            this.run();
        }
        this._stopSync = watch(() => [this.state.files, this.state.activeFile], () => this._sync());
    }

    unmounted() {
        if (this._timer) clearTimeout(this._timer);
        if (this._themeObserver) this._themeObserver.disconnect();
        this._revokeBlobs();
        this._stopSync();
    }

    // Follow a change of the files or the open tab: from the page, or made while
    // detached (seen at the next mount). True when it re-initialised.
    _sync() {
        const files = this.state.files;
        // The runner's own write: the working set already is this value
        if (!sameFiles(this._parseFiles(files), this._code)) {
            this._init(files);
            return true;
        }
        const tab = this.state.activeFile;
        if (tab !== this.state.active && this.state.fileNames.includes(tab)) {
            this.state.active = tab;
            this._showInEditor(this._code[tab] || '');
        }
        return false;
    }

    _writeFiles() {
        this.state.files = { ...this._code };
    }

    // The editor's text is its user's value too: what the runner puts in it must
    // win over what the user typed there, even when the text equals its last prop
    _showInEditor(text) {
        if (!this._editor) return;
        this._editor.value = text;
        this._editor.reset('value');
    }

    _parseFiles(files) {
        if (typeof files === 'string') {
            const s = files.trim();
            if (s.startsWith('{') || s.startsWith('[')) {
                try { return normalizeFiles(JSON.parse(s)); } catch (e) { /* fall through */ }
            }
            return {};
        }
        return normalizeFiles(files);
    }

    _init(files) {
        const map = this._parseFiles(files);
        let code = { ...map };
        let names = Object.keys(map);
        const wanted = this.state.activeFile;
        let active = wanted && names.includes(wanted) ? wanted : names[0] || '';
        // Restore the persisted working set (may include added/removed files).
        if (this._persistKey) {
            const saved = this._loadPersisted();
            if (saved && saved.files && Object.keys(saved.files).length) {
                code = { ...saved.files };
                names = Object.keys(code);
                active = saved.active && names.includes(saved.active) ? saved.active : names[0] || '';
            }
        }
        this._code = code;
        this.state.fileNames = names;
        this.state.active = active;
        this._showInEditor(this._code[active] || '');
        this.run();
    }

    addFile() {
        this.state.addName = '';
        this.state.addError = '';
        this.state.addOpen = true;
        this.nextRender().then(() => {
            const input = this.querySelector('.cl-add-dialog input');
            if (input) input.focus();
        });
    }

    cancelAddFile() {
        this.state.addOpen = false;
    }

    confirmAddFile() {
        const name = (this.state.addName || '').trim();
        if (!name) { this.state.addError = 'Enter a file name.'; return; }
        if (!/^[\w.-]+\.(js|html|css)$/i.test(name)) {
            this.state.addError = 'Use a .js, .html or .css file name.';
            return;
        }
        if (name in this._code) { this.state.addError = 'That file already exists.'; return; }
        const lower = name.toLowerCase();
        const stub = lower.endsWith('.html')
            ? '<!DOCTYPE html>\n<html>\n<head><meta charset="utf-8"></head>\n<body>\n\n</body>\n</html>\n'
            : lower.endsWith('.css') ? `/* ${name} */\n` : `// ${name}\n`;
        this._code[name] = stub;
        this.state.fileNames = [...this.state.fileNames, name];
        this.state.active = name;
        this.state.addOpen = false;
        this._showInEditor(stub);
        this._writeFiles();
        this.state.activeFile = name;
        this._persist();
        this.run();
    }

    removeFile(name) {
        if (this.state.fileNames.length <= 1) return;
        delete this._code[name];
        this.state.fileNames = this.state.fileNames.filter((n) => n !== name);
        if (this.state.active === name) {
            this.state.active = this.state.fileNames[0];
            this._showInEditor(this._code[this.state.active] || '');
            this.state.activeFile = this.state.active;
        }
        this._writeFiles();
        this._persist();
        this.run();
    }

    selectFile(name) {
        if (name === this.state.active) return;
        this.state.active = name;
        this._showInEditor(this._code[name] || '');
        this.state.activeFile = name;
    }

    handleEdit(e, value) {
        this._code[this.state.active] = value == null ? '' : String(value);
        this._writeFiles();
        this._persist();
        if (this._timer) clearTimeout(this._timer);
        this._timer = setTimeout(() => {
            this.run();
            this.dispatchEvent(new CustomEvent('change', { detail: { files: { ...this._code } }, bubbles: true }));
        }, RUN_DEBOUNCE_MS);
    }

    runNow() {
        if (this._timer) { clearTimeout(this._timer); this._timer = null; }
        this.run();
    }

    // reset('activeFile') drops the open tab only, reset('files') the edits only,
    // reset() both (review r5, C13)
    reset(name) {
        const files = name === undefined || name === 'files';
        const tab = name === undefined || name === 'activeFile';
        if (!files && !tab) { resetLinked(this.state, name); return; }   // throws: not a linked field
        if (tab) resetLinked(this.state, 'activeFile');
        if (files) this._resetFiles();
        if (tab && !this._sync()) {
            // A page activeFile that names no file (or none at all) opens the
            // first file, as at mount
            const names = this.state.fileNames;
            const first = names[0] || '';
            if (!names.includes(this.state.activeFile) && this.state.active !== first) {
                this.state.active = first;
                this._showInEditor(this._code[first] || '');
            }
        }
    }

    _resetFiles() {
        if (this._timer) { clearTimeout(this._timer); this._timer = null; }
        // Back to the page's files; the restore below makes the working set equal
        // them, so the watcher's _sync() finds nothing to do
        resetLinked(this.state, 'files');
        // The page's files as they stand: an echo of the runner's own write is
        // accepted without a re-seed, and still moves the baseline (C7)
        const original = this._parseFiles(this.props.files);
        this._code = { ...original };
        this.state.fileNames = Object.keys(original);
        if (!this.state.fileNames.includes(this.state.active)) {
            this.state.active = this.state.fileNames[0] || '';
        }
        if (this._persistKey) { try { localStorage.removeItem(this._persistKey); } catch (e) {} }
        this._showInEditor(this._code[this.state.active] || '');
        this.run();
    }

    run() {
        if (!this._frame || !this.state.fileNames.length) return;
        this._revokeBlobs();
        const { doc, blobUrls } = buildSandbox(this._code, this.props.entry, {
            dark: document.body.classList.contains('dark')
        });
        this._blobUrls = blobUrls;
        const docUrl = URL.createObjectURL(new Blob([doc], { type: 'text/html' }));
        this._blobUrls.push(docUrl);
        this._frame.src = docUrl;
    }

    _revokeBlobs() {
        for (const url of this._blobUrls) URL.revokeObjectURL(url);
        this._blobUrls = [];
    }

    _persist() {
        if (!this._persistKey) return;
        try {
            localStorage.setItem(this._persistKey,
                JSON.stringify({ files: this._code, active: this.state.active }));
        } catch (e) {}
    }

    _loadPersisted() {
        try {
            const raw = localStorage.getItem(this._persistKey);
            return raw ? JSON.parse(raw) : null;
        } catch (e) { return null; }
    }

    template() {
        const fill = boolProp(this.props.fill);
        const allowAdd = boolProp(this.props.allowAddFiles);
        const removable = allowAdd && this.state.fileNames.length > 1;
        // In fill mode the editor grows via flex (no fixed height); the CSS below
        // stretches its internals. Otherwise it's a fixed-height box.
        const editorHeight = fill ? '' : (this.props.height || '320px');
        const previewStyle = `height: ${this.props.previewHeight || '380px'};`;
        return html`
            <div class="cl-runner ${fill ? 'fill' : ''}">
                <div class="cl-pane cl-pane-code">
                    <div class="cl-tabbar" role="tablist">
                        <div class="cl-tabs">
                            ${each(this.state.fileNames, (name) => html`
                                <div role="tab" tabindex="0"
                                    class="cl-tab ${name === this.state.active ? 'active' : ''}"
                                    aria-selected="${name === this.state.active ? 'true' : 'false'}"
                                    on-click="${() => this.selectFile(name)}"
                                    on-keydown="${(e) => e.key === 'Enter' && this.selectFile(name)}">
                                    <span class="cl-tab-name">${name}</span>
                                    ${when(removable, html`<span class="cl-tab-close" title="Remove file"
                                        on-click-stop="${() => this.removeFile(name)}">×</span>`)}
                                </div>
                            `)}
                            ${when(allowAdd, html`
                                <button type="button" class="cl-tab-add" title="Add file" on-click="addFile">+</button>
                            `)}
                        </div>
                        <div class="cl-actions">
                            <cl-button label="Run" icon="▶" severity="primary" text="${true}" on-click="runNow"></cl-button>
                            <cl-button label="Reset" severity="secondary" text="${true}" on-click="${() => this.reset()}"></cl-button>
                        </div>
                    </div>
                    <cl-code-editor ref="editor" height="${editorHeight}"
                        on-change="${(e, v) => this.handleEdit(e, v)}"></cl-code-editor>
                </div>
                <div class="cl-pane cl-pane-preview">
                    <div class="cl-pane-head"><span class="cl-pane-label">${this.props.previewLabel}</span></div>
                    <iframe ref="frame" class="cl-frame" title="Live preview" style="${previewStyle}"
                        sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups"></iframe>
                </div>
                ${when(allowAdd, html`
                    <cl-dialog class="cl-add-dialog" visible="${this.state.addOpen}" header="New file"
                        modal="${true}" closable="${true}" dialog-style="width: 360px;"
                        on-change="${(e, val) => this.state.addOpen = val}">
                        <cl-input-text
                            label="File name"
                            placeholder="e.g. utils.js"
                            helptext="A .js, .html or .css file"
                            x-model="addName"
                            error="${this.state.addError}"
                            on-change="${() => this.state.addError = ''}"
                            on-keydown="${(e) => e.key === 'Enter' && this.confirmAddFile()}">
                        </cl-input-text>
                        <div slot="footer">
                            <cl-button label="Cancel" severity="secondary" text="${true}" on-click="cancelAddFile"></cl-button>
                            <cl-button label="Add file" severity="primary" on-click="confirmAddFile"></cl-button>
                        </div>
                    </cl-dialog>
                `)}
            </div>
        `;
    }

    static styles = /*css*/`
        /* Flex column all the way down so fill mode needs no percentage heights. */
        :host { display: flex; flex-direction: column; min-height: 0; }

        /* Stacked: editor on top, preview below (full-width code, less scrolling). */
        .cl-runner {
            display: flex;
            flex-direction: column;
            flex: 1 1 auto;
            min-height: 0;
            border: 1px solid var(--border-color, #e1e4e8);
            border-radius: 10px;
            overflow: hidden;
            background: var(--card-bg, #fff);
        }

        .cl-pane { min-width: 0; display: flex; flex-direction: column; }
        .cl-pane-code { border-bottom: 1px solid var(--border-color, #e1e4e8); }

        /* Fill mode: flex the editor (and its internals) so it grows to fill the
           space above the fixed-height preview - no percentage heights involved. */
        .cl-runner.fill .cl-pane-code { flex: 1 1 auto; min-height: 0; }
        .cl-runner.fill .cl-pane-code cl-code-editor,
        .cl-runner.fill .cl-pane-code .cl-code-editor-wrap {
            flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column;
        }
        .cl-runner.fill .cl-pane-code .cl-code-editor { flex: 1 1 auto; min-height: 0; }

        .cl-tabbar {
            display: flex; align-items: center; justify-content: space-between; gap: 8px;
            padding: 4px 8px 0 8px;
            background: var(--hover-bg, #f6f8fa);
            border-bottom: 1px solid var(--border-color, #e1e4e8);
        }
        .cl-tabs { display: flex; align-items: stretch; gap: 2px; overflow-x: auto; }
        .cl-tab {
            display: inline-flex; align-items: center; gap: 6px;
            font: inherit; font-size: 12.5px;
            font-family: ui-monospace, Menlo, Consolas, monospace;
            white-space: nowrap; cursor: pointer;
            padding: 8px 12px; border-bottom: 2px solid transparent;
            background: transparent; color: var(--text-secondary, #57606a);
        }
        .cl-tab:hover { color: var(--text-color, #24292e); }
        .cl-tab:focus-visible { outline: 2px solid var(--primary-color, #0969da); outline-offset: -2px; }
        .cl-tab.active { color: var(--primary-text, var(--primary-color, #0969da)); border-bottom-color: var(--primary-color, #0969da); }

        .cl-tab-close {
            font-size: 14px; line-height: 1; opacity: 0.5;
            padding: 0 2px; border-radius: 3px;
        }
        .cl-tab-close:hover { opacity: 1; background: rgba(127, 127, 127, 0.25); }

        .cl-tab-add {
            font: inherit; font-size: 16px; line-height: 1; cursor: pointer;
            padding: 4px 12px; border: none; border-bottom: 2px solid transparent;
            background: transparent; color: var(--text-muted, #6c757d);
        }
        .cl-tab-add:hover { color: var(--primary-text, var(--primary-color, #0969da)); }

        .cl-actions { display: flex; gap: 4px; flex-shrink: 0; }

        .cl-pane-code cl-code-editor { display: block; }
        .cl-pane-code .cl-code-editor { border: 0; border-radius: 0; }

        .cl-pane-preview { border-top: 1px solid var(--border-color, #e1e4e8); }
        .cl-pane-head {
            display: flex; align-items: center; padding: 0 12px; min-height: 41px;
            background: var(--hover-bg, #f6f8fa);
            border-bottom: 1px solid var(--border-color, #e1e4e8);
        }
        .cl-pane-label {
            font-size: 11px; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase;
            color: var(--text-muted, #6c757d);
        }

        .cl-frame { width: 100%; border: 0; background: var(--ce-bg, #fff); display: block; }
    `
}

export default defineComponent('cl-code-runner', ClCodeRunner);
