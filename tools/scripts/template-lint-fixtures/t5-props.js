// T5 fixture: attributes on registered component tags must map to declared
// props (their own spelling or kebab-case; the lowercase form binds as text and is reported) or be globally allowed.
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
            <ui-badge maxcount="9"></ui-badge> <!-- LINT-EXPECT: t5-props /the lowercase form takes text only - write "max-count"$/ -->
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

// There is no camelCase form of an all-lowercase prop
class UiPos extends Component {
    static props = { iconpos: 'left' };
    template() { return html`<i></i>`; }
}
defineComponent('ui-pos', UiPos);
export const uiPosUse = () => html`<ui-pos iconpos="right"></ui-pos>
    <ui-pos iconPos="right"></ui-pos>`; // LINT-EXPECT: t5-props /no prop "iconPos" - write "iconpos"$/

// A built-in name is the built-in only in its HTML spelling; another case is a prop the tag must declare
class UiTab extends Component {
    static props = { tabIndex: 0 };
    template() { return html`<i></i>`; }
}
defineComponent('ui-tab', UiTab);
export const uiTabUse = () => html`<ui-tab tabindex="1"></ui-tab><ui-tab tabIndex="${1}"></ui-tab>
    <ui-badge tabIndex="${1}"></ui-badge> <!-- LINT-EXPECT: t5-props /no prop "tabIndex" - for the built-in write "tabindex"$/ -->
    <ui-badge spellCheck="${false}"></ui-badge> <!-- LINT-EXPECT: t5-props /no prop "spellCheck" - for the built-in write "spellcheck"$/ -->
    <ui-badge contentEditable="true"></ui-badge> <!-- LINT-EXPECT: t5-props /no prop "contentEditable" - for the built-in write "contenteditable"$/ -->
    <ui-badge className="big"></ui-badge> <!-- LINT-EXPECT: t5-props /no prop "className" - for the built-in write "class"$/ -->
    <ui-badge ariaLabelledBy="x"></ui-badge> <!-- LINT-EXPECT: t5-props /no prop "ariaLabelledBy" - for the built-in write "aria-labelledby"$/ -->
    <ui-badge TabIndex="1"></ui-badge> <!-- LINT-EXPECT: t5-props -->
    <ui-badge MaxCount="x" maxCount="${1}"></ui-badge>`; // LINT-EXPECT: t5-props /no prop "MaxCount" - write "maxCount" or "max-count"$/

// The lint maps a name to a prop with the runtime's own converter: `step-2` is not step2's attribute
class UiStep extends Component {
    static props = { step2: '' };
    template() { return html`<i></i>`; }
}
defineComponent('ui-step', UiStep);
export const uiStepUse = () => html`<ui-step step2="a"></ui-step>
    <ui-step step-2="a"></ui-step>`; // LINT-EXPECT: t5-props

// A prop whose kebab form means something else in a template (on-x binds an event, json-x hydrates) or that has
// none (a capital first): the hint is the declared spelling, never the kebab one
class UiRetry extends Component {
    static props = { onRetry: null, jsonData: null, Weird: 1 };
    template() { return html`<i></i>`; }
}
defineComponent('ui-retry', UiRetry);
export const uiRetryUse = (f) => html`<ui-retry onRetry="${f}" jsonData="${f}" Weird="${1}"></ui-retry>
    <ui-retry onretry="${f}"></ui-retry> <!-- LINT-EXPECT: t5-props /write "onRetry"$/ -->
    <ui-retry OnRetry="${f}"></ui-retry> <!-- LINT-EXPECT: t5-props /write "onRetry"$/ -->
    <ui-retry jsondata="${f}"></ui-retry> <!-- LINT-EXPECT: t5-props /write "jsonData"$/ -->
    <ui-retry weird="${f}"></ui-retry>`; // LINT-EXPECT: t5-props /write "Weird"$/

// Any name with a hyphen is a component's, as at runtime
class UiOdd extends Component {
    static props = { userId: '', maxRowCount: 0 };
    template() { return html`<i></i>`; }
}
defineComponent('x-odd_one', UiOdd);
export const uiOddUse = () => html`<x-odd_one userId="a"></x-odd_one>
    <x-odd_one max-row-count="1"></x-odd_one>
    <x-odd_one max-rowCount="1"></x-odd_one> <!-- LINT-EXPECT: t5-props /no prop "max-rowCount" - write "maxRowCount" or "max-row-count"$/ -->
    <x-odd_one usrId="a"></x-odd_one>`; // LINT-EXPECT: t5-props /no prop "usrId"/

// A lowercase name HTML owns is HTML's, also where a prop has it in camelCase: it reaches no prop, so
// contenteditable="false" is right
class UiEd extends Component {
    static props = { contentEditable: false, onClick: null };
    template() { return html`<i></i>`; }
}
defineComponent('ui-ed', UiEd);
export const uiEdUse = (f) => html`<ui-ed contenteditable="false" onClick="${f}"></ui-ed>
    <ui-ed onclick="${f}"></ui-ed>`; // LINT-EXPECT: t10-inline-events
