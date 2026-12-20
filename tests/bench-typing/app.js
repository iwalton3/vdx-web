// Typing bench: a text field driving an un-windowed filtered list of N rows.
// ?variant=one|onef|base|f|cf  &delay=paint|<ms>  &rows=10000  &rowkind=li|comp  &field=xmodel|oneway  &lib=<path to lib/>
//   one: one component holds the field and the list; onef: the list filters a debounced() copy
//   base: a parent passes the text to a list component; f: the parent passes a debounced() copy;
//   cf: the list debounces its own prop
const P = new URLSearchParams(location.search);
const variant = P.get('variant') || 'base';
const delayRaw = P.get('delay') || 'paint';
const opts = /^\d+$/.test(delayRaw) ? { delay: Number(delayRaw) } : undefined;
const N = Number(P.get('rows') || 10000);
const field = P.get('field') || 'xmodel';
const lib = P.get('lib') || '../../lib/';
const rowkind = P.get('rowkind') || 'li';   // li | comp (each row holds a component)

const fw = await import(lib + 'framework.js');
const { defineComponent, html, Component, each, flushSync } = fw;
const { debounced } = await import(lib + 'utils.js');

// deterministic rows: six syllables each
const SYL = 'ka ne ro ti mu so la pe di vo za ku re mi no ta le si bo du'.split(' ');
let seed = 12345;
const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const ROWS = Array.from({ length: N }, (_, id) => ({ id, text: Array.from({ length: 6 }, () => SYL[Math.floor(rnd() * SYL.length)]).join('') }));
const filterRows = (q) => (q ? ROWS.filter(r => r.text.includes(q)) : ROWS);

const M = window.M = { flushSync, cellCtor: 0, cellMounted: 0, cellUnmounted: 0, filters: 0, filterMs: 0, renders: 0, keys: [], long: [], expect: (q) => filterRows(q).length };

class BenchCell extends Component {
    static props = { text: '' };
    constructor(p) { super(p); M.cellCtor++; }
    mounted() { M.cellMounted++; }
    unmounted() { M.cellUnmounted++; }
    template() { return html`<b>${this.props.text}</b>`; }
}
defineComponent('bench-cell', BenchCell);
const row = rowkind === 'comp' ? (r => html`<li><bench-cell text="${r.text}"></bench-cell></li>`) : (r => html`<li>${r.text}</li>`);

class BenchList extends Component {
    static props = { q: '' };
    constructor(p) { super(p); if (variant === 'cf') this.state = { late: debounced(() => this.props.q, opts) }; }
    get rows() {
        const t0 = performance.now();
        const out = filterRows(variant === 'cf' ? this.state.late : this.props.q);
        M.filters++; M.filterMs += performance.now() - t0;
        return out;
    }
    afterRender() { M.renders++; }
    list() { return html`<p class="count">${this.rows.length}</p><ul>${each(this.rows, row, r => r.id)}</ul>`; }
    template() { return this.list(); }
}
defineComponent('bench-list', BenchList);

class BenchApp extends Component {
    constructor(props) { super(props); this.state = variant === 'f' ? { q: '', late: debounced(() => this.state.q, opts) } : { q: '' }; }
    onInput(e) { this.state.q = e.target.value; }
    template() {
        return html`
            ${field === 'oneway' ? html`<input id="q" value="${this.state.q}" on-input="onInput">` : html`<input id="q" x-model="q">`}
            <bench-list q="${variant === 'f' ? this.state.late : this.state.q}"></bench-list>`;
    }
}
defineComponent('bench-app', BenchApp);

class BenchOne extends Component {
    constructor(p) { super(p); this.state = variant === 'onef' ? { q: '', late: debounced(() => this.state.q, opts) } : { q: '' }; }
    get rows() { const t0 = performance.now(); const out = filterRows(variant === 'onef' ? this.state.late : this.state.q); M.filters++; M.filterMs += performance.now() - t0; return out; }
    afterRender() { M.renders++; }
    list() { return html`<p class="count">${this.rows.length}</p><ul>${each(this.rows, row, r => r.id)}</ul>`; }
    template() {
        return html`<input id="q" x-model="q">${this.list()}`;
    }
}
defineComponent('bench-one', BenchOne);

// keystroke -> the paint that shows it: stamp in a task after the next frame
window.addEventListener('input', (e) => {
    const rec = { t: e.timeStamp, handler: performance.now(), value: e.target.value };
    M.keys.push(rec);
    requestAnimationFrame(() => {
        rec.frame = performance.now();
        const c = new MessageChannel();
        c.port1.onmessage = () => { rec.painted = performance.now(); rec.shown = document.getElementById('q').value; };
        c.port2.postMessage(0);
    });
}, true);
// longest block: the largest gap between timer ticks (longtask only reports 50 ms and over)
M.gap = 0; M.beat = performance.now();
(function beat() { const n = performance.now(); if (n - M.beat > M.gap) M.gap = n - M.beat; M.beat = n; setTimeout(beat, 0); })();
// last key -> the list is the filter of the field: checked each frame, stamped in the page
const EXP = new Map(); const expect = (q) => { if (!EXP.has(q)) EXP.set(q, filterRows(q).length); return EXP.get(q); };
M.exact = () => { const want = filterRows(document.getElementById('q').value), lis = document.querySelector('ul').children; if (lis.length !== want.length) return false; for (let i = 0; i < want.length; i++) if (lis[i].textContent !== want[i].text) return false; return true; };
M.right = null; M.lastKey = 0; M.partial = 0; M.rightN = 0; M.staleMax = 0; M.staleFrom = null;   // staleFrom: the first key since the list was last right
window.addEventListener('input', (e) => { M.right = null; M.lastKey = e.timeStamp; if (M.staleFrom === null) M.staleFrom = performance.now(); }, true);
(function check() {
    const ul = document.querySelector('ul'), c = document.querySelector('.count'), f = document.getElementById('q');
    if (ul && c && f && M.right === null) {
        const want = expect(f.value);
        if (ul.childElementCount === want && c.textContent === String(want)) { M.right = performance.now(); M.rightN++; if (M.staleFrom !== null) { M.staleMax = Math.max(M.staleMax, M.right - M.staleFrom); M.staleFrom = null; } }
        else if ((c.textContent === String(want)) !== (ul.childElementCount === want)) M.partial++;   // count and rows disagree in a frame
    }
    requestAnimationFrame(check);
})();
try { new PerformanceObserver((l) => { for (const e of l.getEntries()) M.long.push(Math.round(e.duration)); }).observe({ entryTypes: ['longtask'] }); } catch (e) { /* no longtask */ }
try {
    M.events = [];
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.name === 'keydown' || e.name === 'input') M.events.push({ name: e.name, delay: Math.round(e.processingStart - e.startTime), dur: e.duration }); })
        .observe({ type: 'event', durationThreshold: 16, buffered: true });
    // every keydown, whatever its duration: the count of keys, and the long ones by their interaction
    M.kd = [];
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.name === 'keydown') M.kd.push({ start: e.startTime, delay: e.processingStart - e.startTime, dur: e.duration }); })
        .observe({ type: 'event', durationThreshold: 16 });
} catch (e) { /* no event timing */ }

document.body.appendChild(document.createElement(variant === 'one' || variant === 'onef' ? 'bench-one' : 'bench-app'));
window.ready = true;
