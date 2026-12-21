// T5 fixture: attributes on registered component tags must map to declared
// props (their own spelling or kebab-case; the smushed-lowercase form binds nothing since 1.4) or be globally allowed.
import { Component, defineComponent, html } from '../../../lib/framework.js';

class UiBadge extends Component {
    static props = { label: '', variant: 'info', maxCount: 0 };
    template() {
        return html`<span class="badge">${this.props.label}</span>`;
    }
}
defineComponent('ui-badge', UiBadge);

// Zero declared props: T5 stays silent for this tag
class UiPlain extends Component {
    template() {
        return html`<div>plain</div>`;
    }
}
defineComponent('ui-plain', UiPlain);

class BadgeHost extends Component {
    state = { n: 3 };
    template() {
        return html`
            <ui-badge label="New" variant="ok"></ui-badge>
            <ui-badge max-count="9"></ui-badge>
            <ui-badge maxcount="9"></ui-badge> <!-- LINT-EXPECT: t5-props /write "max-count"/ -->
            <ui-badge label=${this.state.n} class="pill" id="b1" data-test="x" aria-label="badge"></ui-badge>
            <ui-badge x-model="n"></ui-badge>
            <ui-badge ref="badge" title="tip" hidden></ui-badge>
            <ui-badge children="${[]}" slots="${{}}"></ui-badge>
            <ui-badge labl="typo"></ui-badge> <!-- LINT-EXPECT: t5-props -->
            <ui-badge max-cont="9"></ui-badge> <!-- LINT-EXPECT: t5-props -->
            <ui-plain anything-goes="1"></ui-plain>
            <not-registered-tag foo="1"></not-registered-tag>
        `;
    }
    mounted() { this.refs.badge.focus(); }
}
defineComponent('badge-host', BadgeHost);

// An all-lowercase prop binds in any case (attribute names ignore case): no finding
class UiPos extends Component {
    static props = { iconpos: 'left' };
    template() { return html`<i></i>`; }
}
defineComponent('ui-pos', UiPos);
export const uiPosUse = () => html`<ui-pos iconPos="right"></ui-pos><ui-pos iconpos="right"></ui-pos>`;

// The lint maps a name to a prop with the runtime's own converter: `step-2` is not step2's attribute
class UiStep extends Component {
    static props = { step2: '' };
    template() { return html`<i></i>`; }
}
defineComponent('ui-step', UiStep);
export const uiStepUse = () => html`<ui-step step2="a"></ui-step>
    <ui-step step-2="a"></ui-step>`; // LINT-EXPECT: t5-props
