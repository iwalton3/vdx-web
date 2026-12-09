import { describe } from '/tests/framework/test-runner.js';
import { defineComponent, Component, html, each } from '/lib/framework.js';
import { enableRouting, getRouter } from '/lib/router.js';
import { out, frame } from '/probes/rec.js';

const mlog = [];
class Row extends Component {
    static props = { k: '' };
    constructor(p) { super(p); this.state = { local: 'init-' + p.k }; }
    mounted() { mlog.push('mounted ' + this.props.k); }
    unmounted() { mlog.push('unmounted ' + this.props.k); }
    template() { return html`<input class="in" data-k="${this.props.k}">`; }
}
defineComponent('p05-row', Row);
class List extends Component {
    constructor() { super(); this.state = { rows: ['a', 'b', 'c'] }; }
    template() { return html`<div>${each(this.state.rows, r => html`<p05-row k="${r}" on-focusin="noop"></p05-row>`, r => r)}</div>`; }
    noop() {}
}
defineComponent('p05-list', List);

describe('p05 router-link + keyed move', function (it) {
    it('keyed reorder lifecycle + focus', async () => {
        const el = document.createElement('p05-list'); document.body.appendChild(el); await frame();
        const inC = el.querySelector('[data-k="c"]'); inC.focus(); inC.value = 'typed';
        const fl = ['activeBefore=' + (document.activeElement === inC)]; inC.addEventListener('blur', () => fl.push('blur')); inC.addEventListener('focus', () => fl.push('focus'));
        mlog.length = 0;
        el.state.rows = ['c', 'a', 'b']; await frame();
        const rowC = el.querySelector('p05-row');
        out('reorder', { hasMoveBefore: typeof Element.prototype.moveBefore === 'function', log: mlog, focusKept: document.activeElement === inC, events: fl, value: inC.value, local: rowC.state.local });
        el.remove();
    });
    it('router-link clicks', async () => {
        const base = document.createElement('base'); base.href = '/'; document.head.appendChild(base);
        const outlet = document.createElement('router-outlet'); document.body.appendChild(outlet);
        class Home extends Component { template() { return html`<i>home</i>`; } }
        defineComponent('p05-home', Home);
        const r = enableRouting(outlet, { '/': { component: 'p05-home' }, '/x': { component: 'p05-home' } });
        await frame();
        const navs = []; const orig = r.navigate.bind(r); r.navigate = (to) => { navs.push(to); };
        class W extends Component { stop(e) { e.preventDefault(); } template() { return html`<router-link to="/x"><span on-click="stop">in</span></router-link><router-link to="/y">plain</router-link>`; } }
        defineComponent('p05-w', W);
        const w = document.createElement('p05-w'); document.body.appendChild(w); await frame();
        const [l1, l2] = w.querySelectorAll('a');
        const res = {};
        w.querySelector('span').click(); res.childPrevented = [...navs]; navs.length = 0;
        const ev = new Event('click', { bubbles: true, cancelable: true }); l2.dispatchEvent(ev); res.plainEvent = { navs: [...navs], prevented: ev.defaultPrevented }; navs.length = 0;
        const me = new MouseEvent('click', { bubbles: true, cancelable: true }); l2.dispatchEvent(me); res.mouseEvent = { navs: [...navs], prevented: me.defaultPrevented }; navs.length = 0;
        const ce = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true });
        l2.addEventListener('click', e => e.preventDefault()); // keep the page here whatever the router does
        l2.dispatchEvent(ce); res.ctrlClick = { navs: [...navs] }; navs.length = 0;
        out('routerLink', res);
        r.navigate = orig; w.remove();
    });
});
