/**
 * Framework Unit Test Runner
 *
 * Uses Puppeteer to run the framework unit tests from /tests/framework/index.html
 * and prints the results to console.
 *
 * The page's console is streamed for reading along, but the verdict comes from
 * window.__VDX_TEST_RESULTS__, which the page sets from the runner's own state
 * once every test has run. Failing test names are printed from that object, so
 * they cannot be lost to console-stream ordering on the way out.
 */

const puppeteer = require('puppeteer');
const { spawnSync } = require('child_process');
const path = require('path');

const TEST_URL = process.env.TEST_URL || ((process.env.E2E_ORIGIN || 'http://localhost:9000') + '/tests/framework/');
const VIEWPORT = { width: 1400, height: 900 };
// The whole page in one wait: ~95 s on one machine (early Dec 2026); the loop-stop files then
// added about 100 s (each loop must run over a second to be stopped)
const TIMEOUT_MS = 480000;

async function runFrameworkTests() {
    // dist/ first: the suite below runs lib/, and dist/ is what ships. A
    // bundle that does not parse, or lags lib/, fails here before a single
    // browser test runs - and tests/framework/dist-bundle.test.js then
    // renders through the real bundle.
    const distCheck = spawnSync(process.execPath,
        [path.join(__dirname, '..', 'node', 'dist-check.mjs')], { stdio: 'inherit' });
    if (distCheck.status !== 0) {
        console.error('\n💥 dist/ check failed - see above\n');
        return 1;
    }

    // Size and component-count figures on the site/docs must match dist/ and ui/.
    for (const args of [['--self-test'], []]) {
        const r = spawnSync(process.execPath,
            [path.join(__dirname, '..', 'node', 'site-numbers.mjs'), ...args], { stdio: 'inherit' });
        if (r.status !== 0) {
            console.error('\n💥 site figure check failed - see above\n');
            return 1;
        }
    }

    // The framework's internal element names: INTERNAL_NAMES must match the code.
    const internalNames = spawnSync(process.execPath,
        [path.join(__dirname, '..', 'node', 'internal-names.mjs')], { stdio: 'inherit' });
    if (internalNames.status !== 0) {
        console.error('\n💥 internal-names check failed - see above\n');
        return 1;
    }

    // lib/componentlib.d.ts types each cl-* prop under its declared name.
    const dtsProps = spawnSync(process.execPath,
        [path.join(__dirname, '..', 'node', 'dts-props.mjs')], { stdio: 'inherit' });
    if (dtsProps.status !== 0) {
        console.error('\n💥 dts-props check failed - see above\n');
        return 1;
    }

    // computed()/createEffect on 2000 random graphs: the hashes are pinned.
    const identity = spawnSync(process.execPath,
        [path.join(__dirname, '..', 'node', 'computed-identity.mjs')], { stdio: 'inherit' });
    if (identity.status !== 0) {
        console.error('\n💥 computed-identity check failed - see above\n');
        return 1;
    }

    // The tools: tokenizer, lint, optimizer, minifiers, bundler.
    for (const file of ['tools/scripts/test-js-tokens.mjs', 'tools/scripts/test-template-lint.mjs',
        'tools/scripts/test-optimize.mjs', 'tools/scripts/test-tool-fixtures.mjs',
        'tools/scripts/test-bundler-asi.mjs', 'tools/scripts/test-bundler-scan.mjs',
        'tools/scripts/test-tool-closure.mjs']) {
        const r = spawnSync(process.execPath, [path.join(__dirname, '..', '..', file)], { encoding: 'utf8' });
        const out = (r.stdout || '') + (r.stderr || '');
        if (r.status !== 0) {
            console.error(`${out}\n💥 ${file} failed - see above\n`);
            return 1;
        }
        console.log(out.trim().split('\n').pop());
    }

    console.log('🧪 Running Framework Unit Tests...\n');

    const browser = await puppeteer.launch({
        headless: 'new',
        // VDX_BROWSER=/path/to/chrome: a browser with Element.moveBefore (Chrome 133+);
        // the bundled Chrome 121 only exercises the move fallback.
        executablePath: process.env.VDX_BROWSER || undefined,
        protocolTimeout: TIMEOUT_MS + 60000,   // puppeteer's own 180 s default would end the wait first
        // gc(): for the tests that ask whether something is still held (when-isolation.test.js)
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--js-flags=--expose-gc']
    });

    try {
        const page = await browser.newPage();
        await page.setViewport(VIEWPORT);

        let runnerStarted = false;
        page.on('console', msg => {
            const text = msg.text();
            if (text.includes('Running tests...')) runnerStarted = true;
            if (msg.type() === 'error') {
                console.error(text);
            } else {
                console.log(text);
            }
        });

        // Nothing will ever set the results flag if a test module fails to
        // load (a 404 is not a page error) or throws while importing, so those
        // end the wait now rather than at the timeout.
        let abort;
        const aborted = new Promise((_, reject) => { abort = reject; });
        aborted.catch(() => {});   // it may fire during goto, before the race below exists
        page.on('pageerror', error => {
            console.error(`[PAGE ERROR] ${error.message}`);
            if (!runnerStarted) abort(new Error(`uncaught before the runner started: ${error.message}`));
        });
        // Only until the runner starts: every test module is a static import,
        // so a load failure lands before then, and some tests deliberately
        // request URLs that must fail.
        page.on('response', res => {
            if (!runnerStarted && res.status() >= 400 && /\.(m?js|html)(\?|$)/.test(res.url())) {
                abort(new Error(`${res.status()} loading ${res.url()}`));
            }
        });
        page.on('requestfailed', req => {
            if (!runnerStarted) {
                abort(new Error(`${req.failure()?.errorText || 'request failed'} loading ${req.url()}`));
            }
        });

        console.log(`Loading test page: ${TEST_URL}\n`);
        await page.goto(TEST_URL, { waitUntil: 'domcontentloaded' });

        let results;
        try {
            await Promise.race([
                page.waitForFunction(
                    () => window.__VDX_TEST_RESULTS__ !== undefined,
                    { timeout: TIMEOUT_MS, polling: 100 }
                ),
                aborted
            ]);
            results = await page.evaluate(() => window.__VDX_TEST_RESULTS__);
        } catch (error) {
            console.error('\n❌ The test page never reported results.');
            console.error(`   ${error.message}`);
            return 1;
        }

        const ok = results.failed === 0;
        console.log('\n' + '='.repeat(60));
        console.log('\n📊 Test Summary:');
        console.log(`   Total:        ${results.total}`);
        console.log(`   Passed:       ${results.passed} ✅`);
        console.log(`   Failed:       ${results.failed}${ok ? '' : ' ❌'}`);
        const rate = results.total > 0 ? Math.floor((results.passed / results.total) * 100) : 0;
        console.log(`   Success Rate: ${rate}%`);

        if (!ok) {
            console.log(`\n❌ Failing tests (${results.failures.length}):`);
            for (const f of results.failures) {
                console.log(`   ${f.suite} > ${f.name}`);
                console.log(`      ${f.message}`);
                if (f.expected !== undefined) {
                    console.log(`      Expected: ${f.expected}`);
                    console.log(`      Received: ${f.actual}`);
                }
            }
        }
        console.log('\n' + '='.repeat(60));
        console.log(ok ? '\n🎉 All tests passed!\n' : '\n💥 Some tests failed\n');
        return ok ? 0 : 1;
    } finally {
        await browser.close();
    }
}

runFrameworkTests().then(
    code => { process.exitCode = code; },
    error => {
        console.error('\n❌ Error running tests:');
        console.error(error.message);
        process.exitCode = 1;
    }
);
