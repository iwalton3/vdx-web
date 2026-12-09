// Upgrading 4: "a Store getter run[s] at [its] first read, not once at connect".
import { describe } from '/tests/framework/test-runner.js';
import { Store } from '/lib/framework.js';
import { out } from '/probes/rec.js';
describe('n04', it => {
    it('store getter laziness', async () => {
        let runs = 0;
        class S extends Store { constructor() { super(); this.state = { n: 1 }; } get dbl() { runs++; return this.state.n * 2; } }
        const s = new S();
        const R = { afterCtor: runs };
        await Promise.resolve(); R.afterMicrotask = runs;
        R.v = s.dbl; R.afterRead = runs;
        s.state.n = 2; R.afterWrite = runs; R.v2 = s.dbl; R.afterRead2 = runs;
        s.dispose && s.dispose(); R.afterDispose = s.dbl;
        out('storeLazy', R);
    });
});
