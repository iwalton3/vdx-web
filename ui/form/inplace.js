/**
 * Inplace - Click-to-edit text field. Shows a display value until clicked,
 * then swaps to an input; commits on Enter/blur, cancels on Escape.
 * x-model compatible.
 */
import { linked, resetLinked } from '../../lib/utils.js';
import { defineComponent, html, when, boolProp, Component } from '../../lib/framework.js';

/**
 * @fires change - detail: { value } - the committed value
 */
export class ClInplace extends Component {
    static props = {
        value: '',
        placeholder: 'Click to edit',
        disabled: false,
        type: 'text',          // 'text' | 'number' | 'email' | ...
        emptyText: 'Click to edit'
    }

    // The draft is separate (state.draft, the open editor's text), so a page
    // change while editing needs no guard: it changes the value under the editor.

    constructor(props) {
        super(props);

        this.state = {
            // The user's value, until the page changes the prop
            value: linked(() => this.props.value != null ? this.props.value : '', { deps: () => [this.props.value] }),
            editing: false, draft: ''
        };
    }

    startEdit() {
        if (boolProp(this.props.disabled)) return;
        this.state.draft = this.state.value;
        this.state.editing = true;
        // The input mounts on the next render, so focus after the frame
        // rather than synchronously (a ref isn't available yet here).
        requestAnimationFrame(() => {
            const input = this.querySelector('.inplace-input');
            if (input) { input.focus(); input.select(); }
        });
    }

    commit() {
        if (!this.state.editing) return;
        const input = this.querySelector('.inplace-input');
        const val = input ? input.value : this.state.draft;
        this.state.editing = false;
        // Only a user edit is a change: the page may have changed the value while the
        // editor was open, and closing it unedited must leave the page's value standing
        if (val !== this.state.draft) {
            this.state.value = val;
            this.emitChange(null, val);
        }
    }

    cancel() {
        this.state.editing = false;
    }

    onKeydown(e) {
        if (e.key === 'Enter') { e.preventDefault(); this.commit(); }
        else if (e.key === 'Escape') { e.preventDefault(); this.cancel(); }
    }

    // Prevent the inner input's native input/change from bubbling to a
    // parent on-change / x-model (they carry no detail). The component
    // emits its own 'change' via commit().
    stopNative(e) { e.stopPropagation(); }

    // Drop the user's value(s): follow the page's props again
    reset(name) { resetLinked(this.state, name); }

    template() {
        if (this.state.editing) {
            return html`
                <span class="cl-inplace editing">
                    <input
                        class="inplace-input"
                        type="${this.props.type}"
                        value="${this.state.draft}"
                        on-input="stopNative"
                        on-change="stopNative"
                        on-blur="commit"
                        on-keydown="onKeydown">
                </span>
            `;
        }

        const isEmpty = this.state.value === '' || this.state.value == null;
        return html`
            <span
                class="cl-inplace display ${isEmpty ? 'empty' : ''} ${boolProp(this.props.disabled) ? 'disabled' : ''}"
                tabindex="${boolProp(this.props.disabled) ? -1 : 0}"
                role="button"
                on-click="startEdit"
                on-keydown="${(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.startEdit(); } }}">
                ${isEmpty ? this.props.emptyText : this.state.value}
            </span>
        `;
    }

    static styles = /*css*/`
        :host { display: inline-block; }

        .cl-inplace.display {
            display: inline-block;
            padding: 4px 8px;
            border-radius: 4px;
            cursor: text;
            border: 1px solid transparent;
            color: var(--text-color, #333);
            transition: background 0.15s, border-color 0.15s;
            min-width: 40px;
        }

        .cl-inplace.display:hover:not(.disabled),
        .cl-inplace.display:focus-visible {
            background: var(--hover-bg, #f0f0f0);
            border-color: var(--input-border, #dee2e6);
            outline: none;
        }

        .cl-inplace.display.empty {
            color: var(--text-muted, #6c757d);
            font-style: italic;
        }

        .cl-inplace.display.disabled { cursor: default; opacity: 0.7; }

        .inplace-input {
            padding: 4px 8px;
            border: 1px solid var(--primary-color, #007bff);
            border-radius: 4px;
            font: inherit;
            color: var(--text-color, #333);
            background: var(--input-bg, #fff);
            outline: none;
        }
    `
}

export default defineComponent('cl-inplace', ClInplace);
