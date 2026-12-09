import { describe, assert } from '/tests/framework/test-runner.js';
import * as fw from '/lib/framework.js';
describe('move fallback flag is public', it => {
    it('lib/framework.js exports setForceMoveFallback and usesMoveBefore', () => {
        assert.equal(typeof fw.setForceMoveFallback, 'function', 'setForceMoveFallback exported');
        assert.equal(typeof fw.usesMoveBefore, 'function', 'usesMoveBefore exported');
        const has = typeof Element.prototype.moveBefore === 'function';
        try { fw.setForceMoveFallback(true); assert.equal(fw.usesMoveBefore(), false, 'forced: fallback');
              fw.setForceMoveFallback(false); assert.equal(fw.usesMoveBefore(), has, 'unforced: browser'); }
        finally { fw.setForceMoveFallback && fw.setForceMoveFallback(false); }
    });
});
