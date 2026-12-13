#!/usr/bin/env node
/**
 * VDX Optimizer
 *
 * Copies source files, wrapping each reactive ${} of the html`` templates in
 * html.live(): state a slot reads directly re-runs that slot, not the template.
 * It inserts the wrappers and changes nothing else. See docs/optimization.md.
 *
 * Default mode: Optimizes ALL html`` templates (not just eval(opt()) wrapped)
 * --wrapped-only: Only optimize templates wrapped in eval(opt())
 *
 * Usage:
 *   node optimize.js --input ./src --output ./dist
 *   node optimize.js -i ./src -o ./dist --minify --sourcemap
 *   node optimize.js -i ./src -o ./dist --wrapped-only
 *
 * Options:
 *   --input, -i       Input directory (required)
 *   --output, -o      Output directory (required, except with --lint-only)
 *   --minify, -m      Minify JavaScript
 *   --sourcemap, -s   Generate source maps (implies --minify)
 *   --wrapped-only    Only optimize eval(opt()) wrapped templates (default: optimize all)
 *   --lint-only       Run the lints without transforming (no output required)
 *   --verbose, -v     Show processing details
 *   --dry-run         Preview without writing files
 *   --help, -h        Show help
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { parseError } from './parse-check.js';
import {
    maskStringsAndComments,
    findComponentClasses,
    buildRegistry as buildTemplateRegistry,
    lintTemplates,
    serializeRegistry,
    isDefaultExcluded as isTemplateLintExcluded,
} from './template-lint.js';
import { tokenize, allTokens, minify, rewriteEmbedded, TokenizeError } from './js-tokens.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// =============================================================================
// CLI Argument Parsing
// =============================================================================

function parseArgs() {
    const args = process.argv.slice(2);
    const options = {
        input: null,
        output: null,
        minify: false,
        sourcemap: false,
        lintOnly: false,
        verbose: false,
        dryRun: false,
        exclude: [],
        templatesOnly: false,
        includeTests: false,
        disable: new Set()
    };

    for (let i = 0; i < args.length; i++) {
        switch (args[i]) {
            case '--input':
            case '-i':
                options.input = args[++i];
                break;
            case '--output':
            case '-o':
                options.output = args[++i];
                break;
            case '--minify':
            case '-m':
                options.minify = true;
                break;
            case '--sourcemap':
            case '-s':
                options.sourcemap = true;
                options.minify = true;  // Source maps imply minify
                break;
            case '--lint-only':
            case '-l':
                options.lintOnly = true;
                break;
            case '--auto-fix':
                console.error('--auto-fix was removed: it edited source by name. Run --lint-only, which names each line and what to write.');
                process.exit(1);
                break;
            case '--verbose':
            case '-v':
                options.verbose = true;
                break;
            case '--dry-run':
                options.dryRun = true;
                break;
            case '--strict':
            case '--wrapped-only':
                // Accepted for build and CI lines that still pass them; they change nothing
                break;
            case '--templates-only':
                // Run only the template lint (implies --lint-only)
                options.templatesOnly = true;
                options.lintOnly = true;
                break;
            case '--include-tests':
                // Template lint skips tests/ trees by default (deliberate error cases)
                options.includeTests = true;
                break;
            case '--disable':
                // Comma-separated template-lint check ids (e.g. t1-handler)
                for (const id of (args[++i] || '').split(',')) {
                    if (id.trim()) options.disable.add(id.trim());
                }
                break;
            case '--emit-registry':
                // Write the component registry (tags -> props/methods/state/
                // events) as JSON - a hook for future editor tooling
                options.emitRegistry = args[++i];
                break;
            case '--exclude':
            case '-x':
                // Comma-separated path prefixes (relative to input) to copy verbatim,
                // skipping optimization and minification.
                options.exclude.push(...args[++i].split(',').map(s => s.trim()).filter(Boolean));
                break;
            case '--help':
            case '-h':
                showHelp();
                process.exit(0);
        }
    }

    return options;
}

function showHelp() {
    console.log(`
VDX Optimizer

Copies source files, isolating each reactive \${} of the html\`\` templates: state a
slot reads directly re-runs that slot, not the template. Nothing else is rewritten.

Usage:
  node optimize.js --input <dir> --output <dir> [options]
  node optimize.js --input <dir> --lint-only

Examples:
  node optimize.js -i ./ui -o ./ui-opt
  node optimize.js -i ./src -o ./dist --minify --sourcemap
  node optimize.js -i ./src -o ./dist --wrapped-only
  node optimize.js -i ./src --lint-only              # Lint (CI: exit 2 on an error)

Options:
  --input, -i       Input directory (required)
  --output, -o      Output directory (required, except with --lint-only)
  --minify, -m      Minify JavaScript output
  --sourcemap, -s   Generate source maps (implies --minify)
  --wrapped-only    Only optimize templates wrapped in eval(opt())
                    Default: optimize ALL html\`\` templates
  --lint-only, -l   Lint ALL files, writing nothing. Exit code 2 on any error;
                    warnings and advice do not affect it
  --strict          Accepted and changes nothing: --lint-only runs every check
  --exclude, -x     Comma-separated path prefixes (relative to input) to copy
                    verbatim, skipping optimization and minification
                    e.g. --exclude bundle-demo,tests
  --templates-only  Run only the template binding lint (implies --lint-only)
  --disable         Comma-separated template-lint check ids to skip
                    e.g. --disable t1-handler
  --include-tests   Template-lint tests/ trees too (skipped by default -
                    they contain deliberate error cases)
  --emit-registry   Write the component registry (tag -> props/methods/state/
                    events) as JSON, e.g. --emit-registry registry.json
  --verbose, -v     Show detailed processing information, and the lint's advice
  --dry-run         Preview files that would be processed without writing
  --help, -h        Show this help message

What the optimizer does:
  1. Wraps each \${expr} that reads this.state, this.stores or this.props (or a
     member of a local holding one) as \${html.live(() => (expr))}
  2. Strips eval(opt()) wrappers (they become redundant)
  3. Optionally minifies, with source maps

Captured names:
  An error - contain() re-runs without the template, so the name freezes:
    const { count } = this.state;
    \${contain(() => html\`\${count}\`)}        // read this.state.count in there

  Correct, only coarse (advice, with --verbose) - the template re-runs when
  count changes; a slot that reads this.state.count itself is isolated:
    const { count } = this.state;
    return html\`\${count}\`;

This eliminates the need for 'unsafe-eval' CSP and runtime eval().
`);
}

// =============================================================================
// Captured names: a local of template() read inside a hand-written contain()
// =============================================================================

const isP = (t, ...vs) => !!t && t.t === 'p' && vs.includes(t.v);
const isId = (t, ...vs) => !!t && t.t === 'id' && vs.includes(t.v);
const isMember = (t) => isP(t, '.', '?.');

/** Index of the bracket that closes the one at toks[i]. */
function closing(toks, i) {
    for (let depth = 0; i < toks.length; i++) {
        if (isP(toks[i], '(', '[', '{')) depth++;
        else if (isP(toks[i], ')', ']', '}') && --depth === 0) break;
    }
    return i;
}

function startsFunction(toks, i) {
    if (isId(toks[i], 'async')) i++;
    return isId(toks[i], 'function') || (toks[i]?.t === 'id' && isP(toks[i + 1], '=>'))
        || (isP(toks[i], '(') && isP(toks[closing(toks, i) + 1], '=>'));
}

/** The whole of this.state or of a store: reads through it are tracked where they happen. */
const isLive = (path) => /^this\.(?:state|stores(?:\.[\w$]+(?:\.state)?)?)$/.test(path);

/**
 * What an initialiser takes from state: null (nothing, or a function), { path } for exactly a path
 * off this.state or this.stores, else { sure } - sure when a member is read there and then, not when
 * the read is in a function or all of this.state is handed to something.
 */
function heldState(toks) {
    if (startsFunction(toks, 0)) return null;
    let found = null, inFunction = false;
    const flat = [...allTokens(toks)];
    for (let k = 0; k < flat.length; k++) {
        if (isP(flat[k], '=>') || isId(flat[k], 'function')) inFunction = true;
        if (!isId(flat[k], 'this') || !isMember(flat[k + 1]) || !isId(flat[k + 2], 'state', 'stores')) continue;
        let path = 'this', end = k + 1;
        for (; isMember(flat[end]) && flat[end + 1]?.t === 'id'; end += 2) path += '.' + flat[end + 1].v;
        if (k === 0 && end === flat.length) return { path };
        found = { sure: !!found?.sure || (!inFunction && (!isLive(path) || isP(flat[end], '['))) };
    }
    return found;
}

/** The names a pattern binds, each with the path it takes when `path` (what is destructured) is known. */
function* patternNames(toks, i, path) {
    if (toks[i].t === 'id') { yield { t: toks[i], path }; return; }
    const end = closing(toks, i), object = isP(toks[i], '{');
    for (let k = i + 1; k < end; k++) {
        if (isP(toks[k], ',')) continue;
        let key = null;
        const rest = isP(toks[k], '...');
        if (rest) k++;
        else if (object && isP(toks[k], '[')) k = closing(toks, k) + 2;      // a computed key
        else if (object) { key = toks[k].v; if (isP(toks[k + 1], ':')) k += 2; }
        const names = [...patternNames(toks, k, path && key ? `${path}.${key}` : null)];
        if (isP(toks[k], '{', '[')) k = closing(toks, k);
        const withDefault = isP(toks[k + 1], '=');
        for (const n of names) yield withDefault ? { ...n, withDefault } : n;
        while (k + 1 < end && !isP(toks[k + 1], ',')) k = isP(toks[k + 1], '(', '[', '{') ? closing(toks, k + 1) : k + 1;
    }
}

/** Index just past the initialiser that starts at toks[i]. */
function endOfInitialiser(toks, i, to) {
    for (let k = i; k < to; k++) {
        const t = toks[k], prev = toks[k - 1];
        if (isP(t, ',', ';', ')', ']', '}')) return k;
        if (k > i && t.nl && (prev.operand || prev.arrow) && (t.t === 'id' ? !isId(t, 'in', 'instanceof') : t.t === 'num' || t.t === 'str')) return k;
        if (isP(t, '(', '[', '{')) k = closing(toks, k);
    }
    return to;
}

/** The body of every template(): a method, a property, a prototype assignment, with or without eval(opt()). */
function* templateBodies(toks) {
    for (let i = 0; i < toks.length; i++) {
        if (toks[i].t === 'tpl') for (const ex of toks[i].exprs) yield* templateBodies(ex.tokens);
        if (!isId(toks[i], 'template')) continue;
        let k = i + 1;
        while (isP(toks[k], ':', '=', '(', ')', '=>') || isId(toks[k], 'eval', 'opt', 'function')) k++;
        if (isP(toks[k], '{') && toks[k].body) yield { toks, from: k + 1, to: closing(toks, k) };
    }
}

const ASSIGN = ['=', '+=', '-=', '*=', '/=', '??=', '||=', '&&=', '++', '--'];

/**
 * A name template() takes from state and a contain() reads freezes there: the boundary re-runs without
 * the template. An error when that is certain. A name the template() binds or writes more than once
 * is only a warning, as is a read this cannot place: no scopes are resolved here. Not reported: the
 * whole of this.state or of a store, and a function (a name that is called).
 */
function lintCapturedNames(source) {
    const issues = new Map();
    for (const { toks: body, from: first, to: last } of templateBodies(tokenize(source))) {
        const bindings = new Map(), boundAt = new Set(), reads = [];
        const bind = (t, scopeEnd, held = null) => {
            boundAt.add(t.s);
            if (!bindings.has(t.v)) bindings.set(t.v, []);
            bindings.get(t.v).push({ at: t.s, scopeEnd, held });
        };
        const declare = (toks, k, to, scopeEnd) => {
            for (;;) {
                const patEnd = isP(toks[k], '{', '[') ? closing(toks, k) : k;
                const hasInit = isP(toks[patEnd + 1], '=');
                const end = hasInit ? endOfInitialiser(toks, patEnd + 2, to) : patEnd + 1;
                const from = hasInit ? heldState(toks.slice(patEnd + 2, end)) : null;
                for (const { t, path, withDefault } of patternNames(toks, k, from?.path ?? null)) {
                    let held = null;
                    if (path && !isLive(path)) held = { path, sure: true, withDefault };
                    else if (from && !path) held = { sure: from.path ? !isLive(from.path) : from.sure };
                    bind(t, scopeEnd, held);
                }
                if (!isP(toks[end], ',') || end >= to) return;
                k = end + 1;
            }
        };
        const walk = (toks, from, to, scopeEnd, boundary) => {
            for (let k = from; k < to; k++) {
                const t = toks[k], prev = toks[k - 1], next = toks[k + 1];
                if (t.t === 'tpl') { for (const ex of t.exprs) walk(ex.tokens, 0, ex.tokens.length, scopeEnd, boundary); continue; }
                if (isP(t, '(')) {
                    const after = toks[closing(toks, k) + 1];
                    if (isP(after, '=>') || (isP(after, '{') && after.body)) {
                        for (let j = k + 1; toks[j] !== after; j++) if (toks[j].t === 'id' && !isMember(toks[j - 1]) && !isP(toks[j + 1], ':')) bind(toks[j], scopeEnd);
                    }
                }
                if (isP(t, '{')) { const end = closing(toks, k); walk(toks, k + 1, end, toks[end].s, boundary); k = end; continue; }
                if (t.t !== 'id' || (isMember(prev) && !(t.v === 'contain' && isId(toks[k - 2], 'html')))) continue;
                if (isId(t, 'const', 'let', 'var') && (next.t === 'id' || isP(next, '{', '['))) { declare(toks, k + 1, to, scopeEnd); continue; }
                if (t.v === 'contain' && isP(next, '(') && startsFunction(toks, k + 2)) {
                    const end = closing(toks, k + 1);
                    walk(toks, k + 2, end, scopeEnd, { call: t.s, start: next.e });
                    k = end;
                    continue;
                }
                if (boundAt.has(t.s) || (isP(next, ':') && isP(prev, '{', ','))) continue;
                if (isP(next, '=>') || isP(next, ...ASSIGN)) { bind(t, scopeEnd); continue; }
                if (boundary && !isP(next, '(')) reads.push({ name: t.v, at: t.s, boundary });
            }
        };
        walk(body, first, last, body[last].s, null);
        for (const { name, at, boundary } of reads) {
            const all = bindings.get(name) || [];
            const held = all.find(b => b.held && b.at < boundary.start && at < b.scopeEnd)?.held;
            const key = `${boundary.call}:${name}`;
            if (!held || issues.has(key)) continue;
            const { path, withDefault } = held, from = path ? path + (withDefault ? ' with a default' : '') : 'computed from state';
            const fix = path && !withDefault ? `read ${path} inside the contain()` : 'compute it inside the contain()';
            issues.set(key, {
                line: source.slice(0, boundary.call).split('\n').length, variable: name,
                severity: held.sure && all.length === 1 ? 'error' : 'warn',
                message: held.sure && all.length === 1 ? `contain() captures '${name}' (${from}), which freezes there: ${fix}`
                    : `contain() may capture '${name}' (${from}), which would freeze there: ${fix}`
                        + (all.length > 1 ? `. '${name}' is bound or written more than once in this template()` : ''),
            });
        }
    }
    return [...issues.values()];
}

/**
 * Lint class-authored components for class fields that shadow declared props
 * (or the reserved children/slots/style properties). The framework removes
 * such fields at mount with a console warning; the correct pattern is to put
 * the default value in `static props`. Understands same-file inheritance
 * (class Sub extends Base extends Component).
 */
function lintClassComponentFields(source, filename = '') {
    const issues = [];
    if (!/\bclass\b[^{]*?\bextends\b/.test(source)) return issues;

    const masked = maskStringsAndComments(source);

    // Class declarations and expressions, anonymous ones keyed by their tag
    // (template-lint.js findComponentClasses, the one class finder)
    const classes = new Map(); // key -> { label, superName, bodyStart, bodyEnd, props: Set }
    for (const [key, c] of findComponentClasses(source, masked)) {
        classes.set(key, { label: c.label, superName: c.superName, bodyStart: c.bodyStart, bodyEnd: c.bodyEnd, props: new Set() });
    }

    // A class is a component class if its superclass chain (within this file)
    // reaches `Component`
    const isComponentClass = (name, seen = new Set()) => {
        if (seen.has(name)) return false;
        seen.add(name);
        const cls = classes.get(name);
        if (!cls) return false;
        if (cls.superName === 'Component') return true;
        return isComponentClass(cls.superName, seen);
    };

    // Parse `static props = { key: ..., ... }` keys (top level of the object)
    const collectStaticProps = (cls) => {
        const body = masked.slice(cls.bodyStart, cls.bodyEnd);
        const propsMatch = /(?:^|[\n;{}])\s*static\s+props\s*=\s*\{/.exec(body);
        if (!propsMatch) return;
        let i = propsMatch.index + propsMatch[0].length;
        let depth = 1;
        const objStart = i;
        while (i < body.length && depth > 0) {
            if (body[i] === '{' || body[i] === '[' || body[i] === '(') depth++;
            else if (body[i] === '}' || body[i] === ']' || body[i] === ')') depth--;
            i++;
        }
        const objBody = body.slice(objStart, i - 1);
        // Keys at depth 0 of the object: identifier followed by `:` (values may
        // be nested objects - only scan where nesting depth is zero)
        let d = 0;
        let segStart = 0;
        const segments = [];
        for (let k = 0; k < objBody.length; k++) {
            const ch = objBody[k];
            if (ch === '{' || ch === '[' || ch === '(') d++;
            else if (ch === '}' || ch === ']' || ch === ')') d--;
            else if (ch === ',' && d === 0) {
                segments.push(objBody.slice(segStart, k));
                segStart = k + 1;
            }
        }
        segments.push(objBody.slice(segStart));
        for (const seg of segments) {
            const keyMatch = /^\s*([A-Za-z_$][\w$]*)\s*:/.exec(seg);
            if (keyMatch) cls.props.add(keyMatch[1]);
        }
    };

    for (const cls of classes.values()) collectStaticProps(cls);

    // Effective props = own + inherited (same-file chain)
    const effectiveProps = (name) => {
        const result = new Set();
        let current = name;
        const seen = new Set();
        while (current && classes.has(current) && !seen.has(current)) {
            seen.add(current);
            for (const p of classes.get(current).props) result.add(p);
            current = classes.get(current).superName;
        }
        return result;
    };

    const RESERVED_FIELDS = new Set(['children', 'slots', 'style']);

    for (const [name, cls] of classes) {
        if (!isComponentClass(name)) continue;
        const propNames = effectiveProps(name);
        const body = masked.slice(cls.bodyStart, cls.bodyEnd);

        // Class fields at body depth 0: `identifier =` (not `static`, not a
        // method, not `==`). Member starts follow a newline or `;`.
        let d = 0;
        for (let k = 0; k < body.length; k++) {
            const ch = body[k];
            if (ch === '{' || ch === '(' || ch === '[') { d++; continue; }
            if (ch === '}' || ch === ')' || ch === ']') { d--; continue; }
            if (d !== 0) continue;
            if (k > 0 && body[k - 1] !== '\n' && body[k - 1] !== ';' && body[k - 1] !== ' ') continue;

            const fieldMatch = /^([A-Za-z_$][\w$]*)\s*=[^=]/.exec(body.slice(k, k + 200));
            if (!fieldMatch) continue;
            const fieldName = fieldMatch[1];
            // Skip keywords that precede members, and skip non-member positions
            if (fieldName === 'static' || fieldName === 'get' || fieldName === 'set' || fieldName === 'async') continue;
            // Only consider positions at line start (fields are members, not
            // expressions inside a method - those are at depth > 0 anyway)
            const lineStart = body.lastIndexOf('\n', k) + 1;
            if (body.slice(lineStart, k).trim() !== '') continue;

            if (propNames.has(fieldName) || RESERVED_FIELDS.has(fieldName)) {
                const absolutePos = cls.bodyStart + k;
                const line = (masked.slice(0, absolutePos).match(/\n/g) || []).length + 1;
                const kind = propNames.has(fieldName) ? 'declared prop' : 'reserved property';
                issues.push({
                    line,
                    variable: fieldName,
                    path: `static props = { ${fieldName}: ... }`,
                    fixable: false,
                    message: `[${cls.label}] Class field "${fieldName}" shadows a ${kind} - the framework removes it at mount; move the default into static props`
                });
            }
            k += fieldMatch[1].length;
        }
    }

    return issues;
}

/**
 * Lint class components for a constructor write to a key its initial state
 * declares with linked(): the marker is installed only when the constructor
 * returns, so the write replaces it and the field is plain state from then on
 * (review r5, D4). Finds a write in the constructor body, and one hop away - in
 * a method of the class (or its same-file chain) the constructor calls as
 * this.m(...). Deeper calls and writes through another module are not seen.
 */
function lintLinkedConstructorWrites(source, filename = '') {
    const issues = [];
    if (!/\blinked\s*\(/.test(source) || !/\bclass\b[^{]*?\bextends\b/.test(source)) return issues;
    const masked = maskStringsAndComments(source);
    const spanAfter = (from) => {   // `from` is just past an opening brace
        let depth = 1, i = from;
        while (i < masked.length && depth > 0) {
            if (masked[i] === '{') depth++;
            else if (masked[i] === '}') depth--;
            i++;
        }
        return [from, i - 1];
    };
    const classes = new Map();
    for (const [key, c] of findComponentClasses(source, masked)) {
        classes.set(key, { label: c.label, superName: c.superName, start: c.bodyStart, end: c.bodyEnd });
    }
    // A method at the class body's top level: `name(...) {` at a line start
    const findMethod = (cls, name) => {
        const re = new RegExp(`(^|\\n)[ \\t]*(?:async[ \\t]+)?${name.replace(/\$/g, '\\$')}[ \\t]*\\([^)]*\\)[ \\t]*\\{`, 'g');
        const body = masked.slice(cls.start, cls.end);
        let d;
        while ((d = re.exec(body)) !== null) {
            const open = cls.start + d.index + d[0].length;
            // depth 0 of the class body only
            let depth = 0;
            for (let k = cls.start; k < cls.start + d.index; k++) {
                if (masked[k] === '{') depth++; else if (masked[k] === '}') depth--;
            }
            if (depth === 0) return spanAfter(open);
        }
        return null;
    };
    const chainMethod = (name, method) => {
        for (let c = name, seen = new Set(); c && classes.has(c) && !seen.has(c); c = classes.get(c).superName) {
            seen.add(c);
            const span = findMethod(classes.get(c), method);
            if (span) return span;
        }
        return null;
    };
    const lineOf = (pos) => (masked.slice(0, pos).match(/\n/g) || []).length + 1;
    // Function bodies nested in [a, b) - arrows and `function`s - run later (a
    // callback handed to a controller or a listener), after the marker is installed
    const deferred = (a, b) => {
        const out = [];
        const close = { '(': ')', '[': ']', '{': '}' };
        const bodyEnd = (k) => {   // k at the first char of a body: end index (exclusive)
            if (masked[k] === '{') return spanAfter(k + 1)[1] + 1;
            const stack = [];
            for (let i = k; i < b; i++) {
                const ch = masked[i];
                if (close[ch]) stack.push(close[ch]);
                else if (stack.length && ch === stack[stack.length - 1]) stack.pop();
                else if (!stack.length && (ch === ',' || ch === ';' || ch === ')' || ch === ']' || ch === '}')) return i;
            }
            return b;
        };
        const text = masked.slice(a, b);
        const re = /=>\s*|\bfunction\b[^(]*\([^)]*\)\s*/g;
        let m;
        while ((m = re.exec(text)) !== null) {
            const k = a + m.index + m[0].length;
            out.push([k, bodyEnd(k)]);
        }
        // A method shorthand in an object literal (`{ onPick() { ... } }`): after `{`
        // or `,`, so a statement such as `if (x) {` is not one
        const sh = /([{,]\s*)(?:async\s+)?([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{/g;
        while ((m = sh.exec(text)) !== null) {
            if (/^(?:if|for|while|switch|catch|with|function)$/.test(m[2])) continue;
            const k = a + m.index + m[0].length - 1;
            out.push([k, bodyEnd(k)]);
        }
        return out;
    };
    const inside = (ranges, pos) => ranges.some(([s, e]) => pos >= s && pos < e);
    const writes = ([a, b], keys) => {
        const out = [];
        const re = /this\.state\.([A-Za-z_$][\w$]*)\s*(?:=(?!=)|\+=|-=|\+\+|--)/g;
        const text = masked.slice(a, b);
        const later = deferred(a, b);
        let w;
        while ((w = re.exec(text)) !== null) {
            if (keys.has(w[1]) && !inside(later, a + w.index)) out.push({ key: w[1], pos: a + w.index });
        }
        return out;
    };

    for (const [name, cls] of classes) {
        const ctor = findMethod(cls, 'constructor');
        if (!ctor) continue;
        const ctorText = masked.slice(ctor[0], ctor[1]);
        // The initial state: `this.state = {` in the constructor, else a class field
        // `state = {` at the class body's top level
        let litOpen = -1;
        const lit = /this\.state\s*=\s*\{/.exec(ctorText);
        if (lit) litOpen = ctor[0] + lit.index + lit[0].length;
        else {
            const fre = /(^|[\n;])[ \t]*state[ \t]*=[ \t]*\{/g;
            const body = masked.slice(cls.start, cls.end);
            let f;
            while ((f = fre.exec(body)) !== null) {
                let depth = 0;
                for (let k = cls.start; k < cls.start + f.index; k++) {
                    if (masked[k] === '{') depth++; else if (masked[k] === '}') depth--;
                }
                if (depth === 0) { litOpen = cls.start + f.index + f[0].length; break; }
            }
        }
        if (litOpen < 0) continue;
        const [ls, le] = spanAfter(litOpen);
        // Top-level keys of the literal whose value is a linked(...) call
        const keys = new Set();
        let depth = 0, seg = ls;
        const segs = [];
        for (let k = ls; k <= le; k++) {
            const ch = masked[k];
            if (ch === '{' || ch === '[' || ch === '(') depth++;
            else if (ch === '}' || ch === ']' || ch === ')') depth--;
            if ((ch === ',' && depth === 0) || k === le) { segs.push(masked.slice(seg, k)); seg = k + 1; }
        }
        for (const s of segs) {
            const km = /^\s*([A-Za-z_$][\w$]*)\s*:\s*linked\s*\(/.exec(s);
            if (km) keys.add(km[1]);
        }
        if (keys.size === 0) continue;
        const report = (w, via) => issues.push({
            line: lineOf(w.pos),
            variable: w.key,
            path: `this.state.${w.key}`,
            fixable: false,
            message: `[${cls.label}] Constructor writes linked field "${w.key}"${via ? ` (via this.${via}())` : ''} - ` +
                'the write replaces the linked() marker, so the field is plain state; apply it in mounted() or fold it into the value function'
        });
        for (const w of writes(ctor, keys)) report(w, null);
        const called = new Set();
        const callRe = /this\.([A-Za-z_$][\w$]*)\s*\(/g;
        let c;
        const later = deferred(ctor[0], ctor[1]);
        while ((c = callRe.exec(ctorText)) !== null) if (!inside(later, ctor[0] + c.index)) called.add(c[1]);
        for (const method of called) {
            if (method === 'constructor') continue;
            const span = chainMethod(name, method);
            if (span) for (const w of writes(span, keys)) report(w, method);
        }
    }
    return issues;
}

// =============================================================================
// eval(opt()) Stripping
// =============================================================================

/**
 * Replace each eval(opt(fn)) by fn, so the output needs no eval(). An arrow becomes a function:
 * the eval()ed one gets the component as `this` that way too. Found on tokens, so the same words
 * in a string or a comment are text.
 */
function stripEvalOptCalls(source) {
    if (!/\beval\b/.test(source) || !/\bopt\b/.test(source)) return source;     // nothing to read: not tokenized
    const edits = [];
    const walk = (toks) => toks.forEach((t, i) => {
        if (t.t === 'tpl') { for (const ex of t.exprs) walk(ex.tokens); return; }
        const v = (k) => toks[k]?.v;
        if (t.t !== 'id' || t.v !== 'eval' || v(i + 1) !== '(' || v(i + 2) !== 'opt' || v(i + 3) !== '(') return;
        let close = i + 3;
        for (let depth = 0; close < toks.length; close++) {
            if (v(close) === '(') depth++;
            else if (v(close) === ')' && --depth === 0) break;
        }
        if (close === i + 4 || v(close + 1) !== ')') return;       // opt(), or eval(opt(f) + more)
        const end = toks[v(close - 1) === ',' ? close - 2 : close - 1].e;
        let fn = source.slice(toks[i + 4].s, end);
        if (v(i + 4) === '(' && v(i + 5) === ')' && v(i + 6) === '=>') {
            const body = source.slice(toks[i + 7].s, end);
            fn = v(i + 7) === '{' ? `function() ${body}` : `function() { return ${body}; }`;
        }
        edits.push([t.s, toks[close + 1].e, fn]);
    });
    walk(tokenize(source));
    edits.sort((a, b) => b[0] - a[0]);
    for (const [from, to, fn] of edits) source = source.slice(0, from) + fn + source.slice(to);
    return source;
}

// =============================================================================
// Minification (ported from bundler-esm.js)
// =============================================================================

const VLQ_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function vlqEncode(value) {
    let encoded = '';
    let vlq = value < 0 ? ((-value) << 1) | 1 : value << 1;

    do {
        let digit = vlq & 0x1f;
        vlq >>>= 5;
        if (vlq > 0) digit |= 0x20;
        encoded += VLQ_CHARS[digit];
    } while (vlq > 0);

    return encoded;
}

/**
 * Minify CSS by removing comments, collapsing whitespace, and removing unnecessary chars.
 */
function minifyCSS(css) {
    let result = css;

    // Remove CSS comments /* ... */
    result = result.replace(/\/\*[\s\S]*?\*\//g, '');

    // Collapse whitespace around special chars
    result = result.replace(/\s*([{};:,>+~])\s*/g, '$1');

    // Collapse multiple whitespace to single space
    result = result.replace(/\s+/g, ' ');

    // Remove space after opening brace and before closing brace
    result = result.replace(/\{\s+/g, '{');
    result = result.replace(/\s+\}/g, '}');

    // Remove trailing semicolons before closing braces
    result = result.replace(/;}/g, '}');

    // Remove leading/trailing whitespace
    result = result.trim();

    return result;
}

/**
 * Minify HTML template content for html`` templates.
 * - Removes HTML comments (<!-- ... -->)
 * - Removes whitespace between tags
 * - Squashes whitespace within tags to single space
 * - Preserves whitespace in <pre>, <code>, <script>, <style>, <textarea> tags
 */
function minifyHTMLTemplate(html) {
    // Tags where whitespace must be preserved
    const preserveTags = ['pre', 'code', 'script', 'style', 'textarea'];
    const preserved = [];
    let result = html;

    // Extract and preserve content from special tags
    for (const tag of preserveTags) {
        const regex = new RegExp(`(<${tag}[^>]*>)([\\s\\S]*?)(</${tag}>)`, 'gi');
        result = result.replace(regex, (match, open, content, close) => {
            const placeholder = `__PRESERVE_${preserved.length}__`;
            preserved.push(match);
            return placeholder;
        });
    }

    // Remove HTML comments (<!-- ... -->)
    result = result.replace(/<!--[\s\S]*?-->/g, '');

    // Collapse whitespace: multiple spaces/newlines -> single space
    result = result.replace(/\s+/g, ' ');

    // Remove space between tags: >   < becomes ><
    result = result.replace(/>\s+</g, '><');

    // Remove space between tag and expression: >   ${ becomes >${
    result = result.replace(/>\s+\$/g, '>$');

    // Remove space between expression and tag: }   < becomes }<
    result = result.replace(/\}\s+</g, '}<');

    // Remove space between adjacent expressions: }   ${ becomes }${
    result = result.replace(/\}\s+\$/g, '}$');

    // NOTE: Do NOT trim leading/trailing whitespace here - it may be significant
    // when the text part is inside an attribute value with expressions
    // e.g., class="tab ${condition}" needs the space before ${

    // Squash whitespace within opening tags (between attributes)
    // <div   class="foo"   id="bar"> becomes <div class="foo" id="bar">
    // But be careful to preserve quoted attribute values
    result = result.replace(/<([a-zA-Z][\w-]*)((?:\s+[^>]*?)?)\s*>/g, (match, tag, attrs) => {
        if (!attrs) return `<${tag}>`;
        // Squash whitespace between attributes to single space
        const squashedAttrs = attrs.replace(/\s+/g, ' ').trim();
        return `<${tag}${squashedAttrs ? ' ' + squashedAttrs : ''}>`;
    });

    // Restore preserved content (use function to avoid $-pattern issues)
    for (let i = 0; i < preserved.length; i++) {
        result = result.replace(`__PRESERVE_${i}__`, () => preserved[i]);
    }

    return result;
}

/**
 * Minify a standalone HTML file: inline <style> content and HTML whitespace.
 * Its inline scripts are processHtmlFile's.
 */
function minifyHTMLFile(html) {
    let result = html;

    // Minify inline <style> content
    result = result.replace(/(<style[^>]*>)([\s\S]*?)(<\/style>)/gi, (match, open, css, close) => {
        return open + minifyCSS(css) + close;
    });

    // Collapse whitespace in HTML (but preserve <pre>, <code>, etc.)
    const preserveTags = ['pre', 'code', 'textarea', 'script', 'style'];
    const preserved = [];

    for (const tag of preserveTags) {
        const regex = new RegExp(`(<${tag}[^>]*>[\\s\\S]*?</${tag}\\s*>)`, 'gi');
        result = result.replace(regex, (match) => {
            const placeholder = `__HTML_PRESERVE_${preserved.length}__`;
            preserved.push(match);
            return placeholder;
        });
    }

    // Remove HTML comments (<!-- ... -->)
    result = result.replace(/<!--[\s\S]*?-->/g, '');

    // Collapse whitespace
    result = result.replace(/\s+/g, ' ');
    result = result.replace(/>\s+</g, '><');

    // Restore preserved content
    // Use function replacer to avoid special $-pattern interpretation
    for (let i = 0; i < preserved.length; i++) {
        result = result.replace(`__HTML_PRESERVE_${i}__`, () => preserved[i]);
    }

    return result;
}

/**
 * Minify a standalone CSS file.
 */
function minifyCSSFile(css) {
    return minifyCSS(css);
}

/**
 * Minify embedded CSS and HTML within JavaScript code.
 * Finds styles: `...` blocks and html`...` templates and minifies their content.
 */
function minifyEmbeddedContent(code) {
    // Which backtick opens an html`` template or a styles block is tools/js-tokens.js's answer
    return rewriteEmbedded(code, { css: minifyCSS, html: minifyHTMLTemplate });
}

/**
 * Minify code and optionally generate source map.
 */
function minifyCode(code, generateMap = false, filename = 'source.js', collapseHtml = true) {
    let result = '';
    let i = 0;

    // Source map tracking
    let srcLine = 0, srcCol = 0;
    let outLine = 0, outCol = 0;
    let prevSrcLine = 0, prevSrcCol = 0, prevOutCol = 0;
    let prevNameIdx = 0;
    const mappings = [];
    let currentLineMappings = [];

    // Names array for source map (identifier names)
    const namesArray = [];
    const nameToIndex = new Map();

    function getNameIndex(name) {
        if (nameToIndex.has(name)) {
            return nameToIndex.get(name);
        }
        const idx = namesArray.length;
        namesArray.push(name);
        nameToIndex.set(name, idx);
        return idx;
    }

    function addMapping(name = null) {
        if (!generateMap) return;

        // Build VLQ mapping - 4 segments without name, 5 segments with name
        let mapping = vlqEncode(outCol - prevOutCol) +
            vlqEncode(0) +  // source index always 0
            vlqEncode(srcLine - prevSrcLine) +
            vlqEncode(srcCol - prevSrcCol);

        // Add 5th segment for identifier name
        if (name !== null) {
            const nameIdx = getNameIndex(name);
            mapping += vlqEncode(nameIdx - prevNameIdx);
            prevNameIdx = nameIdx;
        }

        currentLineMappings.push(mapping);
        prevOutCol = outCol;
        prevSrcLine = srcLine;
        prevSrcCol = srcCol;
    }

    function emit(char) {
        result += char;
        if (char === '\n') {
            outLine++;
            outCol = 0;
            prevOutCol = 0;
            if (generateMap) {
                mappings.push(currentLineMappings.join(','));
                currentLineMappings = [];
            }
        } else {
            outCol++;
        }
    }

    // Source position of offset `to` (offsets only ever move forward)
    function seek(to) {
        for (; i < to; i++) {
            if (code[i] === '\n') { srcLine++; srcCol = 0; } else srcCol++;
        }
    }

    addMapping();

    // What is a string, a comment, a regex or a line break is tools/js-tokens.js's answer
    // (the emitter bundler-esm.js shares); this function only keeps the source map.
    minify(code, {
        moduleSpaces: true,
        // false when minifyEmbeddedContent already ran: one pass owns the template text
        collapseHtml,
        // by UTF-16 unit, not code point: that is what a source map column counts
        emit: (text) => { for (let k = 0; k < text.length; k++) emit(text[k]); },
        mark: generateMap ? (offset, name) => { seek(offset); addMapping(name); } : null,
    });

    if (generateMap && currentLineMappings.length > 0) {
        mappings.push(currentLineMappings.join(','));
    }

    const output = { code: result };

    if (generateMap) {
        output.map = {
            version: 3,
            sources: [filename],
            sourcesContent: [code],
            names: namesArray,
            mappings: mappings.join(';')
        };
    }

    return output;
}

// =============================================================================
// HTML File Processing
// =============================================================================

// A quoted attribute value may hold a `>`
const PAGE_SCRIPT = /(<script(?=[\s/>])(?:"[^"]*"|'[^']*'|[^'">])*>)([\s\S]*?)(<\/script\s*>)/gi;

/** Does this <script ...> tag hold JavaScript? Anything else (JSON, an import map, a text template) is kept as written. */
function isInlineJs(openTag) {
    const attrs = new Map();
    for (const m of openTag.slice('<script'.length).matchAll(/([^\s=>"'/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
        attrs.set(m[1].toLowerCase(), m[2] ?? m[3] ?? m[4] ?? '');
    }
    const type = (attrs.get('type') || '').trim().toLowerCase();
    return !attrs.has('src') && (type === '' || type === 'module' || /^(?:text|application)\/(?:x-)?(?:java|ecma)script$/.test(type));
}

/** The page with fn applied to the text of each inline script that is JavaScript. */
function mapInlineScripts(html, fn) {
    return html.replace(PAGE_SCRIPT, (all, open, js, close) => js.trim() && isInlineJs(open) ? open + fn(js) + close : all);
}

// =============================================================================
// File Processing
// =============================================================================

/**
 * Process a single JavaScript file.
 */
function processJsFile(inputPath, outputPath, options) {
    let content = fs.readFileSync(inputPath, 'utf-8');
    const originalSize = content.length;
    const filename = path.basename(inputPath);

    // Extract shebang if present (e.g., #!/usr/bin/env node)
    let shebang = '';
    if (content.startsWith('#!')) {
        const newlineIdx = content.indexOf('\n');
        if (newlineIdx !== -1) {
            shebang = content.slice(0, newlineIdx + 1);
            content = content.slice(newlineIdx + 1);
        }
    }

    content = stripEvalOptCalls(content);

    // Minify if requested (CSS/HTML embedded content + JS)
    let sourceMap = null;
    if (options.minify) {
        if (options.sourcemap) {
            // When generating source maps, skip embedded content minification
            // to ensure accurate position mapping to the original source.
            const minified = minifyCode(content, true, filename);
            content = minified.code;
            sourceMap = minified.map;
            sourceMap.file = path.basename(outputPath);
            content += `\n//# sourceMappingURL=${path.basename(outputPath)}.map\n`;
        } else {
            // Without source maps, minify everything for smallest size
            content = minifyEmbeddedContent(content);
            const minified = minifyCode(content, false, filename, false);
            content = minified.code;
        }
    }

    // Restore shebang if present
    if (shebang) {
        content = shebang + content;
    }

    if (!options.dryRun) {
        // Ensure output directory exists
        const outputDir = path.dirname(outputPath);
        if (!fs.existsSync(outputDir)) {
            fs.mkdirSync(outputDir, { recursive: true });
        }

        fs.writeFileSync(outputPath, content);

        if (sourceMap) {
            fs.writeFileSync(outputPath + '.map', JSON.stringify(sourceMap));
        }
    }

    return {
        originalSize,
        outputSize: content.length,
        hasSourceMap: !!sourceMap,
        parseError: parseError(content)
    };
}

/**
 * Process a single HTML file.
 */
function processHtmlFile(inputPath, outputPath, options) {
    let content = fs.readFileSync(inputPath, 'utf-8');
    const originalSize = content.length;

    let broken = null;
    content = mapInlineScripts(content, (js) => {
        let out = stripEvalOptCalls(js);
        if (options.minify) out = minifyCode(minifyEmbeddedContent(out), false, 'source.js', false).code;
        if (out !== js) broken ??= parseError(out);
        return out;
    });

    // Minify HTML if requested
    if (options.minify) {
        content = minifyHTMLFile(content);
    }

    if (!options.dryRun) {
        const outputDir = path.dirname(outputPath);
        if (!fs.existsSync(outputDir)) {
            fs.mkdirSync(outputDir, { recursive: true });
        }
        fs.writeFileSync(outputPath, content);
    }

    return {
        originalSize,
        outputSize: content.length,
        hasSourceMap: false,
        parseError: broken
    };
}

/**
 * Process a single CSS file.
 */
function processCssFile(inputPath, outputPath, options) {
    let content = fs.readFileSync(inputPath, 'utf-8');
    const originalSize = content.length;

    if (options.minify) {
        content = minifyCSSFile(content);
    }

    if (!options.dryRun) {
        const outputDir = path.dirname(outputPath);
        if (!fs.existsSync(outputDir)) {
            fs.mkdirSync(outputDir, { recursive: true });
        }
        fs.writeFileSync(outputPath, content);
    }

    return {
        originalSize,
        outputSize: content.length,
        hasSourceMap: false
    };
}

/**
 * Copy a file without processing.
 */
function copyFile(inputPath, outputPath, options) {
    if (!options.dryRun) {
        const outputDir = path.dirname(outputPath);
        if (!fs.existsSync(outputDir)) {
            fs.mkdirSync(outputDir, { recursive: true });
        }
        fs.copyFileSync(inputPath, outputPath);
    }

    const stats = fs.statSync(inputPath);
    return {
        originalSize: stats.size,
        outputSize: stats.size,
        hasSourceMap: false
    };
}

/**
 * Walk a directory recursively and return all file paths.
 */
function walkDirectory(dir, baseDir = dir) {
    const files = [];
    const entries = fs.readdirSync(dir, { withFileTypes: true });

    for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);

        if (entry.isDirectory()) {
            // Skip hidden directories and node_modules
            if (entry.name.startsWith('.') || entry.name === 'node_modules') {
                continue;
            }
            files.push(...walkDirectory(fullPath, baseDir));
        } else if (entry.isFile()) {
            const relativePath = path.relative(baseDir, fullPath);
            files.push(relativePath);
        }
    }

    return files;
}

// =============================================================================
// Main Entry Point
// =============================================================================

/**
 * Lint-only mode: check files for issues without transforming.
 */
function runLintOnly(inputDir, options) {
    console.log(`VDX Optimizer - Lint Mode\n`);
    console.log(`Checking: ${inputDir}\n`);

    const files = walkDirectory(inputDir);
    let errorCount = 0;
    let templateWarnCount = 0;
    let filesWithIssues = 0;
    let checked = 0;

    // Template lint pass 1: component registry over ALL js files (tags and
    // component shapes may be referenced across files)
    const registryFiles = [];
    for (const relativePath of files) {
        const ext = path.extname(relativePath).toLowerCase();
        if (ext !== '.js' && ext !== '.mjs') continue;
        registryFiles.push({
            path: relativePath,
            content: fs.readFileSync(path.join(inputDir, relativePath), 'utf-8'),
        });
    }
    const templateRegistry = buildTemplateRegistry(registryFiles);
    if (options.emitRegistry) {
        fs.writeFileSync(options.emitRegistry, JSON.stringify(serializeRegistry(templateRegistry), null, 2) + '\n');
        console.log(`Component registry written to ${options.emitRegistry}\n`);
    }

    for (const relativePath of files) {
        const ext = path.extname(relativePath).toLowerCase();
        if (ext !== '.js' && ext !== '.mjs') continue;

        const inputPath = path.join(inputDir, relativePath);
        const content = fs.readFileSync(inputPath, 'utf-8');

        // A file the tokenizer refuses gets one t0-scan finding from lintTemplates below;
        // nothing else is run on it
        const refused = !!(templateRegistry.scans.get(relativePath) || {}).error;

        let issues = [];
        if (!options.templatesOnly && !refused) {
            issues = lintCapturedNames(content);
            issues = issues.concat(lintClassComponentFields(content, relativePath));
            issues = issues.concat(lintLinkedConstructorWrites(content, relativePath));
        }
        // tests/ trees are skipped by default - they contain deliberate errors. The checks above do
        // read them, so a refusal there is reported unless only the template lint runs.
        const templateLinted = options.includeTests || !isTemplateLintExcluded(relativePath);
        if (templateLinted || !options.templatesOnly) checked++;
        if (templateLinted || (refused && !options.templatesOnly)) {
            issues = issues.concat(lintTemplates(content, relativePath, templateRegistry, {
                disable: options.disable,
            }));
        } else if (refused) {
            console.error(`Warning: ${relativePath} could not be tokenized - it is excluded from the checks, but its components are missing from the registry`);
        }

        // warns and infos are advisory and never affect exit codes; no severity is an error
        const errors = issues.filter(i => i.severity !== 'warn' && i.severity !== 'info');
        const warns = issues.filter(i => i.severity === 'warn');
        const infos = options.verbose ? issues.filter(i => i.severity === 'info') : [];

        if (errors.length + warns.length + infos.length > 0) {
            filesWithIssues++;
            console.log(`\x1b[33m${relativePath}\x1b[0m`);  // Yellow filename

            const idTag = (issue) => issue.checkId ? `[${issue.checkId}] ` : '';
            for (const issue of errors) {
                console.log(`  \x1b[31m✗\x1b[0m Line ${issue.line}: ${idTag(issue)}${issue.message}`);
            }
            for (const issue of warns) {
                console.log(`  \x1b[33m⚠\x1b[0m Line ${issue.line}: ${idTag(issue)}${issue.message}`);
            }
            for (const issue of infos) {
                console.log(`  \x1b[90mℹ Line ${issue.line}: ${idTag(issue)}${issue.message}\x1b[0m`);
            }
            console.log('');

            errorCount += errors.length;
            templateWarnCount += warns.length;
        }
    }

    // As template-lint.js: a run that checked nothing is not a pass
    if (checked === 0) {
        console.error(`Error: no lintable files found in ${inputDir} - nothing was checked`);
        return 1;
    }

    if (templateWarnCount > 0) {
        console.log(`\x1b[33m⚠ ${templateWarnCount} warning(s) - advisory, no effect on exit code\x1b[0m\n`);
    }

    const what = options.templatesOnly ? 'template binding issue' : 'issue';
    if (errorCount === 0) {
        console.log(`\x1b[32m✓ No ${what}s found\x1b[0m\n`);
        return 0;
    }
    console.log(`\x1b[31m✗ Found ${errorCount} ${what}(s)\x1b[0m`);
    console.log(`\n  Total: ${errorCount} issue(s) in ${filesWithIssues} file(s)\n`);
    return 2;
}

function main() {
    const options = parseArgs();

    // Handle lint-only mode
    if (options.lintOnly) {
        if (!options.input) {
            console.error('Error: --input is required');
            console.error('Run with --help for usage information');
            process.exit(1);
        }

        const inputDir = path.resolve(options.input);
        if (!fs.existsSync(inputDir)) {
            console.error(`Error: Input directory not found: ${inputDir}`);
            process.exit(1);
        }

        const exitCode = runLintOnly(inputDir, options);
        process.exit(exitCode);
    }

    // Normal optimization mode
    if (!options.input || !options.output) {
        console.error('Error: --input and --output are required');
        console.error('Run with --help for usage information');
        process.exit(1);
    }

    const inputDir = path.resolve(options.input);
    const outputDir = path.resolve(options.output);

    if (!fs.existsSync(inputDir)) {
        console.error(`Error: Input directory not found: ${inputDir}`);
        process.exit(1);
    }

    if (inputDir === outputDir) {
        console.error('Error: Input and output directories cannot be the same');
        console.error('The optimizer always copies files, never modifies in place');
        process.exit(1);
    }

    console.log('VDX Optimizer\n');
    console.log(`Input:  ${inputDir}`);
    console.log(`Output: ${outputDir}`);
    console.log(`Minify: ${options.minify ? 'Yes' : 'No'}`);
    if (options.sourcemap) console.log(`Source maps: Yes`);
    if (options.dryRun) console.log(`Dry run: Yes (no files will be written)`);
    console.log('');

    // Get all files
    const files = walkDirectory(inputDir);
    console.log(`Found ${files.length} files to process\n`);

    let jsCount = 0, htmlCount = 0, otherCount = 0;
    let totalOriginal = 0, totalOutput = 0;
    const brokenFiles = [];
    const refusedFiles = [];

    for (const relativePath of files) {
        const inputPath = path.join(inputDir, relativePath);
        const outputPath = path.join(outputDir, relativePath);
        const ext = path.extname(relativePath).toLowerCase();

        let result;

        // Excluded paths are copied verbatim (no optimization, no minification)
        const isExcluded = options.exclude.some(prefix =>
            relativePath === prefix || relativePath.startsWith(prefix + path.sep));
        if (isExcluded) {
            result = copyFile(inputPath, outputPath, options);
            otherCount++;
            if (options.verbose) {
                console.log(`  Copy (excluded): ${relativePath}`);
            }
            totalOriginal += result.originalSize;
            totalOutput += result.outputSize;
            continue;
        }

        if (ext === '.js' || ext === '.mjs') {
            try {
                result = processJsFile(inputPath, outputPath, options);
            } catch (e) {
                if (!(e instanceof TokenizeError)) throw e;
                // Refused, never guessed at: nothing is written for this file
                refusedFiles.push({ path: relativePath, why: e.message });
                jsCount++;
                continue;
            }
            jsCount++;
            if (result.parseError) brokenFiles.push({ path: relativePath, why: result.parseError });
            if (options.verbose) {
                const saved = result.originalSize - result.outputSize;
                const percent = result.originalSize > 0 ? Math.round((saved / result.originalSize) * 100) : 0;
                console.log(`  JS: ${relativePath} (${percent}% saved${result.hasSourceMap ? ' +map' : ''})`);
            }
        } else if (ext === '.html' || ext === '.htm') {
            try {
                result = processHtmlFile(inputPath, outputPath, options);
            } catch (e) {
                if (!(e instanceof TokenizeError)) throw e;
                // an inline <script> the tokenizer refuses: the page is refused with it
                refusedFiles.push({ path: relativePath, why: `inline <script>: ${e.message}` });
                htmlCount++;
                continue;
            }
            htmlCount++;
            if (result.parseError) brokenFiles.push({ path: relativePath, why: `inline <script>: ${result.parseError}` });
            if (options.verbose) {
                console.log(`  HTML: ${relativePath}`);
            }
        } else if (ext === '.css') {
            result = processCssFile(inputPath, outputPath, options);
            // Count as "other" for now, could add cssCount if needed
            otherCount++;
            if (options.verbose) {
                const saved = result.originalSize - result.outputSize;
                const percent = result.originalSize > 0 ? Math.round((saved / result.originalSize) * 100) : 0;
                console.log(`  CSS: ${relativePath} (${percent}% saved)`);
            }
        } else {
            result = copyFile(inputPath, outputPath, options);
            otherCount++;
            if (options.verbose) {
                console.log(`  Copy: ${relativePath}`);
            }
        }

        totalOriginal += result.originalSize;
        totalOutput += result.outputSize;
    }

    console.log('\n=== Summary ===');
    console.log(`JavaScript files: ${jsCount}`);
    console.log(`HTML files: ${htmlCount}`);
    console.log(`Other files: ${otherCount}`);
    console.log(`Total input size: ${(totalOriginal / 1024).toFixed(2)} KB`);
    console.log(`Total output size: ${(totalOutput / 1024).toFixed(2)} KB`);
    if (totalOriginal > 0) {
        const saved = totalOriginal - totalOutput;
        const percent = Math.round((saved / totalOriginal) * 100);
        console.log(`Size reduction: ${(saved / 1024).toFixed(2)} KB (${percent}%)`);
    }

    if (refusedFiles.length > 0) {
        console.log(`\n\x1b[31m\u274c ${refusedFiles.length} file(s) refused - could not be tokenized, nothing written for them:\x1b[0m`);
        for (const { path: filePath, why } of refusedFiles) console.log(`    - ${filePath}: ${why}`);
        if (brokenFiles.length === 0) { console.log(''); process.exit(1); }
    }

    // Output a browser would refuse at load: never report success over it
    if (brokenFiles.length > 0) {
        console.log(`\n\x1b[31m❌ ${brokenFiles.length} output file(s) do not parse:\x1b[0m`);
        for (const { path: filePath, why } of brokenFiles) console.log(`    - ${filePath}: ${why}`);
        console.log('   If the source itself parses, this is a minifier bug: exclude the file, and report it.\n');
        process.exit(1);
    }

    console.log(`\n${options.dryRun ? 'Dry run complete (no files written)' : 'Done!'}\n`);
}

main();
