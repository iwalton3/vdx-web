/**
 * The loop stop's notice (owner rulings 2026-12-06 and 2026-12-07, a circuit breaker): every stop
 * logs and throws on a timer, calls no renderError(), and either shows the built-in message page-wide or
 * calls the onLoopStop(fn) handler - for every stop, with the message only when the handler
 * throws or its promise rejects. Split from loop-stop.test.js for run time. The runner removes
 * the message and the handler after each test.
 */

import { describe, assert } from './test-runner.js';
import { defineComponent, html, Component, flushSync, nextRender } from '../../lib/framework.js';
import * as F from '../../lib/framework.js';
import { stopNow } from './loop-helpers.js';

const settle = async () => { for (let i = 0; i < 4; i++) { await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0))); } };
const watch = () => {
    const lines = [], errs = [], oe = console.error;
    console.error = (...a) => { lines.push(String(a[0])); };
    const h = (e) => { errs.push(String(e.error ? e.error.message : e.message)); e.preventDefault(); };
    window.addEventListener('error', h);
    return { lines, errs, off: () => { console.error = oe; window.removeEventListener('error', h); } };
};
const stops = (w) => w.lines.filter(l => l.includes('loop stopped')).length;
const messages = () => [...document.querySelectorAll('[data-vdx-loop-stop]')];
// a stop, now (the label is the row's own: a stop names nothing); reported on a timer
const effectLoop = (label) => stopNow();
const until = async (f, ms = 5000) => { const t0 = performance.now(); while (performance.now() - t0 < ms && !f()) await new Promise(r => setTimeout(r, 50)); };

describe('loop stop: banner-only', function (it) {
    // A mount chain: each mounted() appends the next. The stop retires the pending mount; its
    // whenMounted() and nextRender() still resolve (guard; break: drop _resolveReady from the
    // mount job's cancel - the row times out)
    const mo = { count: 0, own: 0, made: [] };
    defineComponent('ls-mo-c', class extends Component {
        template() { return html`<i></i>`; }
        renderError() { mo.own++; return html`<i></i>`; }
        mounted() { if (++mo.count < 3000) { const c = document.createElement('ls-mo-c'); mo.made.push(c); this.parentElement.appendChild(c); } }
    });
    defineComponent('ls-mo-host', class extends Component {
        template() { return html`<i></i>`; }
    });
    // never thrown to the flushSync() caller: the stop (the depth cap, after a yield) is on a timer
    it('a mount chain logs and throws on a timer, calls no renderError(), shows the message, and whenMounted()/nextRender() resolve', async () => {
        let threw = null; mo.count = mo.own = 0; mo.made = [];
        const A = document.createElement('ls-mo-host'); document.body.appendChild(A); await settle();
        const w = watch();
        try { flushSync(() => { const c = document.createElement('ls-mo-c'); mo.made.push(c); A.appendChild(c); }); } catch (e) { threw = String(e.message); }
        await until(() => stops(w) > 0, 3000);
        const last = mo.made[mo.made.length - 1], shown = messages().length;
        const timeout = new Promise(r => setTimeout(() => r('hang'), 3000));
        const mounted = await Promise.race([A.whenMounted(last).then(() => 'ok'), timeout]);
        const render = await Promise.race([nextRender().then(() => 'ok'), timeout]);
        await settle(); w.off(); A.remove(); await settle();
        const got = { own: mo.own, threw, timer: w.errs.filter(e => e.includes('loop stopped')).length, stops: stops(w), short: mo.count < 3000, shown, mounted, render };
        assert.deepEqual(got, { own: 0, threw: null, timer: 1, stops: 1, short: true, shown: 1, mounted: 'ok', render: 'ok' }, JSON.stringify(got));
    });

    // B1: the built-in message - one element, page-wide, the owner's text; a later stop does not
    // add a second; removed, the next stop appends it again. Starts clean: the mount chain above
    // left one, and the runner removes it (break: drop the runner's cleanup - before: 1)
    it('B1: a stop with no handler shows one built-in message; removed, the next stop shows it again', async () => {
        const before = messages().length, w = watch();
        effectLoop('b1-first'); await settle();
        const m = messages()[0];
        const first = { n: messages().length, role: m && m.getAttribute('role'), under: !!m && m.parentNode === document.body,
            text: m ? m.textContent : '', top: !!m && (typeof m.showPopover !== 'function' || m.matches(':popover-open')) };
        effectLoop('b1-second'); await settle();
        const second = messages().length;
        if (m) m.remove();
        effectLoop('b1-third'); await settle(); w.off();
        const got = { before, first, second, third: messages().length, same: messages()[0] === m, stops: stops(w) };
        assert.deepEqual(got, { before: 0, first: { n: 1, role: 'alert', under: true,
            text: 'A critical error in the application occurred. If you are an end user, try reloading the page or contact the website owner if this continues. (Details are in the console.)', top: true },
            second: 1, third: 1, same: true, stops: 3 }, JSON.stringify(got));
    });

    // B1b (review 2026-12-07 F5/F10): "the message always shows" - a connected message the app
    // hid with hidePopover() is display:none; the next stop shows it again
    it('B1b: a message hidden with hidePopover() is shown again by the next stop', async () => {
        const w = watch();
        effectLoop('b1b-first'); await settle();
        const m = messages()[0], first = messages().length;
        if (first !== 1 || typeof m.showPopover !== 'function') { w.off(); assert.deepEqual({ first }, { first: 1 }, 'no Popover API: nothing to hide'); return; }
        m.hidePopover();
        const hidden = !m.matches(':popover-open');
        effectLoop('b1b-second'); await settle(); w.off();
        const got = { hidden, open: m.matches(':popover-open'), display: getComputedStyle(m).display !== 'none', n: messages().length, stops: stops(w) };
        assert.deepEqual(got, { hidden: true, open: true, display: true, n: 1, stops: 2 }, JSON.stringify(got));
    });

    // B2' (owner, Q-A): every stop calls the handler, on a timer; a stop it handles shows no
    // message. A stop names nothing (r4-pair): the lines carry the loop's kind, not the effect's label. No reset here: the runner's per-test onLoopStop(null) is what the next row checks
    it("B2': two stops in one task - the handler is called for each, no message, both logged", async () => {
        const calls = [], w = watch();
        try {
            F.onLoopStop((e) => { calls.push([String(e.message).includes('loop stopped'), messages().length]); });
            effectLoop('b2-first'); effectLoop('b2-second');
            await settle();
        } finally { w.off(); }
        const got = { calls, shown: messages().length, stops: stops(w), named: w.lines.some(l => l.includes('b2-')) };
        assert.deepEqual(got, { calls: [[true, 0], [true, 0]], shown: 0, stops: 2, named: false }, JSON.stringify(got));
    });

    // The row above left its handler registered; the runner removes it after each test (break:
    // drop the runner's onLoopStop(null) - the leaked handler takes this stop, nothing shows)
    it('B2-leak: after a row that registered a handler, a stop with none shows the message', async () => {
        const w = watch();
        effectLoop('b2-leak'); await settle(); w.off();
        assert.deepEqual({ shown: messages().length, stops: stops(w) }, { shown: 1, stops: 1 });
    });

    // A throwing handler: the message shows and the throw reaches window.onerror. It stays
    // registered (the session's reading of batch 2): the next stop calls it again
    it('B-throw: a handler that throws shows the message, reaches window.onerror, and is called again by the next stop', async () => {
        let n = 0; const w = watch();
        F.onLoopStop(() => { n++; throw new Error('handler boom'); });
        try { effectLoop('bt-first'); await settle(); } finally { w.off(); }
        const first = { shown: messages().length, boom: w.errs.includes('handler boom'), n };
        for (const m of messages()) m.remove();
        const w2 = watch();
        try { effectLoop('bt-second'); await settle(); } finally { w2.off(); }
        const got = { first, again: n, shown2: messages().length };
        assert.deepEqual(got, { first: { shown: 1, boom: true, n: 1 }, again: 2, shown2: 1 }, JSON.stringify(got));
    });

    // A rejected promise from the handler: the message shows, and the reason is reported on a timer
    it('B-reject: a handler whose returned promise rejects shows the message; the reason reaches window.onerror', async () => {
        const w = watch();
        F.onLoopStop(() => Promise.reject(new Error('page failed')));
        try { effectLoop('br'); await settle(); } finally { w.off(); }
        const got = { shown: messages().length, stops: stops(w), reported: w.errs.includes('page failed') };
        assert.deepEqual(got, { shown: 1, stops: 1, reported: true }, JSON.stringify(got));
    });

    // I4 (review 2026-12-07 F3): attaching the rejection callback throws (a species getter)
    it('B-then: a returned promise whose then() throws shows the message', async () => {
        class Odd extends Promise { static get [Symbol.species]() { throw new Error('species failed'); } }
        const w = watch(), quiet = (e) => e.preventDefault();
        window.addEventListener('unhandledrejection', quiet);
        F.onLoopStop(() => Odd.reject(new Error('page failed')));
        try { effectLoop('bth'); await settle(); } finally { w.off(); window.removeEventListener('unhandledrejection', quiet); }
        const got = { shown: messages().length, stops: stops(w), reported: w.errs.includes('species failed') };
        assert.deepEqual(got, { shown: 1, stops: 1, reported: true }, JSON.stringify(got));
    });

    // Guard (break: always show the message - red)
    it('B-ok: a handler that returns normally, or a resolved promise, shows no message', async () => {
        const w = watch(), atCall = [];
        try {
            F.onLoopStop(() => { atCall.push(messages().length); }); effectLoop('bo-plain'); await settle();
            F.onLoopStop(() => { atCall.push(messages().length); return Promise.resolve(); }); effectLoop('bo-resolved'); await settle();
        } finally { w.off(); }
        assert.deepEqual({ shown: messages().length, stops: stops(w), atCall }, { shown: 0, stops: 2, atCall: [0, 0] });
    });

    // B3': a handler that mounts an error page whose render loops is called again for the page's
    // stop, and no message shows (owner, Q-A: the app's own fault). Unregistered, the message is back
    let b3Loop = true;
    defineComponent('ls-b3-display', class extends Component {
        constructor(p) { super(p); this.state = { n: 0 }; }
        template() { if (b3Loop) this.state.n = this.state.n + 1; return html`<p class="b3">${this.state.n}</p>`; }
    });
    it("B3': a looping error page calls the handler again, with no message; after onLoopStop(null) the next stop shows it", async () => {
        const calls = [], w = watch(), host = document.createElement('div'); document.body.appendChild(host);
        b3Loop = true;
        try {
            F.onLoopStop(() => { calls.push(messages().length); if (calls.length === 1) host.appendChild(document.createElement('ls-b3-display')); });
            effectLoop('b3-first');
            await until(() => stops(w) >= 2); await settle();
            const display = { calls: calls.slice(), shown: messages().length, stops: stops(w) };
            b3Loop = false;
            F.onLoopStop(null);
            effectLoop('b3-third'); await settle(); w.off();
            const got = { display, calls: calls.length, shown: messages().length, stops: stops(w) };
            assert.deepEqual(got, { display: { calls: [0, 0], shown: 0, stops: 2 }, calls: 2, shown: 1, stops: 3 }, JSON.stringify(got));
        } finally { w.off(); host.remove(); await settle(); }
    });
});
