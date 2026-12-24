/**
 * Accordion - Collapsible accordion panels
 *
 * A tab's `content` is text. For markup or components, use the slot of its index:
 *
 * @example
 * <cl-accordion tabs="${[{ header: 'Details' }, { header: 'Note', content: 'Plain text' }]}">
 *     <div slot="tab-0"><b>Details</b></div>
 * </cl-accordion>
 */
import { linked, resetLinked } from '../../lib/utils.js';
import { defineComponent, html, when, each, boolProp, Component } from '../../lib/framework.js';

/**
 * @fires change - detail: { value } - the active index, or an array when multiple
 */
export class ClAccordion extends Component {
    static props = {
        tabs: [], // Array of {header: string, content?: string}, both text
        activeindex: 0,
        multiple: false
    }

    // Single mode: the open tab is a linked() field; null means none open.
    // Multiple mode is the user's own set. `multiple` is read at each
    // click, as 1.2 read it: a change takes effect at the next click, which starts
    // from the tabs open now. state.multi is the mode the
    // open tabs were last set in.

    constructor(props) {
        super(props);

        this.state = {
            // The user's value, until the page changes the prop
            activeindex: linked(() => this.props.activeindex === null ? null : (parseInt(this.props.activeindex, 10) || 0), { deps: () => [this.props.activeindex] }),
            openTabs: new Set(),    // multiple mode only
            multi: boolProp(props.multiple)
        };
    }

    toggleTab(index) {
        const wasOpen = this.isActive(index);
        if (boolProp(this.props.multiple)) {
            const open = this.state.multi ? new Set(this.state.openTabs)
                : new Set(this.state.activeindex == null ? [] : [this.state.activeindex]);
            if (wasOpen) open.delete(index);
            else open.add(index);
            this.state.openTabs = open;
            this.state.multi = true;
            this.emitChange(null, Array.from(open));
            return;
        }
        const next = wasOpen ? null : index;
        this.state.multi = false;
        this.state.activeindex = next;
        this.emitChange(null, next);
    }

    isActive(index) {
        return this.state.multi ? this.state.openTabs.has(index) : this.state.activeindex === index;
    }

    // Drop the user's value(s): follow the page's props again. The open set and
    // the mode go back to what the constructor gives for the current props
    reset(name) {
        resetLinked(this.state, name);
        if (name === undefined || name === 'activeindex') {
            this.state.openTabs = new Set();
            this.state.multi = boolProp(this.props.multiple);
        }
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
                                    ${this.props.slots[`tab-${index}`] || tab.content}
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
