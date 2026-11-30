/**
 * Accordion - Collapsible accordion panels
 */
import { defineComponent, html, when, each, raw, boolProp, Component } from '../../lib/framework.js';

/**
 * @fires change - detail: { value } - the active index, or an array when multiple
 */
export class ClAccordion extends Component {
    static props = {
        tabs: [], // Array of {header: string, content: string}
        activeindex: 0,
        multiple: false
    }

    constructor(props) {
        super(props);

        this.state = {
            activeTabs: new Set()
        };
        this.seedState();
    }

    mounted() {
        this.seedState();
    }

    // From props at construction, and on a connect only if they changed since: a move keeps the user's state.
    seedState() {
        const seen = [this.props.multiple, this.props.activeindex];
        if (this._seededWith && seen.every((v, i) => Object.is(v, this._seededWith[i]))) return;
        this._seededWith = seen;
        if (boolProp(this.props.multiple)) {
            this.state.activeTabs = new Set();
        } else {
            this.state.activeTabs = new Set([this.props.activeindex]);
        }
    }

    toggleTab(index) {
        if (boolProp(this.props.multiple)) {
            if (this.state.activeTabs.has(index)) {
                this.state.activeTabs.delete(index);
            } else {
                this.state.activeTabs.add(index);
            }
        } else {
            if (this.state.activeTabs.has(index)) {
                this.state.activeTabs.clear();
            } else {
                this.state.activeTabs.clear();
                this.state.activeTabs.add(index);
            }
        }

        this.emitChange(null, boolProp(this.props.multiple)
            ? Array.from(this.state.activeTabs)
            : Array.from(this.state.activeTabs)[0]);
    }

    isActive(index) {
        return this.state.activeTabs.has(index);
    }

    template() {
        const tabs = this.props.tabs || [];

        return html`
            <div class="cl-accordion">
                ${each(tabs, (tab, index) => {
                    const isActive = this.isActive(index);
                    return html`
                        <div class="accordion-tab ${isActive ? 'active' : ''}">
                            <div
                                class="accordion-header"
                                on-click="${() => this.toggleTab(index)}">
                                <span class="header-text">${tab.header}</span>
                                <span class="toggle-icon">${isActive ? '▲' : '▼'}</span>
                            </div>
                            ${when(isActive, html`
                                <div class="accordion-content">
                                    ${raw(tab.content)}
                                </div>
                            `)}
                        </div>
                    `;
                })}
            </div>
        `;
    }

    static styles = /*css*/`
        :host {
            display: block;
        }

        .cl-accordion {
            border: 1px solid var(--input-border, #dee2e6);
            border-radius: 4px;
            overflow: hidden;
        }

        .accordion-tab {
            border-bottom: 1px solid var(--input-border, #dee2e6);
        }

        .accordion-tab:last-child {
            border-bottom: none;
        }

        .accordion-header {
            display: flex;
            align-items: center;
            justify-content: space-between;
            padding: 14px 16px;
            background: var(--table-header-bg, #f8f9fa);
            cursor: pointer;
            user-select: none;
            transition: background 0.2s;
        }

        .accordion-header:hover {
            background: var(--hover-bg, #e9ecef);
        }

        .accordion-tab.active .accordion-header {
            background: var(--card-bg, white);
            border-bottom: 1px solid var(--input-border, #dee2e6);
        }

        .header-text {
            font-weight: 600;
            font-size: 14px;
            color: var(--text-color, #333);
        }

        .toggle-icon {
            font-size: 10px;
            color: var(--text-muted, #6c757d);
        }

        .accordion-content {
            padding: 16px;
            background: var(--card-bg, white);
            font-size: 14px;
            color: var(--text-color, #333);
            line-height: 1.6;
        }
    `
}

export default defineComponent('cl-accordion', ClAccordion);
