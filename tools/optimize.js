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
import { tokenize, templates, minify, rewriteEmbedded, TokenizeError } from './js-tokens.js';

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
        wrappedOnly: false,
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
            case '--wrapped-only':
                options.wrappedOnly = true;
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
                // Accepted for CI lines that still pass it: every check runs without it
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
// Slot wrapping (lib/opt.js does the same to one template at runtime)
// =============================================================================

/**
 * Determine if an expression should be skipped (not wrapped in html.live).
 */
function shouldSkipWrapping(expr) {
    const trimmed = expr.trim();

    // Skip already-isolated helpers and special vnodes
    // - contain/raw: already isolated
    // - memoEach: has its own caching mechanism, complex to wrap in contain
    // - when/each: condition/array is evaluated before callback runs, captured vars won't update
    if (/^(contain|raw|html\.contain|html\.live|memoEach|when|each)\s*\(/.test(trimmed)) {
        return true;
    }

    // Skip expressions containing raw() anywhere - raw() returns a special vnode
    // marker that must be placed directly in the template, not wrapped
    if (/\braw\s*\(/.test(trimmed)) {
        return true;
    }

    // Skip arrow functions
    if (/^\([^)]*\)\s*=>/.test(trimmed) || /^\w+\s*=>/.test(trimmed)) {
        return true;
    }

    // Skip function expressions
    if (/^function\s*[\w]*\s*\(/.test(trimmed)) {
        return true;
    }

    // Skip async arrow functions
    if (/^async\s+\([^)]*\)\s*=>/.test(trimmed) || /^async\s+\w+\s*=>/.test(trimmed)) {
        return true;
    }

    // Skip async function expressions
    if (/^async\s+function\s*[\w]*\s*\(/.test(trimmed)) {
        return true;
    }

    // Skip slot/children access
    if (/^this\.props\.(children|slots)\b/.test(trimmed)) {
        return true;
    }

    return false;
}

// =============================================================================
// Captured names: locals of template() that hold reactive state
// =============================================================================

/**
 * Detect the locals that hold reactive state, per template() of the file.
 *
 * Returns { tokens, scopes }: the source's tokens, and for each template() (the whole source when
 * there is none, as in a test file)
 *   - simple: Map of name -> the path it holds (const x = this.state.y, const { x } = this.state)
 *   - computed: Map of name -> { path, reason } (const x = this.state.y + 2, { x = 1 } = this.state)
 *   - range: [start, end] in the source - a local cannot be captured outside its template()
 */
function detectEarlyDereferences(source) {
    // Throws TokenizeError on a source the tokenizer refuses: the caller reports the file
    const tokens = tokenize(source);
    const starts = codeStarts(tokens);
    const scopes = [];
    const templateRe = /\btemplate\s*\(\s*\)\s*\{|\btemplate\s*:\s*function\s*\(\s*\)\s*\{/g;
    for (let m; (m = templateRe.exec(source)) !== null;) {
        if (!starts.has(m.index)) continue;         // text in a comment, a string or markup
        scopes.push(detectInTemplate(source, m.index, closingBrace(tokens, templateRe.lastIndex - 1), starts));
    }
    if (scopes.length === 0) {
        scopes.push({ ...detectDereferencesInSource(source, (i) => starts.has(i)), range: [0, source.length] });
    }
    return { tokens, scopes };
}

/** End offset of the block whose `{` is at `open`, by tokens: a brace in a string or a regex is not one. */
function closingBrace(tokens, open) {
    let depth = 0;
    for (const t of tokens) {
        if (t.t === 'tpl' && t.s < open && open < t.e) {
            for (const ex of t.exprs) if (ex.s <= open && open < ex.e) return closingBrace(ex.tokens, open);
        }
        if (t.s < open || t.t !== 'p') continue;
        if (t.v === '{') depth++;
        else if (t.v === '}' && --depth === 0) return t.e;
    }
    return tokens.length ? tokens[tokens.length - 1].e : open;
}

/** One scope of detectEarlyDereferences(): the template() at source[start..end]. */
function detectInTemplate(source, start, end, starts) {
    const templateBody = source.slice(start, end);
    const range = [start, end];

    // Find first html`` in template body
    const firstHtml = templateBody.indexOf('html`');
    if (firstHtml === -1) return { simple: new Map(), computed: new Map(), range };

    // Only look for dereferences BEFORE the first html`` call
    const preHtmlSection = templateBody.slice(0, firstHtml);

    const result = detectDereferencesInSource(preHtmlSection, (i) => starts.has(start + i));

    // Also look for dereferences inside callback bodies that contain nested html`` calls.
    // These are problematic if used in a NESTED contain() (boundary between def and usage).
    // We track positions so the linter can check if def is inside/outside usage region.
    // Pass start so positions are in SOURCE coordinates (not templateBody-relative)
    detectNestedCallbackDereferences(templateBody, result, start, (i) => starts.has(i));

    return { ...result, range };
}

/**
 * Find locals holding reactive state inside callback bodies that have nested html`` calls.
 * Modifies the result in place by adding to simple/computed maps.
 * Tracks the callback region (bodyStart, bodyEnd) so we can determine if a usage
 * is in the same region as its definition (which is fine) or a nested region (problematic).
 *
 * @param templateBody - The template function body text
 * @param result - Object with simple/computed Maps to update
 * @param sourceOffset - Offset to add to positions to convert from templateBody coords to source coords
 */
function detectNestedCallbackDereferences(templateBody, result, sourceOffset = 0, isCode = null) {
    // Find arrow function callbacks: () => { ... } or (args) => { ... }
    // that contain html`` calls
    const callbackPattern = /(?:\([^)]*\)|[a-zA-Z_$][\w$]*)\s*=>\s*\{/g;
    let match;

    while ((match = callbackPattern.exec(templateBody)) !== null) {
        const bodyStart = match.index + match[0].length;

        // Find the matching closing brace for this callback body
        let depth = 1;
        let i = bodyStart;
        let inString = false;
        let stringChar = '';

        while (i < templateBody.length && depth > 0) {
            const ch = templateBody[i];

            // Handle strings (skip their contents)
            if (!inString && (ch === '"' || ch === "'" || ch === '`')) {
                inString = true;
                stringChar = ch;
                i++;
                continue;
            }
            if (inString) {
                if (ch === '\\' && i + 1 < templateBody.length) {
                    i += 2; // Skip escape sequence
                    continue;
                }
                if (ch === stringChar) {
                    inString = false;
                }
                // Handle ${} in template literals
                if (stringChar === '`' && ch === '$' && templateBody[i + 1] === '{') {
                    i += 2;
                    let tDepth = 1;
                    while (i < templateBody.length && tDepth > 0) {
                        if (templateBody[i] === '{') tDepth++;
                        else if (templateBody[i] === '}') tDepth--;
                        i++;
                    }
                    continue;
                }
                i++;
                continue;
            }

            if (ch === '{') depth++;
            else if (ch === '}') depth--;
            i++;
        }

        const bodyEnd = i - 1; // Position of closing brace
        const callbackBody = templateBody.slice(bodyStart, bodyEnd);

        // Check if this callback body contains a html`` call
        const nestedHtmlIdx = callbackBody.indexOf('html`');
        if (nestedHtmlIdx === -1) continue;

        // Look for dereferences BEFORE the nested html`` call
        const preNestedHtml = callbackBody.slice(0, nestedHtmlIdx);
        const nestedResult = detectDereferencesInSource(preNestedHtml, isCode && ((i) => isCode(sourceOffset + bodyStart + i)));

        // Merge into main result, tracking the callback region for each dereference
        // The region info lets us determine if usage is in same callback (fine) or nested (problematic)
        // Add sourceOffset to convert from templateBody coordinates to source coordinates
        for (const [varName, pathOrInfo] of nestedResult.simple) {
            if (!result.simple.has(varName)) {
                // Store path with region info (in source coordinates)
                result.simple.set(varName, {
                    path: typeof pathOrInfo === 'string' ? pathOrInfo : pathOrInfo.path,
                    defRegionStart: bodyStart + sourceOffset,
                    defRegionEnd: bodyEnd + sourceOffset
                });
            }
        }
        for (const [varName, info] of nestedResult.computed) {
            if (!result.computed.has(varName)) {
                result.computed.set(varName, {
                    ...info,
                    defRegionStart: bodyStart + sourceOffset,
                    defRegionEnd: bodyEnd + sourceOffset
                });
            }
        }
    }
}

/** Offsets where an identifier token starts: a regex match is code only if it begins at one. */
function codeStarts(tokens, into = new Set()) {
    for (const t of tokens) {
        if (t.t === 'id') into.add(t.s);
        else if (t.t === 'tpl') for (const ex of t.exprs) codeStarts(ex.tokens, into);
    }
    return into;
}

/**
 * Helper: detect dereferences in a source string.
 * Returns { simple: Map, computed: Map }
 */
function detectDereferencesInSource(source, isCode = null) {
    const simple = new Map();
    const computed = new Map();
    // isCode(index): the declaration keyword matched at `index` is a real token, not text in a
    // comment, a string or a template. Without it (callers that pass text only) every match counts.
    const real = (m) => !isCode || isCode(m.index);

    // Pattern 1: Direct assignment - const/let/var x = this.state.y...
    // We need to check if it's a simple path or a computed expression
    const directAssign = /\b(?:const|let|var)\s+(\w+)\s*=\s*(this\.(?:state|stores)(?:\.\w+)+)/g;
    let match;
    while ((match = directAssign.exec(source)) !== null) {
        if (!real(match)) continue;
        const [fullMatch, varName, path] = match;
        const afterPath = source.slice(match.index + fullMatch.length);

        // Look past whitespace/newlines for what comes next
        const nextNonWhitespace = afterPath.match(/^\s*(\S)/);
        const nextChar = nextNonWhitespace ? nextNonWhitespace[1] : '';

        // If followed by operator or ternary, it's a computed expression
        // Simple assignments end with ; or have nothing but whitespace/newline
        const isComputed = nextChar && !/^[;\n]$/.test(nextChar) && nextChar !== '';

        if (isComputed) {
            const snippet = afterPath.slice(0, 20).replace(/\s+/g, ' ');
            computed.set(varName, {
                path,
                reason: `computed: ${path}${snippet}...`
            });
        } else {
            simple.set(varName, path);
        }
    }

    // Pattern 2: Destructuring - const { x, y } = this.state or this.stores.foo
    // Simple property access, or computed when it has a default
    const destructure = /\b(?:const|let|var)\s*\{([^}]+)\}\s*=\s*(this\.(?:state|stores)(?:\.\w+)*)/g;
    while ((match = destructure.exec(source)) !== null) {
        if (!real(match)) continue;
        const [, vars, basePath] = match;

        // Parse destructured variables (handles { a, b: c, d = default })
        for (const part of vars.split(',')) {
            const trimmed = part.trim();
            if (!trimmed) continue;

            let propName, varName;

            if (trimmed.includes(':')) {
                // Renamed: { prop: varName } or { prop: varName = default }
                const [left, right] = trimmed.split(':').map(s => s.trim());
                propName = left;
                varName = right.split('=')[0].trim();
            } else {
                // Simple: { prop } or { prop = default }
                propName = trimmed.split('=')[0].trim();
                varName = propName;
            }

            if (varName && /^\w+$/.test(varName) && propName && /^\w+$/.test(propName)) {
                const path = `${basePath}.${propName}`;
                if (trimmed.includes('=')) computed.set(varName, { path, reason: `${path} with a default` });
                else simple.set(varName, path);
            }
        }
    }

    // Pattern 3: Variable assigned from function/method that uses state
    // Examples:
    //   const x = doSomething(this.state.y)
    //   const x = this.doSomething()  (where doSomething might use state)
    //   const x = someFunc(a, b, this.stores.foo)
    const funcWithState = /\b(?:const|let|var)\s+(\w+)\s*=\s*([^;\n]*?)\bthis\.(?:state|stores)\b/g;
    while ((match = funcWithState.exec(source)) !== null) {
        if (!real(match)) continue;
        const [fullMatch, varName, prefix] = match;
        // Skip if this is a simple assignment we already handled
        if (simple.has(varName) || computed.has(varName)) continue;

        // Extract a snippet of the expression
        const exprStart = source.indexOf('=', match.index) + 1;
        let exprEnd = match.index + fullMatch.length + 30;
        let expr = source.slice(exprStart, exprEnd).trim();
        const semicolon = expr.indexOf(';');
        const newline = expr.indexOf('\n');
        if (semicolon > 0) expr = expr.slice(0, semicolon);
        if (newline > 0 && newline < expr.length) expr = expr.slice(0, newline);

        computed.set(varName, {
            path: 'derived from state',
            reason: `fn call: ${expr.slice(0, 25)}...`
        });
    }

    // Pattern 4: Method call that accesses state internally
    // const x = this.someMethod()
    // Only flag if the method body actually accesses this.state or this.stores
    const methodCall = /\b(?:const|let|var)\s+(\w+)\s*=\s*this\.(\w+)\s*\(/g;
    while ((match = methodCall.exec(source)) !== null) {
        if (!real(match)) continue;
        const [, varName, methodName] = match;
        // Skip if already handled
        if (simple.has(varName) || computed.has(varName)) continue;

        // Find the method definition and check if it accesses state
        // Look for: methodName() { ... } or methodName: function() { ... }
        const methodDefPattern = new RegExp(
            `\\b${methodName}\\s*\\([^)]*\\)\\s*\\{|` +
            `\\b${methodName}\\s*:\\s*function\\s*\\([^)]*\\)\\s*\\{`,
            'g'
        );
        const methodDefMatch = methodDefPattern.exec(source);

        if (methodDefMatch) {
            // Extract method body by counting braces
            let braceDepth = 0;
            let i = methodDefMatch.index + methodDefMatch[0].length - 1;  // Start at {
            const bodyStart = i;

            while (i < source.length) {
                if (source[i] === '{') braceDepth++;
                else if (source[i] === '}') {
                    braceDepth--;
                    if (braceDepth === 0) break;
                }
                i++;
            }

            const methodBody = source.slice(bodyStart, i + 1);

            // Check if method body accesses this.state or this.stores
            if (/\bthis\.(?:state|stores)\b/.test(methodBody)) {
                computed.set(varName, {
                    path: `this.${methodName}()`,
                    reason: `method accesses state/stores internally`
                });
            }
            // If method doesn't access state/stores, it's safe - don't flag it
        }
    }

    return { simple, computed };
}

/**
 * Lint the names template() captures from reactive state:
 *   - captured by a hand-written contain(): an error. The boundary re-runs without the template,
 *     so the name freezes, in the source and in the build.
 *   - read in an ordinary slot: advice (severity info). It is correct, only coarse.
 */
function lintEarlyDereferences(source, filename = '') {
    const issues = [];
    const { tokens, scopes } = detectEarlyDereferences(source);
    let held, range;            // of the scope being walked

    const isP = (t, ...vs) => !!t && t.t === 'p' && vs.includes(t.v);
    const seen = new Set();
    const add = (pos, name, severity, message) => {
        const line = source.slice(0, pos).split('\n').length;
        const key = `${severity}:${line}:${name}`;
        if (!seen.has(key)) issues.push({ line, variable: name, severity, message });
        seen.add(key);
    };

    // boundary: the innermost contain( ... ) around these tokens; slot: they are an ordinary ${}
    const walk = (toks, from, to, boundary, slot) => {
        for (let k = from; k < to; k++) {
            const t = toks[k], prev = toks[k - 1], next = toks[k + 1];
            if (t.t === 'tpl') {
                t.exprs.forEach((ex, n) => walk(ex.tokens, 0, ex.tokens.length, boundary,
                    t.tag === 'html' && !isHandlerSlot(source, t, n) && !shouldSkipWrapping(source.slice(ex.s, ex.e))));
                continue;
            }
            if (t.t !== 'id') continue;
            if (t.v === 'contain' && isP(next, '(')) {
                let depth = 0, end = k + 1;
                for (; end < to; end++) {
                    if (isP(toks[end], '(')) depth++;
                    else if (isP(toks[end], ')') && --depth === 0) break;
                }
                walk(toks, k + 2, end, { call: t.s, start: next.e }, slot);
                k = end;
                continue;
            }
            const info = held.get(t.v);
            if (!info || isP(prev, '.', '?.') || (isP(next, ':') && isP(prev, '{', ','))) continue;
            const inCallback = info.defRegionStart !== undefined;
            const [lo, hi] = inCallback ? [info.defRegionStart, info.defRegionEnd] : range;
            if (t.s < lo || t.e > hi) continue;
            if (boundary) {
                // declared inside this contain(): read again whenever it re-runs
                if (new RegExp(`\\b(?:const|let|var)\\s+(?:${t.v}\\b|\\{[^}]*\\b${t.v}\\b)`).test(source.slice(boundary.start, t.e))) continue;
                add(boundary.call, t.v, 'error', `contain() captures '${t.v}'${info.reason ? ` (${info.reason})` : ''}, which freezes there: `
                    + (info.reason ? 'compute it inside the contain()' : `read ${info.path} inside the contain()`));
            } else if (slot && !info.reason && !inCallback) {
                add(t.s, t.v, 'info', `'${t.v}' is read in the template body, so the template still re-runs when ${info.path} changes; `
                    + `to isolate it, read ${info.path} in the slot`);
            }
        }
    };
    for (const scope of scopes) {
        range = scope.range;
        held = new Map();       // name -> { path, reason? (computed), defRegionStart?, defRegionEnd? (declared in a callback) }
        for (const [name, info] of scope.simple) held.set(name, typeof info === 'string' ? { path: info } : info);
        for (const [name, info] of scope.computed) held.set(name, info);
        if (held.size) walk(tokens, 0, tokens.length, null, false);
    }
    return issues;
}

// maskStringsAndComments is imported from template-lint.js (shared scanner)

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

/** Is slot `k` of `tpl` the value of an on-* attribute? It is read when the event fires, not rendered. */
function isHandlerSlot(source, tpl, k) {
    return /\son-[^\s=]+\s*=\s*["']?$/.test(source.slice(tpl.quasis[k].s, tpl.quasis[k].e));
}

/** Locals holding a path off this.state/stores/props: `cart.count` is a tracked read of the slot it is in. */
function stateAliases(source) {
    const names = new Set();
    for (const m of source.matchAll(/\b(?:const|let|var)\s+(?:([\w$]+)|\{([^{}]*)\})\s*=\s*this\.(?:state|stores|props)\b(?![\w$.?]*[(\[])/g)) {
        if (m[1]) names.add(m[1]);
        else for (const part of m[2].split(',')) names.add(part.split('=')[0].split(':').pop().trim());
    }
    return names;
}

/**
 * Wrap each reactive ${} of every html`` template in html.live(); nothing else in the source
 * changes. A wrapped slot cannot freeze a captured name, so a wrong guess about one is harmless.
 */
function applyOptTransformations(source) {
    const aliases = stateAliases(source);
    const readsAlias = (tokens) => tokens.some((t, i) => t.t === 'id' && aliases.has(t.v) &&
        /^(\.|\?\.|\[)$/.test(tokens[i + 1]?.v || '') && !/^(\.|\?\.)$/.test(tokens[i - 1]?.v || ''));
    const edits = [];
    for (const tpl of templates(tokenize(source))) {
        if (tpl.tag !== 'html') continue;
        tpl.exprs.forEach((ex, k) => {
            if (isHandlerSlot(source, tpl, k)) return;      // a marker there is no function
            const expr = source.slice(ex.s, ex.e);
            if (shouldSkipWrapping(expr)) return;
            if (!/\bthis\.(state|stores|props)\b/.test(expr) && !readsAlias(ex.tokens)) return;
            edits.push([ex.s, 'html.live(() => ('], [ex.e, '))']);
        });
    }
    edits.sort((a, b) => b[0] - a[0]);
    let code = source;
    for (const [at, text] of edits) code = code.slice(0, at) + text + code.slice(at);
    return { code };
}

// =============================================================================
// eval(opt()) Stripping
// =============================================================================

/**
 * Skip over a template literal starting at position i (pointing at opening backtick).
 * Returns the position after the closing backtick.
 */
function skipTemplateLiteral(source, i) {
    i++; // Skip opening backtick
    while (i < source.length && source[i] !== '`') {
        // Handle escape sequences
        if (source[i] === '\\') {
            i += 2;
            continue;
        }
        // Handle ${} expressions
        if (source[i] === '$' && source[i + 1] === '{') {
            i = skipTemplateExpression(source, i + 2);
            continue;
        }
        i++;
    }
    return i + 1; // Skip closing backtick
}

/**
 * Skip over a ${} expression starting at position i (pointing just after ${).
 * Returns the position after the closing }.
 */
function skipTemplateExpression(source, i) {
    let depth = 1;
    while (i < source.length && depth > 0) {
        const ch = source[i];

        // Handle braces
        if (ch === '{') { depth++; i++; continue; }
        if (ch === '}') { depth--; i++; continue; }

        // Handle line comments (// ...)
        if (ch === '/' && source[i + 1] === '/') {
            i += 2;
            while (i < source.length && source[i] !== '\n') i++;
            i++; // Skip newline
            continue;
        }

        // Handle block comments (/* ... */)
        if (ch === '/' && source[i + 1] === '*') {
            i += 2;
            while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) i++;
            i += 2; // Skip */
            continue;
        }

        // Handle strings
        if (ch === '"' || ch === "'") {
            const quote = ch;
            i++;
            while (i < source.length && source[i] !== quote) {
                if (source[i] === '\\') i++;
                i++;
            }
            i++; // Skip closing quote
            continue;
        }

        // Handle template literals (recursive)
        if (ch === '`') {
            i = skipTemplateLiteral(source, i);
            continue;
        }

        i++;
    }
    return i;
}

/**
 * Strip eval(opt()) wrappers from source.
 * Finds patterns like:
 *   template: eval(opt(function() { ... }))
 *   template: eval(opt(() => html`...`))
 *
 * Replaces with the inner function, optionally applying transformations.
 */
function stripEvalOptCalls(source, applyTransformations = false) {
    let result = source;

    // Pattern: eval(opt(...))
    // We need to find eval(opt( and then match the closing ))
    const evalOptStart = /eval\s*\(\s*opt\s*\(/g;

    let match;
    const replacements = [];

    while ((match = evalOptStart.exec(result)) !== null) {
        const startPos = match.index;
        const afterEvalOpt = match.index + match[0].length;

        // Parse the function argument to opt()
        let depth = 1;  // We're after opt(, so depth starts at 1
        let i = afterEvalOpt;
        let inString = false;
        let stringChar = null;

        while (i < result.length && depth > 0) {
            const ch = result[i];

            // Handle strings
            if (!inString && (ch === '"' || ch === "'")) {
                inString = true;
                stringChar = ch;
                i++;
                continue;
            }
            if (inString && ch === stringChar && result[i - 1] !== '\\') {
                inString = false;
                stringChar = null;
                i++;
                continue;
            }
            if (inString) {
                i++;
                continue;
            }

            // Handle template literals (use recursive helpers)
            if (ch === '`') {
                i = skipTemplateLiteral(result, i);
                continue;
            }

            // Handle parens (only when not in template - but templates are now skipped entirely)
            if (ch === '(') {
                depth++;
                i++;
                continue;
            }
            if (ch === ')') {
                depth--;
                i++;
                continue;
            }

            i++;
        }

        // After the loop: i points at the closing ) of eval
        // The function is between afterEvalOpt and (i - 1) - just before opt's closing )
        const innerFn = result.slice(afterEvalOpt, i - 1);

        // Convert arrow to regular function if needed
        let transformedFn = convertArrowToFunction(innerFn.trim());

        // Apply opt transformations if requested
        if (applyTransformations) {
            transformedFn = applyOptTransformations(transformedFn).code;
        }

        replacements.push({
            start: startPos,
            end: i + 1,  // Include both closing parens ))
            replacement: transformedFn
        });
    }

    // Apply replacements from end to start
    for (let i = replacements.length - 1; i >= 0; i--) {
        const { start, end, replacement } = replacements[i];
        result = result.slice(0, start) + replacement + result.slice(end);
    }

    return result;
}

/**
 * Convert arrow functions to regular functions for proper `this` binding.
 */
function convertArrowToFunction(source) {
    const trimmed = source.trim();

    // () => { body }  ->  function() { body }
    if (/^\(\s*\)\s*=>\s*\{/.test(trimmed)) {
        return trimmed.replace(/^\(\s*\)\s*=>\s*\{/, 'function() {');
    }

    // () => expr  ->  function() { return expr; }
    if (/^\(\s*\)\s*=>\s*/.test(trimmed)) {
        const expr = trimmed.replace(/^\(\s*\)\s*=>\s*/, '');
        return 'function() { return ' + expr + '; }';
    }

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
 * Minify a standalone HTML file.
 * Minifies inline <style> and <script> content, and collapses HTML whitespace.
 */
function minifyHTMLFile(html) {
    let result = html;

    // Minify inline <style> content
    result = result.replace(/(<style[^>]*>)([\s\S]*?)(<\/style>)/gi, (match, open, css, close) => {
        return open + minifyCSS(css) + close;
    });

    // Minify inline <script> content (but not type="module" imports or complex scripts)
    result = result.replace(/(<script[^>]*>)([\s\S]*?)(<\/script>)/gi, (match, open, js, close) => {
        // Skip empty scripts or scripts with src attribute
        if (!js.trim() || /\bsrc\s*=/.test(open)) {
            return match;
        }
        // Use the JS minifier for inline scripts
        try {
            // First minify embedded CSS and HTML templates inside the script
            let minifiedJs = minifyEmbeddedContent(js);
            // Then minify the JS code itself
            const minified = minifyCode(minifiedJs, false, 'source.js', false);
            return open + minified.code + close;
        } catch (e) {
            // A script that is JavaScript and cannot be tokenized refuses the page (the caller
            // names it). A data block (JSON, an import map, a text template) is not JavaScript:
            // it is kept as written.
            const isJs = !/\btype\s*=/i.test(open) || /\btype\s*=\s*["']?(?:module|text\/javascript|application\/javascript)\b/i.test(open);
            if (e instanceof TokenizeError && isJs) throw e;
            return match;
        }
    });

    // Collapse whitespace in HTML (but preserve <pre>, <code>, etc.)
    const preserveTags = ['pre', 'code', 'textarea', 'script', 'style'];
    const preserved = [];

    for (const tag of preserveTags) {
        const regex = new RegExp(`(<${tag}[^>]*>[\\s\\S]*?</${tag}>)`, 'gi');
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

/**
 * Process HTML file - find and transform inline <script> tags.
 */
function processHtmlFile(content, options) {
    const scriptRegex = /<script([^>]*)>([\s\S]*?)<\/script>/gi;

    return content.replace(scriptRegex, (match, attrs, scriptContent) => {
        // Skip external scripts
        if (/src\s*=/.test(attrs)) {
            return match;
        }

        // Skip non-JS scripts
        if (/type\s*=\s*["'](?!text\/javascript|module)/.test(attrs)) {
            return match;
        }

        // Transform the script content
        let transformed = scriptContent;

        if (!options.wrappedOnly) {
            transformed = applyOptTransformations(transformed).code;
        }
        transformed = stripEvalOptCalls(transformed, options.wrappedOnly);

        return `<script${attrs}>${transformed}</script>`;
    });
}

// =============================================================================
// File Processing
// =============================================================================

// Framework bundle files should never be optimized - they contain internal templates
const FRAMEWORK_BUNDLE_FILES = new Set(['framework.js', 'router.js', 'utils.js']);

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

    // Save original content for source map (before opt transformations)
    const originalContent = content;

    // Skip optimization for framework bundle files (they have internal templates that
    // were already optimized during bundling)
    const isFrameworkBundle = FRAMEWORK_BUNDLE_FILES.has(filename) &&
        (inputPath.includes('/lib/') || inputPath.includes('/dist/'));

    // Step 1: Apply opt() transformations to ALL html`` templates (unless --wrapped-only)
    if (!options.wrappedOnly && !isFrameworkBundle) {
        content = applyOptTransformations(content).code;
    }

    // Step 2: Strip eval(opt()) calls
    // If --wrapped-only, this also applies transformations to wrapped templates
    content = stripEvalOptCalls(content, options.wrappedOnly);

    // Step 3: Minify if requested (CSS/HTML embedded content + JS)
    let sourceMap = null;
    if (options.minify) {
        const filename = path.basename(inputPath);

        if (options.sourcemap) {
            // When generating source maps, skip embedded content minification
            // to ensure accurate position mapping to the original source.
            const minified = minifyCode(content, true, filename);
            content = minified.code;
            sourceMap = minified.map;
            sourceMap.file = path.basename(outputPath);
            // Use original source (before opt transformations) for debugger display
            sourceMap.sourcesContent = [originalContent];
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
function processHtmlFile2(inputPath, outputPath, options) {
    let content = fs.readFileSync(inputPath, 'utf-8');
    const originalSize = content.length;

    // Process inline scripts for opt transformations
    content = processHtmlFile(content, options);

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
        hasSourceMap: false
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
            issues = lintEarlyDereferences(content, relativePath);
            issues = issues.concat(lintClassComponentFields(content, relativePath));
            issues = issues.concat(lintLinkedConstructorWrites(content, relativePath));
        }
        // tests/ trees are skipped by default - they contain deliberate errors.
        if (refused || options.includeTests || !isTemplateLintExcluded(relativePath)) {
            issues = issues.concat(lintTemplates(content, relativePath, templateRegistry, {
                disable: options.disable,
            }));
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

    if (templateWarnCount > 0) {
        console.log(`\x1b[33m⚠ ${templateWarnCount} template warning(s) - advisory, no effect on exit code\x1b[0m\n`);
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
    console.log(`Mode:   ${options.wrappedOnly ? 'Wrapped only (eval(opt()) templates)' : 'All html`` templates'}`);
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
                result = processHtmlFile2(inputPath, outputPath, options);
            } catch (e) {
                if (!(e instanceof TokenizeError)) throw e;
                // an inline <script> the tokenizer refuses: the page is refused with it
                refusedFiles.push({ path: relativePath, why: `inline <script>: ${e.message}` });
                htmlCount++;
                continue;
            }
            htmlCount++;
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
