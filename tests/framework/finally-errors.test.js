// Two blocks that used to run in a finally could replace an error in flight. The rule (the
// windowing controller's flushThen): the first error reaches the caller, a later one goes to a timer.
import { describe, assert } from '/tests/framework/test-runner.js';
import { defineComponent, html, each, memoEach, Component, flushSync } from '/lib/framework.js';
import { createWindowing } from '/lib/windowing.js';

const settle = () => new Promise(r => setTimeout(r, 30));
const watch = () => {
    const errs = [];
    const h = (e) => { errs.push(e.error ? e.error.message : e.message.replace(/^(Uncaught )?Error: /, '')); e.preventDefault(); };
    window.addEventListener('error', h);
    const oe = console.error; const logged = [];
    console.error = (...a) => logged.push(a.map(x => (x && x.message) || String(x)).join(' '));
    return { errs, logged, off() { window.removeEventListener('error', h); console.error = oe; } };
};

// A third-party element: its own `hidden` accessor throws, and so does the attribute write
class TpBoth extends HTMLElement {
    get hidden() { return false; }
    set hidden(v) { if (TpBoth.armed) throw new Error('setter fault'); }
    setAttribute(n, v) { if (TpBoth.armed && n === 'hidden') throw new Error('host-rule fault'); super.setAttribute(n, v); }
}
TpBoth.armed = false;
customElements.define('fin-err-tp', TpBoth);

// A third-party element whose property setter throws when a row holding it is created
class TpRow extends HTMLElement { set val(v) { if (v === 'boom') throw new Error('row fault'); } get val() { return ''; } }
customElements.define('fin-err-row', TpRow);

describe('finally blocks keep the error in flight', function(it) {
    // The reconcile's fault: outside code emptied the list, so the first move has no parent to move into
    const keyed = async (tag, afterThrows, wipe) => {
        let afterCalls = 0;
        defineComponent(tag, class extends Component {
            constructor(p) { super(p); this.state = { rows: ['a', 'b', 'c'] }; }
            template() {
                return html`<ul>${each(this.state.rows, r => html`<li data-k="${r}">${r}</li>`, r => r,
                    { onReorder: () => () => { afterCalls++; if (afterThrows) throw new Error('after fault'); } })}</ul>`;
            }
        });
        const el = document.createElement(tag); document.body.appendChild(el); await settle();
        if (wipe) el.querySelector('ul').textContent = '';
        const w = watch(); let threw = null;
        try { flushSync(() => { el.state.rows = ['c', 'a', 'b']; }); } catch (e) { threw = e.message; }
        await settle(); w.off(); el.remove();
        const short = (m) => (/after fault/.test(m) ? 'after fault' : /null/.test(m) ? 'move fault' : m);
        return JSON.stringify({ threw, logged: w.logged.map(short), timer: w.errs.map(short), afterCalls });
    };
    it('keyed reorder control: only the move throws - logged once, the after-hook still runs', async () => {
        const got = await keyed('fin-err-k1', false, true);
        assert.equal(got, JSON.stringify({ threw: null, logged: ['move fault'], timer: [], afterCalls: 1 }));
    });
    it('keyed reorder control: only the after-hook throws - logged once', async () => {
        const got = await keyed('fin-err-k2', true, false);
        assert.equal(got, JSON.stringify({ threw: null, logged: ['after fault'], timer: [], afterCalls: 1 }));
    });
    it('keyed reorder: a throwing move and a throwing onReorder after-hook - the move error is kept, the hook error goes to a timer', async () => {
        const got = await keyed('fin-err-k3', true, true);
        assert.equal(got, JSON.stringify({ threw: null, logged: ['move fault'], timer: ['after fault'], afterCalls: 1 }));
    });
    // The moves are done when only the hook throws: the next update must start from the order they left
    const hookThenBack = async (tag, list) => {
        defineComponent(tag, class extends Component {
            constructor(p) { super(p); this.state = { rows: ['a', 'b', 'c'] }; }
            template() {
                return html`<ul>${list(this.state.rows, r => html`<li>${r}</li>`, r => r,
                    { onReorder: () => () => { if (this.state.rows[0] === 'c') throw new Error('after fault'); } })}</ul>`;
            }
        });
        const el = document.createElement(tag); document.body.appendChild(el); await settle();
        const w = watch(), text = () => el.querySelector('ul').textContent;
        try { flushSync(() => { el.state.rows = ['c', 'a', 'b']; }); } catch (e) { /* logged */ }
        await settle(); const moved = text();
        flushSync(() => { el.state.rows = ['a', 'b', 'c']; });
        await settle(); const back = text();
        w.off(); el.remove();
        const short = (m) => (/after fault/.test(m) ? 'after fault' : m);
        return { moved, back, logged: w.logged.map(short), timer: w.errs.map(short) };
    };
    // the hook's error is reported once, and the next update still starts from the order the moves left
    it('keyed reorder, each(): only the after-hook throws - reported once, and the next update renders the order asked for', async () => {
        assert.deepEqual(await hookThenBack('fin-err-k4', each), { moved: 'cab', back: 'abc', logged: ['after fault'], timer: [] });
    });
    it('keyed reorder, memoEach(): only the after-hook throws - reported once, and the next update renders the order asked for', async () => {
        assert.deepEqual(await hookThenBack('fin-err-k5', memoEach), { moved: 'cab', back: 'abc', logged: ['after fault'], timer: [] });
    });
    // A throw in the middle of the reconcile hands back nothing: the caller keeps the map it had, so the next update
    // reconciles against the rows still in the DOM (a partial map handed back left them untracked: 'abcabc')
    it('keyed reorder: onReorder itself throws at the first move - the next update renders the list once', async () => {
        let armed = false;
        defineComponent('fin-err-k6', class extends Component {
            constructor(p) { super(p); this.state = { rows: ['a', 'b', 'c'] }; }
            template() {
                return html`<ul>${each(this.state.rows, r => html`<li>${r}</li>`, r => r,
                    { onReorder: () => { if (armed) throw new Error('before fault'); } })}</ul>`;
            }
        });
        const el = document.createElement('fin-err-k6'); document.body.appendChild(el); await settle();
        const w = watch(), text = () => el.querySelector('ul').textContent;
        armed = true;
        try { flushSync(() => { el.state.rows = ['c', 'a', 'b']; }); } catch (e) { /* logged */ }
        armed = false;
        await settle();
        flushSync(() => { el.state.rows = ['a', 'b', 'c']; });
        await settle(); const after = text();
        w.off(); el.remove();
        assert.deepEqual({ after, logged: w.logged.map(m => (/before fault/.test(m) ? 'before fault' : m)), timer: w.errs },
            { after: 'abc', logged: ['before fault'], timer: [] });
    });
    it('host rule: a throwing owner setter and a throwing host write - the setter error is the one reported first', async () => {
        defineComponent('fin-err-host', class extends Component {
            constructor(p) { super(p); this.state = { h: false }; }
            template() { return html`<fin-err-tp hidden="${this.state.h}"></fin-err-tp>`; }
        });
        const el = document.createElement('fin-err-host'); document.body.appendChild(el); await settle();
        const w = watch(); let threw = null;
        TpBoth.armed = true;
        try { flushSync(() => { el.state.h = true; }); } catch (e) { threw = e.message; }
        await settle(); TpBoth.armed = false; w.off();
        const tp = el.querySelector('fin-err-tp');
        const got = JSON.stringify({ threw, timer: w.errs, suppress: !!tp._suppressAttributeChange });
        el.remove();
       
        assert.equal(got, JSON.stringify({ threw: 'setter fault', timer: ['host-rule fault'], suppress: false }));
    });
    it('host rule control: only the setter throws - it reaches the caller, and the host write is still made', async () => {
        class TpOne extends HTMLElement { get hidden() { return false; } set hidden(v) { if (TpOne.armed) throw new Error('setter fault'); } }
        TpOne.armed = false; customElements.define('fin-err-tp1', TpOne);
        defineComponent('fin-err-host1', class extends Component {
            constructor(p) { super(p); this.state = { h: false }; }
            template() { return html`<fin-err-tp1 hidden="${this.state.h}"></fin-err-tp1>`; }
        });
        const el = document.createElement('fin-err-host1'); document.body.appendChild(el); await settle();
        const w = watch(); let threw = null;
        TpOne.armed = true;
        try { flushSync(() => { el.state.h = true; }); } catch (e) { threw = e.message; }
        await settle(); TpOne.armed = false; w.off();
        const got = JSON.stringify({ threw, timer: w.errs, attr: el.querySelector('fin-err-tp1').hasAttribute('hidden') });
        el.remove();
       
        assert.equal(got, JSON.stringify({ threw: 'setter fault', timer: [], attr: true }));
    });

    // A thrown falsy value is still a throw: the flag beside the error says whether one was caught
    const hookThrowsZero = async (tag, list) => {
        defineComponent(tag, class extends Component {
            constructor(p) { super(p); this.state = { rows: ['a', 'b', 'c'] }; }
            template() {
                return html`<ul>${list(this.state.rows, r => html`<li>${r}</li>`, r => r,
                    { onReorder: () => () => { throw 0; } })}</ul>`;
            }
        });
        const el = document.createElement(tag); document.body.appendChild(el); await settle();
        const w = watch();
        try { flushSync(() => { el.state.rows = ['c', 'a', 'b']; }); } catch (e) { /* logged */ }
        await settle(); w.off(); el.remove();
        return { logged: w.logged.length, timer: w.errs.length };
    };
    it('keyed reorder, each(): an after-hook that throws 0 is reported, not swallowed', async () => {
        assert.deepEqual(await hookThrowsZero('fin-err-z1', each), { logged: 1, timer: 0 });
    });
    it('keyed reorder, memoEach(): an after-hook that throws 0 is reported, not swallowed', async () => {
        assert.deepEqual(await hookThrowsZero('fin-err-z2', memoEach), { logged: 1, timer: 0 });
    });
    it('windowing: a drain that throws 0 reaches the scrollToIndex() caller', async () => {
        let armed = false;
        defineComponent('fin-err-z3-kid', class extends Component {
            static props = { n: 0 };
            propsChanged() { if (armed) throw 0; }
            template() { return html`<s>${this.props.n}</s>`; }
        });
        defineComponent('fin-err-z3-par', class extends Component {
            constructor(p) { super(p); this.state = { n: 0 }; }
            template() { return html`<fin-err-z3-kid n="${this.state.n}"></fin-err-z3-kid>`; }
        });
        defineComponent('fin-err-z3-list', class extends Component {
            constructor(p) { super(p); this.win = createWindowing(this, { itemHeight: 50, buffer: 0, count: () => 200, fallbackHeight: 200 }); }
            unmounted() { this.win.destroy(); }
            template() { return html`<div style="height:${this.win.totalHeight}px"></div>`; }
        });
        const el = document.createElement('fin-err-z3-list'); el.style.cssText = 'display:block;height:200px;overflow-y:auto;position:relative;';
        document.body.appendChild(el);
        const bad = document.createElement('fin-err-z3-par'); document.body.appendChild(bad); await settle();
        const w = watch(); let threw = 'nothing';
        armed = true; bad.state.n = 1;
        try { el.win.scrollToIndex(20); } catch (e) { threw = e; }
        armed = false; await settle(); w.off(); el.remove(); bad.remove();
        assert.equal(threw, 0);
    });
});
