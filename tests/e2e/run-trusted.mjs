// Trusted-input suite (plan 2026-11-29-v1x-path, A1).
//
//   node tests/e2e/run-trusted.mjs [--tree <dir>] [--only <id-prefix>] [--strip-recipes] [--browser <path>] [--dist]
//
// --dist serves dist/<name>.js for /lib/<name>.js (framework, router, utils, windowing, gestures,
// overlay): the suite then runs on the shipped bundle, not lib/.
//
// No server: every request is answered from <tree> (default: this checkout) by
// interception. All input is CDP-trusted (page.click / page.keyboard), never el.click(),
// except G4, which tests el.click() on purpose. The framework suite dispatches
// scripted events, which cannot show the order a browser uses (microtask checkpoints
// between listeners, click -> input -> change).
//
// Row kinds:
//   regress    - passes on main; the net for every later item
//   fix:<item> - the 1.3 value; fails until <item> lands (its red-first check)
//   known      - fails on main and stays failing in 1.3 (the framework-reconcile shapes
//                O1 ruled out). Excluded from the exit code; a sibling `recipe` row shows
//                the B7 recipe that handles the shape. XPASS is reported, not hidden.
//   recipe     - the B7 recipe form of a known row; must pass. --strip-recipes removes the
//                recipe's preventDefault/revert line, and each must then FAIL (B7's red check).
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const argv = process.argv.slice(2);
const arg = (name, dflt) => { const i = argv.indexOf(name); return i === -1 ? dflt : argv[i + 1]; };
const here = path.dirname(fileURLToPath(import.meta.url));
const tree = path.resolve(arg('--tree', path.resolve(here, '../..')));
const only = arg('--only', null);
const strip = argv.includes('--strip-recipes');
const useDist = argv.includes('--dist');
const DIST = new Set(['framework', 'router', 'utils', 'windowing', 'gestures', 'overlay']);
const executablePath = arg('--browser', undefined);
const puppeteer = createRequire(path.join(here, 'package.json'))('puppeteer');

const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const wait = ms => new Promise(r => setTimeout(r, ms));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---------------------------------------------------------------------------
// Pages. Each is a module run at http://vdx.test/page.js; it must set window.ready.

const PAGES = {};

// measure-o1.md table (spike/o1-refusal:spike/o1/measure.mjs), the mrepo queue verbatim.
PAGES.o1 = `
import { defineComponent, html, Component, memoEach, when } from '/lib/framework.js';
import '/ui/form/checkbox.js';
class T extends Component {
  state = { a1: false, a2: false, a3: false, a5: false, e1: false, e3: false, w: false, sel: {}, items: [{ id: 1 }],
            h1: false, r4: true, r5: true, r1: true, r1c: true, rr: 'a', r3: true, seen: null, selIdx: new Set() };
  _plain = false;
  async save(v) { await new Promise(r => setTimeout(r, 120)); this.state.e1 = v; }
  async saveNo() { await new Promise(r => setTimeout(r, 120)); }
  noop() {}
  toggleSelection(index, e) {   // mrepo-web frontend/pages/now-playing.js:328, verbatim logic
    if (e) e.stopPropagation();
    const newSet = new Set(this.state.selIdx);
    if (e && e.shiftKey && this._last !== undefined) {
      const start = Math.min(this._last, index), end = Math.max(this._last, index);
      for (let i = start; i <= end; i++) newSet.add(i);
    } else { if (newSet.has(index)) newSet.delete(index); else newSet.add(index); this._last = index; }
    this.state.selIdx = newSet;
  }
  _rows = [0, 1, 2, 3, 4, 5].map(index => ({ index }));
  template() { const rows = this._rows.slice(0); return html\`
    <div on-click="noop"><input id="a1" type="checkbox" checked="\${this.state.a1}" on-change="\${(e) => { this.state.a1 = e.target.checked; }}">
      <input id="a2" type="checkbox" x-model="a2"></div>
    <input id="a3" type="checkbox" checked="\${this.state.a3}" on-click="noop" on-change="\${(e) => { this.state.a3 = e.target.checked; }}">
    <div on-click="noop"><cl-checkbox id="a5" x-model="a5" label="in row"></cl-checkbox></div>
    <cl-checkbox id="a7" label="unbound"></cl-checkbox>
    <cl-checkbox id="a7h" label="heard" on-change="\${(e) => { this.state.seen = e.detail.value; }}"></cl-checkbox>
    <div on-click="noop"><cl-checkbox id="a7r" label="unbound in row"></cl-checkbox></div>
    <t-wrap id="o1"></t-wrap>
    <t-wrap id="w1" checked="\${this.state.w}" on-toggled="\${(e) => { this.state.w = e.detail; }}"></t-wrap>
    <input id="f1" type="checkbox" checked="\${this._plain}" on-change="\${(e) => { this._plain = e.target.checked; }}">
    \${memoEach(this.state.items, it => html\`<p><input id="f2" type="checkbox" checked="\${!!this.state.sel[it.id]}"
        on-change="\${(e) => { this.state.sel = { ...this.state.sel, [it.id]: e.target.checked }; }}"></p>\`, it => it.id)}
    <input id="e1" type="checkbox" checked="\${this.state.e1}" on-change="\${(e) => { this.save(e.target.checked); }}">
    <input id="e3" type="checkbox" checked="\${this.state.e3}" on-change="\${(e) => { const v = e.target.checked; setTimeout(() => { this.state.e3 = v; }, 120); }}">
    <div on-click="noop"><input id="h1" type="checkbox" checked="\${this.state.h1}"></div>
    <input id="r1" type="checkbox" checked="\${this.state.r1}" on-change="\${() => {}}">
    <input id="r1c" type="checkbox" checked="\${this.state.r1c}" on-click="\${() => {}}">
    <input id="ra" type="radio" name="rg" value="a" checked="\${this.state.rr === 'a'}" on-change="\${() => {}}">
    <input id="rb" type="radio" name="rg" value="b" checked="\${this.state.rr === 'b'}" on-change="\${() => {}}">
    <cl-checkbox id="r4" label="owned, refused" checked="\${this.state.r4}" on-change="\${() => {}}"></cl-checkbox>
    <input id="r5" type="checkbox" checked="\${this.state.r5}" on-change="\${() => { this.dispatchEvent(new CustomEvent('note')); }}">
    <input id="r3" type="checkbox" checked="\${this.state.r3}" on-change="saveNo">
    \${when(this.state.selIdx.size > 0, () => html\`<span id="cnt">\${this.state.selIdx.size} selected</span>\`)}
    <div id="queue">\${memoEach(rows, ({ index }) => { const isSelected = this.state.selIdx.has(index); return html\`
      <div class="qi" on-click="noop"><input type="checkbox" class="sc" checked="\${isSelected}" on-click="\${(e) => this.toggleSelection(index, e)}"></div>\`; },
      ({ index }) => \`\${index}-\${this.state.selIdx.has(index) ? 's' : 'u'}\`, { trustKey: true })}</div>\`; }
}
class Wrap extends Component {
  static props = { checked: undefined };
  chg(e) { this.dispatchEvent(new CustomEvent('toggled', { detail: e.target.checked, bubbles: true })); }
  template() { return html\`<input class="w" type="checkbox" checked="\${this.props.checked}" on-change="chg">\`; }
}
defineComponent('t-wrap', Wrap);
defineComponent('t-all', T); document.body.append(document.createElement('t-all')); window.ready = true;`;

// B7's recipes, one sibling per known row (R4 has none: plan B7 "Not covered").
// STRIP is true under --strip-recipes: each recipe loses its preventDefault / revert line.
PAGES.recipe = `
import { defineComponent, html, Component } from '/lib/framework.js';
const STRIP = window.__strip === true;
const pd = (e) => { if (!STRIP) e.preventDefault(); };
class T extends Component {
  state = { r1: true, rr: 'a', r5: true, def: false, rev: true, pv: 'a', tick: 0 };
  async deferred(e) { pd(e); const next = !this.state.def; await new Promise(r => setTimeout(r, 120)); this.state.def = next; }
  async revert(e) { const prev = this.state.rev; this.state.rev = e.target.checked;
    await new Promise(r => setTimeout(r, 120)); if (!STRIP) this.state.rev = prev; }
  pick(e) { if (e.target.value === '__new') { if (!STRIP) e.target.value = this.state.pv; return; } this.state.pv = e.target.value; }
  template() { return html\`
    <input id="r1" type="checkbox" checked="\${this.state.r1}" on-click="\${pd}">
    <input id="ra" type="radio" name="rg" value="a" checked="\${this.state.rr === 'a'}" on-click="\${pd}">
    <input id="rb" type="radio" name="rg" value="b" checked="\${this.state.rr === 'b'}" on-click="\${pd}">
    <input id="r5" type="checkbox" checked="\${this.state.r5}" on-click="\${(e) => { pd(e); this.dispatchEvent(new CustomEvent('note')); }}">
    <input id="def" type="checkbox" checked="\${this.state.def}" on-click="deferred">
    <input id="rev" type="checkbox" checked="\${this.state.rev}" on-change="revert">
    <select id="pv" value="\${this.state.pv}" on-change="pick"><option value="a">a</option><option value="b">b</option><option value="__new">New</option></select>
    <button id="tick" on-click="\${() => this.state.tick++}">\${this.state.tick}</button>\`; }
}
defineComponent('t-all', T); document.body.append(document.createElement('t-all')); window.ready = true;`;

// refuse-probe.mjs: recipe (1) as it already works on 1.2.
PAGES.refuse = `
import { defineComponent, Component, html } from '/lib/framework.js';
const STRIP = window.__strip === true;
class T extends Component {
  constructor(p){ super(p); this.state = { a: true, b: false, x: true, tick: 0, allowB: false }; }
  template(){ return html\`
   <div on-click="\${() => {}}"><input type="checkbox" id="a" checked="\${this.state.a}" on-click="\${e => { if (!STRIP) e.preventDefault(); }}"></div>
   <input type="checkbox" id="b" checked="\${this.state.b}" on-click="\${e => { if (!this.state.allowB) { if (!STRIP) e.preventDefault(); } else this.state.b = e.target.checked; }}">
   <input type="checkbox" id="x" x-model="x" on-click="\${e => { if (!STRIP) e.preventDefault(); }}">
   <button id="t" on-click="\${() => this.state.tick++}">\${this.state.tick}</button>\`; }
}
defineComponent('t-all', T); document.body.append(document.createElement('t-all')); window.ready = true;`;

// spike/weak-control:spike/weak-control/probe.html (15 behaviours), one component.
PAGES.probe = `
import { defineComponent, html, Component, each } from '/lib/framework.js';
class Reject extends Component {
  state = { sel: true };
  onClick() {}
  template() { return html\`<input id="reject" type="checkbox" checked="\${this.state.sel}" on-click="onClick">\`; }
}
defineComponent('p-reject', Reject);
class Deb extends Component {
  state = { q: '', tick: 0 };
  constructor(p) { super(p); this._t = setInterval(() => this.state.tick++, 15); }
  unmounted() { clearInterval(this._t); }
  onInput(e) { const v = e.target.value; clearTimeout(this._d); this._d = setTimeout(() => { this.state.q = v; }, 200); }
  template() { return html\`<input id="deb" value="\${this.state.q}" on-input="onInput"><span>\${this.state.tick}</span>\`; }
}
defineComponent('p-deb', Deb);
class Sel extends Component {
  state = { v: 'c', m: 'c', opts: ['a', 'b', 'c'] };
  template() { return html\`
    <select id="sel-plain" value="\${this.state.v}"><option value="a">a</option><option value="b">b</option><option value="c">c</option></select>
    <select id="sel-model" x-model="m">\${each(this.state.opts, o => html\`<option value="\${o}">\${o}</option>\`)}</select>\`; }
}
defineComponent('p-sel', Sel);
class Async extends Component {
  state = { ok: false, no: false };
  async onOk(e) { const v = e.target.checked; await new Promise(r => setTimeout(r, 120)); this.state.ok = v; }
  async onNo(e) { await new Promise(r => setTimeout(r, 120)); }
  template() { return html\`
    <input id="async-ok" type="checkbox" checked="\${this.state.ok}" on-change="onOk">
    <input id="async-no" type="checkbox" checked="\${this.state.no}" on-change="onNo">\`; }
}
defineComponent('p-async', Async);
class Radio extends Component {
  state = { r: 'a' };
  onChange() {}
  template() { return html\`
    <input id="ra" type="radio" name="g" value="a" checked="\${this.state.r === 'a'}" on-change="onChange">
    <input id="rb" type="radio" name="g" value="b" checked="\${this.state.r === 'b'}" on-change="onChange">\`; }
}
defineComponent('p-radio', Radio);
class Pseudo extends Component {
  state = { v: 'a', opened: 0 };
  onChange(e) { if (e.target.value === '__new') { this.state.opened++; return; } this.state.v = e.target.value; }
  template() { return html\`<select id="pseudo" value="\${this.state.v}" on-change="onChange">
    <option value="a">a</option><option value="b">b</option><option value="__new">New</option></select>\`; }
}
defineComponent('p-pseudo', Pseudo);
document.body.append(...['p-reject', 'p-deb', 'p-sel', 'p-async', 'p-radio', 'p-pseudo'].map(t => document.createElement(t)));
window.ready = true;`;

// fable-groundwork.md appendix script.
PAGES.fable = `
import { defineComponent, html, Component, memoEach, each } from '/lib/framework.js';
import '/ui/form/checkbox.js';
class T extends Component {
  state = { a1: false, a2: false, a3: false, form: false, s: 'a', b1: false, tick: 0, draft: { name: '' }, n: 10,
            pv: 'zz', e3: false, items: [{ id: 1 }], sel: {}, a5: false, r: 'a', kb: false, e1: false, dv: 'c', opts: [], xm: 'bound', w: false, xo: { name: 'bound' },
            rows: [{ id: 1, t: '' }, { id: 2, t: '' }, { id: 3, t: '' }] };
  mounted() { setTimeout(() => { this.state.opts = ['a', 'b', 'c', '__new']; }, 50); }
  async save(v) { await new Promise(r => setTimeout(r, 120)); this.state.e1 = v; }
  _plain = false;
  noop() {}
  template() { return html\`
    <div on-click="noop"><input id="a1" type="checkbox" checked="\${this.state.a1}" on-change="\${(e) => { this.state.a1 = e.target.checked; }}">
      <input id="a2" type="checkbox" x-model="a2"></div>
    <input id="a3" type="checkbox" checked="\${this.state.a3}" on-click="noop" on-change="\${(e) => { this.state.a3 = e.target.checked; }}">
    <form on-input="noop"><input id="a4" type="checkbox" x-model="form">
      <select id="g1" value="\${this.state.s}" on-change="\${(e) => { this.state.s = e.target.value; }}"><option value="a">a</option><option value="b">b</option></select></form>
    <cl-checkbox id="a7" label="unbound"></cl-checkbox>
    <div on-click="noop"><cl-checkbox id="a5" x-model="a5" label="in row"></cl-checkbox>
      <input id="ra" type="radio" name="g" value="a" x-model="r"><input id="rb" type="radio" name="g" value="b" x-model="r">
      <input id="kb" type="checkbox" x-model="kb"></div>
    <t-wrap id="o1"></t-wrap>
    <t-wrap id="w1" checked="\${this.state.w}" on-toggled="\${(e) => { this.state.w = e.detail; }}"></t-wrap>
    <input id="e1" type="checkbox" checked="\${this.state.e1}" on-change="\${(e) => { this.save(e.target.checked); }}">
    <select id="d1" value="\${this.state.dv}" on-change="\${(e) => { if (e.target.value !== '__new') this.state.dv = e.target.value; }}">\${each(this.state.opts, o => html\`<option value="\${o}">\${o}</option>\`)}</select>
    <input id="xm" x-model="xm">
    <input id="xo" x-model="xo.name"><button id="xoeq" on-click="\${() => { this.state.xo = { name: 'bound' }; }}">eq</button>
    <div>\${each(this.state.rows, r => html\`<p><input class="k" value="\${r.t}"></p>\`, r => r.id)}</div>
    <button id="rev" on-click="\${() => { this.state.rows = [...this.state.rows].reverse(); }}">rev</button>
    <input id="b1" type="checkbox" checked="\${this.state.b1}" on-click="\${(e) => { e.preventDefault(); this.state.b1 = !this.state.b1; }}">
    <button id="tick" on-click="\${() => this.state.tick++}">\${this.state.tick}</button>
    <input id="c1" value="\${this.state.draft.name}"><button id="reset" on-click="\${() => { this.state.draft = { name: '' }; }}">reset</button>
    <input id="c3" value="\${this.state.n}" on-input="\${(e) => { this.state.n = Math.min(10, Number(e.target.value) || 0); }}">
    <select id="d3" value="\${this.state.pv}" on-change="\${(e) => { if (e.target.value !== 'b') this.state.pv = e.target.value; }}"><option value="a">a</option><option value="b">b</option></select>
    <input id="e3" type="checkbox" checked="\${this.state.e3}" on-change="\${(e) => { const v = e.target.checked; setTimeout(() => { this.state.e3 = v; }, 120); }}">
    <input id="f1" type="checkbox" checked="\${this._plain}" on-change="\${(e) => { this._plain = e.target.checked; }}">
    \${memoEach(this.state.items, it => html\`<p><input id="f2" type="checkbox" checked="\${!!this.state.sel[it.id]}"
        on-change="\${(e) => { this.state.sel = { ...this.state.sel, [it.id]: e.target.checked }; }}"></p>\`, it => it.id)}\`; }
}
class Wrap extends Component {
  static props = { checked: undefined };
  chg(e) { this.dispatchEvent(new CustomEvent('toggled', { detail: e.target.checked, bubbles: true })); }
  template() { return html\`<input class="w" type="checkbox" checked="\${this.props.checked}" on-change="chg">\`; }
}
defineComponent('t-wrap', Wrap);
defineComponent('t-all', T); document.body.append(document.createElement('t-all')); window.ready = true;`;

// fable-o2o6-probe.mjs (P1-P15). Its model-filter rows went to branch model-filter-1.4 (review r4).
PAGES.o2o6 = `
window.warns = []; const w = console.warn; console.warn = (...a) => { window.warns.push(a.join(' ')); w(...a); };
import { defineComponent, html, Component } from '/lib/framework.js';
import '/ui/form/input-text.js';
import '/ui/selection/chips.js';
class T extends Component {
  state = { tick: 0, flat: '', draft: { name: '' }, xdraft: { name: '' }, n: 10, n2: 10, fn: '10', ft: 'abc',
            b1: false, b2: false, b3: true, chips: [], cname: '', cvv: '', cvvf: '', capt: '', aemu: '', n3: 10, lit: '', ime: '' };
  upper(next) { return next.toUpperCase(); }
  clamp(next, prev) { return String(Math.min(10, Number(next) || 0)); }
  trunc(next, prev) { return next.slice(0, 3); }
  digits(next, prev) { return /^\\d*$/.test(next) ? next : prev; }
  template() { return html\`
    <button id="tick" on-click="\${() => this.state.tick++}">\${this.state.tick}</button>
    <input id="c1f" value="\${this.state.flat}"><button id="resetf" on-click="\${() => { this.state.flat = ''; }}">r</button>
    <input id="c1" value="\${this.state.draft.name}"><button id="reset" on-click="\${() => { this.state.draft = { name: '' }; }}">r</button>
    <input id="c1x" x-model="xdraft.name"><button id="resetx" on-click="\${() => { this.state.xdraft = { name: '' }; }}">r</button>
    <input id="c3" value="\${this.state.n}" on-input="\${(e) => { this.state.n = Math.min(10, Number(e.target.value) || 0); }}">
    <input id="c3w" value="\${this.state.n2}" on-input="\${(e) => { this.state.n2 = Math.min(10, Number(e.target.value) || 0); e.target.value = this.state.n2; }}">
    <input id="b1" type="checkbox" checked="\${this.state.b1}" on-click="\${(e) => { e.preventDefault(); this.state.b1 = !this.state.b1; }}">
    <input id="b2" type="checkbox" checked="\${this.state.b2}" on-change="\${() => { this.state.b2 = !this.state.b2; }}">
    <input id="b3" type="checkbox" checked="\${this.state.b3}" on-change="\${(e) => { if (!e.target.checked) { e.target.checked = this.state.b3; return; } this.state.b3 = e.target.checked; }}">
    <cl-input-text id="cvv" value="\${this.state.cvv}" on-input="\${e => { this.state.cvv = (e.detail?.value || '').replace(/\\D/g, ''); }}"></cl-input-text>
    <cl-input-text id="aemu" value="\${this.state.aemu}" on-change="\${(e, v) => { const out = String(v).replace(/\\D/g, ''); this.state.aemu = out; const i = e.currentTarget.querySelector('input'); if (i.value !== out) i.value = out; }}"></cl-input-text>
    <cl-chips id="chips" x-model="chips"></cl-chips>\`; }
}
defineComponent('t-all', T); document.body.append(document.createElement('t-all'));
requestAnimationFrame(() => { window.initWarns = window.warns.slice(); window.ready = true; });`;

// f5-probe.mjs: same-task set-then-reset.
PAGES.f5 = `
import { defineComponent, Component, html } from '/lib/framework.js';
class T extends Component {
  constructor(p){ super(p); this.state = { x: '', tags: [], y: '' }; }
  add(e){ if (e.key !== 'Enter') return; this.state.x = e.target.value; this.state.tags = [...this.state.tags, this.state.x]; this.state.x = ''; }
  addY(e){ if (e.key !== 'Enter') return; this.state.tags = [...this.state.tags, this.state.y]; this.state.y = ''; }
  template(){ return html\`<input id="a" value="\${this.state.x}" on-keydown="add">
   <input id="b" value="\${this.state.y}" on-input="\${e => this.state.y = e.target.value}" on-keydown="addY">
   <p>\${this.state.tags.join(',')}</p>\`; }
}
defineComponent('t-all', T); document.body.append(document.createElement('t-all')); window.ready = true;`;

// f32-probe.mjs: radio with a dynamic value under x-model; cl-input-number number mode.
PAGES.f32 = `
import { defineComponent, Component, html, each } from '/lib/framework.js';
import '/ui/form/input-number.js';
class A extends Component {
  constructor(p){ super(p); this.state = { n: 50, top: 100, top2: 100, pick: 'b', opts: ['a','b','c'] }; }
  template(){ return html\`
    <cl-input-number id="num" x-model="n" min="10" max="100"></cl-input-number>
    <cl-input-number id="top" x-model="top" min="10" max="100"></cl-input-number>
    <cl-input-number id="top2" x-model="top2" min="10" max="100"></cl-input-number>
    \${each(this.state.opts, o => html\`<label><input type="radio" name="g" id="r-\${o}" value="\${o}" x-model="pick">\${o}</label>\`)}
    <input type="radio" name="h" id="s-a" value="a" x-model="pick"><input type="radio" name="h" id="s-b" value="b" x-model="pick">
    <button id="tick">t</button>\`; }
}
defineComponent('t-all', A); document.body.append(document.createElement('t-all')); window.ready = true;`;

// B6: cl-* form bugs on main.
PAGES.cl = `
import { defineComponent, Component, html } from '/lib/framework.js';
import '/ui/form/checkbox.js'; import '/ui/form/input-mask.js';
class T extends Component {
  state = { nb: null, ph: '', tick: 0 };
  template() { return html\`
    <cl-checkbox id="nb" x-model="nb" binary="\${false}" checkbox-value="yes" label="non-binary"></cl-checkbox>
    <cl-input-mask id="ph" x-model="ph" mask="(999) 999-9999"></cl-input-mask>
    <button id="tick" on-click="\${() => this.state.tick++}">\${this.state.tick}</button>\`; }
}
defineComponent('t-all', T); document.body.append(document.createElement('t-all')); window.ready = true;`;

// slider-probe.mjs: cl-slider and a raw range, both clamped by the parent at 50.
PAGES.slider = `
import { defineComponent, Component, html } from '/lib/framework.js'; import '/ui/form/slider.js';
class T extends Component {
  constructor(p){ super(p); this.state = { n: 50, r: 50, tick: 0 }; }
  template(){ return html\`<cl-slider id="cs" min="0" max="100" value="\${this.state.n}" on-change="\${e => { this.state.n = Math.min(50, e.detail.value); }}"></cl-slider>
   <input id="rr" type="range" min="0" max="100" value="\${this.state.r}" on-input="\${e => { this.state.r = Math.min(50, Number(e.target.value)); }}">
   <button id="t" on-click="\${() => this.state.tick++}">\${this.state.tick}</button>\`; }
}
defineComponent('t-all', T); document.body.append(document.createElement('t-all')); window.ready = true;`;

// C5 (review r2, owner ECHO3): cl-input-text has no focus guard - a synchronous
// write-back is the rule. A component's props commit at the next frame from the latest
// state (measured: not within microtasks), so keys that span frames all land.
PAGES.c5 = `
import { defineComponent, Component, html } from '/lib/framework.js';
import '/ui/form/input-text.js'; import '/ui/form/calendar.js'; import '/ui/form/input-mask.js';
class T extends Component {
  state = { fast: '', ent: '', esc: '', cal: '', tick: 0 };
  clear(e) { if (e.key === 'Enter' || e.key === 'Escape') this.state[e.currentTarget.id] = ''; }
  template() { return html\`
    <cl-input-text id="fast" x-model="fast"></cl-input-text>
    <cl-input-text id="ent" x-model="ent" on-keydown="clear"></cl-input-text>
    <cl-input-text id="esc" x-model="esc" on-keydown="clear"></cl-input-text>
    <cl-calendar id="cal" x-model="cal"></cl-calendar>
    <button id="tick" on-click="\${() => this.state.tick++}">\${this.state.tick}</button>\`; }
}
defineComponent('t-all', T); document.body.append(document.createElement('t-all')); window.ready = true;`;

// Review r2 C5 follow-up (owner: "a one off and not a pattern of x-model concurrency
// issues"): every text-like field under x-model, an Enter handler clearing state while
// the field is focused. The browser fires a native change right after that keydown, in
// the same task, before the page's write reaches a component (next frame).
const ENTER_FIELDS = [
  ['n-text', 'input', '<input id="n-text" x-model="v_n_text" on-keydown="clear">'],
  ['n-val', 'input', '<input id="n-val" value="\${this.state.v_n_val}" on-input="\${e => { this.state.v_n_val = e.target.value; }}" on-keydown="clear">'],
  ['c-text', 'cl-input-text input', '<cl-input-text id="c-text" x-model="v_c_text" on-keydown="clear"></cl-input-text>'],
  ['c-pass', 'cl-input-password input', '<cl-input-password id="c-pass" x-model="v_c_pass" on-keydown="clear"></cl-input-password>'],
  ['c-search', 'cl-input-search input', '<cl-input-search id="c-search" x-model="v_c_search" on-keydown="clear"></cl-input-search>'],
  ['c-num', 'cl-input-number input', '<cl-input-number id="c-num" mode="string" x-model="v_c_num" on-keydown="clear"></cl-input-number>'],
  ['c-mask', 'cl-input-mask input', '<cl-input-mask id="c-mask" mask="999" x-model="v_c_mask" on-keydown="clear"></cl-input-mask>'],
  ['c-auto', 'cl-autocomplete input', '<cl-autocomplete id="c-auto" delay="\${0}" x-model="v_c_auto" on-keydown="clear"></cl-autocomplete>'],
];
PAGES.enter = `
import { defineComponent, Component, html } from '/lib/framework.js';
import '/ui/form/input-text.js'; import '/ui/form/input-password.js'; import '/ui/form/input-search.js';
import '/ui/form/input-number.js'; import '/ui/form/input-mask.js'; import '/ui/selection/autocomplete.js';
class T extends Component {
  state = { ${ENTER_FIELDS.map(([id]) => `v_${id.replace('-', '_')}: ''`).join(', ')}, tick: 0 };
  clear(e) { if (e.key === 'Enter') this.state['v_' + e.currentTarget.id.replace('-', '_')] = ''; }
  template() { return html\`${ENTER_FIELDS.map(f => f[2]).join('\n')}
    <button id="tick" on-click="\${() => this.state.tick++}">\${this.state.tick}</button>\`; }
}
defineComponent('t-all', T); document.body.append(document.createElement('t-all')); window.ready = true;`;

// Review r6 step 4.6b: the Enter race measured on the two fields that still re-emit the
// native change (their handleChange). The page clears its state on a key - which key is
// window.mode - or from a submit button. A textarea has no Enter commit, so the page
// prevents the newline, as a page that submits on Enter does.
PAGES.enter2 = `
import { defineComponent, Component, html } from '/lib/framework.js';
import '/ui/form/textarea.js'; import '/ui/form/code-editor.js';
window.mode = 'enter';
class T extends Component {
  state = { ta: '', ce: '', tick: 0 };
  clear(e) {
    const k = e.currentTarget.id, m = window.mode;
    if (e.key === 'Enter' && (m === 'ctrl') === e.ctrlKey && (m === 'enter' || m === 'ctrl')) { e.preventDefault(); this.state[k] = ''; }
    else if (m === 'tab' && e.key === 'Tab') this.state[k] = '';
  }
  template() { return html\`
    <cl-textarea id="ta" x-model="ta" on-keydown="clear"></cl-textarea>
    <cl-code-editor id="ce" x-model="ce" on-keydown="clear"></cl-code-editor>
    <button id="submit-ta" on-click="\${() => { this.state.ta = ''; }}">s</button>
    <button id="submit-ce" on-click="\${() => { this.state.ce = ''; }}">s</button>
    <button id="tick" on-click="\${() => this.state.tick++}">\${this.state.tick}</button>\`; }
}
defineComponent('t-all', T); document.body.append(document.createElement('t-all')); window.ready = true;`;

// blur8 (review r8, Q-BLUR): the blur re-emit on the three fields that get it. f*: the change
// listener writes digits into the inner field and its state (1.2's blur correction); t*: x-model,
// the page clears its state in a Tab keydown (the race round 6 step 4.6b removed); x*: x-model,
// no listener (counts the changes a blur adds).
PAGES.blur8 = `
import { defineComponent, Component, html } from '/lib/framework.js';
import '/ui/form/input-text.js'; import '/ui/form/input-password.js'; import '/ui/form/textarea.js';
window.changes = {};
class T extends Component {
  state = { ftx: '', fpw: '', fta: '', ttx: '', tpw: '', tta: '', xtx: '', tick: 0 };
  fix(e) { const el = e.currentTarget, out = String(e.detail.value).replace(/[^0-9]/g, '');
    if (out !== e.detail.value) el.querySelector('input, textarea').value = out; this.state[el.id] = out; }
  clear(e) { if (e.key === 'Tab') this.state[e.currentTarget.id] = ''; }
  template() { return html\`
    <cl-input-text id="ftx" value="\${this.state.ftx}" on-change="fix"></cl-input-text>
    <cl-input-password id="fpw" value="\${this.state.fpw}" on-change="fix"></cl-input-password>
    <cl-textarea id="fta" value="\${this.state.fta}" on-change="fix"></cl-textarea>
    <cl-input-text id="ttx" x-model="ttx" on-keydown="clear"></cl-input-text>
    <cl-input-password id="tpw" x-model="tpw" on-keydown="clear"></cl-input-password>
    <cl-textarea id="tta" x-model="tta" on-keydown="clear"></cl-textarea>
    <cl-input-text id="xtx" x-model="xtx"></cl-input-text>
    <button id="tick" on-click="\${() => this.state.tick++}">\${this.state.tick}</button>\`; }
}
defineComponent('t-all', T); document.body.append(document.createElement('t-all'));
document.addEventListener('change', e => { if (e instanceof CustomEvent && e.target.id) window.changes[e.target.id] = (window.changes[e.target.id] || 0) + 1; }, true);
window.ready = true;`;

// Review r6 step 4.7: cl-input-mask under the O3 shape, with real keys (synthetic input
// events do not drive the mask). The page rejects the completed value in its change
// listener - which arrives on blur - and either writes the inner field or calls reset('value').
PAGES.mask6 = `
import { defineComponent, Component, html } from '/lib/framework.js';
import '/ui/form/input-mask.js';
window.recipe = 'write';
class T extends Component {
  state = { m: '', ac: '', held: '1-2', ph: '(123) 4', tick: 0 };
  keep(e) { window.keeps = [...(window.keeps || []), e.detail.value]; e.currentTarget.reset('value'); }
  reject(e) { if (window.recipe === 'reset') e.currentTarget.reset('value'); else e.currentTarget.querySelector('input').value = ''; }
  template() { return html\`
    <cl-input-mask id="m" mask="9-9" value="\${this.state.m}" on-change="reject"></cl-input-mask>
    <cl-input-mask id="ac" mask="9-9" auto-clear="\${true}" x-model="ac"></cl-input-mask>
    <cl-input-mask id="held" mask="9-9" required="\${true}" value="\${this.state.held}" on-change="keep"></cl-input-mask>
    <cl-input-mask id="ph" mask="(999) 9" x-model="ph" on-input="\${e => { if (e.detail) (window.phIn ||= []).push(e.detail.value); }}"></cl-input-mask>
    <button id="tick" on-click="\${() => this.state.tick++}">\${this.state.tick}</button>\`; }
}
defineComponent('t-all', T); document.body.append(document.createElement('t-all')); window.ready = true;`;

// adopt7 (review r7, D-ADOPT): each field's change listener rejects or rewrites what was
// typed (triage/2026-12-03-v1x-review-r7/probes/measure/adopt-probe-a.mjs). The rows reload
// the page each (h.adopt), and read the events at a document capture listener.
PAGES.adopt7 = `
import { defineComponent, Component, html } from '/lib/framework.js';
import '/ui/form/input-text.js'; import '/ui/form/input-password.js'; import '/ui/form/input-search.js';
import '/ui/form/textarea.js'; import '/ui/form/otp.js'; import '/ui/form/code-editor.js'; import '/ui/form/input-mask.js';
window.log = []; window.mode = 'correct';
const field = el => el.tagName === 'CL-OTP' ? null : el.querySelector('input, textarea');
const read = el => el.tagName === 'CL-OTP' ? [...el.querySelectorAll('.otp-box')].map(b => b.value).join('') : field(el).value;
const write = (el, v) => { if (el.tagName === 'CL-OTP') { const b = [...el.querySelectorAll('.otp-box')]; b.forEach((x, i) => { x.value = v[i] || ''; }); } else field(el).value = v; };
// The page's rule per field: typed -> accepted text
const rules = {
  t1: t => t.toLowerCase(),                 // pattern ^[a-z]*$, page lowercases
  t2: t => t.includes('x') ? '' : t,         // required, page refuses 'x' by emptying
  pw: t => t.slice(0, 3),                    // maxlength 3, page truncates
  s1: t => t.replace(/[0-9]/g, ''),          // page strips digits
  s2: t => t.replace(/[0-9]/g, ''),
  ta: t => t.replace(/\\n/g, ' '),          // autoresize rows=1, page refuses newlines
  otp: t => t.replace(/9/g, ''),             // page refuses 9 (the box is emptied)
  ce: t => t.toUpperCase(),
  m: t => '',                                // mask 9-9 required, page refuses the completed value
};
class T extends Component {
  state = { t1: '', t2: '', t4: '', t5: '', pw: '', s1: '', s2: '', ta: '', otp: '', ce: '', m: '', m2: '', tick: 0 };
  // mode correct: write the field and store the accepted text; recipe: store the accepted text, then reset('value') (docs/componentlib.md); keep: reset('value') only
  reject(e) {
    const el = e.currentTarget, id = el.id, typed = e.detail.value;
    const out = rules[id](typed);
    if (window.mode === 'recipe') { this.state[id] = out; el.reset('value'); return; }
    if (window.mode === 'keep') { el.reset('value'); return; }
    if (out !== typed) write(el, out);
    this.state[id] = out;
  }
  // a page whose input listener writes the field (lowercase), with no change listener
  lowerOnInput(e) { const f = e.currentTarget.querySelector('input'); const lo = f.value.toLowerCase(); if (lo !== f.value) f.value = lo; }
  seeState(e) { window.log.push({ ev: 'seen', id: 't5', detail: e.detail.value, page: this.state.t5 }); }
  template() { return html\`
    <cl-input-text id="t1" pattern="^[a-z]*$" value="\${this.state.t1}" on-change="reject"></cl-input-text>
    <cl-input-text id="t2" required="\${true}" value="\${this.state.t2}" on-change="reject"></cl-input-text>
    <cl-input-text id="t4" value="\${this.state.t4}" on-input="lowerOnInput"></cl-input-text>
    <cl-input-text id="t5" x-model="t5" on-input="seeState"></cl-input-text>
    <cl-input-password id="pw" maxlength="\${3}" value="\${this.state.pw}" on-change="reject"></cl-input-password>
    <cl-input-search id="s1" debounce="\${100}" suggestions="\${['apple', 'apricot', 'cherry']}" value="\${this.state.s1}" on-change="reject"></cl-input-search>
    <cl-input-search id="s2" debounce="\${100}" suggestions="\${['apple', 'apricot', 'cherry']}" value="\${this.state.s2}" on-change="reject"></cl-input-search>
    <cl-textarea id="ta" rows="\${1}" autoresize="\${true}" value="\${this.state.ta}" on-change="reject"></cl-textarea>
    <cl-otp id="otp" length="\${4}" value="\${this.state.otp}" on-change="reject"></cl-otp>
    <cl-code-editor id="ce" value="\${this.state.ce}" on-change="reject"></cl-code-editor>
    <cl-input-mask id="m" mask="9-9" required="\${true}" value="\${this.state.m}" on-change="reject"></cl-input-mask>
    <cl-input-mask id="m2" mask="9-9" auto-clear="\${true}" x-model="m2"></cl-input-mask>
    <button id="tick" on-click="\${() => this.state.tick++}">\${this.state.tick}</button>\`; }
}
defineComponent('t-all', T); document.body.append(document.createElement('t-all'));
for (const name of ['input', 'change', 'search', 'complete']) document.addEventListener(name, e => {
  if (!(e instanceof CustomEvent)) return;
  const el = e.target.closest('[id]'); if (el) window.log.push({ ev: name, id: el.id, detail: e.detail && e.detail.value });
}, true);
// [event names] -> the details sent for id, in order
window.evs = (id, name) => window.log.filter(x => x.id === id && x.ev === name).map(x => x.detail);
window.asnap = (id) => {
  const el = document.getElementById(id), ta = el.querySelector('textarea');
  return { field: read(el), internalError: el.state.internalError, showSuggestions: el.state.showSuggestions, height: ta && ta.style.height };
};
window.ready = true;`;

// ---------------------------------------------------------------------------
// Rows. run(h) returns `got`; the row passes when got equals want.

const ROWS = [];
const row = (page, id, kind, want, run, note) => ROWS.push({ page, id, kind, want, run, note });

// --- o1 (measure-o1.md) -------------------------------------------------------
row('o1', 'A1', 'regress', [true, true], async h => { await h.click('#a1'); await wait(40); return [await h.chk('#a1'), await h.st('a1')]; },
    '<div on-click> > checkbox checked + on-change (Fg A1; the injected spike reconcile must fail this)');
row('o1', 'A2', 'regress', [true, true], async h => { await h.click('#a2'); await wait(40); return [await h.chk('#a2'), await h.st('a2')]; }, '<div on-click> > x-model checkbox');
row('o1', 'A3', 'regress', [true, true], async h => { await h.click('#a3'); await wait(40); return [await h.chk('#a3'), await h.st('a3')]; }, 'own non-writing on-click + on-change');
row('o1', 'A5', 'regress', [true, true], async h => { await h.click('#a5 label'); await wait(60); return [await h.chk('#a5 input'), await h.st('a5')]; }, '<div on-click> > <cl-checkbox x-model>');
row('o1', 'A7', 'regress', true, async h => { await h.click('#a7 label'); await wait(60); return h.chk('#a7 input'); }, 'bare <cl-checkbox label>');
row('o1', 'A7h', 'regress', [true, true], async h => { await h.click('#a7h label'); await wait(60); return [await h.chk('#a7h input'), await h.st('seen')]; }, '<cl-checkbox on-change>, nothing bound');
row('o1', 'A7r', 'regress', true, async h => { await h.click('#a7r label'); await wait(60); return h.chk('#a7r input'); }, 'bare cl-checkbox inside <div on-click>');
row('o1', 'O1', 'regress', true, async h => { await h.click('#o1 .w'); await wait(40); return h.chk('#o1 .w'); }, 'own wrapper, checked not passed');
row('o1', 'W1', 'regress', [true, true, [true]], async h => {
    await h.spyChecked('#w1 .w'); await h.click('#w1 .w'); await wait(60);
    return [await h.chk('#w1 .w'), await h.st('w'), await h.p.evaluate(() => window.writes)];
}, 'wrapper answered by parent, + the inner .checked write count (B1 must not port the spike equality guard)');
row('o1', 'F1', 'regress', [true, true], async h => { await h.click('#f1'); await wait(40); return [await h.chk('#f1'), await h.p.evaluate(() => document.querySelector('t-all')._plain)]; }, 'checked bound to a plain field');
row('o1', 'F2', 'regress', [true, true], async h => { await h.click('#f2'); await wait(40); return [await h.chk('#f2'), await h.p.evaluate(() => !!document.querySelector('t-all').state.sel[1])]; }, 'memoEach row, key omits selection');
row('o1', 'E1', 'regress', [true, true], async h => { await h.click('#e1'); await wait(30); const mid = await h.chk('#e1'); await wait(250); return [mid, await h.chk('#e1')]; }, 'async save, promise not returned');
row('o1', 'E3', 'regress', [true, true], async h => { await h.click('#e3'); await wait(30); const mid = await h.chk('#e3'); await wait(250); return [mid, await h.chk('#e3')]; }, 'write deferred by setTimeout');
row('o1', 'H1', 'regress', [true, false], async h => { await h.click('#h1'); await wait(40); return [await h.chk('#h1'), await h.st('h1')]; }, 'bound, no handler, in a handled row: main leaves [true,false]');
row('o1', 'R1', 'known', 'dom==state', async h => { await h.click('#r1'); await wait(40); return h.domEqState('#r1', 'r1'); }, 'on-change refuses: sibling recipe:R1');
row('o1', 'R1c', 'known', 'dom==state', async h => { await h.click('#r1c'); await wait(40); return h.domEqState('#r1c', 'r1c'); }, 'on-click refuses, no preventDefault: sibling recipe:R1');
row('o1', 'R2', 'known', [true, false, 'a'], async h => { await h.click('#rb'); await wait(40); return [await h.chk('#ra'), await h.chk('#rb'), await h.st('rr')]; }, 'radio on-change refuses: sibling recipe:R2');
row('o1', 'R3', 'known', 'dom==state', async h => { await h.click('#r3'); await wait(280); return h.domEqState('#r3', 'r3'); }, 'async on-change refuses after 120 ms: siblings recipe:B7-2/B7-3');
row('o1', 'R4', 'known', 'dom==state', async h => { await h.click('#r4 label'); await wait(60); return h.domEqState('#r4 input', 'r4'); }, 'parent refuses <cl-checkbox>: no recipe (B7 "Not covered", release-noted)');
row('o1', 'R5', 'known', 'dom==state', async h => { await h.click('#r5'); await wait(40); return h.domEqState('#r5', 'r5'); }, 'R1 + unrelated host dispatch: sibling recipe:R5');
row('o1', 'S1', 'regress', [[false, true, true, true, true, false], [1, 2, 3, 4]], async h => {
    await h.click(sc(1)); await h.p.keyboard.down('Shift'); await h.click(sc(4)); await h.p.keyboard.up('Shift'); await wait(60); return h.queue();
}, 'mrepo queue: click row 1, shift-click row 4');
row('o1', 'S2', 'regress', [[false, true, true, true, true, false], [1, 2, 3, 4]], async h => {
    await h.p.keyboard.down('Shift'); await h.click(sc(2)); await h.p.keyboard.up('Shift'); await wait(60); return h.queue();
}, 'then shift-click row 2, already in range (the original trigger)');
function sc(n) { return `#queue .qi:nth-child(${n + 1}) .sc`; }

// --- recipe (B7) ----------------------------------------------------------------
row('recipe', 'R1', 'recipe', [true, true], async h => { await h.click('#r1'); await wait(40); return [await h.chk('#r1'), await h.st('r1')]; }, '(1) refuse = preventDefault in on-click');
row('recipe', 'R2', 'recipe', [true, false, 'a'], async h => { await h.click('#rb'); await wait(40); return [await h.chk('#ra'), await h.chk('#rb'), await h.st('rr')]; }, '(1) on a radio');
row('recipe', 'R5', 'recipe', [true, true], async h => { await h.click('#r5'); await wait(40); return [await h.chk('#r5'), await h.st('r5')]; }, '(1) with an unrelated host dispatch');
row('recipe', 'B7-2', 'recipe', [false, false, true, true], async h => {
    await h.click('#def'); await wait(30); const mid = [await h.chk('#def'), await h.st('def')]; await wait(250); return [...mid, await h.chk('#def'), await h.st('def')];
}, '(2) deferred accept: preventDefault, await, write state [dom,state mid; dom,state end]');
row('recipe', 'B7-3', 'recipe', [false, false, true, true], async h => {
    await h.click('#rev'); await wait(30); const mid = [await h.chk('#rev'), await h.st('rev')]; await wait(250); return [...mid, await h.chk('#rev'), await h.st('rev')];
}, '(3) accept, then revert state when the await refuses [dom,state mid; dom,state end]');
row('recipe', 'B7-4', 'recipe', ['a', 'a'], async h => { await h.p.select('#pv', '__new'); await wait(60); return [await h.val('#pv'), await h.st('pv')]; },
    '(4) select pseudo-option: write e.target.value back in the handler');

// --- refuse (refuse-probe.mjs) --------------------------------------------------
row('refuse', 'RF1', 'recipe', { dom: [true, false, true], st: [true, false, true] }, async h => {
    await h.click('#a'); await h.click('#b'); await h.click('#x'); await wait(60); return h.p.evaluate(() => window.snap());
}, '(1) under an ancestor on-click, conditional, and on x-model: refusing clicks');
row('refuse', 'RF2', 'recipe', { dom: [true, false, true], st: [true, false, true] }, async h => { await h.click('#t'); await wait(60); return h.p.evaluate(() => window.snap()); }, 'then an unrelated re-render');
row('refuse', 'RF3', 'regress', [true, true], async h => {
    await h.p.evaluate(() => { document.querySelector('t-all').state.allowB = true; }); await wait(30); await h.click('#b'); await wait(60);
    const s = await h.p.evaluate(() => window.snap()); return [s.dom[1], s.st[1]];
}, 'the conditional recipe accepts when allowed [dom,state of b]');

// --- probe (spike probe.html) ---------------------------------------------------
row('probe', 'reject', 'known', true, async h => { await h.click('#reject'); await wait(60); return h.chk('#reject'); }, 'R1c shape: sibling recipe:R1');
row('probe', 'race-mid', 'fix:B1', 'hello world', async h => {
    await h.click('#deb'); await h.p.keyboard.type('hello world', { delay: 30 }); const mid = await h.val('#deb'); h.mem.raceAfter = (await wait(400), await h.val('#deb')); return mid;
}, 'typing race: debounced write, template re-renders every 15 ms (REL check)');
row('probe', 'race-end', 'fix:B1', 'hello world', async h => h.mem.raceAfter, 'typing race: after the debounce');
row('probe', 'sel-plain', 'fix:B3', 'c', async h => h.val('#sel-plain'), 'select value= starts on its bound option');
row('probe', 'sel-model', 'fix:B3', 'c', async h => h.val('#sel-model'), 'select x-model + each() starts on its bound option (REL check)');
row('probe', 'async-ok', 'regress', ['steady', true], async h => {
    await h.p.evaluate(() => { window.samples = []; const el = document.getElementById('async-ok'); window._iv = setInterval(() => window.samples.push(el.checked), 10); });
    await h.click('#async-ok'); await wait(250);
    const s = await h.p.evaluate(() => { clearInterval(window._iv); return window.samples; });
    return [s.includes(false) && s.indexOf(false) > 0 ? 'flickered' : 'steady', await h.chk('#async-ok')];
}, 'async toggle commits after an await, never flips back');
row('probe', 'async-no-mid', 'regress', true, async h => { await h.click('#async-no'); await wait(30); const d = await h.chk('#async-no'); await wait(200); return d; }, 'async refused: shows the choice during the await');
row('probe', 'async-no-end', 'known', false, async h => h.chk('#async-no'), 'async refused: reverts after the await - R3 shape: sibling recipe:B7-3');
row('probe', 'radio', 'known', [true, false], async h => { await h.click('#rb'); await wait(60); return [await h.chk('#ra'), await h.chk('#rb')]; }, 'R2 shape: sibling recipe:R2');
row('probe', 'pseudo', 'known', 'a', async h => { await h.p.select('#pseudo', '__new'); await wait(60); return h.val('#pseudo'); }, 'select pseudo-option, no write-back: sibling recipe:B7-4');

// --- fable (fable-groundwork.md appendix) ----------------------------------------
const fr = (id, kind, want, run, note) => row('fable', id, kind, want, run, note);
fr('A1', 'regress', [true, true], async h => { await h.click('#a1'); await wait(40); return [await h.chk('#a1'), await h.st('a1')]; }, 'on-change checkbox under an ancestor on-click');
fr('A2', 'regress', [true, true], async h => { await h.click('#a2'); await wait(40); return [await h.chk('#a2'), await h.st('a2')]; }, 'x-model checkbox under an ancestor on-click');
fr('A3', 'regress', [true, true], async h => { await h.click('#a3'); await wait(40); return [await h.chk('#a3'), await h.st('a3')]; }, 'own non-writing on-click + on-change');
fr('A4', 'regress', [true, true], async h => { await h.click('#a4'); await wait(40); return [await h.chk('#a4'), await h.st('form')]; }, 'x-model checkbox inside <form on-input>');
fr('G1', 'regress', ['b', 'b'], async h => { await h.p.focus('#g1'); await h.p.keyboard.press('ArrowDown'); await wait(40); return [await h.val('#g1'), await h.st('s')]; }, 'on-change select inside <form on-input>, keyboard');
fr('A7', 'regress', true, async h => { await h.click('#a7 label'); await wait(60); return h.chk('#a7 input'); }, '<cl-checkbox> with nothing bound');
fr('B1', 'regress', [true, true], async h => { await h.click('#b1'); await wait(40); await h.click('#tick'); await wait(60); return [await h.chk('#b1'), await h.st('b1')]; }, 'preventDefault + state write, then an unrelated re-render');
fr('C1', 'fix:B1', 'draft', async h => { await h.click('#c1'); await h.p.keyboard.type('draft'); await h.click('#reset'); await wait(60); return h.val('#c1'); },
   'NAMED CHANGE (P2): no-handler field, reset replaces the object with an equal value; main "" - release-noted');
fr('C3', 'fix:B1', ['105', 10], async h => { await h.click('#c3', { clickCount: 3 }); await h.p.keyboard.type('105'); await h.click('#tick'); await wait(60); return [await h.val('#c3'), await h.st('n')]; },
   'NAMED CHANGE (P4): value= + on-input clamp to the same value, then a re-render; main ["10",10] - release-noted');
fr('D3', 'known', ['zz', 'zz'], async h => { await h.p.select('#d3', 'b'); await wait(60); return [await h.val('#d3'), await h.st('pv')]; }, 'select bound to a value with no option; handler rejects (broken on both): recipe:B7-4');
fr('E3', 'regress', [true, true], async h => { await h.click('#e3'); await wait(30); const mid = await h.chk('#e3'); await wait(250); return [mid, await h.chk('#e3')]; }, 'write deferred by setTimeout');
fr('F1', 'regress', [true, true], async h => { await h.click('#f1'); await wait(40); return [await h.chk('#f1'), await h.p.evaluate(() => document.querySelector('t-all')._plain)]; }, 'checked bound to a plain field');
fr('F2', 'regress', [true, true], async h => { await h.click('#f2'); await wait(40); return [await h.chk('#f2'), await h.p.evaluate(() => !!document.querySelector('t-all').state.sel[1])]; }, 'memoEach row, key omits selection');
fr('A5', 'regress', [true, true], async h => { await h.click('#a5 label'); await wait(60); return [await h.chk('#a5 input'), await h.st('a5')]; }, '<cl-checkbox x-model> under an ancestor on-click');
fr('G2', 'regress', [false, true, 'b'], async h => { await h.click('#rb'); await wait(40); return [await h.chk('#ra'), await h.chk('#rb'), await h.st('r')]; }, 'x-model radios under an ancestor on-click');
fr('G5', 'regress', [true, true], async h => { await h.p.focus('#kb'); await h.p.keyboard.press('Space'); await wait(40); return [await h.chk('#kb'), await h.st('kb')]; }, 'x-model checkbox under an ancestor on-click, Space key');
fr('G4', 'regress', [false, false], async h => { await h.p.evaluate(() => { document.getElementById('a2').click(); }); await wait(40); return [await h.chk('#a2'), await h.st('a2')]; }, 'A2 again via el.click() from script (on purpose)');
fr('O1', 'regress', true, async h => { await h.click('#o1 .w'); await wait(40); return h.chk('#o1 .w'); }, 'own wrapper, checked prop not passed');
fr('W1', 'regress', [true, true, [true]], async h => {
    await h.spyChecked('#w1 .w'); await h.click('#w1 .w'); await wait(60); return [await h.chk('#w1 .w'), await h.st('w'), await h.p.evaluate(() => window.writes)];
}, 'wrapper answered by its parent + inner .checked write count');
fr('E1', 'regress', [true, true], async h => { await h.click('#e1'); await wait(30); const mid = await h.chk('#e1'); await wait(250); return [mid, await h.chk('#e1')]; }, 'async save, promise not returned');
fr('D1', 'regress', ['c', 'c'], async h => { const a = await h.val('#d1'); await h.click('#tick'); await wait(60); return [a, await h.val('#d1')]; }, 'select bound "c", each() options arrive at 50 ms (Fg D1)');
fr('D2', 'known', ['c', 'c'], async h => { await h.p.evaluate(() => { document.querySelector('t-all').state.dv = 'c'; }); await h.p.select('#d1', '__new'); await wait(60); return [await h.val('#d1'), await h.st('dv')]; }, 'pseudo-option the handler rejects (broken on both): recipe:B7-4');
fr('X1', 'regress', 'typed-no-event', async h => { await h.p.evaluate(() => { document.getElementById('xm').value = 'typed-no-event'; }); await h.click('#tick'); await wait(60); return h.val('#xm'); }, 'x-model field changed with no event, then a re-render');
fr('X2', 'regress', 'bound', async h => { await h.p.evaluate(() => { document.getElementById('xo').value = 'typed-no-event'; }); await h.click('#xoeq'); await wait(60); return h.val('#xo'); },
   'x-model field changed with no event, then its state replaced by an equal object - main rewrites it; rule 1 is raw value= only, x-model unchanged');
fr('K1', 'fix:B1', ['', '', 'draft'], async h => { await h.click('.k'); await h.p.keyboard.type('draft'); await h.click('#rev'); await wait(60); return h.p.$$eval('.k', a => a.map(i => i.value)); },
   'NAMED CHANGE (improvement): a typed draft moves with its keyed row; main ["","",""]');

// --- o2o6 (fable-o2o6-probe.mjs) -------------------------------------------------
const pr = (id, kind, want, run, note) => row('o2o6', id, kind, want, run, note);
pr('P1', 'fix:B1', ['draft', 'draft'], async h => { await h.typeIn('#c1f', 'draft'); await h.click('#resetf'); await wait(60); const a = await h.val('#c1f'); await h.tick(); return [a, await h.val('#c1f')]; },
   'NAMED CHANGE: no handler, reset assigns an equal primitive; main ["draft",""] - release-noted (G1 shape)');
pr('P2', 'fix:B1', 'draft', async h => { await h.typeIn('#c1', 'draft'); await h.click('#reset'); await wait(60); return h.val('#c1'); }, 'NAMED CHANGE: no handler, reset replaces the object; main ""');
pr('P3', 'regress', ['', ''], async h => { await h.typeIn('#c1x', 'draft'); await h.click('#resetx'); await wait(60); return [await h.val('#c1x'), await h.p.evaluate(() => document.querySelector('t-all').state.xdraft.name)]; }, 'the same as x-model');
pr('P4', 'fix:B1', ['105', '105', 10], async h => { await h.typeIn('#c3', '105', true); const a = await h.val('#c3'); await h.tick(); return [a, await h.val('#c3'), await h.st('n')]; },
   'NAMED CHANGE: value= + on-input clamp; main ["105","10",10] - release-noted (G1 shape)');
pr('P5', 'regress', ['10', '10', 10], async h => { await h.typeIn('#c3w', '105', true); const a = await h.val('#c3w'); await h.tick(); return [a, await h.val('#c3w'), await h.st('n2')]; }, 'P4 with the one-line fix e.target.value = ...');
pr('P8', 'regress', [[false, true], [true, true], [true, false]], async h => {
    await h.click('#b1'); await wait(40); const a = [await h.chk('#b1'), await h.st('b1')]; await h.tick(); const b = [await h.chk('#b1'), await h.st('b1')];
    await h.click('#b1'); await wait(40); return [a, b, [await h.chk('#b1'), await h.st('b1')]];
}, 'checkbox preventDefault + state toggle: wrong until a re-render on 1.2, unchanged in 1.3 (rule 1 is off checked)');
pr('P9', 'regress', [[true, true], [false, false]], async h => {
    await h.click('#b2'); await wait(40); const a = [await h.chk('#b2'), await h.st('b2')]; await h.click('#b2'); await wait(40); return [a, [await h.chk('#b2'), await h.st('b2')]];
}, 'on-change toggles state, no preventDefault');
pr('P9b', 'regress', [[true, true], [true, true]], async h => {
    await h.click('#b3'); await wait(40); const a = [await h.chk('#b3'), await h.st('b3')]; await h.tick(); return [a, [await h.chk('#b3'), await h.st('b3')]];
}, 'on-change veto writes e.target.checked back');
// P11 and P13 at forced timings (review r6 step 4.8): typed with no delay, the row passed only
// when every key landed before the frame that delivers the page's value (49 of 160 Chrome runs
// lost that race at 1eba7fe). Each now runs with a frame between the last two keys, and with all
// keys inserted in one task (reviews/perf-p13-probes/p13-trace.mjs), from a cleared field.
// P11 with a frame before the rejected key is known: the page filters in on-input and never
// writes the field, so its value equals the one already delivered and no render writes the
// field (the G1 shape, as P4; v1.2.0 shows ["12a","12","12a"] at both timings). The adopt
// (O3) needs a write to the field to take.
const clearField = async (h, id, key) => { await h.p.evaluate((id, key) => { document.querySelector('t-all').state[key] = ''; document.getElementById(id).reset?.(); }, id, key); await wait(80); };
const splitKeys = async (h, sel, head, tail) => {
    await h.click(sel, { clickCount: 3 }); await h.p.keyboard.type(head);
    await h.p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))); await h.p.keyboard.type(tail); await wait(40);
};
const sameTask = async (h, sel, text) => {
    await h.click(sel, { clickCount: 3 });
    await h.p.evaluate((text) => { for (const ch of text) document.execCommand('insertText', false, ch); }, text); await wait(40);
};
for (const [suffix, how] of [['', 'a frame between the last two keys'], ['s', 'every key in one task']]) {
    pr(`P11${suffix}`, suffix ? 'regress' : 'known', ['12', '12', '12'], async h => {
        await clearField(h, 'cvv', 'cvv');
        if (suffix) await sameTask(h, '#cvv input', '12a'); else await splitKeys(h, '#cvv input', '12', 'a');
        const a = [await h.val('#cvv input'), await h.st('cvv')]; await h.tick(); await h.tick(); return [...a, await h.val('#cvv input')];
    }, `checkout shape without model-filter, ${how}: the parent's corrected value replaces the typed text (cl-input-text value is a linked() field)`);
    pr(`P13${suffix}`, 'regress', ['1', '1', '1'], async h => {
        await clearField(h, 'aemu', 'aemu');
        if (suffix) await sameTask(h, '#aemu input', '1a'); else await splitKeys(h, '#aemu input', '1', 'a');
        await h.p.keyboard.press('Tab'); await wait(100);
        const a = [await h.val('#aemu input'), await h.st('aemu')]; await h.tick();
        return [...a, await h.val('#aemu input')];
    }, `parent filters in the change listener and writes the inner field, ${how}: [field, page] after Tab-away, field after a re-render - corrected on blur, as 1.2 (review r8 Q-BLUR)`);
}
pr('P15', 'regress', ['', '', '["a","b"]'], async h => {
    await h.click('#chips input'); await h.p.keyboard.sendCharacter('a,b,'); await wait(80);
    return [await h.val('#chips input'), await h.p.evaluate(() => document.getElementById('chips').state.inputValue), await h.p.evaluate(() => JSON.stringify(document.querySelector('t-all').state.chips))];
}, 'cl-chips: one input event inserting a,b, (B5: red on the B1 build, M2 exception)');


// --- f5 ----------------------------------------------------------------------
row('f5', 'F5a', 'fix:B1', 'newtag', async h => { await h.click('#a'); await h.p.keyboard.type('newtag'); await h.p.keyboard.press('Enter'); await wait(60); return h.val('#a'); },
    'NAMED CHANGE (B2, owner: named change): same-task set-then-reset with no on-input keeps the typed text; main ""; fix: e.target.value = \'\'');
row('f5', 'F5b', 'regress', ['', 'newtag,other'], async h => { await h.click('#b'); await h.p.keyboard.type('other'); await h.p.keyboard.press('Enter'); await wait(60); return [await h.val('#b'), await h.p.evaluate(() => document.querySelector('t-all').state.tags.join(','))]; },
    'with on-input writing the bound key: the field clears');

// --- f32 (B6) ------------------------------------------------------------------
const radios = (h, ids) => h.p.evaluate(ids => ids.map(i => document.getElementById(i).checked), ids);
row('f32', 'F32a-1', 'fix:B6', [[false, true, false], [false, true]], async h => [await radios(h, ['r-a', 'r-b', 'r-c']), await radios(h, ['s-a', 's-b'])],
    'x-model radio with value="${v}" starts on the bound option [dynamic, static]');
row('f32', 'F32a-2', 'fix:B6', ['c', [false, false, true], [false, false]], async h => { await h.click('#r-c'); await wait(60); return [await h.st('pick'), await radios(h, ['r-a', 'r-b', 'r-c']), await radios(h, ['s-a', 's-b'])]; },
    'click the dynamic "c" [state, dynamic, static]');
row('f32', 'F32a-3', 'fix:B6', [[true, false, false], [true, false]], async h => { await h.p.evaluate(() => { document.querySelector('t-all').state.pick = 'a'; }); await wait(60); return [await radios(h, ['r-a', 'r-b', 'r-c']), await radios(h, ['s-a', 's-b'])]; },
    'state set to "a" [dynamic, static]');
row('f32', 'F32b-1', 'fix:B6', ['25', 25], async h => { await h.click('#num input', { clickCount: 3 }); await h.p.keyboard.type('25', { delay: 40 }); await wait(40); return [await h.val('#num input'), await h.st('n')]; },
    'cl-input-number min=10: select-all, type 25');
row('f32', 'F32b-2', 'fix:B6', '', async h => { await h.click('#num input', { clickCount: 3 }); await h.p.keyboard.press('Backspace'); await wait(40); return h.val('#num input'); },
    'clearing leaves the field empty while focused');
row('f32', 'F32b-3', 'fix:B6', ['100', 100], async h => { await h.click('#top input', { clickCount: 3 }); await h.p.keyboard.type('150', { delay: 40 }); await h.click('#tick'); await wait(60); return [await h.val('#top input'), await h.st('top')]; },
    'parent already at max=100, type 150, blur: the field shows the clamp (sweep S-C hit)');

row('f32', 'F32b-4', 'fix:B6', ['100', 100], async h => { await h.click('#top2 input', { clickCount: 3 }); await h.p.keyboard.sendCharacter('150'); await h.click('#tick'); await wait(60); return [await h.val('#top2 input'), await h.st('top2')]; },
    'parent at max=100, paste 150 in one input event (nothing emitted while typing), blur: clamped field');
row('f32', 'F32b-5', 'fix:B6', ['10', 10], async h => { await h.click('#num input', { clickCount: 3 }); await h.p.keyboard.press('Backspace'); await h.click('#tick'); await wait(60); return [await h.val('#num input'), await h.st('n')]; },
    'cleared field, blur: clamps to min (main emits the unclamped 0 on change)');

// --- cl (B6) -------------------------------------------------------------------
row('cl', 'F33-1', 'fix:B6', [true, 'yes'], async h => { await h.click('#nb label'); await wait(60); return [await h.chk('#nb input'), await h.st('nb')]; },
    'non-binary <cl-checkbox x-model checkbox-value="yes">: click ticks it, state "yes"');
row('cl', 'F33-2', 'fix:B6', [false, null], async h => { await h.click('#nb label'); await wait(60); return [await h.chk('#nb input'), await h.st('nb')]; },
    'click again: unticked, state null');
row('cl', 'MASK-1', 'fix:B6', '(555) 123-4567', async h => { await h.click('#ph input'); await h.p.keyboard.sendCharacter('5551234567'); await wait(60); return h.val('#ph input'); },
    'cl-input-mask: a paste (one input event, no keydown) shows the masked value at once');
row('cl', 'MASK-2', 'fix:B6', ['(555) 123-4567', '(555) 123-4567'], async h => { await h.click('#tick'); await wait(60); return [await h.val('#ph input'), await h.st('ph')]; },
    'then blur and a re-render: the masked value stays, and x-model holds it');
row('cl', 'MASK-3', 'fix:B6', '(555) 123-4567', async h => { await h.click('#ph input'); await h.p.keyboard.sendCharacter('99'); await wait(60); return h.val('#ph input'); },
    'a paste into a full field changes nothing');

// --- slider --------------------------------------------------------------------
row('slider', 'SL1', 'regress', [{ cs: '53', n: 50, rr: '53', r: 50 }, { cs: '53', n: 50, rr: '50', r: 50 }], async h => {
    await h.p.focus('#cs input'); for (let i = 0; i < 3; i++) await h.p.keyboard.press('ArrowRight'); await wait(40);
    await h.p.focus('#rr'); for (let i = 0; i < 3; i++) await h.p.keyboard.press('ArrowRight'); await wait(40);
    const g = () => h.p.evaluate(() => { const c = document.querySelector('t-all'); return { cs: document.querySelector('#cs input').value, n: c.state.n, rr: document.getElementById('rr').value, r: c.state.r }; });
    const a = await g(); await h.click('#t'); await wait(60); return [a, await g()];
}, 'range is outside rule 1 (review r1, A1): a re-render rewrites the raw range to the handler clamp, 50, as on main; cl-slider keeps 53, as on main - the clamp leaves its prop unchanged, so the user\'s value stays (review r2 CTRL; regress since B1 landed)');

// --- c5: cl-input-text focus guard (review r2) ---------------------------------
row('c5', 'C5-1', 'regress', ['the quick brown fox', 'the quick brown fox'], async h => {
    await h.click('#fast input'); await h.p.keyboard.type('the quick brown fox', { delay: 0 }); await wait(60);
    return [await h.val('#fast input'), await h.st('fast')];
}, 'fast typing into a focused cl-input-text under x-model keeps every key');
for (const ms of [5, 20, 40]) {
    // A component's props commit at the next frame, not in a microtask: keys
    // that span frames must still all land (deferred commits are last-write-wins)
    row('c5', `C5-1@${ms}ms`, 'regress', ['the quick brown fox', 'the quick brown fox'], async h => {
        await h.p.evaluate(() => { const c = document.querySelector('t-all'); c.state.fast = ''; });
        await wait(60);
        await h.click('#fast input', { clickCount: 3 }); await h.p.keyboard.press('Backspace');
        await h.p.keyboard.type('the quick brown fox', { delay: ms }); await wait(80);
        return [await h.val('#fast input'), await h.st('fast')];
    }, `typing at ${ms}ms per key keeps every key`);
}
row('c5', 'C5-3@20ms', 'regress', ['03/15/2026', '2026-03-15'], async h => {
    await h.p.evaluate(() => { document.querySelector('t-all').state.cal = ''; }); await wait(80);
    await h.click('#cal cl-input-mask input', { clickCount: 3 }); await h.p.keyboard.press('Backspace');
    await h.p.keyboard.type('03152026', { delay: 20 }); await h.p.keyboard.press('Tab'); await wait(100);
    return [await h.val('#cal cl-input-mask input'), await h.st('cal')];
}, "calendar's inner mask, 20ms per key");
row('c5', 'C5-2', 'fix:C5', ['', ''], async h => {
    await h.typeIn('#esc input', 'abc'); await h.p.keyboard.press('Escape'); await wait(60);
    return [await h.val('#esc input'), await h.st('esc')];
}, 'an Escape handler clears the focused field (the focus guard dropped it)');
row('c5', 'C5-2e', 'fix:C5b', ['', ''], async h => {
    await h.typeIn('#ent input', 'abc'); await h.p.keyboard.press('Enter'); await wait(60);
    return [await h.val('#ent input'), await h.st('ent')];
}, "Enter: the browser's native change after keydown re-emitted the typed value before the cleared prop arrived (next frame), so x-model wrote it back");
row('c5', 'C5-3', 'regress', ['03/15/2026', '2026-03-15'], async h => {
    await h.click('#cal cl-input-mask input'); await h.p.keyboard.type('03152026'); await h.p.keyboard.press('Tab'); await wait(80);
    return [await h.val('#cal cl-input-mask input'), await h.st('cal')];
}, "calendar's inner cl-input-mask round trip: typed date reaches the page and stays shown");

// --- enter: an Enter handler clears a focused field, every text-like field ------
// c-text/c-pass/c-num re-emitted the typed text on the native change (fe2c107 too);
// c-mask is another shape: under x-model it reports only on blur, so the page's
// state is still '' when the handler "clears" it - a reset to the value it holds.
const ENTER_KIND = { 'c-text': 'fix:C5b', 'c-pass': 'fix:C5b', 'c-num': 'fix:C5b', 'c-mask': 'known' };
for (const [id, sel] of ENTER_FIELDS) {
    row('enter', id, ENTER_KIND[id] || 'regress', ['', ''], async h => {
        const s = sel === 'input' ? `#${id}` : `#${id} input`;
        await h.typeIn(s, '123'); await h.p.keyboard.press('Enter'); await wait(80);
        return [await h.val(s), await h.st('v_' + id.replace('-', '_'))];
    }, `${id}: Enter clears the focused field and state`);
}

// --- enter2: the Enter race on cl-textarea and cl-code-editor (review r6 step 4.6b) ---
// [field, state] after the key, then again after an unrelated re-render. The race would
// show as the typed text coming back. cl-code-editor has no Tab-away: Tab indents.
// ta-tab showed it (10 of 10, bundled and Chrome; v1.2.0 the same): the Tab keydown cleared
// the state, the browser's native change followed in the same task with the typed text,
// and cl-textarea re-sent it. cl-textarea no longer re-sends the native change.
const ENTER2 = [['ta', 'cl-textarea', ['enter', 'ctrl', 'tab', 'submit']], ['ce', 'cl-code-editor', ['enter', 'ctrl', 'submit']]];
const ENTER2_KIND = {};
for (const [id, tag, modes] of ENTER2) for (const mode of modes) {
    row('enter2', `${id}-${mode}`, ENTER2_KIND[`${id}-${mode}`] || 'regress', ['', '', '', ''], async h => {
        const s = `#${id} textarea`;
        await h.p.evaluate((id, mode) => { window.mode = mode; document.querySelector('t-all').state[id] = ''; document.getElementById(id).reset?.(); }, id, mode);
        await wait(80);
        await h.typeIn(s, '123', true);
        if (mode === 'enter') await h.p.keyboard.press('Enter');
        else if (mode === 'ctrl') { await h.p.keyboard.down('Control'); await h.p.keyboard.press('Enter'); await h.p.keyboard.up('Control'); }
        else if (mode === 'tab') await h.p.keyboard.press('Tab');
        else await h.click(`#submit-${id}`);
        await wait(80);
        const a = [await h.val(s), await h.st(id)];
        await h.tick();
        return [...a, await h.val(s), await h.st(id)];
    }, `${tag}: the page clears its state on ${mode === 'submit' ? 'a submit button' : mode === 'ctrl' ? 'Ctrl+Enter' : mode === 'tab' ? 'Tab-away' : 'Enter'} - the field stays clear`);
}

// --- blur8: [field, page] after Tab-away, then the field after a re-render ---
for (const [id, sel] of [['tx', 'input'], ['pw', 'input'], ['ta', 'textarea']]) {
    row('blur8', `fix-${id}`, 'regress', ['1', '1', '1'], async h => {
        await h.click(`#f${id} ${sel}`); await h.p.keyboard.type('1a', { delay: 40 }); await wait(80);
        await h.p.keyboard.press('Tab'); await wait(100);
        const a = [await h.val(`#f${id} ${sel}`), await h.st(`f${id}`)]; await h.tick();
        return [...a, await h.val(`#f${id} ${sel}`)];
    }, `the change listener writes "1" into the inner field over "1a": corrected on blur, as 1.2`);
    row('blur8', `tab-${id}`, 'regress', ['', '', ''], async h => {
        await h.typeIn(`#t${id} ${sel}`, '123'); await h.p.keyboard.press('Tab'); await wait(100);
        const a = [await h.val(`#t${id} ${sel}`), await h.st(`t${id}`)]; await h.tick();
        return [...a, await h.val(`#t${id} ${sel}`)];
    }, `x-model, the page clears its state in a Tab keydown: the field stays clear (the blur sends no typed text back)`);
}
row('blur8', 'typed-ta', 'regress', ['1', '1'], async h => {
    // the page is shared with fix-ta, which leaves "1": select it so the keys replace it
    await h.click('#fta textarea'); await h.p.keyboard.down('Control'); await h.p.keyboard.press('a'); await h.p.keyboard.up('Control');
    await h.p.keyboard.type('1a', { delay: 40 }); await wait(80);
    return [await h.val('#fta textarea'), await h.st('fta')];
}, 'cl-textarea, the change listener writes "1" over "1a": the field shows it while typing, as 1.2 (it is bound to the page\'s value)');
row('blur8', 'xm-count', 'regress', 3, async h => {
    await h.typeIn('#xtx input', '123'); await h.p.keyboard.press('Tab'); await wait(150);
    return h.p.evaluate(() => window.changes.xtx);
}, 'x-model, no listener: three keys, three changes - the blur adds none');

// --- mask6: cl-input-mask, the page rejects the completed value (review r6 step 4.7) ---
// [field, component value, page value] after Tab-away, then after an unrelated re-render.
for (const recipe of ['reset']) {
    row('mask6', `M6-${recipe}`, 'regress', ['', '', '', '', '', ''], async h => {
        await h.p.evaluate((r) => { window.recipe = r; const m = document.getElementById('m'); m.reset?.(); }, recipe); await wait(80);
        await h.click('#m input'); await h.p.keyboard.type('12'); await h.p.keyboard.press('Tab'); await wait(80);
        const g = () => h.p.evaluate(() => { const m = document.getElementById('m'); return [m.querySelector('input').value, m.state.value ?? '', document.querySelector('t-all').state.m]; });
        const a = await g(); await h.tick(); return [...a, ...await g()];
    }, `the page's change listener rejects "1-2" and ${recipe === 'write' ? 'writes the inner field' : "calls reset('value')"}: the field shows what the page holds`);
}
row('mask6', 'M6-partial', 'regress', ['1-_', '1-_', '1-_', ''], async h => {
    await h.p.evaluate(() => { window.recipe = 'write'; const m = document.getElementById('m'); m.reset?.(); }); await wait(80);
    await h.click('#m input'); await h.p.keyboard.type('1'); await wait(80);
    const a = await h.val('#m input');
    await h.p.evaluate(() => document.getElementById('m').reset?.()); await wait(100);
    const b = await h.val('#m input');
    await h.p.evaluate(() => document.getElementById('m').reset?.('value')); await wait(100);
    return [a, b, await h.val('#m input'), await h.p.evaluate(() => document.getElementById('m').state.value ?? '')];
}, "a half-typed mask survives reset() and reset('value') when the value does not change (componentlib.md)");
// Review r7 C8 (CR1): blur's own autoClear is not a change listener's write - the O3 adopt
// must not put the cleared draft back. [field, filled slots, component value, page value], then after a re-render.
row('mask6', 'M6-autoclear', 'regress', ['', 0, '', '', '', 0], async h => {
    await h.click('#ac input'); await h.p.keyboard.type('1'); await h.p.keyboard.press('Tab'); await wait(80);
    const g = () => h.p.evaluate(() => { const m = document.getElementById('ac'); return [m.querySelector('input').value, m.state.buffer.filter(c => c).length, m.state.value ?? '', document.querySelector('t-all').state.ac]; });
    const a = await g(); await h.tick(); const b = await g(); return [...a, b[0], b[1]];
}, 'auto-clear: a half-typed mask is cleared on Tab-away and stays cleared');

// [cleared field, change details, field after Tab-away, slots filled, error shown], then the field after a re-render
row('mask6', 'M6-cleared', 'regress', ['_-_', [''], '1-2', 2, '', '1-2'], async h => {
    await h.click('#held input'); await h.p.evaluate(() => { window.keeps = []; }); await h.p.keyboard.press('End');
    for (let i = 0; i < 3; i++) { await h.p.keyboard.press('Backspace'); await wait(30); }
    const cleared = await h.val('#held input');
    await h.p.keyboard.press('Tab'); await wait(100);
    const g = () => h.p.evaluate(() => { const m = document.getElementById('held'); return [window.keeps, m.querySelector('input').value, m.state.buffer.filter(c => c).length, m.state.internalError]; });
    const a = await g(); await h.tick(); return [cleared, ...a, (await g())[1]];
}, "the page refuses an emptied mask with reset('value'): the field shows the page's value again");

// [input details, component value, page value, field after Tab-away]
row('mask6', 'M6-literal', 'regress', [['(123) ', '(12', '(1', ''], '', '', ''], async h => {
    await h.click('#ph input'); await h.p.keyboard.press('End');
    for (let i = 0; i < 4; i++) { await h.p.keyboard.press('Backspace'); await wait(30); }
    await h.p.keyboard.press('Tab'); await wait(100);
    return h.p.evaluate(() => { const m = document.getElementById('ph'); return [window.phIn, m.state.value, document.querySelector('t-all').state.ph, m.querySelector('input').value]; });
}, 'an emptied mask that starts with a literal reports an empty string, not "("');

// --- adopt7: the page's change listener runs before input/search/complete, which carry
// the value after it (review r7, D-ADOPT; owner Q1: a keystroke the listener rejects with
// reset('value') sends nothing more). Before/after values: the r7 plan, step 2.1.
const type = (h, sel, text) => async () => { await h.click(sel); await h.p.keyboard.type(text); };

// adopt7 rows: input-text
row('adopt7', 't1-recipe', 'regress', [['a', 'ab', 'abC'], 'abc'], async h => {
    await h.adopt('recipe', type(h, '#t1 input', 'abC'));
    return [await h.evs('t1', 'input'), (await h.asnap('t1')).field];
}, "recipe, the page lowercases: input for every key (the typed text, as 1.2), and the field shows what the page holds");
row('adopt7', 't5-xmodel-oninput', 'regress', [{ detail: 'a', page: '' }, { detail: 'ab', page: 'a' }], async h => {
    await h.adopt('correct', type(h, '#t5 input', 'ab'));
    return h.p.evaluate(() => window.log.filter(x => x.ev === 'seen').map(x => ({ detail: x.detail, page: x.page })));
}, 'as 1.2: input comes before change, so under x-model an input listener sees the page state before this key');

// adopt7 rows: input-password
row('adopt7', 'pw-recipe', 'regress', [['a', 'ab', 'abc', 'abcd'], 'abc'], async h => {
    await h.adopt('recipe', type(h, '#pw input', 'abcd'));
    return [await h.evs('pw', 'input'), (await h.asnap('pw')).field];
}, "recipe, the page truncates to 3: input for every key, and the field shows what the page holds");

// adopt7 rows: input-search
row('adopt7', 's1-recipe', 'regress', [['a', 'a1'], 'a'], async h => {
    await h.adopt('recipe', type(h, '#s1 input', 'a1'));
    return [await h.evs('s1', 'input'), (await h.asnap('s1')).field];
}, "recipe, the page strips digits: input for every key, and the field shows what the page holds");

// adopt7 rows: otp
row('adopt7', 'otp-backspace-reject', 'regress', [['134'], [], '1234', 1], async h => {
    await h.adopt('correct', type(h, '#otp .otp-box', '1234'));
    await h.p.evaluate(() => { window.mode = 'keep'; window.log = []; });
    await h.click('#otp .otp-box:nth-child(2)'); await h.p.keyboard.press('Backspace'); await wait(120);
    const focus = await h.p.evaluate(() => [...document.querySelectorAll('#otp .otp-box')].indexOf(document.activeElement));
    return [await h.evs('otp', 'change'), await h.evs('otp', 'complete'), (await h.asnap('otp')).field, focus];
}, "Backspace on a filled box, the page rejects it with reset('value'): one change, nothing after the boxes are restored (review r8 C1), focus stays on the box");
row('adopt7', 'otp-backspace-correct', 'regress', [['134'], []], async h => {
    await h.adopt('correct', type(h, '#otp .otp-box', '1234'));
    await h.p.evaluate(() => { window.log = []; });
    await h.click('#otp .otp-box:nth-child(2)'); await h.p.keyboard.press('Backspace'); await wait(120);
    return [await h.evs('otp', 'change'), await h.evs('otp', 'complete')];
}, 'Backspace on a filled box, the page accepts: change once (1.2 sent the shortened code twice)');

// adopt7 rows: input-mask
row('adopt7', 'm2-autoclear-nolistener', 'regress', 'Please complete the field', async h => {
    await h.adopt('correct', async () => { await h.click('#m2 input'); await h.p.keyboard.type('1'); await h.p.keyboard.press('Tab'); });
    return (await h.asnap('m2')).internalError;
}, 'auto-clear with no change listener: the half-typed value is still reported');


// ---------------------------------------------------------------------------
// fm: the six acceptance rows of the 1.3 microtask plan (2026-12-04-microtask-commit-1-3, F13),
// from its probe-fm.mjs. Each row returns [box, state, frames where box != state after a paint]:
// the last is the owner's "one frame reverts ... destroys confidence" (turn 4), counted.
// The loop breaker and queued input: a burst of real keys or clicks queued behind a busy page is
// one task per event, but the browser runs queued input ahead of the window's user-blocking
// closer, so 145 plain handlers read as one window. A trusted event closes the window; a script's
// loop of synthetic clicks, of label or checkbox clicks (a forwarded click, and a toggle's input
// event, are trusted), or of execCommand() (trusted input, no beforeinput), still does not: its
// 300 rounds (8 ms each) are one task, so it yields once (a console.warn) and completes. `yielded`
// is what shows the events were not turns.
PAGES.burst = `
import { defineComponent, html, Component, flushSync } from '/lib/framework.js';
window.lines = [];
const oe = console.error; console.error = (...a) => { window.lines.push(String(a[0])); oe(...a); };
window.addEventListener('error', e => { e.preventDefault(); });
window.warns = 0; const ow = console.warn; console.warn = (...a) => { window.warns++; ow(...a); };
const busy = (ms) => { const end = performance.now() + ms; while (performance.now() < end); };
window.stops = () => window.lines.filter(l => l.startsWith('[VDX] loop stopped')).length;
class Tick extends Component {
  constructor(p) { super(p); this.state = { n: 0 }; }
  template() { return html\`<b>\${this.state.n}</b>\`; }
}
defineComponent('t-tick', Tick);
const tick = document.body.appendChild(document.createElement('t-tick'));
window.n = 0;
document.addEventListener('keydown', () => { n++; tick.state.n++; busy(8); });
document.addEventListener('mousedown', () => { n++; tick.state.n++; busy(8); });
window.res = () => ({ n, shown: tick.textContent, stops: stops() });
// text input with no key events (dictation, an IME, CDP insertText), and wheel events
const ins = document.body.appendChild(document.createElement('input')); ins.id = 'ins';
window.m = 0; ins.addEventListener('input', () => { m++; tick.state.n++; busy(8); });
document.addEventListener('wheel', () => { m++; tick.state.n++; busy(8); }, { passive: true });
window.res2 = () => ({ m, shown: tick.textContent, stops: stops() });
// counted on click alone, on a tick of its own (the mousedown listener above keeps counting n)
const tick2 = document.body.appendChild(document.createElement('t-tick'));
window.k2 = 0;
window.onClicks = () => document.addEventListener('click', () => { k2++; tick2.state.n++; busy(8); });
window.res3 = () => ({ n: k2, shown: tick2.textContent, stops: stops() });
window.synthetic = () => {
  const b = document.body.appendChild(document.createElement('button')); let k = 0;
  b.addEventListener('click', () => { k++; flushSync(() => { tick.state.n++; }); busy(8); });
  try { for (let i = 0; i < 300 && !stops(); i++) b.click(); } catch (e) { /* the stop */ }
  return { done: k === 300, stops: stops(), yielded: window.warns > 0 };
};
window.label = () => {
  const b = document.body.appendChild(document.createElement('label')); b.htmlFor = 'lbl-probe';
  const inp = document.body.appendChild(document.createElement('input')); inp.type = 'checkbox'; inp.id = 'lbl-probe'; let k = 0;
  inp.addEventListener('click', () => { k++; flushSync(() => { tick.state.n++; }); busy(8); });
  try { for (let i = 0; i < 300 && !stops(); i++) b.click(); } catch (e) { /* the stop */ }
  return { done: k === 300, stops: stops(), yielded: window.warns > 0 };
};
window.checkbox = () => {
  const inp = document.body.appendChild(document.createElement('input')); inp.type = 'checkbox'; let k = 0;
  inp.addEventListener('input', () => { k++; flushSync(() => { tick.state.n++; }); busy(8); });
  try { for (let i = 0; i < 300 && !stops(); i++) inp.click(); } catch (e) { /* the stop */ }
  return { done: k === 300, stops: stops(), yielded: window.warns > 0 };
};
window.exec = () => {
  const inp = document.body.appendChild(document.createElement('input')); inp.focus(); let k = 0;
  inp.addEventListener('input', () => { k++; flushSync(() => { tick.state.n++; }); busy(8); });
  try { for (let i = 0; i < 300 && !stops(); i++) document.execCommand('insertText', false, 'x'); } catch (e) { /* the stop */ }
  return { done: k === 300, stops: stops(), yielded: window.warns > 0 };
};
window.ready = true;`;

// An endless loop over await nextRender() with real clicks in between (L2): the quiet task end that
// releases its waiter reset the yield streak, and a trusted input turn reset it too, so it warned at
// every yield (1,372 in one run here before 1.4). One warning per loop, whatever the clicks.
PAGES.l2 = `
import { defineComponent, html, Component, when, nextRender } from '/lib/framework.js';
window.warns = 0; const ow = console.warn; console.warn = (...a) => { if (String(a[0]).includes('continues in the next task')) window.warns++; ow(...a); };
defineComponent('l2-dot', class extends Component { template() { return html\`<i>*</i>\`; } });
defineComponent('t-all', class extends Component {
  constructor(p) { super(p); this.state = { on: false, hits: 0 }; }
  hit() { this.state.hits++; }
  template() { return html\`<button id="btn" on-click="hit">hits <b id="hits">\${this.state.hits}</b></button>
    <div>\${when(this.state.on, () => html\`<l2-dot></l2-dot>\`)}</div>\`; }
});
const el = document.body.appendChild(document.createElement('t-all'));
window.go = true;
window.done = (async () => { while (window.go) { el.state.on = !el.state.on; await nextRender(); } })();
window.ready = true;`;

// cl-input-mask / cl-calendar's text field (S12): real keys "12", then focus leaves. Not focused it
// showed every later separator ("12//"), not what it emits ("12/").
PAGES.s12 = `
import '/ui/form/input-mask.js'; import '/ui/form/calendar.js';
document.body.innerHTML = '<cl-input-mask id="m" mask="99/99/9999"></cl-input-mask><cl-calendar id="c"></cl-calendar><p id="other" tabindex="0">other</p>';
window.ready = true;`;

// A required cl-input-mask under the reset recipe (B9-MASK): real keys "12", Tab; the page rejects
// it in its change listener and calls reset('value'). Blur validated "12" before change fired, so
// the field emptied by the page showed no message. Each row sets sessionStorage.rejectTo and reloads.
PAGES.b9 = `
import { defineComponent, html, Component } from '/lib/framework.js'; import '/ui/form/input-mask.js';
const rejectTo = sessionStorage.getItem('rejectTo') ?? '';
defineComponent('t-all', class extends Component {
  constructor(p) { super(p); this.state = { v: '' }; }
  onChange(e, v) { if (v === '12') { this.state.v = rejectTo; e.currentTarget.reset('value'); } else this.state.v = v; }
  template() { return html\`<cl-input-mask mask="99" required="\${true}" value="\${this.state.v}" on-change="onChange"></cl-input-mask><button id="other">x</button>\`; }
});
document.body.append(document.createElement('t-all'));
window.shown = () => { const m = document.querySelector('cl-input-mask'), e = m.querySelector('.error-text');
  return [m.querySelector('input').value, e ? e.textContent.trim() : null]; };
window.ready = true;`;

PAGES.fm = `
import { defineComponent, html, Component } from '/lib/framework.js';
import '/ui/form/input-text.js'; import '/ui/form/otp.js'; import '/ui/form/input-number.js'; import '/ui/form/checkbox.js';
class T extends Component {
  state = { itB: '', itH: '', itR: '', otp: '', num: 6, cb: true, tick: 0 };
  key(e) { if (e.key === 'Enter') this.state.itB = ''; }
  strip(e, v) { if (e.target === e.currentTarget && /\\d/.test(v)) this.state.itH = v.replace(/\\d/g, ''); }
  num(e, v) { if (e.target === e.currentTarget && v === 7) this.state.num = 6; }
  cb(e, v) { if (e.target === e.currentTarget && v === false) this.state.cb = true; }
  template() { return html\`
    <div on-keydown="key"><cl-input-text id="itB" x-model="itB"></cl-input-text></div>
    <cl-input-text id="itH" x-model="itH" on-change="strip"></cl-input-text>
    <cl-input-text id="itR" x-model="itR"></cl-input-text>
    <cl-otp id="otp" length="\${4}" x-model="otp" on-complete="\${() => { this.state.otp = ''; }}"></cl-otp>
    <cl-input-number id="num" x-model="num" on-change="num"></cl-input-number>
    <cl-checkbox id="cb" x-model="cb" label="keep" on-change="cb"></cl-checkbox>
    <span>\${this.state.tick}</span>\`; }
}
defineComponent('t-all', T);
const root = document.createElement('t-all'); document.body.append(root); window.root = root;
const read = { it: (id) => document.querySelector('#' + id + ' input').value,
  otp: (id) => [...document.querySelectorAll('#' + id + ' .otp-box')].map(b => b.value).join(''),
  num: (id) => document.querySelector('#' + id + ' input').value,
  cb: (id) => document.querySelector('#' + id + ' input[type=checkbox]').checked };
window.fmSnap = (kind, id) => { const s = window.samples[id] || []; return [read[kind](id), root.state[id], s.filter(x => !x).length]; };
window.samples = {}; window.watch = null;
function sample() { requestAnimationFrame(() => setTimeout(sample, 0)); const w = window.watch; if (!w) return;
  (window.samples[w.id] ||= []).push(String(read[w.kind](w.id)) === String(root.state[w.id])); }
requestAnimationFrame(() => setTimeout(sample, 0));
window.ready = true;`;
const fmKey = (k) => k === 'Enter' ? [{ type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' }, { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }] : [{ type: 'keyDown', key: k, text: k }, { type: 'keyUp', key: k }];
const fmSlow = async (h, s, gap = 50) => { const cdp = await h.p.target().createCDPSession(); for (const c of s) { for (const e of fmKey(c)) await cdp.send('Input.dispatchKeyEvent', e); await wait(gap); } };
const fmWatch = (h, kind, id) => h.p.evaluate((kind, id) => { window.watch = { kind, id }; }, kind, id);
const fmSnap = (h, kind, id) => h.p.evaluate((kind, id) => window.fmSnap(kind, id), kind, id);
row('fm', 'K2', 'fix:F1', ['', '', 0], async h => {
    await h.click('#itB input'); await wait(60); await fmWatch(h, 'it', 'itB');
    await h.p.evaluate(() => { setTimeout(() => { const t = performance.now(); while (performance.now() - t < 150); }, 0); }); await wait(10);
    const cdp = await h.p.target().createCDPSession();
    await Promise.all([...'abc', 'Enter'].flatMap(fmKey).map(e => cdp.send('Input.dispatchKeyEvent', e))); await wait(300);
    return fmSnap(h, 'it', 'itB');
}, '"abc" + Enter in one frame (a scanner, a busy page), Enter clears: the box clears');
row('fm', 'K3', 'fix:D1', ['a', 'a', 0], async h => {
    await h.click('#itH input'); await fmWatch(h, 'it', 'itH'); await fmSlow(h, 'a1'); await wait(200);
    return fmSnap(h, 'it', 'itH');
}, 'x-model + on-change strips the digit in the same handler: the box shows the page\'s value');
row('fm', 'R', 'regress', ['hello', 'hello', 0], async h => {
    await h.p.evaluate(() => { window._tk = setInterval(() => window.root.state.tick++, 15); });
    await h.click('#itR input'); await fmWatch(h, 'it', 'itR'); await fmSlow(h, 'hello', 30); await wait(200);
    await h.p.evaluate(() => clearInterval(window._tk));
    return fmSnap(h, 'it', 'itR');
}, 'typing under a re-render every 15 ms: no keystroke lost, no frame reverted');
row('fm', 'O4', 'regress', ['', '', 0], async h => {
    await h.click('#otp .otp-box'); await fmWatch(h, 'otp', 'otp'); await fmSlow(h, '1234', 60); await wait(250);
    return fmSnap(h, 'otp', 'otp');
}, 'cl-otp: the page clears in on-complete: the boxes clear');
row('fm', 'N8', 'fix:D1', ['6', 6, 0], async h => {
    await h.click('#num input', { clickCount: 3 }); await fmWatch(h, 'num', 'num'); await fmSlow(h, '7'); await wait(250);
    return fmSnap(h, 'num', 'num');
}, 'cl-input-number: the page rejects 7 by writing 6 in on-change: the box shows 6');
row('fm', 'D2', 'fix:D1', [true, true, 0], async h => {
    await fmWatch(h, 'cb', 'cb'); await h.click('#cb label'); await wait(250);
    return fmSnap(h, 'cb', 'cb');
}, 'cl-checkbox: the page refuses the untick in on-change: the box stays ticked');
// F19: a hidden page commits. On the frame clock a hidden tab had no frames, so a child's prop
// and its box waited for the tab to come back (58b40b2 gave skipping hidden tabs as a reason).
row('fm', 'F19-hidden', 'fix:F1', ['hidden', 'hidden-write', 'hidden-write'], async h => {
    const p2 = await h.p.browser().newPage(); await p2.bringToFront(); await wait(100);
    try {
        const vis = await h.p.evaluate(() => document.visibilityState);
        await h.p.evaluate(() => { window.root.state.itR = 'hidden-write'; });
        await wait(300);
        const [prop, box] = await h.p.evaluate(() => { const f = document.querySelector('#itR'); return [f.value, f.querySelector('input').value]; });
        return [vis, prop, box];
    } finally { await p2.close(); await h.p.bringToFront(); await wait(100); }
}, 'a write while the page is hidden reaches the child\'s prop and box within 300 ms');

const fresh = async h => { await h.p.reload(); await h.p.waitForFunction('window.ready', { timeout: 10000 }); await wait(100); };
row('burst', 'keys', 'fix:G5', { n: 150, shown: '150', stops: 0 }, async h => {
    await fresh(h);
    await Promise.all(Array.from({ length: 150 }, () => h.p.keyboard.press('a'))); await wait(800);
    return h.p.evaluate(() => res());
}, '150 keydowns queued at once, plain handlers (a state write, 8 ms): not a loop');
row('burst', 'clicks', 'fix:G5', { n: 150, shown: '150', stops: 0 }, async h => {
    await fresh(h); const c = await h.p.target().createCDPSession(); const sends = [];
    for (let i = 0; i < 150; i++) for (const type of ['mousePressed', 'mouseReleased']) sends.push(c.send('Input.dispatchMouseEvent', { type, x: 20, y: 20, button: 'left', clickCount: 1 }));
    await Promise.all(sends); await wait(800); await c.detach();
    return h.p.evaluate(() => res());
}, '150 clicks queued at once, plain handlers: not a loop');
row('burst', 'clicks-on-click', 'regress', { n: 150, shown: '150', stops: 0 }, async h => {
    await fresh(h); await h.p.evaluate(() => onClicks()); const c = await h.p.target().createCDPSession(); const sends = [];
    for (let i = 0; i < 150; i++) for (const type of ['mousePressed', 'mouseReleased']) sends.push(c.send('Input.dispatchMouseEvent', { type, x: 20, y: 20, button: 'left', clickCount: 1 }));
    await Promise.all(sends); await wait(800); await c.detach();
    return h.p.evaluate(() => res3());
}, '150 clicks queued at once, counted in a click listener: not a loop (click is not a turn; its pointer/mouse events are)');
row('burst', 'insert', 'fix:I8', { m: 150, shown: '150', stops: 0 }, async h => {
    await fresh(h); await h.p.focus('#ins'); const c = await h.p.target().createCDPSession();
    await Promise.all(Array.from({ length: 150 }, () => c.send('Input.insertText', { text: 'x' }))); await wait(800); await c.detach();
    return h.p.evaluate(() => res2());
}, '150 Input.insertText queued at once (no key events), an input handler that renders: not a loop');
row('burst', 'wheel', 'regress', { all: true, stops: 0 }, async h => {
    await fresh(h); const c = await h.p.target().createCDPSession();
    await Promise.all(Array.from({ length: 300 }, () => c.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 20, y: 20, deltaX: 0, deltaY: 10 }))); await wait(800); await c.detach();
    return h.p.evaluate(() => { const r = res2(); return { all: r.m > 0 && r.shown === String(r.m), stops: r.stops }; });
}, '300 wheel events queued at once (Chrome coalesces some), a handler that renders: not a loop (wheel is a turn)');
row('burst', 'synthetic', 'regress', { done: true, stops: 0, yielded: true }, async h => { await fresh(h); return h.p.evaluate(() => synthetic()); },
    'a script loop of el.click() (isTrusted false) is one task: it yields and completes');
row('burst', 'label', 'fix:I6', { done: true, stops: 0, yielded: true }, async h => { await fresh(h); return h.p.evaluate(() => label()); },
    'a script loop of label.click() onto a checkbox (the forwarded click is trusted in Chromium 121) is one task: it yields');
row('burst', 'checkbox', 'regress', { done: true, stops: 0, yielded: true }, async h => { await fresh(h); return h.p.evaluate(() => checkbox()); },
    'a script loop of checkbox.click() whose input handler renders (the input event is trusted) is one task: it yields');
row('burst', 'exec', 'regress', { done: true, stops: 0, yielded: true }, async h => { await fresh(h); return h.p.evaluate(() => exec()); },
    'a script loop of execCommand(insertText) - trusted input events - is one task: it yields');

for (const [id, sel] of [['S12-mask', '#m input[type=text]'], ['S12-cal', '#c input[type=text]']]) {
    row('s12', id, 'fix:S12', '12/', async h => {
        await h.click(sel); await wait(80); await h.p.keyboard.press('1'); await h.p.keyboard.press('2'); await wait(150);
        await h.click('#other'); await wait(150); return h.val(sel);
    }, 'real keys 1,2 then blur: shows what it emits');
}
const b9 = async (h, rejectTo, pre) => {
    await h.p.evaluate(r => sessionStorage.setItem('rejectTo', r), rejectTo);
    await h.p.reload(); await h.p.waitForFunction('window.ready', { timeout: 10000 }); await wait(200);
    const inp = 'cl-input-mask input';
    if (pre === 'blank') { await h.click(inp); await wait(50); await h.p.keyboard.press('Tab'); await wait(200); }
    if (pre === '1') { await h.click(inp); await h.p.keyboard.type('1'); await h.p.keyboard.press('Tab'); await wait(200); }
    await h.click(inp); await wait(50);
    if (pre === '1') { await h.p.keyboard.down('Control'); await h.p.keyboard.press('a'); await h.p.keyboard.up('Control'); await h.p.keyboard.press('Backspace'); }
    await h.p.keyboard.type('12'); await wait(50); await h.p.keyboard.press('Tab'); await wait(300);
    return h.p.evaluate(() => window.shown());
};
row('b9', 'B9-empty', 'fix:B9-MASK', ['', 'This field is required'], h => b9(h, '', ''), '12, Tab; the page empties it: "required" shows');
row('b9', 'B9-34', 'regress', ['34', null], h => b9(h, '34', ''), '12, Tab; the page writes 34: no message');
row('b9', 'B9-req', 'fix:B9-MASK', ['', 'This field is required'], h => b9(h, '', 'blank'), '"required" shown, then 12, Tab; the page empties it: "required" shows');
row('b9', 'B9-part', 'fix:B9-MASK', ['', 'This field is required'], h => b9(h, '', '1'), '"Please complete" shown, then 12, Tab; the page empties it: "required" shows');
row('l2', 'L2', 'fix:L2', { warns: 1, hits: '10' }, async h => {
    await wait(1000);
    for (let i = 0; i < 10; i++) { await h.click('#btn'); await wait(400); }
    return h.p.evaluate(async () => { window.go = false; await window.done; return { warns: window.warns, hits: document.querySelector('#hits').textContent }; });
}, 'an endless awaited blink with ten trusted clicks logs one yield warning');

// ---------------------------------------------------------------------------

const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'], executablePath });
const results = [];
const pageIds = [...new Set(ROWS.map(r => r.page))];
for (const pid of pageIds) {
    const rows = ROWS.filter(r => r.page === pid && (!only || `${r.page}:${r.id}`.startsWith(only) || r.page.startsWith(only)));
    if (!rows.length) continue;
    const p = await browser.newPage();
    const errors = [];
    await p.evaluateOnNewDocument((s) => { window.__strip = s; }, strip);
    await p.setRequestInterception(true);
    p.on('request', req => {
        const u = new URL(req.url());
        if (u.hostname !== 'vdx.test') return req.respond({ status: 204, body: '' });
        if (u.pathname === '/') return req.respond({ status: 200, contentType: 'text/html', body: '<!doctype html><meta charset=utf-8><body><script type=module src="/page.js"></script>' });
        if (u.pathname === '/page.js') return req.respond({ status: 200, contentType: 'text/javascript', body: PAGES[pid] });
        const m = useDist && u.pathname.match(/^\/lib\/([a-z]+)\.js$/);
        const f = path.join(tree, m && DIST.has(m[1]) ? `/dist/${m[1]}.js` : u.pathname);
        if (!f.startsWith(tree + path.sep) || !fs.existsSync(f)) return req.respond({ status: 404, body: '' });
        req.respond({ status: 200, contentType: types[path.extname(f)] || 'text/plain', body: fs.readFileSync(f) });
    });
    p.on('pageerror', e => errors.push(e.message));
    await p.goto('http://vdx.test/');
    await p.waitForFunction('window.ready', { timeout: 10000 });
    await p.evaluate(() => { window.snap = () => { const c = document.querySelector('t-all'); return { dom: ['a', 'b', 'x'].map(i => document.getElementById(i).checked), st: [c.state.a, c.state.b, c.state.x] }; }; });
    await wait(150);
    const h = {
        p, mem: {},
        click: (s, o) => p.click(s, o),
        st: k => p.evaluate(k => { const v = document.querySelector('t-all').state[k]; return v && typeof v.has === 'function' ? Array.from(v).sort() : v; }, k),
        chk: s => p.$eval(s, i => i.checked),
        val: s => p.$eval(s, i => i.value),
        tick: async () => { await p.click('#tick'); await wait(60); },
        typeIn: async (s, text, all) => { await p.click(s, all ? { clickCount: 3 } : {}); await p.keyboard.type(text); await wait(40); },
        domEqState: async (s, k) => { const d = await p.$eval(s, i => i.checked); const v = await p.evaluate(k => document.querySelector('t-all').state[k], k); return d === v ? 'dom==state' : `dom=${d} state=${v}`; },
        spyChecked: s => p.evaluate(s => {
            const el = document.querySelector(s); window.writes = [];
            const d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'checked');
            Object.defineProperty(el, 'checked', { get() { return d.get.call(this); }, set(v) { window.writes.push(v); d.set.call(this, v); } });
        }, s),
        // adopt7: a fresh page, the mode set, the keys; then past the search debounce
        adopt: async (mode, keys) => {
            await p.reload(); await p.waitForFunction('window.ready', { timeout: 10000 }); await wait(150);
            await p.evaluate(m => { window.mode = m; }, mode);
            await keys(); await wait(250);
        },
        evs: (id, name) => p.evaluate((id, name) => window.evs(id, name), id, name),
        asnap: id => p.evaluate(id => window.asnap(id), id),
        queue: async () => [await p.$$eval('#queue .sc', a => a.map(i => i.checked)), await p.evaluate(() => Array.from(document.querySelector('t-all').state.selIdx).sort())],
    };
    for (const r of rows) {
        let got;
        try { got = await r.run(h); } catch (e) { got = `THREW ${e.message.split('\n')[0]}`; }
        const ok = same(got, r.want);
        const expectFail = r.kind === 'known' || (strip && r.kind === 'recipe');
        const status = ok ? (expectFail ? 'XPASS' : 'PASS') : (expectFail ? 'KNOWN' : 'FAIL');
        results.push({ ...r, got, ok, status });
        const tag = `[${r.kind}]`.padEnd(10);
        console.log(`${status.padEnd(5)} ${tag} ${(pid + ':' + r.id).padEnd(18)} ${ok ? '' : `got=${JSON.stringify(got)} want=${JSON.stringify(r.want)}  `}- ${r.note || ''}`);
    }
    if (errors.length) { console.log(`PAGEERROR on ${pid}: ${errors.join(' | ')}`); results.push({ page: pid, id: 'pageerror', kind: 'regress', status: 'FAIL' }); }
    await p.close();
}
await browser.close();

const fails = results.filter(r => r.status === 'FAIL');
const byKind = {};
for (const r of fails) (byKind[r.kind] ||= []).push(`${r.page}:${r.id}`);
const n = s => results.filter(r => r.status === s).length;
console.log(`\n== tree=${tree}${useDist ? ' (dist/)' : ''}${strip ? ' (recipes stripped)' : ''}: ${n('PASS')} pass, ${fails.length} fail, ${n('KNOWN')} known-fail, ${n('XPASS')} xpass`);
for (const [k, ids] of Object.entries(byKind)) console.log(`   ${k}: ${ids.join(' ')}`);
process.exit(fails.length ? 1 : 0);
