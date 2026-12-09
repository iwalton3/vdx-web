import { describe } from '/tests/framework/test-runner.js';
import { defineComponent, Component, html, each, memoEach, flushSync, nextRender, createEffect, reactive, watch } from '/lib/framework.js';
import { memoize } from '/lib/utils.js';
import { out, frame, tick, captureConsole } from '/probes/rec.js';

const mount = async (tag) => { const el = document.createElement(tag); document.body.appendChild(el); await frame(); return el; };

// --- json-* hydration at first connect
const jlog = [];
class J extends Component {
    static props = { cfg: null };
    constructor(p) { super(p); jlog.push('ctor cfg=' + JSON.stringify(p.cfg)); }
    propsChanged(k, n, o) { jlog.push(`pc ${k} ${JSON.stringify(o)}->${JSON.stringify(n)}`); }
    mounted() { jlog.push('mounted cfg=' + JSON.stringify(this.props.cfg)); }
    template() { return html`<i>${JSON.stringify(this.props.cfg)}</i>`; }
}
defineComponent('p04-json', J);

// --- x-model on an app-authored component, parent rewrites
const xlog = [];
class XC extends Component {
    static props = { value: 0 };
    propsChanged(k, n, o) { xlog.push(`child.pc ${k} ${o}->${n}`); }
    bump(e) { this.emitChange(e, this.props.value + 1); }
    template() { return html`<button on-click="bump">${this.props.value}</button>`; }
}
defineComponent('p04-xc', XC);
class XP extends Component {
    constructor() { super(); this.state = { v: 5 }; }
    onChange(e) { xlog.push('parent.change detail=' + JSON.stringify(e.detail) + ' state=' + this.state.v); if (this.state.v > 6) this.state.v = 6; }
    template() { return html`<p04-xc x-model="v" on-change="onChange"></p04-xc>`; }
}
defineComponent('p04-xp', XP);

// --- user effect writing a child's prop (untracked version bump)
const elog = [];
class EC extends Component {
    static props = { v: 0 };
    template() { return html`<i>${this.props.v}</i>`; }
}
defineComponent('p04-ec', EC);

// --- range / checked / native x-model re-render rules
class F extends Component {
    constructor() { super(); this.state = { r: 50, max: 100, ck: true, other: 0, xm: 'a' }; }
    template() { return html`<input id="r" type="range" min="0" max="${this.state.max}" value="${this.state.r}">
      <input id="ck" type="checkbox" checked="${this.state.ck}"><input id="xm" x-model="xm"><input id="num" type="number" value="${this.state.r}"><span>${this.state.other}</span>`; }
}
defineComponent('p04-f', F);

// --- select bound to '' / null / value with late options
class S extends Component {
    constructor() { super(); this.state = { a: '', b: null, c: 'y', opts: [], other: 0 }; }
    template() { return html`
      <select id="a" value="${this.state.a}"><option value="x">x</option><option value="">empty</option></select>
      <select id="b" value="${this.state.b}"><option value="x">x</option><option value="y">y</option></select>
      <select id="c" value="${this.state.c}">${each(this.state.opts, o => html`<option value="${o}">${o}</option>`, o => o)}</select>
      <select id="d" value="${this.state.c}"><option value="x">x</option><option value="y">y</option></select>
      <span>${this.state.other}</span>`; }
}
defineComponent('p04-s', S);

// --- style prop
const slog = [];
class ST extends Component {
    static props = { style: '', tone: '' };
    propsChanged(k, n) { slog.push('pc ' + k + '=' + n); }
    template() { return html`<i>${String(this.props.style)}</i>`; }
}

// --- propsChanged that disconnects the element
const dlog = [];
class DC extends Component {
    static props = { a: 0, b: 0 };
    propsChanged(k, n) { dlog.push('pc ' + k + '=' + n + ' connected=' + this.isConnected); if (k === 'a') this.remove(); }
    template() { return html`<i>x</i>`; }
}
defineComponent('p04-dc', DC);

// --- errors in propsChanged during setProps / flushSync
const errlog = [];
class ER extends Component {
    static props = { a: 0, b: 0 };
    propsChanged(k, n) { errlog.push('pc ' + k); if (n === 'boom') throw new Error('boom-' + k); }
    template() { return html`<i>x</i>`; }
}
defineComponent('p04-er', ER);

// --- plain class component: hook presence
class Plain extends Component { template() { return html`<i>p</i>`; } }
defineComponent('p04-plain', Plain);

describe('p04 suspects', function (it) {
    it('json-* first connect', async () => {
        const s = document.createElement('script'); s.type = 'application/json'; s.id = 'p04cfg'; s.textContent = '{"a":1}'; document.body.appendChild(s);
        const host = document.createElement('div'); host.innerHTML = '<p04-json json-cfg="p04cfg"></p04-json><p04-json json-cfg=\'{"b":2}\'></p04-json>';
        document.body.appendChild(host); await frame();
        out('json', jlog); host.remove(); s.remove();
    });
    it('x-model app component rewrite', async () => {
        const el = await mount('p04-xp');
        const btn = el.querySelector('button');
        btn.click(); await frame(); xlog.push('after 1st click: state=' + el.state.v + ' childProp=' + el.querySelector('p04-xc').value + ' text=' + btn.textContent);
        btn.click(); await frame(); xlog.push('after 2nd click: state=' + el.state.v + ' childProp=' + el.querySelector('p04-xc').value + ' text=' + btn.textContent);
        btn.click(); await frame(); xlog.push('after 3rd click: state=' + el.state.v + ' childProp=' + el.querySelector('p04-xc').value + ' text=' + btn.textContent);
        out('xmodel', xlog); el.remove();
    });
    it('user effect writes child prop', async () => {
        const c = await mount('p04-ec');
        const src = reactive({ n: 1 });
        let runs = 0;
        const eff = createEffect(() => { runs++; c.v = src.n; });
        await frame();
        elog.push('after effect: prop=' + c.v + ' runs=' + runs);
        c.v = 100; await frame();
        elog.push('after outside write 100: prop=' + c.v + ' runs=' + runs + ' text=' + c.textContent);
        src.n = 2; await frame();
        elog.push('after src=2: prop=' + c.v + ' runs=' + runs);
        eff.dispose(); c.remove();
        out('effectWritesProp', elog);
    });
    it('watch on prop-derived', async () => {
        const c = await mount('p04-ec');
        const seen = [];
        const stop = watch(() => c.props.v, (n) => seen.push(n));
        c.v = 7; await frame(); c.v = 8; await frame();
        stop && stop(); c.remove();
        out('watchProp', seen);
    });
    it('range/checked/x-model rules', async () => {
        const el = await mount('p04-f');
        const r = el.querySelector('#r'), ck = el.querySelector('#ck'), xm = el.querySelector('#xm'), num = el.querySelector('#num');
        const L = [];
        r.value = '80'; ck.checked = false; xm.value = 'typed'; num.value = '77';
        el.state.other++; await frame();
        L.push(`after unrelated render: range=${r.value} checked=${ck.checked} xm=${xm.value} state.xm=${el.state.xm} num=${num.value}`);
        el.state.r = 150; await frame(); L.push(`r=150 max=100: range=${r.value}`);
        el.state.max = 300; await frame(); L.push(`max=300: range=${r.value}`);
        el.state.other++; await frame(); L.push(`unrelated: range=${r.value}`);
        out('fieldRules', L); el.remove();
    });
    it('select rules', async () => {
        const el = await mount('p04-s');
        const q = (id) => el.querySelector('#' + id);
        const L = [];
        L.push(`mount: a=${JSON.stringify(q('a').value)} b=${JSON.stringify(q('b').value)} c=${JSON.stringify(q('c').value)} d=${JSON.stringify(q('d').value)}`);
        el.state.opts = ['x', 'y', 'z']; await frame();
        L.push(`late opts: c=${JSON.stringify(q('c').value)}`);
        q('d').value = 'x'; q('c').value = 'z';
        el.state.opts = ['x', 'y', 'z', 'w']; await frame();
        L.push(`user picked d=x c=z, opts grow: c=${JSON.stringify(q('c').value)} d=${JSON.stringify(q('d').value)}`);
        el.state.other++; await frame();
        L.push(`unrelated render: c=${JSON.stringify(q('c').value)} d=${JSON.stringify(q('d').value)} a=${JSON.stringify(q('a').value)}`);
        el.state.a = 'x'; await frame(); el.state.a = ''; await frame();
        L.push(`a x then '': a=${JSON.stringify(q('a').value)}`);
        el.state.c = 'nomatch'; await frame();
        L.push(`c nomatch: c=${JSON.stringify(q('c').value)} d=${JSON.stringify(q('d').value)} dIdx=${q('d').selectedIndex}`);
        out('selectRules', L); el.remove();
    });
    it('style prop', async () => {
        const cap = captureConsole();
        defineComponent('p04-st', ST);
        cap.restore();
        class H extends Component { constructor() { super(); this.state = { s: 'color: red' }; } template() { return html`<p04-st style="${this.state.s}" tone="t"></p04-st>`; } }
        defineComponent('p04-sth', H);
        const h = await mount('p04-sth');
        const c = h.querySelector('p04-st');
        const L = ['warn: ' + cap.logs.join(' | '), 'props.style=' + JSON.stringify(c.props.style) + ' hostStyle=' + JSON.stringify(c.getAttribute('style')) + ' text=' + c.textContent];
        c._vdxStyle = 'X'; await frame();
        L.push('after _vdxStyle=X: props.style=' + JSON.stringify(c.props.style) + ' text=' + c.textContent);
        L.push(...slog);
        out('styleProp', L); h.remove();
    });
    it('propsChanged disconnects', async () => {
        const c = await mount('p04-dc');
        c.setProps({ a: 1, b: 2 });
        out('pcDisconnect', dlog);
    });
    it('propsChanged errors', async () => {
        const c = await mount('p04-er');
        let caught = null;
        try { c.setProps({ a: 'boom', b: 'boom' }); } catch (e) { caught = e.message; }
        errlog.push('setProps caught=' + caught + ' props.b=' + c.props.b);
        const oe = window.onerror; const late = []; window.onerror = (m) => { late.push(String(m)); return true; };
        await new Promise(r => setTimeout(r, 20));
        window.onerror = oe;
        errlog.push('late=' + late.join('|'));
        out('pcErrors', errlog); c.remove();
    });
    it('memoize with reactive array arg', async () => {
        const st = reactive({ items: [3, 1, 2] });
        let computes = 0, effRuns = 0;
        const sorted = memoize((a) => { computes++; return [...a].sort(); });
        createEffect(() => { effRuns++; sorted(st.items); });
        await frame();
        st.items[0] = 9; await frame();
        st.items.push(4); await frame();
        out('memoize', { computes, effRuns });
    });
    it('memoEach non-array', async () => {
        const cap = captureConsole();
        class M extends Component { constructor() { super(); this.state = { a: null }; } template() { return html`<ul>${memoEach(this.state.a, x => html`<li>${x}</li>`, x => x)}</ul>`; } }
        defineComponent('p04-me', M);
        let err = null; let el;
        try { el = await mount('p04-me'); } catch (e) { err = e.message; }
        cap.restore();
        out('memoEachNull', { err, html: el && el.innerHTML.replace(/<!--[^>]*-->/g, ''), logs: cap.logs });
        el && el.remove();
    });
    it('reactive accessor in state', async () => {
        let calls = 0;
        const raw = { a: 1, get b() { calls++; return this.a * 2; } };
        const r = reactive(raw);
        const atWrap = calls;
        const v = r.b;
        out('reactiveAccessor', { atWrap, after: calls, v });
    });
    it('plain class hooks', async () => {
        const el = await mount('p04-plain');
        out('plainHooks', { mounted: typeof el.mounted, propsChanged: typeof el.propsChanged, unmounted: typeof el.unmounted });
        el.remove();
    });
});
