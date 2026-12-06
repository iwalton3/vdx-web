/**
 * After a loop stop, new work runs, so a router can navigate to a different page (owner
 * 2026-12-07, the circuit breaker's third promise: Q1 "ideally", Q3). Plain DOM only: the router
 * empties the outlet and appends the new page. Not covered (Q3): a route that reuses the stopped
 * component. A stop that blocks connectedCallback turns every row red.
 */

import { describe, assert } from './test-runner.js';
import { enableRouting, getRouter } from '../../lib/router.js';
import { defineComponent, html, Component, onLoopStop } from '../../lib/framework.js';

const settle = async () => { for (let i = 0; i < 4; i++) await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0))); };
const until = async (f, ms = 6000) => { const t = performance.now(); while (!f() && performance.now() - t < ms) await new Promise(r => setTimeout(r, 20)); return f(); };
const watch = () => {
    const lines = [], oe = console.error;
    console.error = (...a) => { lines.push(String(a[0])); };
    const h = (e) => { e.preventDefault(); };
    window.addEventListener('error', h);
    return { stops: () => lines.filter(l => l.includes('loop stopped')).length, off: () => { console.error = oe; window.removeEventListener('error', h); } };
};

defineComponent('rs-first', class extends Component {          // loops in its first render
    constructor(p) { super(p); this.state = { n: 0 }; }
    template() { this.state.n = this.state.n + 1; return html`<b>first ${this.state.n}</b>`; }
});
defineComponent('rs-later', class extends Component {          // loops once mounted
    constructor(p) { super(p); this.state = { go: false, n: 0 }; }
    template() { if (this.state.go) { this.state.n = this.state.n + 1; } return html`<b>later ${this.state.n}</b>`; }
    mounted() { setTimeout(() => { this.state.go = true; }, 50); }
});
defineComponent('rs-home', class extends Component { template() { return html`<i class="home">home</i>`; } });
// mounts, then renders again: "ok 2" is a page that is live after the stop, not just appended
defineComponent('rs-ok', class extends Component {
    constructor(p) { super(p); this.state = { k: 1 }; }
    template() { return html`<i class="ok">ok ${this.state.k}</i>`; }
    mounted() { setTimeout(() => { this.state.k = 2; }, 30); }
});
defineComponent('rs-sib', class extends Component { template() { return html`<s>sib</s>`; } });
// the app shell: the outlet, and a sibling component mounted after it in the same task
defineComponent('rs-shell', class extends Component {
    template() { return html`<nav>nav</nav><router-outlet class="o"></router-outlet><rs-sib></rs-sib>`; }
    mounted() { enableRouting(this.querySelector('router-outlet'), { '/': { component: 'rs-home' }, '/first/': { component: 'rs-first' }, '/later/': { component: 'rs-later' }, '/ok/': { component: 'rs-ok' }, '/err/': { component: 'rs-ok' } }); }
});

const live = (shell) => { const o = shell.querySelector('.o'); return !!o && o.children.length === 1 && o.firstElementChild.tagName === 'RS-OK' && o.textContent === 'ok 2'; };
const home = (shell) => { const o = shell.querySelector('.o'); return !!o && o.children.length === 1 && !!o.querySelector('.home'); };
// a fresh router and shell per row, at `hash`; the router, the shell and the hash are restored
async function withShell(hash, fn) {
    const prev = location.hash, w = watch();
    if (getRouter()) getRouter().destroy();
    location.hash = hash;
    const shell = document.createElement('rs-shell');
    try {
        document.body.appendChild(shell);
        return await fn(shell, w);
    } finally {
        w.off();
        if (getRouter()) getRouter().destroy();
        shell.remove(); await settle();
        location.hash = prev;
    }
}

describe('loop stop: a router navigates to a different page after a stop', function (it) {
    it('A: a page that loops in its first render is stopped; navigate away, the new page mounts and renders', async () => {
        const got = await withShell('#/', async (shell, w) => {
            await until(() => home(shell));
            getRouter().navigate('/first/');
            await until(() => w.stops() > 0); await settle();
            getRouter().navigate('/ok/');
            return { stopped: w.stops() > 0, live: await until(() => live(shell)) };
        });
        assert.deepEqual(got, { stopped: true, live: true });
    });
    it('B: a page that loops after it mounted is stopped; navigate away, the new page mounts and renders', async () => {
        const got = await withShell('#/', async (shell, w) => {
            await until(() => home(shell));
            getRouter().navigate('/later/');
            await until(() => w.stops() > 0); await settle();
            getRouter().navigate('/ok/');
            return { stopped: w.stops() > 0, live: await until(() => live(shell)) };
        });
        assert.deepEqual(got, { stopped: true, live: true });
    });
    it('C: onLoopStop navigates to an error route; the error page mounts and renders', async () => {
        const got = await withShell('#/', async (shell, w) => {
            await until(() => home(shell));
            onLoopStop(() => getRouter().navigate('/err/'));
            getRouter().navigate('/later/');
            const ok = await until(() => w.stops() > 0 && location.hash.startsWith('#/err') && live(shell));
            return { stopped: w.stops() > 0, err: location.hash.startsWith('#/err'), live: ok };
        });
        assert.deepEqual(got, { stopped: true, err: true, live: true });
    });
    // the shell and a first-render loop in one task: the router exists because the shell's
    // mounted() ran before the routed page's loop (the other order is not covered, Q3 2b)
    it('D: on page load, a routed page that loops in its first render; navigate away', async () => {
        const got = await withShell('#/first/', async (shell, w) => {
            await until(() => w.stops() > 0); await settle();
            if (getRouter()) getRouter().navigate('/ok/');
            return { stopped: w.stops() > 0, live: await until(() => live(shell)) };
        });
        assert.deepEqual(got, { stopped: true, live: true }, 'navigated after a page-load stop');
    });
});
