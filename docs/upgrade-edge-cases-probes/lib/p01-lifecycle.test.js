import { describe } from '/tests/framework/test-runner.js';
import { defineComponent, Component, html, when, flushSync, nextRender, flushEffects } from '/lib/framework.js';
import { out, frame, tick } from '/probes/rec.js';

const log = [];
const L = (s) => log.push(s);
class Child extends Component {
    static props = { v: 0, w: 0 };
    constructor(p) { super(p); L('child.ctor v=' + p.v); this.state = { n: 0 }; }
    get dbl() { L('child.getter'); return this.props.v * 2; }
    propsChanged(k, nv, ov) { L(`child.pc ${k} ${ov}->${nv} sib w=${this.props.w} dbl=${this.dbl}`); }
    mounted() { L('child.mounted v=' + this.props.v + ' dom=' + (this.querySelector('b') || {}).textContent); }
    afterRender() { L('child.afterRender'); }
    unmounted() { L('child.unmounted'); }
    template() { L('child.tpl v=' + this.props.v); return html`<b>${this.props.v}</b><i title="${this.props.v}">i</i>`; }
}
defineComponent('p01-child', Child);
class Parent extends Component {
    constructor() { super(); L('parent.ctor'); this.state = { v: 1, w: 1, show: true, cls: 'a' }; }
    mounted() { L('parent.mounted childV=' + (this.querySelector('p01-child') || {}).v); }
    afterRender() { L('parent.afterRender'); }
    template() {
        L('parent.tpl');
        return html`<div class="${this.state.cls}"><span>${this.state.v}</span>
          ${when(this.state.show, () => html`<p01-child v="${this.state.v}" w="${this.state.w}"></p01-child>`)}
          <input id="t" value="${this.state.v}"><input id="c" type="checkbox" checked="${this.state.v > 1}"></div>`;
    }
}
defineComponent('p01-parent', Parent);

function snap(el, tag) {
    const c = el.querySelector('p01-child');
    L(`${tag}: span=${el.querySelector('span').textContent} div.class=${el.querySelector('div').className} childProp=${c && c.props.v} childB=${c && (c.querySelector('b') || {}).textContent} childTitle=${c && (c.querySelector('i') || {}).title} attrV=${c && c.getAttribute('v')} input=${el.querySelector('#t').value} checked=${el.querySelector('#c').checked}`);
}

describe('p01 lifecycle/timing trace', function (it) {
    it('mount', async () => {
        log.length = 0;
        const el = document.createElement('p01-parent');
        document.body.appendChild(el);
        L('-- appended (sync)');
        await tick(); L('-- 1 microtask'); await tick(); L('-- 2 microtasks');
        await frame(); L('-- frame');
        snap(el, 'after mount');
        out('mount', log);
        window.__p01 = el;
    });
    it('write two props + class', async () => {
        const el = window.__p01; log.length = 0;
        el.state.v = 2; el.state.w = 2; el.state.cls = 'b';
        snap(el, 'sync');
        await tick(); snap(el, 'mt1');
        await tick(); snap(el, 'mt2');
        await tick(); snap(el, 'mt3');
        await new Promise(r => setTimeout(r, 0)); snap(el, 'timeout0');
        await frame(); snap(el, 'frame');
        out('write', log);
    });
    it('flushEffects only', async () => {
        const el = window.__p01; log.length = 0;
        el.state.v = 3;
        flushEffects(); snap(el, 'after flushEffects');
        await frame(); snap(el, 'frame');
        out('flushEffects', log);
    });
    it('nextRender', async () => {
        const el = window.__p01; log.length = 0;
        el.state.v = 4; await nextRender(); snap(el, 'after nextRender');
        out('nextRender', log);
    });
    it('flushSync', async () => {
        const el = window.__p01; log.length = 0;
        flushSync(() => { el.state.v = 5; }); snap(el, 'after flushSync');
        await frame();
        out('flushSync', log);
    });
    it('toggle child off/on', async () => {
        const el = window.__p01; log.length = 0;
        el.state.show = false; await frame(); L('-- off');
        el.state.show = true; el.state.v = 6;
        await tick(); L('-- mt1'); await tick(); L('-- mt2'); await frame(); snap(el, 'on frame');
        out('toggle', log);
    });
    it('detached write then reattach', async () => {
        const el = window.__p01; log.length = 0;
        const c = el.querySelector('p01-child');
        const holder = document.createElement('div');
        c.remove(); L('-- removed');
        c.v = 99; L('detached getter dbl=' + c.dbl + ' props.v=' + c.props.v);
        holder.appendChild(c); document.body.appendChild(holder); await frame(); L('reattached b=' + c.querySelector('b').textContent);
        holder.remove(); el.remove(); await frame();
        out('detached', log);
    });
});
