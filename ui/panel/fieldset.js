/**
 * Fieldset - Fieldset with legend and toggle
 */
import { linked, resetLinked } from '../../lib/utils.js';
import { defineComponent, html, when, Component, boolProp } from '../../lib/framework.js';

/**
 * @fires change - detail: { value } - the collapsed state
 */
export class ClFieldset extends Component {
    static props = {
        legend: '',
        toggleable: false,
        collapsed: false
    }

    // The user's value, until the page changes the prop
    state = {
        collapsed: linked(() => boolProp(this.props.collapsed), { deps: () => [this.props.collapsed] })
    };

    toggle() {
        if (boolProp(this.props.toggleable)) {
            this.state.collapsed = !this.state.collapsed;
            this.emitChange(null, this.state.collapsed);
        }
    }

    // Drop the user's value(s): follow the page's props again
    reset(name) { resetLinked(this.state, name); }

    template() {
        return html`
            <fieldset class="cl-fieldset">
                <legend
                    class="${boolProp(this.props.toggleable) ? 'toggleable' : ''}"
                    on-click="toggle">
                    ${when(boolProp(this.props.toggleable), html`
                        <span class="toggle-icon">${this.state.collapsed ? '▶' : '▼'}</span>
                    `)}
                    <span class="legend-text">${this.props.legend}</span>
                </legend>
                <div class="fieldset-content ${this.state.collapsed ? 'collapsed' : ''}">
                    ${this.props.children}
                </div>
            </fieldset>
        `;
    }

    static styles = /*css*/`
        :host {
            display: block;
        }

        .cl-fieldset {
            border: 1px solid var(--input-border, #dee2e6);
            border-radius: 4px;
            padding: 16px;
        }

        legend {
            padding: 0 8px;
            font-weight: 600;
            font-size: 16px;
            color: var(--text-color, #333);
        }

        legend.toggleable {
            cursor: pointer;
            user-select: none;
            display: flex;
            align-items: center;
            gap: 4px;
        }

        legend.toggleable:hover {
            color: var(--primary-color, #007bff);
        }

        .toggle-icon {
            font-size: 10px;
        }

        .fieldset-content {
            margin-top: 12px;
        }

        .fieldset-content.collapsed {
            display: none;
        }
    `
}

export default defineComponent('cl-fieldset', ClFieldset);
