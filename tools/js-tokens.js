/**
 * One JavaScript tokenizer for the tools (lint, and later the optimizer and bundler).
 *
 * Not a parser: lexical grammar, plus the bracket and function context needed to decide what
 * only context decides - regex or division, block or object literal, tagged or plain template.
 * It refuses (throws TokenizeError) on anything unterminated or unbalanced: a caller must report
 * the file, never guess at the rest of it.
 *
 * Checked against TypeScript's parser by tools/scripts/oracle-js-tokens.mjs (dev-time only).
 *
 * Known limits, all outside what the oracle corpus holds:
 * - `await` outside every function is read as the keyword (module code). A classic script that
 *   divides an identifier named `await` at top level is misread.
 * - `a ? b : function(){} / 2` inside a block and a labelled function declaration look the same
 *   from here; the function is read as an expression.
 * - A `v`-flag regex with a nested class holding `/` (`/[[a]/]/v`) ends at the first `]`.
 * - A concise arrow body is taken to end at the next `,` or `;` of its bracket, or at a word
 *   that starts a new line after an operand. One that ends at a line break before anything
 *   else (`x => x` newline `[await / 2]`) still lends its await/yield reading to what follows.
 * - minify() keeps a line break it cannot show to be droppable, but one shape needs a parser to
 *   see at all: a binary operator on the line after a declaration with no initialiser (`let x`
 *   newline `+1`) is glued. The output does not parse, so the tools refuse it.
 * - minify() glues a class field named `async` with no semicolon to a `*method()` on the next line
 *   (`class C{async` newline `*f(){}}`): the output parses, with an async generator for the two.
 * - Module grammar: a classic script's `<!--` / `-->` line comments are read as operators (the
 *   minifier keeps the line break after them, so the comment still ends where it did).
 */

const PUNCT = ['>>>=', '...', '===', '!==', '**=', '<<=', '>>=', '>>>', '&&=', '||=', '??=',
    '=>', '==', '!=', '<=', '>=', '&&', '||', '??', '?.', '++', '--', '+=', '-=', '*=', '/=', '%=',
    '&=', '|=', '^=', '<<', '>>', '**',
    '{', '}', '(', ')', '[', ']', ';', ',', '<', '>', '+', '-', '*', '/', '%', '&', '|', '^', '!',
    '~', '?', ':', '=', '.', '@', '#'];
// By first character, longest first (PUNCT is ordered that way).
const PUNCT_BY_CHAR = new Map();
for (const p of PUNCT) {
    if (!PUNCT_BY_CHAR.has(p[0])) PUNCT_BY_CHAR.set(p[0], []);
    PUNCT_BY_CHAR.get(p[0]).push(p);
}
// Words after which an operand is expected, so a following `/` opens a regex. `of`, `await` and
// `yield` are on the list only where they are keywords - see operatorWord().
const OPERATOR_WORDS = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete',
    'void', 'do', 'else', 'case', 'yield', 'await', 'throw', 'default',       // `export default /re/`
    'break', 'continue']);     // nothing divides them: a `/` after one (on the next line) is a regex
const PAREN_HEAD = new Set(['if', 'while', 'for', 'with']);        // `)` then `/` is a regex
const PAREN_CTL = new Set(['catch', 'switch']);                    // `) {` is not a function body
const OBJECT_AFTER_WORD = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete',
    'void', 'case', 'yield', 'await', 'throw', 'default', 'extends']);
const BINDING_WORD = new Set(['const', 'let', 'var']);              // `const {` opens a pattern
const DECL_AFTER_WORD = new Set(['else', 'do', 'export', 'default', 'break', 'continue']);
const NOT_A_KEYWORD_BEFORE = new Set([':', ',', '}', ')', '=', ';']);   // `{ class: 1 }`, `{ function, x }`
const ID_START = /[\p{ID_Start}$_\\]/u, ID_PART = /[\p{ID_Continue}$\u200c\u200d\\]/u;
const LINE_END = /[\n\r\u2028\u2029]/g;
const NUMBER = /(?:0[xX][\da-fA-F_]+n?|0[oO][0-7_]+n?|0[bB][01_]+n?|(?:\d[\d_]*\.?[\d_]*|\.\d[\d_]*)(?:[eE][+-]?\d[\d_]*)?n?)/y;

const isLineEnd = (c) => c === '\n' || c === '\r' || c === '\u2028' || c === '\u2029';
const isSpace = (c) => c === ' ' || c === '\t' || c === '\f' || c === '\v' || c === '\u00a0' || c === '\ufeff'
    || (c > '\u007f' && /\p{Zs}/u.test(c));

export class TokenizeError extends Error {
    constructor(msg, pos) { super(`${msg} at offset ${pos}`); this.name = 'TokenizeError'; this.pos = pos; }
}

/**
 * @typedef {Object} Token
 * @property {'id'|'num'|'str'|'re'|'tpl'|'p'|'com'} t - id covers keywords and #private names
 * @property {number} s - start offset
 * @property {number} e - end offset (exclusive)
 * @property {boolean} nl - a line terminator lies between the previous significant (non-comment)
 *   token and this one: in whitespace, ending a line comment, or inside a block comment. For the
 *   first token of a `${}` it is counted from the `${`.
 * @property {boolean} operand - the token ends an operand: a `/` after it divides. False for
 *   operators, for keywords that take an operand, and for a `}` or `)` that closes a block, a
 *   declaration or a control head. Not set on comments.
 * @property {string} [v] - text, for id and p
 * @property {boolean} [body] - on a `{`: it opens a function, method or class body
 * @property {boolean} [arrow] - on a `}`: it closes an arrow function's block body
 * @property {Array<{s:number,e:number}>} [quasis] - tpl: the text runs, exprs.length + 1 of them
 * @property {Array<{s:number,e:number,tokens:Token[]}>} [exprs] - tpl: each `${}`, s just past
 *   `${`, e at its `}`
 * @property {string|null} [tag] - tpl: the bare tag name, '' when tagged by any other expression
 *   (`a.b\`\``, `f()\`\``), null when untagged
 * @property {number} [tagStart] - tpl: start of the token before the backtick, when tagged
 */

/**
 * @param {string} src
 * @param {{comments?: boolean}} [options] - comments: include 'com' tokens
 * @returns {Token[]}
 * @throws {TokenizeError}
 */
export function tokenize(src, { comments = false } = {}) {
    return run(src, 0, false, comments, null).tokens;
}

function run(src, from, inExpr, keepComments, outer) {
    const n = src.length;
    const tokens = [];
    const sig = [];            // significant tokens only (tokens minus comments), for look-back
    const stack = [];          // open brackets
    const pending = [];        // `function` / `class` keywords waiting for their body
    const root = { concise: null, q: 0 };
    let prev = null;           // last significant token
    let prevProp = false;      // prev is a property name (follows `.` or `?.`)
    let operand = false;       // prev ends an operand: a following `/` divides, a backtick is tagged
    let lastClose = null;      // the frame the last closing bracket closed
    let arrow = null;          // set between `=>` and the first token of its body
    let ternaryColon = false;  // the last `:` closed a `?`
    let nl = false;
    let i = from;

    const top = () => stack[stack.length - 1];
    // Length (1 or 2 UTF-16 units) of the identifier character at k, else 0
    const idLen = (rx, k) => {
        if (src.charCodeAt(k) < 128) return rx.test(src[k]) ? 1 : 0;
        const ch = String.fromCodePoint(src.codePointAt(k));
        return rx.test(ch) ? ch.length : 0;
    };
    const push = (tok, endsOperand, isProp = false) => {
        tok.nl = nl; nl = false;
        tok.operand = endsOperand;
        tokens.push(tok); sig.push(tok);
        prev = tok; operand = endsOperand; prevProp = isProp;
    };
    const awaitIsKeyword = () => {
        for (let k = stack.length - 1; k >= 0; k--) {
            if (stack[k].concise) return stack[k].concise.async;
            if (stack[k].fn) return stack[k].fn.async;
        }
        return root.concise ? root.concise.async : outer ? outer.await : true;
    };
    const yieldIsKeyword = () => {
        for (let k = stack.length - 1; k >= 0; k--) {
            if (stack[k].concise) return false;          // an arrow is never a generator
            if (stack[k].fn) return stack[k].fn.gen;
        }
        return !root.concise && !!outer && outer.yield;
    };
    const operatorWord = (v) => {
        if (!OPERATOR_WORDS.has(v)) return false;
        if (v === 'of') {
            // `for (const of of x)`: the name being declared is not the operator
            const t = top(), declares = !!prev && prev.t === 'id' && !prevProp && (prev.v === 'const' || prev.v === 'let' || prev.v === 'var');
            return !!(t && t.ch === '(' && t.head === 'for' && operand && !declares);
        }
        if (v === 'await') return awaitIsKeyword();
        if (v === 'yield') return yieldIsKeyword();
        return true;
    };
    const braceIsBlock = () => {
        if (!prev) return !inExpr;         // `${{ a: 1 }.a}` starts with an object, a file with a block
        // `return` newline `{}`: the return ended at the line break, so this is a block
        if (prev.t === 'id' && nl && !prev.operand && (prev.v === 'return' || prev.v === 'yield')) return true;
        if (prev.t === 'id') return prevProp ? false : !OBJECT_AFTER_WORD.has(prev.v) && !BINDING_WORD.has(prev.v);
        if (prev.t !== 'p') return true;
        if (prev.v === ')' || prev.v === '=>' || prev.v === ';' || prev.v === '{' || prev.v === '}') return true;
        if (prev.v === ':') { const t = top(); return !ternaryColon && !(t && t.ch === '{' && !t.block); }
        return false;
    };
    // `function` / `class` at `before` (the token ahead of it): a declaration, or an expression
    // whose closing `}` ends an operand (`x = function(){} / 2`).
    const isDeclaration = (before, viaAsi) => {
        if (!before) return !inExpr;       // `${function(){} / 2}` starts with an expression
        if (before.t === 'id') return DECL_AFTER_WORD.has(before.v) || viaAsi;
        if (before.t !== 'p') return viaAsi;
        if (before.v === ';' || before.v === '}' || before.v === ')') return true;
        if (before.v === '{') { const t = top(); return !!(t && t.block); }
        return before.v === ']' && viaAsi;
    };

    while (i < n) {
        const c = src[i];
        if (isLineEnd(c)) { nl = true; i++; continue; }
        if (isSpace(c)) { i++; continue; }
        const d = src[i + 1];
        if ((c === '/' && d === '/') || (c === '#' && d === '!' && i === 0)) {
            LINE_END.lastIndex = i;
            const m = LINE_END.exec(src);
            const j = m ? m.index : n;
            if (keepComments) tokens.push({ t: 'com', s: i, e: j, nl });
            i = j; continue;
        }
        if (c === '/' && d === '*') {
            const j = src.indexOf('*/', i + 2);
            if (j === -1) throw new TokenizeError('unterminated comment', i);
            if (keepComments) tokens.push({ t: 'com', s: i, e: j + 2, nl });
            LINE_END.lastIndex = i;
            const m = LINE_END.exec(src);
            if (m && m.index < j) nl = true;
            i = j + 2; continue;
        }
        // A real token starts here. An arrow body that is not a block is an expression.
        // It lasts to the next `,` or `;` of the bracket it is in, a word on a new line after an
        // operand, or that bracket's end.
        if (arrow && c !== '{') {
            (top() || root).concise = { async: arrow.async };
            arrow = null;
        }
        if (c === '"' || c === "'") {
            let j = i + 1;
            for (;;) {
                const ch = src[j];
                if (j >= n || ch === '\n' || ch === '\r') throw new TokenizeError('unterminated string', i);
                if (ch === '\\') { j += src[j + 1] === '\r' && src[j + 2] === '\n' ? 3 : 2; continue; }
                if (ch === c) break;
                j++;
            }
            push({ t: 'str', s: i, e: j + 1 }, true); i = j + 1; continue;
        }
        if (c === '`') {
            const tok = { t: 'tpl', s: i, e: 0, quasis: [], exprs: [], tag: null };
            if (operand) { tok.tag = prev.t === 'id' && !prevProp ? prev.v : ''; tok.tagStart = prev.s; }
            const ctx = { await: awaitIsKeyword(), yield: yieldIsKeyword() };
            let j = i + 1, q = j;
            for (;;) {
                if (j >= n) throw new TokenizeError('unterminated template', i);
                const ch = src[j];
                if (ch === '\\') { j += 2; continue; }
                if (ch === '`') { tok.quasis.push({ s: q, e: j }); break; }
                if (ch === '$' && src[j + 1] === '{') {
                    tok.quasis.push({ s: q, e: j });
                    const inner = run(src, j + 2, true, keepComments, ctx);
                    tok.exprs.push({ s: j + 2, e: inner.end, tokens: inner.tokens });
                    j = inner.end + 1; q = j; continue;
                }
                j++;
            }
            tok.e = j + 1; push(tok, true); i = tok.e; continue;
        }
        if (c === '/' && !operand) {
            let j = i + 1, inClass = false;
            for (;;) {
                const ch = src[j];
                if (j >= n || isLineEnd(ch)) throw new TokenizeError('unterminated regex', i);
                if (ch === '\\') { j++; if (j < n && !isLineEnd(src[j])) j++; continue; }
                if (ch === '[') inClass = true; else if (ch === ']') inClass = false;
                else if (ch === '/' && !inClass) break;
                j++;
            }
            j++; while (j < n && ID_PART.test(src[j])) j++;
            push({ t: 're', s: i, e: j }, true); i = j; continue;
        }
        if ((c >= '0' && c <= '9') || (c === '.' && d >= '0' && d <= '9')) {
            NUMBER.lastIndex = i;
            const m = NUMBER.exec(src);
            push({ t: 'num', s: i, e: i + m[0].length }, true); i += m[0].length; continue;
        }
        const startLen = idLen(ID_START, i) || (c === '#' && i + 1 < n && idLen(ID_START, i + 1) ? 1 : 0);
        if (startLen) {
            let j = i + startLen;
            for (let len; j < n && (len = idLen(ID_PART, j)); j += len);
            const v = src.slice(i, j);
            const isProp = !!prev && prev.t === 'p' && (prev.v === '.' || prev.v === '?.');
            let ends = true;
            if (!isProp) {
                // A word on a new line after an operand starts a statement: a concise arrow
                // body before it has ended (`const g = x => x` newline `return await /re/`)
                if (nl && operand && v !== 'in' && v !== 'instanceof') (top() || root).concise = null;
                if (v === 'function' || v === 'class') {
                    const isAsync = v === 'function' && !!prev && prev.t === 'id' && prev.v === 'async' && !prevProp;
                    const before = isAsync ? sig[sig.length - 2] || null : prev;
                    pending.push({ kind: v, at: sig.length, depth: stack.length, params: false, async: isAsync,
                        gen: false, expr: !isDeclaration(before, !isAsync && operand && nl) });
                }
                ends = !operatorWord(v);
            }
            push({ t: 'id', s: i, e: j, v }, ends, isProp); i = j; continue;
        }
        let p = null;
        const cands = PUNCT_BY_CHAR.get(c);
        if (cands) for (const cand of cands) if (src.startsWith(cand, i)) { p = cand; break; }
        if (p === null) throw new TokenizeError(`unexpected character ${JSON.stringify(c)}`, i);
        if (p === '?.' && src[i + 2] >= '0' && src[i + 2] <= '9') p = '?';        // a?.5:b
        let ends = false, body = false, arrowBody = false;
        const pd = pending[pending.length - 1];
        if (pd && pd.at === sig.length - 1 && (NOT_A_KEYWORD_BEFORE.has(p) || (p === '(' && pd.kind === 'class'))) {
            pending.pop();                                                         // a key or a method name
        } else if (pd && pd.at === sig.length - 1 && p === '*') pd.gen = true;     // function*
        if (p === '{') {
            const f = { ch: '{', o: sig.length, block: false, fn: null, cls: null };
            const pn = pending[pending.length - 1];
            if (arrow) { f.block = true; f.fn = { async: arrow.async, gen: false, expr: false, arrow: true }; arrow = null; }
            else if (pn && pn.depth === stack.length && (pn.kind === 'class' || pn.params)) {
                pending.pop(); f.block = true;
                if (pn.kind === 'class') f.cls = pn; else f.fn = pn;
            } else {
                f.block = braceIsBlock();
                // `) {` that no control keyword heads is a method body - in a class body or an object literal
                // (anywhere else it is a statement block after `(1)`: `(1)\n{}`)
                const enc = top();
                if (f.block && prev && prev.t === 'p' && prev.v === ')' && lastClose && !lastClose.head && !lastClose.ctl
                    && enc && enc.ch === '{' && (enc.cls || !enc.block)) f.fn = lastClose.method;
            }
            body = !!(f.fn || f.cls);
            stack.push(f);
        } else if (p === '(') {
            const f = { ch: '(', o: sig.length, head: null, ctl: false, method: null, arrowAsync: false };
            const pn = pending[pending.length - 1];
            if (pn && pn.kind === 'function' && pn.depth === stack.length && !pn.params) pn.params = true;
            else if (prev && prev.t === 'id' && !prevProp) {
                if (PAREN_HEAD.has(prev.v)) f.head = prev.v;
                else if (PAREN_CTL.has(prev.v)) f.ctl = true;
                else if (prev.v === 'await' && sig.length > 1 && sig[sig.length - 2].v === 'for') f.head = 'for';
                else if (prev.v === 'async') f.arrowAsync = true;
            }
            // as a method's parameter list: [async] [*] name (
            let k = (prev && prev.t === 'p' && prev.v === ']' && lastClose ? lastClose.o : sig.length - 1) - 1;
            const gen = k >= 0 && sig[k].t === 'p' && sig[k].v === '*';
            if (gen) k--;
            f.method = { async: k >= 0 && sig[k].t === 'id' && sig[k].v === 'async', gen, expr: false };
            stack.push(f);
        } else if (p === '[') {
            stack.push({ ch: '[', o: sig.length });
        } else if (p === '}' || p === ')' || p === ']') {
            if (stack.length === 0) {
                if (p === '}' && inExpr) return { tokens, end: i };
                throw new TokenizeError(`unbalanced ${p}`, i);
            }
            const open = stack.pop();
            if (open.ch !== (p === '}' ? '{' : p === ')' ? '(' : '[')) throw new TokenizeError(`mismatched ${p}`, i);
            while (pending.length && pending[pending.length - 1].depth > stack.length) pending.pop();
            lastClose = open;
            arrowBody = p === '}' && !!(open.fn && open.fn.arrow);
            ends = p === ')' ? !open.head
                : p === ']' ? true
                : !open.block || !!(open.fn && open.fn.expr) || !!(open.cls && open.cls.expr);
        } else if (p === ',' || p === ';') {
            (top() || root).concise = null;
        } else if (p === '?') {
            const f = top() || root; f.q = (f.q || 0) + 1;
        } else if (p === ':') {
            // `c ? a : { k: 1 }` - an object, where a label's or a case's `{` is a block
            const f = top() || root;
            ternaryColon = f.q > 0;
            if (ternaryColon) f.q--;
        } else if (p === '++' || p === '--') {
            ends = operand && !nl;         // postfix; after a line break it is a prefix (no ASI-free reading)
        } else if (p === '=>') {
            const isAsync = prev && prev.t === 'p' && prev.v === ')' ? !!(lastClose && lastClose.arrowAsync)
                : sig.length > 1 && sig[sig.length - 2].t === 'id' && sig[sig.length - 2].v === 'async';
            push({ t: 'p', s: i, e: i + 2, v: p }, false); i += 2;
            arrow = { async: isAsync };
            continue;
        }
        const tok = { t: 'p', s: i, e: i + p.length, v: p };
        if (body) tok.body = true;
        if (arrowBody) tok.arrow = true;
        push(tok, ends); i += p.length;
    }
    if (inExpr) throw new TokenizeError('unterminated ${', from);
    if (stack.length) throw new TokenizeError(`unclosed ${top().ch}`, n);
    return { tokens, end: n };
}

/** Every token, descending into template `${}` expressions (a tpl token comes before its contents). */
export function* allTokens(tokens) {
    for (const t of tokens) {
        yield t;
        if (t.t === 'tpl') for (const ex of t.exprs) yield* allTokens(ex.tokens);
    }
}

/** Every template literal, outermost first. */
export function* templates(tokens) {
    for (const t of allTokens(tokens)) if (t.t === 'tpl') yield t;
}

export const isP = (t, ...vs) => !!t && t.t === 'p' && vs.includes(t.v);
export const isId = (t, ...vs) => !!t && t.t === 'id' && vs.includes(t.v);
export const isMember = (t) => isP(t, '.', '?.');

/** Index of the bracket that closes the one at toks[i]. */
export function closing(toks, i) {
    for (let depth = 0; i < toks.length; i++) {
        if (isP(toks[i], '(', '[', '{')) depth++;
        else if (isP(toks[i], ')', ']', '}') && --depth === 0) break;
    }
    return i;
}

/**
 * Every call of eval() on an opt() - deprecated, and it needs 'unsafe-eval' - as { toks, i }: the `eval` is
 * toks[i]. What optimize.js warns about and scripts/remove-opt.mjs rewrites.
 */
export function* evalOptCalls(toks) {
    for (const [i, t] of toks.entries()) {
        if (t.t === 'tpl') for (const ex of t.exprs) yield* evalOptCalls(ex.tokens);
        if (!isId(t, 'eval') || isMember(toks[i - 1]) || !isP(toks[i + 1], '(', '?.')) continue;
        const inside = [...allTokens(toks.slice(i + 2, closing(toks, i + 1)))];
        if (inside.some((o, k) => isId(o, 'opt') && !isMember(inside[k - 1]) && isP(inside[k + 1], '(', '?.'))) yield { toks, i };
    }
}

// =============================================================================
// Minified text from tokens - the one emitter optimize.js and bundler-esm.js share
// =============================================================================

const WORD_CH = /[a-zA-Z0-9_$]/, ID_START_CH = /[a-zA-Z_$]/;
const RESTRICTED = new Set(['return', 'throw', 'yield']);     // only as keywords (operand false)
const RESTRICTED_ANY = new Set(['break', 'continue']);

/** Tokens that would lex as something else if written with nothing between them. */
function wouldMerge(P, N, a, b) {
    if ((P.t === 'id' || P.t === 'num' || P.t === 're') && (N.t === 'id' || N.t === 'num')) return true;
    if (P.t === 'num' && b === '.') return true;                       // 1 .x
    if (P.t !== 'p') return false;
    if ((a === '+' || a === '-') && b === a && N.t === 'p') return true;   // a + +b, a - --b
    if (P.v === '/' && N.t === 're') return true;                       // a / /re/
    if (P.v === '!' && N.v === '--') return true;                       // a <! --b must not spell <!--
    if (P.v === '--' && N.v === '>') return true;                       // nor a-- > b spell -->
    return P.v === '<' && N.v === '!';                                  // a < !--b
}

/**
 * A line break between P and N that cannot be shown to be droppable: the source relied
 * on automatic semicolon insertion here, or on a restricted production - or it may have, and
 * telling needs grammar that tokens do not carry (see the last arm).
 */
function breakIsSignificant(src, P, N) {
    if (P.t === 'id' && (RESTRICTED_ANY.has(P.v) || (RESTRICTED.has(P.v) && !P.operand))) {
        return !(N.t === 'p' && (N.v === ';' || N.v === '}'));                  // return \n x, return \n ++x
    }
    if (N.t === 'p' && (N.v === '++' || N.v === '--')) return P.operand;       // x \n ++y
    // In a classic script `<!--` and a line-leading `-->` open a line comment: the break ends it
    if (src.startsWith('<!--', P.e - 4) || (N.t === 'p' && N.v === '--' && src[N.e] === '>')) return true;
    // Nothing continues an arrow function's block body: `f = () => {}` \n `(1)`, \n `+1`
    if (P.arrow) return !(N.t === 'p' && CLOSERS.has(N.v));
    if (!P.operand) return false;                      // P cannot end a statement
    // N cannot continue the expression P ended, so a statement boundary sat at the break.
    if (N.t === 'id' || N.t === 'num' || N.t === 'str' || N.t === 're') return true;
    if (N.t === 'p' && (N.v === '!' || N.v === '~' || N.v === '@' || (N.v === '{' && !N.body))) return true;
    // `(`, `[` and a template continue most operands, and then the break is droppable - but not
    // after `let x`, `x++` or anything else that cannot be called, indexed or tagged, and which
    // of those P is takes a parser. Kept: it is the source's own break.
    return N.t === 'tpl' || (N.t === 'p' && (N.v === '(' || N.v === '['));
}
const CLOSERS = new Set([',', ';', ')', ']', '}', ':']);

/**
 * What goes between two tokens that had whitespace or a comment between them: '', ' ' or '\n'.
 * A source line break survives where a separator is needed anyway, where breakIsSignificant()
 * cannot show it to be droppable, and where the hand-written minifiers this replaced kept it
 * (the last two tests). That is more than ASI needs: telling exactly takes a parser.
 */
function separator(src, P, N, nl, moduleSpaces) {
    const a = src[P.e - 1], b = src[N.s];
    let needs = (WORD_CH.test(a) && WORD_CH.test(b))
        || (a === ')' && ID_START_CH.test(b))          // `) x` and `x (` keep their space: the
        || (ID_START_CH.test(a) && b === '(')          // hand-written rule, kept byte for byte
        || wouldMerge(P, N, a, b);
    if (!needs && moduleSpaces) {
        // optimize.js output is read by regex-based import scanners (spider-deps, the bundler)
        const pv = P.t === 'id' ? P.v : '';
        const quote = b === '"' || b === "'";
        needs = ((pv.endsWith('import') || pv.endsWith('export')) && (b === '{' || b === '*'))
            || (pv.endsWith('import') && quote)
            || ((a === '}' || a === '*') && src.startsWith('from', N.s))
            || (pv.endsWith('from') && quote);
    }
    if (needs) return nl ? '\n' : ' ';
    if (!nl) return '';
    if (breakIsSignificant(src, P, N)) return '\n';
    if (/[}\]`'"]/.test(a) && /[a-zA-Z_$#]/.test(b)) return '\n';
    if (/[a-zA-Z0-9_$)\]]/.test(a) && N.t === 'p' && (N.v === '++' || N.v === '--')) return '\n';
    return '';
}

/**
 * Minify `src`: comments out (a `/*!` licence comment and a hashbang stay), whitespace reduced to
 * what separator() asks for. Static whitespace in html`` templates is collapsed unless
 * options.collapseHtml is false (a caller that ran an HTML-aware pass first turns it off);
 * whitespace inside <pre> and <textarea> is never touched. Throws
 * TokenizeError on a source the tokenizer refuses.
 *
 * @param {string} src
 * @param {Object} [options]
 * @param {boolean} [options.moduleSpaces] - keep the spaces regex-based import scanners need
 * @param {boolean} [options.collapseHtml] - default true
 * @param {(text: string) => void} [options.emit] - receives the output piece by piece
 * @param {(srcOffset: number, name: string|null) => void} [options.mark] - called before the
 *   piece that starts at srcOffset is emitted (source maps). Code inside a `${}` is not marked.
 * @returns {string} the output (also when emit is given)
 */
export function minify(src, options = {}) {
    const moduleSpaces = !!options.moduleSpaces;
    const collapseHtml = options.collapseHtml !== false;
    const mark = options.mark || null;
    let out = '';
    const emit = options.emit ? (s) => { out += s; options.emit(s); } : (s) => { out += s; };

    // Identifier-shaped runs get a named mapping, every other character its own: the
    // granularity the source maps have always had.
    const emitMarked = (s, e) => {
        let k = s;
        while (k < e) {
            let j = k + 1;
            const named = ID_START_CH.test(src[k]);
            if (named) while (j < e && WORD_CH.test(src[j])) j++;
            mark(k, named ? src.slice(k, j) : null);
            emit(src.slice(k, j));
            k = j;
        }
    };
    // `state.keep` is the <pre>/<textarea> whose content the text is inside, carried across the
    // ${} of one template
    const emitQuasi = (q, last, html, state) => {
        if (!html) { emit(src.slice(q.s, q.e)); return; }
        let k = q.s;
        while (k < q.e) {
            const c = src[k];
            if (c === '\\') { emit(src.slice(k, k + 2)); k += 2; continue; }
            if (c === '<') {
                const m = /^<(\/?)(pre|textarea)\b/i.exec(src.slice(k, k + 10));
                if (m && !m[1] && !state.keep) state.opening = m[2].toLowerCase();
                else if (m && m[1] && state.keep === m[2].toLowerCase()) state.keep = null;
            } else if (c === '>' && state.opening) {
                // the content starts after the opening tag; whitespace between its attributes is not content
                state.keep = state.opening; state.opening = null;
            }
            if (!state.keep && /\s/.test(c)) {
                if (mark) mark(k, null);
                while (k < q.e && /\s/.test(src[k])) k++;
                if (!(last && k === q.e)) emit(' ');      // not before the closing backtick
                continue;
            }
            emit(c); k++;
        }
    };
    const walk = (tokens, inExpr) => {
        let prev = null, kept = false;
        for (const t of tokens) {
            if (t.t === 'com') {
                const licence = src.startsWith('/*!', t.s), hashbang = src.startsWith('#!', t.s);
                if (!licence && !hashbang) continue;
                if (mark && !inExpr) mark(t.s, null);
                if (prev && src[prev.e - 1] === '/') emit(' ');       // `2 / /*!..*/` must not spell `//`
                emit(src.slice(t.s, t.e));
                if (!prev && !inExpr) emit('\n');                     // a file's header comment
                kept = true;
                continue;
            }
            if (prev && t.s > prev.e) {
                // A kept comment already separates the two tokens. It must not add a line break
                // the source did not have (`return /*!..*/ 7`), nor lose one it had.
                if (kept) { if (t.nl) emit('\n'); }
                else emit(separator(src, prev, t, t.nl, moduleSpaces));
            }
            kept = false;
            if (t.t === 'tpl') {
                if (mark && !inExpr) mark(t.s, null);
                // any tag ending in "html", as the hand-written minifiers had it
                const html = collapseHtml && !!prev && src.slice(prev.s, prev.e).endsWith('html');
                const state = { keep: null, opening: null };
                emit('`');
                for (let k = 0; k < t.quasis.length; k++) {
                    emitQuasi(t.quasis[k], k === t.quasis.length - 1, html, state);
                    if (k < t.exprs.length) { emit('${'); walk(t.exprs[k].tokens, true); emit('}'); }
                }
                emit('`');
            } else if (mark && !inExpr) {
                if (t.t === 'str' || t.t === 're') { mark(t.s, null); emit(src.slice(t.s, t.e)); }
                else emitMarked(t.s, t.e);
            } else emit(src.slice(t.s, t.e));
            prev = t;
        }
    };
    walk(tokenize(src, { comments: true }), false);
    return out;
}

/**
 * Cut one static text of a template into [{ text, keep }]: keep marks <pre>/<textarea> content
 * that this text does not hold whole - it began in an earlier text of the template, or ends in a
 * later one. `state` carries the open element across the texts of one template.
 */
function preservedSpans(text, state) {
    const parts = [];
    const re = /<(\/?)(pre|textarea)\b|>/gi;
    let at = 0, openedAt = -1, m;      // openedAt: where content that began in THIS text starts
    const cut = (to, keep) => { if (to > at) parts.push({ text: text.slice(at, to), keep }); at = to; };
    while ((m = re.exec(text)) !== null) {
        if (m[0] === '>') {
            if (state.opening) { state.keep = state.opening; state.opening = null; openedAt = m.index + 1; }
        } else if (!m[1] && !state.keep && !state.opening) {
            state.opening = m[2].toLowerCase();
        } else if (m[1] && state.keep === m[2].toLowerCase()) {
            // opened in this text and closed in it: whole, left to the HTML pass
            if (openedAt === -1) { cut(m.index, true); }
            state.keep = null; openedAt = -1;
        }
    }
    if (state.keep && openedAt !== -1) { cut(openedAt, false); cut(text.length, true); }
    else cut(text.length, !!state.keep);
    return parts;
}

/**
 * `src` with the static text of its html`` templates passed through `html`, and the body of each
 * `styles: `...`` object member through `css` - only a template with no ${}, so the callback
 * never sees JavaScript. Which backtick opens a template is the tokenizer's
 * answer, so text in a comment or a string that only looks like one is left alone. The first
 * text of a template is trimmed at its start and the last at its end (a template that begins or
 * ends with a ${} has nothing to trim there). Throws TokenizeError on a source it refuses.
 */
export function rewriteEmbedded(src, { css, html }) {
    const edits = [];
    const visit = (toks) => {
        for (let k = 0; k < toks.length; k++) {
            const t = toks[k];
            if (t.t !== 'tpl') continue;
            const prev = toks[k - 1], key = toks[k - 2];
            const raw = src.slice(t.s + 1, t.e - 1);
            // `styles: `...`` as an object member, with no ${}: the CSS callback gets CSS and nothing else
            const before = toks[k - 3];
            if (prev && prev.t === 'p' && prev.v === ':' && key && key.t === 'id' && key.v === 'styles'
                && before && before.t === 'p' && (before.v === '{' || before.v === ',') && t.exprs.length === 0) {
                edits.push({ s: t.s + 1, e: t.e - 1, text: css(raw) });
                continue;
            }
            // any tag ending in "html", as minify() has it
            if (prev && src.slice(prev.s, prev.e).endsWith('html')) {
                const last = t.quasis.length - 1;
                const state = { keep: null, opening: null };
                t.quasis.forEach((q, i) => {
                    if (q.e === q.s) return;
                    // `html` protects a <pre> it can see whole. One that a ${} splits across
                    // texts it cannot: those stretches are cut out here and kept as written.
                    let text = preservedSpans(src.slice(q.s, q.e), state)
                        .map(part => part.keep ? part.text : html(part.text)).join('');
                    if (i === 0) text = text.trimStart();
                    if (i === last) text = text.trimEnd();
                    edits.push({ s: q.s, e: q.e, text });
                });
            }
            for (const ex of t.exprs) visit(ex.tokens);
        }
    };
    visit(tokenize(src));
    edits.sort((a, b) => a.s - b.s);
    let out = '', at = 0;
    for (const ed of edits) { out += src.slice(at, ed.s) + ed.text; at = ed.e; }
    return out + src.slice(at);
}

// =============================================================================
// Minified CSS and markup - whitespace and comments only
// =============================================================================

/**
 * CSS with its comments, indentation, blank lines and repeated spaces out. A space or a line break between
 * two things stays one: `calc(1px + 2px)` and `.a :hover` need theirs. Strings are kept.
 */
export function minifyCSS(css) {
    return css.replace(/("(?:\\[^]|[^"\\\n])*"|'(?:\\[^]|[^'\\\n])*')|(?:[ \t\r\n\f]|\/\*[^]*?\*\/)+/g, (run, string) => {
        if (string) return string;
        const space = run.replace(/\/\*[^]*?\*\//g, '');
        return space === '' ? '/**/' : space.includes('\n') ? '\n' : ' ';       // `1px/**/2px` is two values
    }).trim();
}

// A comment, or an element whose text is its own: [1] its opening tag, [2] name, [3] text, [4] end tag.
// A quoted attribute value may hold a `>`
const OWN_TEXT = /<!--[^]*?-->|(<(pre|code|script|style|textarea)(?=[\s/>])(?:"[^"]*"|'[^']*'|[^'">])*>)([^]*?)(<\/\2\s*>)/gi;

/**
 * HTML, or the static text of an html`` template, with its comments out and its whitespace collapsed. The
 * elements whose text is their own are kept; own(text, openTag, name, offset) may give a page's text back changed.
 */
export function minifyMarkup(html, own = (text) => text) {
    const squash = (text) => text.replace(/\s+/g, ' ');      // one space stays, also between two tags
    let out = '', text = '', at = 0;
    for (const m of html.matchAll(OWN_TEXT)) {
        text += html.slice(at, m.index);
        at = m.index + m[0].length;
        if (!m[1]) continue;
        out += squash(text) + m[1] + own(m[3], m[1], m[2].toLowerCase(), m.index + m[1].length) + m[4];
        text = '';
    }
    return out + squash(text + html.slice(at));
}

/** `src` with its html`` templates and `styles:` blocks minified. */
export const minifyEmbedded = (src) => rewriteEmbedded(src, { css: minifyCSS, html: minifyMarkup });
