# Pre-Bundled Framework

Complete guide to using the pre-bundled versions of the framework for embedding and simple projects.

## Table of Contents

- [Available Bundles](#available-bundles)
- [Usage Examples](#usage-examples)
- [Building Bundles](#building-bundles)
- [Bundle Demo](#bundle-demo)
- [Use Cases](#use-cases)

## Available Bundles

Located in `dist/`:

### framework.js (~<span data-measure="framework-raw">135</span> KB)
Complete framework bundle including:
- **Component system:** `defineComponent`
- **Reactivity:** `reactive`, `createEffect`, `computed`, `isReactive`, `watch`, `memo`, `trackAllDependencies`
- **Template system:** `html`, `when`, `each`, `raw`
- **Store system:** `Store` (class), `createStore`

**Usage:**
```html
<script type="module">
  import { defineComponent, Component, html, when } from './vdx/dist/framework.js';

  class MyApp extends Component {
    state = { count: 0 };

    template() {
      return html`
        <div>
          <h1>Count: ${this.state.count}</h1>
          <button on-click="${() => this.state.count++}">+</button>
        </div>
      `;
    }
  }

  defineComponent('my-app', MyApp);
</script>

<my-app></my-app>
```

**One copy per page.** A page loads one framework copy: `dist/framework.js` or `lib/framework.js`, never both.
A second copy keeps its own component registry and write counter, so components from one are not ordered with
the other's; it logs a console warning when it loads. A page that uses cl-* components uses the copy their
`../../lib/framework.js` imports resolve to: serve `lib/`, or put the `dist/` bundles at those paths.

### router.js (~<span data-measure="router-raw">13</span> KB)
Router library for client-side routing:
- Hash-based routing (default)
- HTML5 History API routing (with `<base>` tag)
- Route guards and hooks
- Query parameters
- Nested routes

**Usage:**
```html
<script type="module">
  import { enableRouting } from './vdx/dist/router.js';

  const outlet = document.querySelector('router-outlet');
  const router = enableRouting(outlet, {
    '/': { component: 'home-page' },
    '/about/': { component: 'about-page' }
  });
</script>

<router-outlet></router-outlet>
```

### utils.js (~<span data-measure="utils-raw">14</span> KB)
Utility functions for common tasks:
- **Notifications:** `notify(message, severity, ttl)`, `notifications` store
- **Dark theme:** `darkTheme` reactive store (`{ mode }`), `setThemeMode()`, `cycleThemeMode()`, `startThemeSync()`
- **localStorage:** `localStore(key, initial)` - reactive localStorage wrapper
- **Helpers:** `sleep(ms)`, `range(end)` / `range(start, end, step)`

**Usage:**
```html
<script type="module">
  import { notify, darkTheme, cycleThemeMode, startThemeSync, localStore } from './vdx/dist/utils.js';

  // Show notification
  notify('Hello!', 'info', 3);

  // Dark theme: keep <body class="dark"> in step with the stored mode, then change it
  startThemeSync();
  cycleThemeMode();   // auto -> light -> dark

  // Reactive localStorage
  const settings = localStore('app-settings', { theme: 'light' });
  settings.state.theme = 'dark'; // Automatically syncs to localStorage
</script>
```

### opt.js (~<span data-measure="opt-raw">4</span> KB)
Runtime `opt()` transformer, which puts the `${}` of one template in `contain()` (`eval(opt(...))` pattern; limits in [templates.md](templates.md#opt---automatic-fine-grained-reactivity)). **Deprecated** (kept for all of 1.x); use `contain()` or components instead.

### windowing.js (~<span data-measure="windowing-raw">7</span> KB)
`createWindowing()` virtual-scroll controller for windowed lists (see [performance.md](performance.md#windowed-virtual-scrolling)).

### gestures.js (~<span data-measure="gestures-raw">13</span> KB)
`createRowGestures()` list-row gesture controller (drag-reorder with midpoint gap targeting, touch drag, long-press/tap) plus pure reorder-math helpers. Composes with windowing.js.

### overlay.js (~<span data-measure="overlay-raw">5</span> KB)
`createAnchoredOverlay()` positions a floating panel next to an anchor and promotes it to the browser's top layer with the Popover API, with no DOM move - so ancestor `overflow`, `transform` and z-index cannot clip it. The cl-* dropdowns and menus use it.

## Usage Examples

### Basic Counter Example

```html
<!DOCTYPE html>
<html>
<head>
    <title>Counter Example</title>
</head>
<body>
    <my-counter></my-counter>

    <script type="module">
        import { defineComponent, Component, html } from './vdx/dist/framework.js';

        class MyCounter extends Component {
            static styles = /*css*/`
                div {
                    padding: 20px;
                    border: 1px solid #ccc;
                    border-radius: 4px;
                }
                button {
                    background: #007bff;
                    color: white;
                    padding: 10px 20px;
                    border: none;
                    border-radius: 4px;
                    cursor: pointer;
                }
            `;

            state = { count: 0 };

            increment() {
                this.state.count++;
            }

            template() {
                return html`
                    <div>
                        <h2>Count: ${this.state.count}</h2>
                        <button on-click="increment">Increment</button>
                    </div>
                `;
            }
        }

        defineComponent('my-counter', MyCounter);
    </script>
</body>
</html>
```

### Form with x-model

```html
<!DOCTYPE html>
<html>
<body>
    <user-form></user-form>

    <script type="module">
        import { defineComponent, Component, html } from './vdx/dist/framework.js';

        class UserForm extends Component {
            state = {
                username: '',
                email: '',
                agreed: false
            };

            handleSubmit(e) {
                e.preventDefault();
                console.log({
                    username: this.state.username,
                    email: this.state.email,
                    agreed: this.state.agreed
                });
            }

            template() {
                return html`
                    <form on-submit-prevent="handleSubmit">
                        <div>
                            <label>Username:
                                <input type="text" x-model="username" placeholder="Username">
                            </label>
                        </div>

                        <div>
                            <label>Email:
                                <input type="email" x-model="email" placeholder="Email">
                            </label>
                        </div>

                        <div>
                            <label>
                                <input type="checkbox" x-model="agreed">
                                I agree to terms
                            </label>
                        </div>

                        <button type="submit" disabled="${!this.state.agreed}">
                            Submit
                        </button>
                    </form>

                    <pre>
                        Username: ${this.state.username}
                        Email: ${this.state.email}
                        Agreed: ${this.state.agreed}
                    </pre>
                `;
            }
        }

        defineComponent('user-form', UserForm);
    </script>
</body>
</html>
```

### Conditional and List Rendering

```html
<script type="module">
    import { defineComponent, Component, html, when, each } from './vdx/dist/framework.js';

    class TodoList extends Component {
        state = {
            todos: [],
            newTodo: ''
        };

        addTodo(e) {
            e.preventDefault();
            if (this.state.newTodo.trim()) {
                this.state.todos.push({
                    id: Date.now(),
                    text: this.state.newTodo,
                    done: false
                });
                this.state.newTodo = '';
            }
        }

        toggleTodo(id) {
            const todo = this.state.todos.find(t => t.id === id);
            if (todo) todo.done = !todo.done;
        }

        removeTodo(id) {
            const index = this.state.todos.findIndex(t => t.id === id);
            this.state.todos.splice(index, 1);
        }

        template() {
            return html`
                <div>
                    <h2>Todo List</h2>

                    <form on-submit-prevent="addTodo">
                        <input type="text" x-model="newTodo" placeholder="New todo">
                        <button type="submit">Add</button>
                    </form>

                    ${when(this.state.todos.length === 0,
                        html`<p>No todos yet!</p>`,
                        html`
                            <ul>
                                ${each(this.state.todos, todo => html`
                                    <li>
                                        <input
                                            type="checkbox"
                                            checked="${todo.done}"
                                            on-change="${() => this.toggleTodo(todo.id)}">
                                        <span style="text-decoration: ${todo.done ? 'line-through' : 'none'}">
                                            ${todo.text}
                                        </span>
                                        <button on-click="${() => this.removeTodo(todo.id)}">
                                            Remove
                                        </button>
                                    </li>
                                `)}
                            </ul>
                        `
                    )}
                </div>
            `;
        }
    }

    defineComponent('todo-list', TodoList);
</script>

<todo-list></todo-list>
```

## Building Bundles

Bundles are generated with a single command from the repo root:

```bash
node vdx/tools/bundler-esm.js
```

Default mode (no arguments) generates all minified bundles in `dist/` with source maps: `framework.js` (tree-shaken), `router.js`, and `utils.js`. The bundler is for the framework's own `lib/`: it reads imports and exports as `lib/` writes them, not as JavaScript at large allows. Build your application with [`optimize.js`](optimization.md), which leaves modules as they are.

## Bundle Demo

See `/site/embedding/` for complete examples:

- **test-bundle.html** - Simple test page verifying framework.js works
- **jellyfin-modal-demo.html** - Complete POC of a Jellyfin settings modal
- **index.html** - Overview of bundle demos

**To run demos** (they are in the repository's `site/embedding/`, not the zips), from a checkout:
```bash
python3 tools/test-server.py
```

Then open: http://localhost:9000/site/embedding/

## Notes

- **No build step required** - Use directly in browsers with ES6 module support
- **Self-contained** - All dependencies bundled
- **Tree-shakeable** - Import only what you need
- **No external dependencies** - Works offline, no CDN required

## Size Comparison

**framework.js:**
- Uncompressed: ~<span data-measure="framework-raw">135</span> KB
- Gzipped: ~<span data-measure="framework-gz">37</span> KB

**Includes:**
- Reactive system (reactive, createEffect, computed, watch, memo, isReactive)
- Template compiler and helpers (html, when, each, raw)
- Component system (defineComponent)
- Store system (Store class, createStore)

**router.js:** ~<span data-measure="router-raw">13</span> KB uncompressed
**utils.js:** ~<span data-measure="utils-raw">14</span> KB uncompressed

## Use Cases

This bundled framework is perfect for:

- **Embedding in existing applications** - Add reactive components to static sites
- **No build step environments** - Jellyfin Media Player, Electron apps, or other applications that can't use npm/webpack
- **Quick prototypes** - Just drop in one file and start building
- **Legacy projects** - Modernize old codebases without a complete rewrite
- **Security-conscious projects** - Audit the entire codebase
- **Learning** - Understand how modern frameworks work

## Security

The framework includes built-in XSS protection:

- Automatic context-aware escaping in templates
- Symbol-based trust markers to prevent JSON injection
- URL validation for href/src attributes
- Safe event handler binding

Always use the `html` template tag for user-generated content. Only use `raw()` for trusted, server-generated HTML.

## See Also

- [components.md](components.md) - Component development patterns
- [templates.md](templates.md) - Template system, x-model, helpers
- [api-reference.md](api-reference.md) - Complete API reference
