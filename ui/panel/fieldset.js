/**
 * Fieldset - Fieldset with legend and toggle
 */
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

    constructor(props) {
        super(props);

        this.state = {
            isCollapsed: false
        };
        this.seedState();
    }

    mounted() {
        this.seedState();
    }

    // From props at construction, and on a connect only if they changed since: a move keeps the user's state.
    seedState() {
        const seen = [this.props.collapsed];
        if (this._seededWith && seen.every((v, i) => Object.is(v, this._seededWith[i]))) return;
        this._seededWith = seen;
        this.state.isCollapsed = boolProp(this.props.collapsed);
    }

    toggle() {
        if (boolProp(this.props.toggleable)) {
            this.state.isCollapsed = !this.state.isCollapsed;
            this.emitChange(null, this.state.isCollapsed);
        }
    }

    template() {
        return html`
            <fieldset class="cl-fieldset">
                <legend
                    class="${boolProp(this.props.toggleable) ? 'toggleable' : ''}"
                    on-click="toggle">
                    ${when(boolProp(this.props.toggleable), html`
                        <span class="toggle-icon">${this.state.isCollapsed ? '▶' : '▼'}</span>
                    `)}
                    <span class="legend-text">${this.props.legend}</span>
                </legend>
                <div class="fieldset-content ${this.state.isCollapsed ? 'collapsed' : ''}">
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
