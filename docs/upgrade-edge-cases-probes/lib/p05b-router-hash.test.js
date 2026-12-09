import { describe } from '/tests/framework/test-runner.js';
import { defineComponent, Component, html } from '/lib/framework.js';
import { enableRouting } from '/lib/router.js';
import { out, frame } from '/probes/rec.js';
// Hash mode (no <base>): router-link's handleClick does nothing on either tree; the browser follows href.
describe('p05b router-link, hash mode', function (it) {
    it('child preventDefault in hash mode', async () => {
        const outlet = document.createElement('router-outlet'); document.body.appendChild(outlet);
        class Home extends Component { template() { return html`<i>home</i>`; } }
        defineComponent('p05b-home', Home);
        const r = enableRouting(outlet, { '/': { component: 'p05b-home' }, '/x': { component: 'p05b-home' } });
        await frame();
        const navs = []; r.navigate = (to) => { navs.push(to); };
        class W extends Component { stop(e) { e.preventDefault(); } template() { return html`<router-link to="/x"><span on-click="stop">in</span></router-link>`; } }
        defineComponent('p05b-w', W);
        const w = document.createElement('p05b-w'); document.body.appendChild(w); await frame();
        const h0 = location.hash;
        w.querySelector('span').click(); await frame();
        out('hashChildPrevented', { useHTML5: r.useHTML5, navs, hashBefore: h0, hashAfter: location.hash });
    });
});
