# VDX - Vanilla Developer Experience

**vdx-web** (core framework) + **vdx-ui** (component library)

A modern web framework with **ZERO npm dependencies**. Reactive state, components, routing, two-way binding - all running directly in the browser with no build step.

## Key Features

- **Zero dependencies** - No npm, no node_modules, no supply chain risk
- **No build step** - ES6 modules run directly in the browser
- **TypeScript support** - Optional `.d.ts` files for type checking ([docs](docs/typescript.md))
- **Reactive state** - Vue-style proxy-based reactivity
- **Two-way binding** - `x-model` with automatic type conversion
- **Component system** - Web Components with fine-grained reactive rendering
- **Router** - Hash and HTML5 routing with lazy loading
- **Static site friendly** - Embed components in any HTML page

## Quick Start

```bash
curl -LO https://github.com/iwalton3/vdx-web/releases/latest/download/vdx-full.zip
unzip vdx-full.zip -d my-app/      # everything lands in my-app/vdx/
cd my-app && python3 -m http.server 8000
```

Write `my-app/index.html` with a module script that imports from `./vdx/lib/framework.js`, then open
**http://localhost:8000/**. Smaller cuts: `vdx-core.zip`, `vdx-framework.zip`, `vdx-ui.zip`; the
optional build tools are `vdx-tools.zip`.

That's it! No `npm install`, no build process, no dependencies to install.

**New to VDX?** Check out the **[Step-by-Step Tutorial](docs/tutorial.md)** for a comprehensive guide.

## VS Code Setup (Optional)

For CSS and HTML syntax highlighting in components, install [es6-string-html](https://marketplace.visualstudio.com/items?itemName=Tobermory.es6-string-html).

Ctrl+P, then:
```
ext install Tobermory.es6-string-html
```

Use a `/*css*/` comment in your styles to get highlighting:

```javascript
static styles = /*css*/`
    .button {
        background: #007bff;
    }
`;
```

## Hello World

```html
<!DOCTYPE html>
<html>
<body>
    <my-counter></my-counter>

    <script type="module">
        import { defineComponent, Component, html } from './vdx/lib/framework.js';

        class MyCounter extends Component {
            state = { count: 0 };

            template() {
                return html`
                    <div>
                        <h1>Count: ${this.state.count}</h1>
                        <button on-click="${() => this.state.count++}">
                            Increment
                        </button>
                    </div>
                `;
            }
        }

        defineComponent('my-counter', MyCounter);
    </script>
</body>
</html>
```

No compilation. No bundling. Just refresh your browser.

## Two-Way Data Binding

A feature even React doesn't have - automatic two-way binding with type conversion:

```javascript
class UserForm extends Component {
    state = {
        username: '',
        age: 18,
        newsletter: false
    };

    template() {
        return html`
            <form on-submit-prevent="handleSubmit">
                <input type="text" x-model="username" placeholder="Username">
                <input type="number" x-model="age" min="13" max="120">
                <label>
                    <input type="checkbox" x-model="newsletter">
                    Subscribe to newsletter
                </label>
                <button type="submit">Submit</button>
            </form>

            <pre>
                Username: ${this.state.username}
                Age: ${this.state.age} (type: ${typeof this.state.age})
                Newsletter: ${this.state.newsletter}
            </pre>
        `;
    }

    handleSubmit(e) {
        console.log({
            username: this.state.username,
            age: this.state.age,          // Already a number!
            newsletter: this.state.newsletter  // Already a boolean!
        });
    }
}

defineComponent('user-form', UserForm);
```

The framework automatically uses the correct attribute (`value` or `checked`), sets up the right event, and converts types.

## Live Demos

| Demo | Description |
|------|-------------|
| [Component Library](https://vanilladx.dev/site/showcase/) | Interactive showcase of all vdx-ui components |
| [Interactive Tutorial](https://vanilladx.dev/site/tutorial.html) | Full shopping experience with routing and state management |
| [Interactive Sandbox](https://vanilladx.dev/site/tutorial/playground.html) | Full shopping experience with routing and state management |
| [E-commerce Shop](https://vanilladx.dev/examples/shop/) | Full shopping experience with routing and state management |
| [Playground](https://vanilladx.dev/site/playground.html) | Core framework features demo |
| [Static Integration](https://vanilladx.dev/site/embedding/static-integration-demo.html) | Embedding components in static HTML |
| [PWA Offline](https://vanilladx.dev/site/embedding/pwa-offline/) | Service worker with versioned caching for offline support |
| [Framework Tests](https://vanilladx.dev/tests/framework/) | Comprehensive test suite |

## Documentation

- **[docs/tutorial.md](docs/tutorial.md)** - Step-by-step tutorial with hands-on examples
- **[docs/components.md](docs/components.md)** - Component development patterns, props, children
- **[docs/templates.md](docs/templates.md)** - Template system, x-model, helpers
- **[docs/reactivity.md](docs/reactivity.md)** - Reactive state, stores, computed
- **[docs/routing.md](docs/routing.md)** - Router setup, lazy loading
- **[docs/security.md](docs/security.md)** - XSS protection, input validation, CSP
- **[docs/performance.md](docs/performance.md)** - Large lists, virtual scrolling, high-frequency updates
- **[docs/bundles.md](docs/bundles.md)** - Using pre-bundled versions
- **[docs/typescript.md](docs/typescript.md)** - TypeScript support and demo app
- **[docs/api-reference.md](docs/api-reference.md)** - Complete API reference
- **[CLAUDE.md](CLAUDE.md)** - Full reference for AI coding assistants (framework development)
- **[FRAMEWORK.md](FRAMEWORK.md)** - Compact reference for AI coding assistants (app development)

### Using VDX in Your Project

Projects using VDX can reference the compact framework guide in their CLAUDE.md:

```markdown
## Framework
This project uses VDX. See [FRAMEWORK.md](path/to/vdx/FRAMEWORK.md) for patterns.
```

---

## Why VDX?

In the age of code rot, supply chain vulnerabilities, and dependency chains too big to review, this project explores another path.

### Core Principles

- **Zero npm dependencies** - No package.json, no node_modules, no supply chain risk
- **No build step** - Runs directly in the browser using ES6 modules
- **Fine-grained reactivity** - Direct DOM updates, no virtual DOM diffing overhead
- **Modern DX** - Reactive state, components, routing, two-way binding
- **Production ready** - 680+ passing tests, XSS protection, used in real apps

### Technical Innovation

- **Template compilation system** - Compiles `html`` templates once, applies values on re-render
- **Smart two-way binding** - `x-model` with automatic type conversion
- **Chainable event handlers** - Combine x-model with on-input/on-change for custom logic
- **Auto-bound methods** - No manual `.bind(this)` needed
- **Computed properties** - Memoized values with dependency tracking
- **Virtual scrolling** - Efficiently render massive lists

## Static Site Integration

Components work like native HTML elements, making them perfect for enhancing static sites:

- **Vanilla JS event listeners** - Use `addEventListener()` on components like any HTML element
- **DOM attribute propagation** - `setAttribute()` changes automatically flow into components
- **Direct prop setting** - Pass arrays/objects/functions directly: `element.items = [...]`
- **Children props** - Pass HTML content inside component tags, access via `this.props.children`
- **Nested component hydration** - VDX components in light DOM children hydrate automatically, enabling SSG patterns
- **No framework lock-in** - Components integrate with jQuery, vanilla JS, or any other code

**Important:** Components are a boundary between vanilla JS and VDX. The framework manages everything *inside* a component's template - don't use DOM manipulation (`appendChild`, `innerHTML`, etc.) on elements inside components, as the reactive system will overwrite changes on the next render.

See the [Static Integration Demo](/site/embedding/static-integration-demo.html) for live examples.

### Hydration Support

VDX supports **automatic hydration** of component trees from static HTML - perfect for static site generators (Hugo, Jekyll, Eleventy):

```html
<!-- Server-rendered or static HTML -->
<collapsible-panel title="Settings">
    <theme-switcher mode="dark"></theme-switcher>
    <volume-control level="80"></volume-control>
</collapsible-panel>
```

When the page loads, VDX automatically captures children, parses them as VNodes, and hydrates nested components recursively. No special hydration API needed.

## Architecture

### How It Works

1. **Template Compilation** - `html`` templates compiled once to AST structure
2. **Template Instantiation** - DOM nodes created with reactive bindings for each dynamic value
3. **Fine-Grained Updates** - Only the specific DOM nodes that depend on changed state are updated

```javascript
// Template compiled once when first rendered
const template = html`<div>${this.state.count}</div>`;

// On state change: only the text node for ${count} is updated, not the whole tree
```

### Fine-Grained Reactivity

VDX uses **fine-grained reactive rendering** inspired by SolidJS:

- Each template binding (`${value}`) creates its own reactive effect
- State changes trigger **O(1) updates** to specific DOM nodes
- No full-tree diffing - direct DOM manipulation for maximum performance
- Scales to thousands of items with consistent performance

## Project Structure

```
vdx-web/
├── index.html               # Marketing landing page (built with VDX)
├── lib/                     # vdx-web: Core framework source
│   ├── framework.js         #   Main barrel export
│   ├── router.js            #   Router system
│   ├── utils.js             #   Utilities (notify, darkTheme, etc.)
│   ├── *.d.ts               #   TypeScript definitions
│   └── core/                #   Framework internals (~6800 lines)
├── dist/                    # Pre-bundled versions for embedding
├── ui/                      # vdx-ui: Professional UI component library (cl-*)
├── styles/                  # Shared theme (theme.css, theme-init.js)
├── site/                    # The public site: landing, showcase, playground,
│                            #   tutorial, embedding demo
├── examples/                # Demo apps (shop, pwgen, ts-demo, …) + personal/
│                            #   (the iwalton.com site as an example)
├── tools/                   # Dev server, bundler, optimizer, linter, benchmarks
├── tests/                   # framework/ (unit tests) + e2e/ (Puppeteer suite)
└── docs/                    # Documentation
```

## Two Ways to Use

**1. Library imports (development):**
```javascript
import { defineComponent, html, reactive } from './vdx/lib/framework.js';
import { Router } from './vdx/lib/router.js';
import { notify, darkTheme } from './vdx/lib/utils.js';
```

**2. Pre-bundled (embedding/simple projects):**
```javascript
import { defineComponent, html, reactive } from './vdx/dist/framework.js';
// Everything in one file - sizes in docs/bundles.md
```

## Security Features

### Defense-in-Depth XSS Protection

1. **Symbol-based trust markers** - `HTML_MARKER` and `RAW_MARKER` are non-exported Symbols
2. **Context-aware escaping** - URLs, attributes, text content each handled correctly
3. **toString() attack prevention** - Uses `Object.prototype.toString.call()` for objects
4. **No dangerous fallbacks** - Removed all `dangerouslySetInnerHTML` except in `raw()`

```javascript
// SAFE - Auto-escaped
html`<div>${userInput}</div>`

// SAFE - URL sanitized
html`<a href="${userUrl}">Link</a>`

// USE ONLY FOR TRUSTED CONTENT
html`<div>${raw(trustedApiHtml)}</div>`
```

## Running Tests

The framework's own tests are in the repository, not the zips. From a checkout:

```bash
python3 tools/test-server.py
```

Then open: **http://localhost:9000/tests/framework/**

## Browser Compatibility

The JavaScript floor - optional chaining, `??` and class fields:
- Chrome/Edge 80+
- Firefox 75+
- Safari 16+

This holds for the JavaScript in `lib/`, `ui/` and `dist/` alike: `node tests/node/dist-check.mjs`
refuses the newer syntax and APIs it lists there. It does not read code kept as text inside a
template string.

CSS is not held to this floor. The cl-* components' styles use newer features (`inset`,
`:focus-visible`, `@container`), and a scoped style's `:host-context(X)` is rewritten to `:is()`,
so on browsers near the floor some of that styling does not apply.

**No IE11 support** - By design (IE11 EOL 2022)

## Deployment

Since there's no build step required, deployment is simple:

1. Copy your app, with its `vdx/` folder, to your web server
2. Configure server routing if using HTML5 mode (see [docs/routing.md](docs/routing.md))

That's it!

## Optional Build Step

While VDX runs directly in the browser with no build step, there's an **optional** optimizer and bundler for production deployments, in `vdx-tools.zip` (run them as `node vdx/tools/<script>.js`). Unlike typical JavaScript tooling, these tools have **zero npm dependencies** - they're pure Node.js scripts.

### Benefits

| Feature | Benefit |
|---------|---------|
| **Linting** | Catch reactivity issues before deployment |
| **Optimization** | Automatic fine-grained reactivity (wrap expressions in `contain()`) |
| **Minification** | Smaller file sizes with accurate source maps |
| **Bundling** | Combine framework files with tree-shaking |

### Quick Start

```bash
# Lint for reactivity issues (catches bugs that break fine-grained updates)
node vdx/tools/optimize.js -i ./src -l

# Lint in strict mode (for CI - fail on unfixable issues)
node vdx/tools/optimize.js -i ./src -l --strict

# Build with minification and source maps
node vdx/tools/optimize.js -i ./src -o ./dist -m -s

# Bundle framework files
node vdx/tools/bundler-esm.js
```

### What the Optimizer Does

1. **Wraps reactive expressions** - Transforms `${this.state.x}` in templates to use fine-grained reactivity automatically
2. **Fixes early dereferences** - Inlines `const { x } = this.state` patterns that would break reactivity
3. **Strips runtime wrappers** - Removes `eval(opt())` calls (they become redundant after build-time optimization)
4. **Minifies with source maps** - Full JavaScript minification with accurate debugging support

### Why No Dependencies?

The optimizer and bundler are ~3000 lines of vanilla JavaScript each. They:
- Parse and transform code using custom parsers
- Generate source maps with VLQ encoding
- Perform tree-shaking and dead code elimination

No Babel, no Terser, no webpack, no esbuild. Just Node.js.

### Completely Optional

You can:
- **Never use the build tools** - Everything works directly in the browser
- **Use only the linter** - Catch bugs without changing your workflow
- **Use full optimization** - For production deployments with smaller files

See **[docs/optimization.md](docs/optimization.md)** for the complete guide.

## PWA Offline Support

You can use a service worker with vdx-web, which retains the caching and update benefits of a typical application bundler with less complexity and the added benefit of offline support. All you need to do is generate a new manifest before each build and the service worker handles the rest.

### How It Works

1. **spider-deps.js** discovers all JS/CSS dependencies from your entry point
2. Generates **cache-manifest.json** with content hash version
3. **Service worker** caches all files atomically with version isolation
4. App works offline with cache-first strategy

```bash
# Before deploying, generate the manifest (script lives in the PWA demo)
node vdx/tools/spider-deps.js site/embedding/pwa-offline .
```

See the [PWA Offline Demo](https://vanilladx.dev/site/embedding/pwa-offline/) for a working example, or check out the [source code](/site/embedding/pwa-offline/).

## Use Cases

- **Sustainable projects** - No dependency rot or supply chain issues
- **Embedded environments** - Jellyfin Media Player, Electron apps, etc.
- **Quick prototypes** - Just drop in one file and start building
- **Legacy modernization** - Add reactive components without a complete rewrite
- **Security-conscious projects** - Audit the entire codebase (~9000 lines of framework code)
- **Learning** - Understand how modern frameworks work under the hood

## Philosophy

In a world where a simple "hello world" requires hundreds of megabytes of dependencies, we asked: **What if we didn't?**

**Zero dependencies doesn't mean zero features.**

## Inspiration

- **[lit-html](https://lit.dev/)** - Tagged template literals for HTML
- **Vue 3** - Proxy-based reactivity system
- **SolidJS** - Fine-grained reactive rendering
- **Svelte** - Component-first architecture
- **Web Components** - Native browser APIs

## License

VDX Framework and all components are MIT licensed.

## Quality Assurance

VDX is authored using extensive assistance from Claude.

Quality is assured using extensive testing. There are over 500 framework unit tests and over 300 end-to-end tests.

When it comes to in-practice testing, there is a fully built-out component library, an e-shop demo, and even a full [client-server music player](https://github.com/iwalton3/mrepo-web) written with the framework. At this point I don't really run into framework bugs anymore and the APIs are largely set, if big disruptive changes are ever done, a codemod script will be provided. Since the framework lacks a required build step, is vendored by end-users, and doesn't depend on a huge ecosystem of dependencies, odds are it'll continue to work for years to come.

## Contributing

PRs are welcome! Please ensure:
- No npm dependencies are added
- Tests pass (see `tests/framework/` and `tests/e2e/`)
- Code follows existing patterns
- Security best practices maintained

## Acknowledgments

- **SolidJS** - For inspiration on fine-grained reactivity
- **Vue.js** - For inspiration on reactivity system
- **lit-html** - For tagged template literal ideas
- **developit/htm** - For optimization ideas for template engine
