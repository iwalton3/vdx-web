/**
 * TabView - Tabbed interface component
 *
 * A tab's `content` is text. For markup or components, use the slot of its index:
 *
 * @example
 * <cl-tabview tabs="${[{ header: 'Profile' }, { header: 'Help', content: 'Plain text' }]}">
 *     <div slot="tab-0"><h3>Profile</h3></div>
 * </cl-tabview>
 */
import { linked, resetLinked } from '../../lib/utils.js';
import { defineComponent, html, each, Component } from '../../lib/framework.js';

/**
 * @fires change - detail: { value } - the active tab index
 */
export class ClTabview extends Component {
    static props = {
        tabs: [], // Array of {header: string, content?: string}, both text
        activeindex: 0
    }

    // The user's value, until the page changes the prop
    state = {
        activeindex: linked(() => parseInt(this.props.activeindex, 10) || 0, { deps: () => [this.props.activeindex] })
    };

    selectTab(index) {
        this.state.activeindex = index;
        this.emitChange(null, index);
    }

    // Drop the user's value(s): follow the page's props again
    reset(name) { resetLinked(this.state, name); }

    template() {
        const tabs = this.props.tabs || [];
        const active = this.state.activeindex;
        const content = tabs[active] && (this.props.slots[`tab-${active}`] || tabs[active].content);

        return html`
            <div class="cl-tabview">
                <div class="tab-headers">
                    ${each(tabs, (tab, index) => html`
                        <div
                            class="tab-header ${index === active ? 'active' : ''}"
                            on-click="${() => this.selectTab(index)}">
                            ${tab.header}
                        </div>
                    `)}
                </div>
                <div class="tab-content">
                    ${content}
                </div>
            </div>
        `;
    }

    static styles = /*css*/`
        :host {
            display: block;
        }

        .cl-tabview {
            border: 1px solid var(--input-border, #dee2e6);
            border-radius: 4px;
            overflow: hidden;
        }

        .tab-headers {
            display: flex;
            background: var(--table-header-bg, #f8f9fa);
            border-bottom: 2px solid var(--input-border, #dee2e6);
        }

        .tab-header {
            padding: 12px 20px;
            font-size: 14px;
            font-weight: 500;
            color: var(--text-muted, #6c757d);
            cursor: pointer;
            user-select: none;
            border-bottom: 3px solid transparent;
            transition: all 0.2s;
            position: relative;
            top: 2px;
        }

        .tab-header:hover {
            color: var(--text-color, #333);
            background: var(--hover-bg, #e9ecef);
        }

        .tab-header.active {
            color: var(--primary-color, #007bff);
            border-bottom-color: var(--primary-color, #007bff);
            background: var(--card-bg, white);
        }

        .tab-content {
            padding: 20px;
            background: var(--card-bg, white);
            font-size: 14px;
            color: var(--text-color, #333);
            line-height: 1.6;
        }
    `
}

export default defineComponent('cl-tabview', ClTabview);
