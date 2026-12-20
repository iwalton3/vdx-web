// c3-linked-marker: each marker below is installed, or is the documented standalone form
import { Component, defineComponent, html, linked, debounced } from '../../../../../../lib/framework.js';

class E extends Component {
    constructor(p) {
        super(p);
        this.state = { q: linked(() => this.props.q), r: debounced(() => this.props.q) };
    }
    template() { return html`<b>${this.state.q}</b>`; }
}
defineComponent('m1-le', E);

// held in a variable, then placed at top level
class F extends Component {
    constructor(p) {
        super(p);
        const m = linked(() => this.props.q);
        this.state = { q: m };
    }
    template() { return html`<b>${this.state.q}</b>`; }
}
defineComponent('m1-lf', F);

// written in the constructor, or a method it calls, before the markers install
class G extends Component {
    constructor(p) {
        super(p);
        this.state = { q: '', r: '' };
        this.state.q = linked(() => this.props.q);
        this._init();
    }
    _init() {
        this.state.r = debounced(() => this.props.q);
    }
    template() { return html`<b>${this.state.q}</b>`; }
}
defineComponent('m1-lg', G);

// a class-field state, and the standalone form in mounted()
class H extends Component {
    state = { q: linked(() => this.props.q) };
    mounted() {
        this._shown = debounced(() => this.state.q);
    }
    template() { return html`<b>${this.state.q}</b>`; }
}
defineComponent('m1-lh', H);

// the options format, top-level in data()
defineComponent('m1-li', {
    data() {
        return { q: linked(() => 1) };
    },
    template() { return html`<b></b>`; }
});
