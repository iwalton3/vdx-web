// c3-linked-marker: each marker below renders as [object Object] (measured, plan 2026-12-20-v1-4-pre-bind M1)
import { Component, defineComponent, html, linked, debounced, createStore } from '../../../../../../lib/framework.js';

// 1: written after construction, in mounted()
class A extends Component {
    constructor(p) {
        super(p);
        this.state = { q: '' };
    }
    mounted() {
        this.state.q = linked(() => this.props.q);
    }
    template() { return html`<b>${this.state.q}</b>`; }
}
defineComponent('m1-a', A);

// 2: nested in the state object
class B extends Component {
    constructor(p) {
        super(p);
        this.state = { form: { q: linked(() => this.props.q) } };
    }
    template() { return html`<b>${this.state.form.q}</b>`; }
}
defineComponent('m1-b', B);

// 3: in a store
export const store = createStore({ q: linked(() => 1) });

// 4: in a handler
class C extends Component {
    constructor(p) {
        super(p);
        this.state = { q: '' };
    }
    reset() {
        this.state.q = linked(() => this.props.q);
    }
    template() { return html`<b on-click="reset">${this.state.q}</b>`; }
}
defineComponent('m1-c', C);

// 5: a constructor write replacing a marker (the sibling constructor-write check, not this one)
class D extends Component {
    constructor(p) {
        super(p);
        this.state = { q: linked(() => this.props.q) };
        this.state.q = 'x';
    }
    template() { return html`<b>${this.state.q}</b>`; }
}
defineComponent('m1-d', D);

// 6: debounced(), nested in a class-field state
class E extends Component {
    state = { form: { shown: debounced(() => this.props.q) } };
    template() { return html`<b>${this.state.form.shown}</b>`; }
}
defineComponent('m1-e', E);

// 7: debounced() in a callback the constructor hands on: it runs after construction
class G extends Component {
    constructor(p) {
        super(p);
        this.state = { q: '' };
        setTimeout(() => { this.state.q = debounced(() => this.props.q); });
    }
    template() { return html`<b>${this.state.q}</b>`; }
}
defineComponent('m1-g', G);

// 8: the options format, nested in what data() returns
defineComponent('m1-h', {
    data() {
        return { form: { q: linked(() => 1) } };
    },
    template() { return html`<b></b>`; }
});

// 9: suppressed
export const quiet = createStore({
    // vdx-lint-disable-next-line c3-linked-marker
    q: linked(() => 1)
});
