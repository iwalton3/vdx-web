import { defineComponent, html } from '../../../lib/framework.js';
import { TutChapter } from './chapter-base.js';
import '../live-example.js';
import '../../../ui/misc/code-block.js';

class CommunicationChapter extends TutChapter {
    constructor(props) {
        super(props);
        this.state = {
            emitEx: [
                'class StarPicker extends Component {',
                '    static props = { value: 0 };',
                '',
                '    pick(e, star) {',
                '        this.emitChange(e, star);   // parents can now x-model="score"',
                '    }',
                '    // ...',
                '}'
            ].join('\n'),
            ctlEx: [
                'import { linked } from \'./lib/utils.js\';',
                '',
                'class StarPicker extends Component {',
                '    static props = { value: 0 };',
                '    state = {',
                '        // value="3" arrives as "3": parse it where it is read',
                '        stars: linked(() => Number(this.props.value) || 0, { deps: () => [this.props.value] })',
                '    };',
                '',
                '    pick(e, star) {',
                '        this.state.stars = star;   // the user\'s choice',
                '        this.emitChange(e, star);',
                '    }',
                '    // template reads this.state.stars',
                '}'
            ].join('\n')
        };
    }

    template() {
        return html`
            <p class="eyebrow">Chapter 6 · Working with data</p>
            <h1>Component communication</h1>
            <p class="lead">
                Components talk in one direction: data flows <strong>down</strong> through props,
                and events flow <strong>up</strong> through custom events.
            </p>

            <h2>Props down</h2>
            <p>
                A parent passes data to a child with an attribute:
                <code>&lt;rating-stars value="\${this.state.score}"&gt;</code>. Objects, arrays, and
                functions pass through as-is — no stringifying.
            </p>

            <h2>Events up</h2>
            <p>
                A child never mutates its parent. Instead it dispatches a
                <code>CustomEvent</code>, and the parent listens with <code>on-*</code>:
                <code>&lt;rating-stars on-rate="onRate"&gt;</code>. The star picker below is a
                child component; the parent owns the score.
            </p>

            <tut-live-example
                title="Props down, events up"
                base="/site/tutorial/examples/communication"
                files="App.js, index.html">
            </tut-live-example>

            <h2>Children &amp; slots</h2>
            <p>
                Content placed between a component's tags is available as
                <code>this.props.children</code> — that's how <code>&lt;info-card&gt;</code> in the
                example renders the paragraph written in <code>index.html</code>. Named slots
                (<code>this.props.slots.footer</code>) work too, for multi-region layouts.
            </p>

            <div class="callout banned">
                <strong>Banned:</strong> <code>JSON.stringify()</code> into a prop. VDX passes
                objects, arrays and functions through as real values, so stringifying hands the
                child a string it has to parse back <em>and</em> breaks reference-based change
                detection. Write <code>options="\${items}"</code>, not
                <code>options="\${JSON.stringify(items)}"</code>. Equally banned when you pass a
                method down: <code>\${this.handleSelect.bind(this)}</code> is redundant —
                methods are already bound onto the element — and the copy is a
                <em>different</em> function from <code>this.handleSelect</code>, so anything
                matching on identity (<code>removeEventListener</code>, a handler-equality check)
                misses it. Pass <code>\${this.handleSelect}</code>.
                <span class="lint">Caught statically by <code>t11-attr-stringify</code> and
                <code>t12-manual-bind</code>.</span>
            </div>

            <div class="callout tip">
                Passing a callback down as a prop
                (<code>onSelect="\${this.handleSelect}"</code>) is also fine — but reaching
                <em>up</em> with an event keeps children reusable and unaware of who's listening.
            </div>

            <h2>Making your component <code>x-model</code>-able</h2>
            <p>
                Chapter 4's two-way binding works on any component that emits its own change
                event. Give your component a <code>value</code> prop and call
                <code>this.emitChange(e, newValue)</code> when the user picks something — that's
                all <code>x-model</code> needs:
            </p>
            <cl-code-block code="${this.state.emitEx}" language="js" copyable="${false}"></cl-code-block>

            <h2>Values both sides change</h2>
            <p>
                A star picker's value is changed by the user, and the page may set it too - or may
                just give a starting value. Keep it in a <code>linked()</code> state field: it
                reads the prop until the user picks, then the user's pick, and you write it when
                the user acts.
            </p>
            <cl-code-block code="${this.state.ctlEx}" language="js" copyable="${false}"></cl-code-block>
            <p>
                With <code>x-model="score"</code> the page and the stars stay in step. With
                <code>value="3"</code> the picker starts at three and keeps the user's pick through
                the page's re-renders. A <em>different</em> value from the page replaces the
                user's; <code>delete this.state.stars</code> follows the page's value again (give
                the picker a <code>reset()</code> method that does it, for a "reset" button). A flag
                arrives as written too: read it with <code>boolProp(this.props.disabled)</code>,
                which makes <code>disabled="false"</code> false.
            </p>
            <div class="callout warn">
                If your component <em>wraps</em> a native <code>&lt;input&gt;</code>, you must still
                call <code>emitChange</code> yourself: native <code>input</code>/<code>change</code>
                events bubbling up from inside are deliberately ignored by <code>x-model</code>, so
                they can't clobber the binding.
            </div>
        `;
    }
}

defineComponent('tut-ch-communication', CommunicationChapter);
