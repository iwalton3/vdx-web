// T13 across subclassing, and the line a report lands on (review r3, C25a/b, C26).
// The lint mirrors the runtime: an own props key REPLACES the parent's
// (component-class.js, Object.assign).
import { Component, defineComponent, html } from '../../../lib/framework.js';

class R3Base extends Component {
    static props = { flag: false };
    template() { return html`<i></i>`; }
}
defineComponent('r3-base', R3Base);

// A subclass inherits the flag
class R3Child extends R3Base {}
defineComponent('r3-child', R3Child);

// The child redeclares flag as a string prop: not a flag any more
class R3Restring extends Component {
    static props = { flag: false };
    template() { return html`<i></i>`; }
}
class R3RestringChild extends R3Restring {
    static props = { flag: '' };
}
defineComponent('r3-restring', R3RestringChild);

class R3User extends Component {
    template() {
        return html`
            <r3-base flag="false"></r3-base> <!-- LINT-EXPECT: t13-bool-false -->
            <r3-child flag="false"></r3-child> <!-- LINT-EXPECT: t13-bool-false -->
            <r3-restring flag="false"></r3-restring>
            <p>a silent site above a reported one must not take its line</p>
            <r3-restring flag="false"></r3-restring>
            <r3-base flag="false"></r3-base> <!-- LINT-EXPECT: t13-bool-false -->
        `;
    }
}
defineComponent('r3-user', R3User);

// t6 on the element that binds the undocumented event, not on an earlier element of
// another tag binding the same attribute (the pattern matched every element's on-zap)
class R3NoDocsHost extends Component {
    onZap() {}
    template() {
        return html`
            <no-docs on-zap="onZap"></no-docs>
            <p>filler</p>
            <doc-picker on-zap="onZap"></doc-picker> <!-- LINT-EXPECT: t6-events -->
        `;
    }
}
defineComponent('r3-nodocs-host', R3NoDocsHost);

// A commented-out copy above the real element must not take its line (review r4, C10)
class R3Commented extends Component {
    static props = { flag: false };
    template() { return html`<i></i>`; }
}
defineComponent('r3-commented', R3Commented);
class R3CommentHost extends Component {
    template() {
        return html`
            <!-- <r3-commented flag="false"></r3-commented> -->
            <r3-commented flag="false"></r3-commented> <!-- LINT-EXPECT: t13-bool-false -->
        `;
    }
}
defineComponent('r3-comment-host', R3CommentHost);
