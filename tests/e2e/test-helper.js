/**
 * Test Helper Utilities
 */

const puppeteer = require('puppeteer');

const BASE_URL = process.env.TEST_URL || ((process.env.E2E_ORIGIN || 'http://localhost:9000') + '/site/showcase/');
const VIEWPORT = { width: 1400, height: 900 };

class TestHelper {
    constructor() {
        this.browser = null;
        this.page = null;
        this.testsPassed = 0;
        this.testsFailed = 0;
        this.currentTest = '';
    }

    async setup() {
        this.browser = await puppeteer.launch({
            headless: 'new',
            // VDX_BROWSER=/path/to/chrome: a browser with Element.moveBefore (Chrome 133+);
            // the bundled Chrome 121 only exercises the move fallback.
            executablePath: process.env.VDX_BROWSER || undefined,
            args: ['--no-sandbox', '--disable-setuid-sandbox']
        });

        this.page = await this.browser.newPage();
        await this.page.setViewport(VIEWPORT);

        // Pin the color scheme so the 'auto' theme default resolves the same way
        // everywhere, regardless of the host's prefers-color-scheme. Tests that
        // want dark mode toggle it explicitly.
        await this.page.emulateMediaFeatures([
            { name: 'prefers-color-scheme', value: 'light' }
        ]);

        // Setup error handlers
        this.page.on('pageerror', error => {
            console.error(`[PAGE ERROR] ${error.message}`);
        });

        this.page.on('console', msg => {
            if (msg.type() === 'error') {
                console.error(`[CONSOLE ERROR] ${msg.text()}`);
            }
        });

        await this.page.goto(BASE_URL, { waitUntil: 'networkidle2' });
        await this.page.waitForTimeout(1000);
    }

    async teardown() {
        if (this.browser) {
            await this.browser.close();
        }

        console.log('\nTest Results:');
        console.log(`  Passed: ${this.testsPassed} ✅`);
        console.log(`  Failed: ${this.testsFailed} ${this.testsFailed > 0 ? '❌' : ''}`);

        if (this.testsFailed > 0) {
            process.exit(1);
        }
    }

    async test(name, fn) {
        this.currentTest = name;
        try {
            await fn();
            console.log(`  ✅ ${name}`);
            this.testsPassed++;
        } catch (error) {
            console.error(`  ❌ ${name}`);
            console.error(`     ${error.message}`);
            this.testsFailed++;
        }
    }

    async assert(condition, message) {
        if (!condition) {
            throw new Error(message || 'Assertion failed');
        }
    }

    async assertEqual(actual, expected, message) {
        if (actual !== expected) {
            throw new Error(message || `Expected ${expected}, got ${actual}`);
        }
    }

    async assertGreaterThan(actual, expected, message) {
        if (actual <= expected) {
            throw new Error(message || `Expected ${actual} > ${expected}`);
        }
    }

    async assertExists(selector, message, timeout = 5000) {
        try {
            await this.page.waitForSelector(selector, { timeout });
        } catch (error) {
            throw new Error(message || `Element ${selector} not found`);
        }
    }

    async assertNotExists(selector, message, timeout = 5000) {
        try {
            await this.page.waitForSelector(selector, { hidden: true, timeout });
        } catch (error) {
            throw new Error(message || `Element ${selector} should not exist`);
        }
    }

    async selectComponent(name) {
        // Expand all groups one at a time to avoid state interference
        const groups = await this.page.evaluate(() => {
            const items = document.querySelectorAll('.nav-item.has-children');
            return Array.from(items).map(el => el.querySelector('.nav-label')?.textContent.trim());
        });

        for (const groupName of groups) {
            await this.page.evaluate((gn) => {
                const items = Array.from(document.querySelectorAll('.nav-item.has-children'));
                const group = items.find(el => el.querySelector('.nav-label')?.textContent.trim() === gn);
                if (group) {
                    const arrow = group.querySelector('.nav-arrow');
                    if (!arrow || !arrow.classList.contains('expanded')) {
                        group.click();
                    }
                }
            }, groupName);
            await this.page.waitForTimeout(100);
        }
        await this.page.waitForTimeout(200);

        // Now try to find and click the component
        await this.page.evaluate((componentName) => {
            // Try cl-shell nav structure - prefer sub-items (actual components) over categories
            // First try to find in sub-items (these are the actual components)
            const subItems = Array.from(document.querySelectorAll('.nav-item.sub'));
            const subItem = subItems.find(el => {
                const label = el.querySelector('.nav-label');
                return label && label.textContent.trim() === componentName;
            });
            if (subItem) {
                subItem.click();
                return;
            }

            // Fallback to all nav items (for components that might not be in sub-items)
            const navItems = Array.from(document.querySelectorAll('.nav-item'));
            const navItem = navItems.find(el => {
                const label = el.querySelector('.nav-label');
                return label && label.textContent.trim() === componentName;
            });
            if (navItem) {
                navItem.click();
                return;
            }

            // Fallback to old component-item structure
            const items = Array.from(document.querySelectorAll('.component-item'));
            const item = items.find(el => el.textContent.trim() === componentName);
            if (item) {
                item.click();
                return;
            }

            throw new Error(`Component ${componentName} not found in sidebar`);
        }, name);
        // Wait for component to be active
        try {
            await this.page.waitForSelector('.nav-item.active, .component-item.active', { timeout: 2000 });
        } catch (e) {
            // Some components might not set active state immediately
        }
        // Wait for rendering to complete (re-instantiation can take longer)
        await this.page.waitForTimeout(500);
    }

    async getActiveComponent() {
        return await this.page.evaluate(() => {
            const active = document.querySelector('.component-item.active');
            return active ? active.textContent.trim() : null;
        });
    }

    async clickTab(tabName) {
        await this.page.evaluate((name) => {
            const tabs = Array.from(document.querySelectorAll('.tab'));
            const tab = tabs.find(t => t.textContent.trim() === name);
            if (tab) {
                tab.click();
            }
        }, tabName);
        await this.page.waitForTimeout(200);
    }

    async searchComponents(query) {
        await this.page.type('.search-box input', query);
        await this.page.waitForTimeout(300);
    }

    async clearSearch() {
        await this.page.evaluate(() => {
            const input = document.querySelector('.search-box input');
            input.value = '';
            input.dispatchEvent(new Event('input', { bubbles: true }));
        });
        await this.page.waitForTimeout(300);
    }

    async countVisibleComponents() {
        return await this.page.evaluate(() => {
            return document.querySelectorAll('.component-item').length;
        });
    }

    async getComponentsByCategory(category) {
        return await this.page.evaluate((cat) => {
            const categories = Array.from(document.querySelectorAll('.category'));
            const categoryEl = categories.find(c => {
                const header = c.querySelector('.category-header');
                return header && header.textContent.trim() === cat;
            });

            if (!categoryEl) return [];

            const items = categoryEl.querySelectorAll('.component-item');
            return Array.from(items).map(item => item.textContent.trim());
        }, category);
    }

    async waitForElement(selector, timeout = 5000) {
        await this.page.waitForSelector(selector, { timeout });
    }

    // Helper to find elements inside shadow DOM
    async queryShadow(hostSelector, innerSelector) {
        return await this.page.evaluate((host, inner) => {
            const hostEl = document.querySelector(host);
            if (!hostEl || !hostEl.shadowRoot) return null;
            const innerEl = hostEl.shadowRoot.querySelector(inner);
            return innerEl ? true : null;
        }, hostSelector, innerSelector);
    }

    // Assert element exists inside shadow DOM
    async assertShadowExists(hostSelector, innerSelector, message) {
        const found = await this.queryShadow(hostSelector, innerSelector);
        if (!found) {
            throw new Error(message || `Element ${innerSelector} not found inside ${hostSelector}`);
        }
    }

    // Click element inside shadow DOM
    async clickShadow(hostSelector, innerSelector) {
        await this.page.evaluate((host, inner) => {
            const hostEl = document.querySelector(host);
            if (hostEl && hostEl.shadowRoot) {
                const innerEl = hostEl.shadowRoot.querySelector(inner);
                if (innerEl) innerEl.click();
            }
        }, hostSelector, innerSelector);
    }

    async screenshot(name) {
        await this.page.screenshot({
            path: `/tmp/componentlib-${name}.png`,
            fullPage: true
        });
    }
}

module.exports = TestHelper;
