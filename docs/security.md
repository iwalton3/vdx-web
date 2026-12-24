# Security Best Practices

Complete guide to security features and best practices in the framework.

## Table of Contents

- [Security Architecture](#security-architecture)
- [XSS Protection](#xss-protection)
- [Dynamic Content and Boolean Attributes](#dynamic-content-and-boolean-attributes)
- [Event Handler Security](#event-handler-security)
- [CSRF Protection](#csrf-protection)
- [Input Validation](#input-validation)
- [Sensitive Data Storage](#sensitive-data-storage)
- [Memory Leak Prevention](#memory-leak-prevention)
- [Content Security Policy](#content-security-policy)
- [Additional Security Headers](#additional-security-headers)
- [Markdown Without raw()](#markdown-without-raw)

## Security Architecture

The framework implements **defense-in-depth** with multiple security layers:

| Layer | Protection |
|-------|-----------|
| **Automatic HTML escaping** | Auto-escapes all text content |
| **URL scheme allowlisting** | Blocks `javascript:`, `data:`, `vbscript:` |
| **Symbol-based trust markers** | Prevents JSON spoofing of `raw()` |
| **Unicode normalization** | Removes BOM and zero-width characters |
| **Event handler protection** | No eval(), compile-time binding only |
| **Prototype pollution blocking** | Reserved property names blocked |
| **Children type checking** | VNode validation, safe defaults |

### Attack Vectors Blocked

| Attack | Protection | Status |
|--------|-----------|--------|
| XSS via content | Auto-escaping | ✅ Blocked |
| XSS via attributes | Quote escaping | ✅ Blocked |
| XSS via URLs | Scheme allowlist | ✅ Blocked |
| XSS via event handlers | No eval, compile-time binding | ✅ Blocked |
| Prototype pollution | Reserved name blocking | ✅ Blocked |
| JSON spoofing of raw() | Symbol-based trust | ✅ Blocked |
| Unicode encoding bypass | NFC normalization + entity decoding | ✅ Blocked |
| Control character injection | Filtered in normalizeInput() | ✅ Blocked |

## XSS Protection

### How XSS Protection Works

1. **Symbol-based trust markers** - The framework uses non-exported Symbols (`HTML_MARKER`, `RAW_MARKER`) that cannot be faked via JSON
2. **Context-aware escaping** - Automatic protection based on interpolation context (content, attributes, URLs)
3. **Objects are text** - an object in a slot is converted with `String()` and shown as text, whatever its `toString()` returns
4. **Attribute sanitization** - URL validation, boolean attribute handling, dangerous attribute blocking

### Always Use `html` Tag

**Auto-escaped by default:**

```javascript
// ✅ CORRECT - Auto-escaped
template() {
    return html`<div>${this.state.userInput}</div>`;
}

// ❌ WRONG - XSS vulnerable
template() {
    const html = `<div>${this.state.userInput}</div>`;
    return raw(html);
}
```

### URL Sanitization

URLs in `href`, `src` and `action` attributes, in any case, are automatically sanitized:

```javascript
// ✅ SAFE - URL sanitized automatically
html`<a href="${userProvidedUrl}">Link</a>`

// Framework blocks dangerous protocols:
// - javascript:
// - data:
// - vbscript:
// - file:
```

**Safe URL schemes** (allowed):
- `http://`, `https://`
- `mailto:`
- `tel:`
- `#` (anchor links)
- Relative URLs

### Use `raw()` Only for Trusted Content

Only use `raw()` for content from your own backend that you trust:

```javascript
// ✅ SAFE - Backend-generated HTML
${raw(this.state.passwordGeneratorResponse)}

// ❌ DANGEROUS - User input
${raw(this.state.userComment)}  // XSS!
```

### Objects in a Slot

An object that is no template is converted with `String()`, so a custom `toString()` is called. What it
returns is text, never markup:

```javascript
const malicious = {
    toString: () => '<script>alert("XSS")</script>'
};

// ✅ SAFE - shown as written
html`<div>${malicious}</div>`
// Renders: <div>&lt;script&gt;alert("XSS")&lt;/script&gt;</div>
```

An object from JSON cannot be a template either: templates carry a private Symbol, which JSON cannot hold.
An object that cannot be converted (`{"toString": 1, "valueOf": 1}`) is a logged render error.

### Style and Script Sinks

**Never put untrusted CSS in a `style` string or a `<style>` element.** It can restyle or cover the page and load
URLs of its author's choice. Strings with `expression()`, `javascript:`, `@import`, `behavior:` or `-moz-binding:` are
dropped with a console warning, but that check is no protection against an author who means harm: CSS escapes
(`@\69mport`) pass it, and an array or a nested `html` template in `<style>` is not checked at all.

```javascript
// ❌ DANGEROUS - whatever the check lets through
html`<div style="${userControlledCss}"></div>`
html`<style>${userControlledCss}</style>`

// ✅ SAFE - one property, whose name you wrote (never an object whose keys come from the user)
html`<div style="${{ color: userColor }}"></div>`
```

Scripts are refused at render time, with a console warning:

```javascript
// ❌ REFUSED - interpolation inside an inline <script> would execute as JS.
// No template value is trusted for this; the slot renders nothing.
html`<script>${anything}</script>`

// ❌ REMOVED - <script> elements are dropped from templates entirely (with a
// console warning). Template instantiation uses createElement, and scripts
// created that way EXECUTE when connected - so even a fully static script
// is banned.
html`<div><script>doThing();</script></div>`

// ✅ SAFE - pass data via attributes/props, or hydrate from a static
// <script type="application/json"> (in the page, not the template) using
// json-* props
```

## Dynamic Content and Boolean Attributes

### Use the Template System for All Dynamic Content

```javascript
// ✅ CORRECT - Let the framework handle escaping
template() {
    return html`
        <select>
            ${each(items, item => html`
                <option value="${item.id}" selected="${item.id === this.state.selectedId}">${item.name}</option>
            `)}
        </select>
    `;
}

// ❌ WRONG - Manual string building with raw() is dangerous
const optionsHtml = items.map(item => {
    const escapedName = item.name.replace(/"/g, '&quot;'); // Easy to miss escaping!
    return `<option value="${item.id}">${escapedName}</option>`;
}).join('');
return html`<select>${raw(optionsHtml)}</select>`; // XSS if escaping is incomplete!
```

### Conditional Boolean Attributes

Use `true`/`undefined` in attribute values for clean conditional rendering:

```javascript
// ✅ CORRECT - Boolean attributes in attribute value context
const selected = item.id === selectedId ? true : undefined;
html`<option selected="${selected}">${item.name}</option>`

const disabled = isLoading ? true : undefined;
html`<button disabled="${disabled}">Submit</button>`

// Also works in each()
${each(items, item => {
    const selected = item.id === this.state.selectedId ? true : undefined;
    return html`<option value="${item.id}" selected="${selected}">${item.name}</option>`;
})}
```

When the value is `true`, the attribute is added with an empty value (`selected=""`). When `undefined` or `false`, the attribute is removed entirely.

**IMPORTANT**: String values like `"true"` or `"false"` are treated as regular strings, not booleans:
- `selected="${true}"` → `<option selected="">` (boolean true)
- `selected="${'true'}"` → `<option selected="true">` (string "true")

The `html` template tag provides automatic context-aware escaping. Always use it instead of manual string concatenation.

## Event Handler Security

### Never Bind a User-Supplied String as a Handler

```javascript
// ❌ DANGEROUS - a string from the user picks which method runs
<button on-click="${this.state.userHandler}">

// ✅ CORRECT - a method name you wrote, or a function
<button on-click="handleClick">
<button on-click="${() => this.save()}">
```

**Why?** A string in an `on-*` attribute is looked up as a method of the component. Nothing in it is evaluated, but a string the user controls can call any method by name. Bind a method name you wrote, or a function.

### Use on-* Attributes, Not Inline Handlers

```javascript
// ✅ CORRECT - Safe event binding
<button on-click="handleClick">Click Me</button>

// ❌ WRONG - Potentially unsafe
<button onclick="handleClick()">Click Me</button>
```

## Input Validation

**Always validate user input** before API calls:

```javascript
async saveEmail(e) {
    e.preventDefault();

    const email = this.state.email.trim();

    // Validate email format
    if (!this.isValidEmail(email)) {
        notify('Invalid email address', 'error');
        return;
    }

    // Validate email length
    if (email.length > 255) {
        notify('Email too long', 'error');
        return;
    }

    await api.updateEmail(email);
}

isValidEmail(email) {
    // Basic email validation
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}
```

### Input Validation Patterns

**Email validation:**
```javascript
isValidEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}
```

**Username validation:**
```javascript
isValidUsername(username) {
    // 3-20 alphanumeric characters, underscores, hyphens
    return /^[a-zA-Z0-9_-]{3,20}$/.test(username);
}
```

**URL validation:**
```javascript
isValidURL(url) {
    try {
        const parsed = new URL(url);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
        return false;
    }
}
```

**Number range validation:**
```javascript
isValidAge(age) {
    const num = parseInt(age, 10);
    return !isNaN(num) && num >= 0 && num <= 120;
}
```

## Sensitive Data Storage

### Never Store Sensitive Data in localStorage

```javascript
// ❌ WRONG - Plaintext tokens exposed to XSS
localStore('authToken', token);

// ✅ CORRECT - Session-only storage
sessionStorage.setItem('authToken', token);
```

**Why?** localStorage:
- Persists across sessions
- Accessible to all scripts (XSS vulnerable)
- Never expires

sessionStorage:
- Cleared when tab closes
- Still accessible to XSS, but shorter window
- Better for sensitive data

**Best practice:** Use secure, httpOnly cookies for auth tokens (set by backend).

### Avoid Storing Secrets in State

```javascript
// ❌ WRONG - API key in client code
state = {
    apiKey: 'sk-1234567890abcdef'  // Exposed in source!
};

// ✅ CORRECT - API key on backend only
// Client never has access to secret keys
```

## Memory Leak Prevention

The framework automatically cleans up event listeners, but you must clean up subscriptions and timers:

```javascript
mounted() {
    // Set up interval
    this._interval = setInterval(() => this.refresh(), 60000);

    // A side effect on store changes (store STATE needs none: read it via static stores)
    this.unsubscribe = store.subscribe(state => { document.title = state.title; });

    // Add global event listener
    this._handleResize = () => this.handleResize();
    window.addEventListener('resize', this._handleResize);
}

unmounted() {
    // ✅ REQUIRED - Clean up to prevent leaks
    if (this._interval) {
        clearInterval(this._interval);
    }

    if (this.unsubscribe) {
        this.unsubscribe();
    }

    if (this._handleResize) {
        window.removeEventListener('resize', this._handleResize);
    }
}
```

### Common Memory Leaks

**Timers:**
```javascript
// ✅ CORRECT - Cleanup timer
mounted() {
    this._timer = setTimeout(() => this.doSomething(), 5000);
}
unmounted() {
    clearTimeout(this._timer);
}
```

**Store subscriptions:** read store state through `static stores = { my: myStore }`, which
needs no cleanup. A `subscribe()` made by hand (for a side effect) must be undone:
```javascript
// ✅ CORRECT - Cleanup subscription
mounted() {
    this.unsubscribe = myStore.subscribe(state => { document.title = state.title; });
}
unmounted() {
    if (this.unsubscribe) this.unsubscribe();
}
```

**Global event listeners:**
```javascript
// ✅ CORRECT - Cleanup global listeners
mounted() {
    this._handleScroll = () => this.handleScroll();
    window.addEventListener('scroll', this._handleScroll);
}
unmounted() {
    window.removeEventListener('scroll', this._handleScroll);
}
```

## Content Security Policy

Recommended CSP headers for production deployment:

```
Content-Security-Policy: script-src 'self'; object-src 'none'; base-uri 'self';
```

**Why this works:**
- Framework uses no inline event handlers (all `on-*` bindings are compile-time)
- No `eval()` or `Function()` used anywhere
- No dynamic script loading

**Example server configuration (Apache):**
```apache
Header always set Content-Security-Policy "script-src 'self'; object-src 'none'; base-uri 'self';"
```

**Example server configuration (Nginx):**
```nginx
add_header Content-Security-Policy "script-src 'self'; object-src 'none'; base-uri 'self';";
```

## Additional Security Headers

Recommended security headers for production:

```
X-Content-Type-Options: nosniff
X-Frame-Options: SAMEORIGIN
Referrer-Policy: strict-origin-when-cross-origin
```

**Purpose:**
- **X-Content-Type-Options** - Prevents MIME type sniffing
- **X-Frame-Options** - Prevents clickjacking
- **Referrer-Policy** - Controls referrer information leakage

## Markdown Without raw()

A markdown parser that gives you its tokens needs no `raw()` and no sanitizer. Build a template from each token:
the framework escapes every text and checks every address, as in any template.

```javascript
const inline = (tokens) => each(tokens || [], (t) => {
    switch (t.type) {
        case 'strong': return html`<strong>${inline(t.tokens)}</strong>`;
        case 'em': return html`<em>${inline(t.tokens)}</em>`;
        case 'codespan': return html`<code>${t.text}</code>`;
        case 'link': return html`<a href="${t.href}">${inline(t.tokens)}</a>`;
        default: return html`${t.text}`;
    }
});

const blocks = (tokens) => each(tokens || [], (t) => {
    switch (t.type) {
        case 'heading': return t.depth === 1 ? html`<h1>${inline(t.tokens)}</h1>` : html`<h2>${inline(t.tokens)}</h2>`;
        case 'paragraph': return html`<p>${inline(t.tokens)}</p>`;
        case 'code': return html`<pre><code>${t.text}</code></pre>`;
        case 'list': return html`<ul>${each(t.items, (item) => html`<li>${blocks(item.tokens)}</li>`)}</ul>`;
        default: return t.tokens ? html`${inline(t.tokens)}` : html`${t.text}`;
    }
});

template() {
    return html`<div class="md">${blocks(parser.lexer(this.props.text))}</div>`;
}
```

- The types are those of `marked`. Write a case for each one you want to show; any other shows as its text.
- HTML in the source shows as text, which is also right for prose about code: `List<T>` is not a tag.
- Some parsers escape the text of a token (`marked` did up to version 12). If `&` shows as `&amp;`, decode the text first.
- A link the framework refuses goes to `about:blank`. To show its text alone, check the address yourself.

The same works for any tree of data: a rich-text editor's JSON, or content blocks from a server.

## Using raw() Safely

When you must show a user's HTML with `raw()`, sanitize it with DOMPurify:

```javascript
// Install DOMPurify as a vendored dependency or use a CDN
import DOMPurify from './vendor/dompurify.js';

// ✅ SAFE - Sanitized user HTML
${raw(DOMPurify.sanitize(userHtml))}

// ❌ DANGEROUS - Unsanitized user HTML
${raw(userHtml)}
```

**DOMPurify configuration for common use cases:**

```javascript
// Allow basic formatting only
const clean = DOMPurify.sanitize(userInput, {
    ALLOWED_TAGS: ['b', 'i', 'em', 'strong', 'a', 'p', 'br'],
    ALLOWED_ATTR: ['href']
});

// Allow more for rich text
const rich = DOMPurify.sanitize(userInput, {
    ALLOWED_TAGS: ['b', 'i', 'em', 'strong', 'a', 'p', 'br', 'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'code', 'pre'],
    ALLOWED_ATTR: ['href', 'class']
});
```

## Security Checklist

- [ ] Use `html` tag for all templates (auto-escaping)
- [ ] Only use `raw()` for trusted, backend-generated content
- [ ] Validate all user input before API calls
- [ ] Use `on-*` attributes for event binding (not inline handlers)
- [ ] Never pass user input to event handlers
- [ ] Use sessionStorage for sensitive data (not localStorage)
- [ ] Include CSRF token meta tag
- [ ] Cleanup subscriptions/timers in `unmounted()`
- [ ] Validate and sanitize file uploads
- [ ] Use HTTPS in production
- [ ] Implement rate limiting on backend
- [ ] Use secure, httpOnly cookies for auth tokens
- [ ] Add CSP headers in production
- [ ] Add security headers (X-Frame-Options, etc.)

## See Also

- [templates.md](templates.md) - Template system and XSS protection
- [components.md](components.md) - Component lifecycle and cleanup
- [api-reference.md](api-reference.md) - Complete API reference
