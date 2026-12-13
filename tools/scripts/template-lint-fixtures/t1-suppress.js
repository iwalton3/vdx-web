// T1 fixture: suppression comments.
import { Component, defineComponent, html } from '../../../lib/framework.js';

class SuppressDemo extends Component {
    ok() {}
    template() {
        return html`
            <button on-click="ok">fine</button>
            <!-- vdx-lint-disable-next-line t1-handler -->
            <button on-click="attachedAtRuntime">suppressed by id</button>
            <!-- vdx-lint-disable-next-line -->
            <button on-click="alsoDynamic">suppressed (bare disable)</button>
            <!-- vdx-lint-disable-next-line t2-xmodel -->
            <button on-click="wrongIdStillReported">bad</button> <!-- LINT-EXPECT: t1-handler -->
            // vdx-lint-disable-next-line
            <button on-click="textIsNoComment">bad</button> <!-- LINT-EXPECT: t1-handler -->
            <!-- ${this.state.note}
                vdx-lint-disable-next-line t1-handler -->
            <button on-click="alsoDynamic">suppressed by a comment with a value in it</button>
            <p title="
            <!-- vdx-lint-disable-next-line -->
            "><button on-click="attributeIsNoComment">bad</button></p> <!-- LINT-EXPECT: t1-handler -->
            ${
                // vdx-lint-disable-next-line t1-handler
                html`<button on-click="dynamicToo">suppressed from a JavaScript comment</button>`}
        `;
    }
}
export default defineComponent('suppress-demo', SuppressDemo);
