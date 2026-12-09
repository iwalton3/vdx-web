import { describe } from '/tests/framework/test-runner.js';
import { defineComponent, html, when, flushSync, nextRender, flushEffects } from '/lib/framework.js';
import { out, frame, tick } from '/probes/rec.js';
// p01 with options-format components (data(), computed:, methods, hooks)
const log = [];
const L = (s) => log.push(s);
defineComponent('p01b-child', {
    props: { v: 0, w: 0 },
    data() { L('child.data v=' + this.props.v + ' propsKeys=' + Object.keys(this.props).join(',')); return { n: 0 }; },
    computed: { dbl() { L('child.getter'); return this.props.v * 2; } },
    propsChanged(k, nv, ov) { L(`child.pc ${k} ${ov}->${nv} sib w=${this.props.w} dbl=${this.dbl}`); },
    mounted() { L('child.mounted v=' + this.props.v + ' dom=' + (this.querySelector('b') || {}).textContent); },
    afterRender() { L('child.afterRender'); },
    unmounted() { L('child.unmounted'); },
    template() { L('child.tpl v=' + this.props.v); return html`<b>${this.props.v}</b><i title="${this.props.v}">i</i>`; }
});
defineComponent('p01b-parent', {
    data() { L('parent.data'); return { v: 1, w: 1, show: true, cls: 'a' }; },
    mounted() { L('parent.mounted childV=' + (this.querySelector('p01b-child') || {}).v); },
    template() {
        L('parent.tpl');
        return html`<div class="${this.state.cls}"><span>${this.state.v}</span>
          ${when(this.state.show, () => html`<p01b-child v="${this.state.v}" w="${this.state.w}"></p01b-child>`)}
          <input id="t" value="${this.state.v}"></div>`;
    }
});
function snap(el, tag) {
    const c = el.querySelector('p01b-child');
    L(`${tag}: span=${el.querySelector('span').textContent} div.class=${el.querySelector('div').className} childProp=${c && c.props.v} childB=${c && (c.querySelector('b') || {}).textContent} childTitle=${c && (c.querySelector('i') || {}).title} input=${el.querySelector('#t').value}`);
}
describe('p01b options-format trace', function (it) {
    it('mount', async () => {
        log.length = 0;
        const pre = document.createElement('p01b-child'); pre.v = 42; L('pre-connect set: props.v=' + (pre.props && pre.props.v));
        document.body.appendChild(pre); await frame(); L('pre-connected child b=' + pre.querySelector('b').textContent + ' dbl=' + pre.dbl); pre.remove();
        const el = document.createElement('p01b-parent'); document.body.appendChild(el);
        L('-- appended'); await tick(); L('-- mt1'); await frame(); snap(el, 'after mount'); out('mount', log); window.__p01b = el;
    });
    it('write', async () => {
        const el = window.__p01b; log.length = 0;
        el.state.v = 2; el.state.w = 2; el.state.cls = 'b';
        await tick(); snap(el, 'mt1'); await tick(); snap(el, 'mt2'); await frame(); snap(el, 'frame'); out('write', log);
    });
    it('flushSync + nextRender', async () => {
        const el = window.__p01b; log.length = 0;
        flushSync(() => { el.state.v = 3; }); snap(el, 'after flushSync');
        el.state.v = 4; await nextRender(); snap(el, 'after nextRender'); out('flush', log);
    });
    it('detached', async () => {
        const el = window.__p01b; log.length = 0;
        const c = el.querySelector('p01b-child'); c.remove(); c.v = 9;
        L('detached dbl=' + c.dbl); document.body.appendChild(c); await frame(); L('re b=' + c.querySelector('b').textContent);
        c.remove(); el.remove(); out('detached', log);
    });
});
