# Template System

Complete guide to the template system, two-way data binding, and template helpers.

## Table of Contents

- [Template Basics](#template-basics)
- [Event Binding](#event-binding)
- [Two-Way Data Binding (x-model)](#two-way-data-binding-x-model)
- [Template Helpers](#template-helpers)
- [Boolean Attributes](#boolean-attributes)
- [The Attribute Contract](#the-attribute-contract)
- [Form Handling](#form-handling)

## Template Basics

### html`` Tagged Template Literal

Main template function - automatically escapes content for XSS protection:

```javascript
template() {
    return html`<div>${this.state.userInput}</div>`;
}
```

The framework:
- **Compiles templates once** - Structure cached, only values change on re-render
- **Auto-escapes** - User input is automatically escaped
- **URL sanitizes** - href/src attributes validated for dangerous protocols
- **Symbol-protected** - Cannot be JSON-injected

### Rendering Architecture

**How it works:**

1. **Template Compilation** - `html`` templates compiled once to AST structure
2. **Value Application** - On each render, values applied to create DOM nodes
3. **Fine-grained Updates** - Direct DOM updates without virtual DOM diffing

```javascript
// Template compiled once when first rendered ✓
const template = html`<div>${this.state.count}</div>`;

// On re-render: apply new values → direct DOM updates
```

## Event Binding

### ✅ ALWAYS Use on-* Attributes

**NEVER use inline onclick or addEventListener in templates!** Always use the framework's `on-*` event binding:

```javascript
template() {
    return html`
        <button on-click="handleClick">Click</button>
        <form on-submit-prevent="handleSubmit">
            <input type="text" on-change="handleChange">
            <select on-change="handleSelect">
                <option>Option 1</option>
            </select>
        </form>
        <div on-mouseenter="handleHover" on-mouseleave="handleLeave">
            Hover me
        </div>
    `;
}
```

**Available event bindings:**
- `on-click` - Click events
- `on-change` - Change events
- `on-submit` - Form submission (you must call `e.preventDefault()`)
- `on-submit-prevent` - Form submission with automatic `preventDefault()`
- `on-mouseenter`, `on-mouseleave` - Mouse events
- `on-input` - Input events
- `on-click-outside` - Fires when a click lands outside the element (useful for dismissing dropdowns/menus; `on-click-outside-stop` also stops propagation)
- Any other DOM or custom event name works the same way

### Event Modifiers

Add modifiers to the end of event names:

- `-prevent` - Calls `e.preventDefault()` automatically
- `-stop` - Calls `e.stopPropagation()` automatically
- `-passive` - Registers the listener with `{ passive: true }`, so the browser doesn't wait for your handler before scrolling. Use on `touchstart`/`touchmove`/`wheel` handlers in scrollable lists. `preventDefault()` is ignored inside passive listeners, so `-passive` cannot be combined with `-prevent` (the framework warns and keeps the listener non-passive).

```javascript
// Prevent form submission default behavior
<form on-submit-prevent="handleSubmit">

// Stop click from bubbling to parent
<button on-click-stop="handleInnerClick">

// Multiple modifiers work together
<a on-click-prevent-stop="handleLink">

// Scroll-friendly touch handling (never blocks scrolling)
<div on-touchstart-passive="handleTouchStart" on-touchmove-passive="handleTouchMove">
```

### Custom Events with Hyphens

Custom events with hyphens in their names (like `status-change` or `item-delete`) are handled via a ref-based mechanism.

```javascript
// Child component emits custom event
class StatusIndicator extends Component {
    updateStatus(newStatus) {
        this.dispatchEvent(new CustomEvent('status-change', {
            detail: { status: newStatus },
            bubbles: true
        }));
    }

    template() {
        return html`<button on-click="${() => this.updateStatus('active')}">Activate</button>`;
    }
}
defineComponent('status-indicator', StatusIndicator);

// Parent listens with on-status-change
class ParentComponent extends Component {
    handleStatusChange(e) {
        console.log('New status:', e.detail.status);
    }

    template() {
        return html`
            <status-indicator on-status-change="handleStatusChange">
            </status-indicator>
        `;
    }
}
defineComponent('parent-component', ParentComponent);
```

**Modifiers work with custom events too:**
```javascript
<my-child on-custom-event-prevent="handleEvent">
<my-child on-item-delete-stop="handleDelete">
```

### ❌ NEVER Do This

```javascript
// ❌ WRONG - refused at render by the on[a-z] security guard: you get a
// console warning and a button that does nothing
template() {
    return html`<button onclick="handleClick()">Click</button>`;
}

// ❌ WRONG - refused the same way
template() {
    return html`<button onclick="${this.handleClick}">Click</button>`;
}

// ❌ WRONG - Don't use addEventListener in templates
afterRender() {
    this.querySelector('button').addEventListener('click', this.handleClick);
}

// ❌ WRONG - methods are already bound onto the element, and the copy is a
// different function, so removeEventListener(..., this.handleClick) misses it
mounted() {
    window.addEventListener('resize', this.handleResize.bind(this));
}
```

The `t10-inline-events` and `t12-manual-bind` lint checks flag the first, second
and fourth statically — see [Banned Patterns](tutorial.md#banned-patterns).

Both `on*` forms are refused at render, with a console warning: the compiler's
static path and the renderer share one refusal rule, so a static
`onclick="handleClick()"` never reaches the DOM either. The lint is what points
at the source line.

## Two-Way Data Binding (x-model)

**`x-model` provides automatic two-way data binding for form inputs** - a feature that even React doesn't have! It automatically handles value binding and change events based on the input type.

### Basic Usage

Simply add `x-model="propertyName"` to any input element:

```javascript
state = {
    username: '',
    age: 0,
    agreed: false
};

template() {
    return html`
        <input type="text" x-model="username">
        <input type="number" x-model="age">
        <input type="checkbox" x-model="agreed">
    `;
}
```

That's it! The framework automatically:
- Binds the correct attribute (`value` or `checked`)
- Sets up the correct event listener (`input` or `change`)
- Updates `this.state.propertyName` when the input changes
- Re-renders when state changes

### Supported Input Types

#### Text Inputs (text, email, password, url, etc.)
```javascript
<input type="text" x-model="name">
<input type="email" x-model="email">
<textarea x-model="message"></textarea>
```
- Binds to `value` attribute
- Listens to `input` event
- Stores as string

#### Number and Range Inputs
```javascript
<input type="number" x-model="count" min="1" max="100">
<input type="range" x-model="volume" min="0" max="10">
```
- Binds to `value` attribute
- Listens to `input` event
- **Automatically converts to number** using `valueAsNumber`
- Falls back to string if value is invalid

#### Checkboxes
```javascript
<input type="checkbox" x-model="agreed">
<input type="checkbox" x-model="receiveNewsletter">
```
- Binds to `checked` attribute
- Listens to `change` event
- Stores as boolean (`true`/`false`)

#### Radio Buttons
```javascript
<input type="radio" name="size" value="small" x-model="selectedSize">
<input type="radio" name="size" value="medium" x-model="selectedSize">
<input type="radio" name="size" value="large" x-model="selectedSize">
```
- Binds to `checked` attribute
- Listens to `change` event
- Stores the `value` of the selected radio button
- All radios should use the same state property

#### Refusing or delaying a toggle

The browser flips a checkbox or radio before any handler runs. A handler that declines by
writing nothing leaves the box showing the click while state does not; nothing puts it back,
because state did not change. Refuse with the DOM's own tool, `preventDefault()` in `on-click`:

```javascript
// (1) Refuse: the box never changes
<input type="checkbox" checked="${this.state.locked}"
       on-click="${(e) => { if (!this.canChange()) e.preventDefault(); }}">

// (2) Decide after an await: hold the click, then write state
async toggle(e) {
    e.preventDefault();
    const next = !this.state.enabled;
    if (await this.api.save(next)) this.state.enabled = next;
}
<input type="checkbox" checked="${this.state.enabled}" on-click="toggle">

// (3) Accept at once, revert if an await refuses - a state revert, not a checkbox one
async onChange(e) {
    const prev = this.state.enabled;
    this.state.enabled = e.target.checked;
    if (!(await this.api.save(this.state.enabled))) this.state.enabled = prev;
}
<input type="checkbox" checked="${this.state.enabled}" on-change="onChange">
```

A `<select>` choice cannot be prevented. To refuse one (a "New..." pseudo-option, say), write the
bound value back in the handler:

```javascript
onPick(e) {
    if (e.target.value === '__new') { e.target.value = this.state.pick; this.openNewDialog(); return; }
    this.state.pick = e.target.value;
}
```

A parent cannot refuse a toggle through a `cl-checkbox`'s `change` event: by then the inner box
has changed and the component's `checked` prop has not. Disable the component instead, or keep
its state in step.

A bound `checked=` is written every time its binding re-runs, unlike a text field's `value=`,
which is written only when the bound value changed since the binding last ran (so an unrelated
re-render leaves what the user typed alone). The difference is deliberate. A page that refuses an
untick writes the state back to what it was in the same handler - `x-model` sets `false`, the
`on-change` handler sets `true` - and the binding re-runs with the value it last wrote. Under the
text-field rule that is "no change", nothing is written, and the box stays unticked against
state; writing on every re-run ticks it back.

#### Select Dropdowns
```javascript
<select x-model="country">
    <option value="us">United States</option>
    <option value="uk">United Kingdom</option>
    <option value="ca">Canada</option>
</select>
```
- Binds to `value` attribute
- Listens to `input` event
- Stores selected option's value

How a bound `<select>` (`x-model`, or `value="${...}"`) shows state:

- **A value selects its option** - a `value=""` option included - and a value no option matches
  shows blank (`selectedIndex` -1).
- **Whenever its options change** - they arrive late, are cleared and refilled, or an option's
  `value` is patched in place - the select shows state's value again. Not `''`: a `''` that
  arrives before its options leaves the browser default (the option marked `selected` in markup,
  else the first one), as in 1.2.
- **`null`, `undefined` and `false`** leave the browser default at first render; after a value
  they select a `value=""` option, else show blank, as in 1.2.
- **Every re-render re-applies the bound value**, as in 1.2. So a user's pick the page never
  writes back (a one-way `value="${...}"` with no `on-change`) is overwritten at the
  component's next re-render, and when its options change. With a synchronous write-back the
  pick *is* state, so it is what the select shows.

#### File Inputs
```javascript
<input type="file" x-model="uploadedFiles">
<input type="file" multiple x-model="uploadedFiles">
```
- No value binding (can't set file input values)
- Listens to `change` event
- Stores `FileList` object in state
- Access files with `this.state.uploadedFiles[0]`, etc.

### Complete Example

```javascript
class RegistrationForm extends Component {
    state = {
        username: '',
        email: '',
        age: 18,
        country: 'us',
        newsletter: false,
        plan: 'free',
        bio: ''
    };

    async handleSubmit(e) {
        e.preventDefault();

        console.log('Form data:', {
            username: this.state.username,
            email: this.state.email,
            age: this.state.age,          // Already a number!
            country: this.state.country,
            newsletter: this.state.newsletter,  // Already a boolean!
            plan: this.state.plan,
            bio: this.state.bio
        });

        // All values are ready to send - no parsing needed!
        await api.register(this.state);
    }

    template() {
        return html`
            <form on-submit-prevent="handleSubmit">
                <div>
                    <label>Username: <input type="text" x-model="username"></label>
                </div>

                <div>
                    <label>Email: <input type="email" x-model="email"></label>
                </div>

                <div>
                    <label>Age: <input type="number" x-model="age" min="13" max="120"></label>
                </div>

                <div>
                    <label>Country:
                        <select x-model="country">
                            <option value="us">United States</option>
                            <option value="uk">United Kingdom</option>
                            <option value="ca">Canada</option>
                        </select>
                    </label>
                </div>

                <div>
                    <label>
                        <input type="checkbox" x-model="newsletter">
                        Subscribe to newsletter
                    </label>
                </div>

                <div>
                    <label>Plan:</label>
                    <label><input type="radio" name="plan" value="free" x-model="plan"> Free</label>
                    <label><input type="radio" name="plan" value="pro" x-model="plan"> Pro</label>
                    <label><input type="radio" name="plan" value="enterprise" x-model="plan"> Enterprise</label>
                </div>

                <div>
                    <label>Bio: <textarea x-model="bio"></textarea></label>
                </div>

                <button type="submit">Register</button>
            </form>
        `;
    }
}
export default defineComponent('registration-form', RegistrationForm);
```

### x-model vs Manual Binding

**Without x-model** (verbose):
```javascript
<input
    type="text"
    value="${this.state.username}"
    on-input="${(e) => { this.state.username = e.target.value; }}">
```

**With x-model** (concise):
```javascript
<input type="text" x-model="username">
```

### Benefits

1. **Concise**: One attribute instead of two
2. **Type-safe**: Automatic type conversion for numbers
3. **Smart**: Uses correct attribute and event for each input type
4. **Less error-prone**: No need to remember `value` vs `checked`, `input` vs `change`
5. **Better DX**: Feels like Vue/Svelte but works without a build step
6. **Chainable**: Combine with on-input/on-change for custom logic

### Chaining x-model with Custom Handlers

You can combine `x-model` with `on-input` or `on-change` for additional logic:

```javascript
<input
    type="text"
    x-model="username"
    on-input="${() => this.clearError('username')}">

<input
    type="email"
    x-model="email"
    on-input="${() => this.validateEmail()}">
```

The framework runs both handlers:
1. First: x-model updates the state
2. Then: Your custom handler runs

### When NOT to Use x-model

Use manual binding if you need:
- **Value transformation**: `on-input="${(e) => { this.state.price = parseFloat(e.target.value) * 1.1; }}"`
- **Validation**: Check value before updating state. To keep the *field* from showing what you
  rejected or changed, write the field too - see
  [Filtering what the user types](#filtering-what-the-user-types): a handler that declines to
  write state leaves the typed text on screen
- **Debouncing**: Delay state updates
- **Custom logic**: Any processing beyond simple assignment

```javascript
// Manual binding for custom logic
<input
    type="text"
    value="${this.state.search}"
    on-input="${(e) => {
        const value = e.target.value.trim().toLowerCase();
        if (value.length >= 3) {
            this.state.search = value;
            this.performSearch();
        }
    }}">
```

### Filtering what the user types

A field shows what was typed until something writes it. To change or reject keystrokes, write
`e.target.value` in the field's `on-input` handler, then state:

```javascript
filterPin(e) {
    e.target.value = e.target.value.replace(/\D/g, '').slice(0, 4);
    this.state.pin = e.target.value;
}

<input value="${this.state.pin}" on-input="filterPin">
```

Writing only state is not enough when the filtered value equals what state already held: the
binding sees no change, so the field keeps the rejected text. Writing a changed value moves the
caret to the end; save `e.target.selectionEnd` first and restore it if that matters.

### Using x-model with Custom Components

**`x-model` works with custom components!** Your custom component just needs to:

1. Accept a `value` prop
2. Emit a `change` event with the new value in `event.detail.value`

**Example: Creating a reusable input component**

```javascript
import { linked } from './vdx/lib/utils.js';

class MyInput extends Component {
    static props = {
        value: '',
        placeholder: ''
    };

    constructor(props) {
        super(props);
        // the page's value until the user types; a new page value replaces it
        this.state = { text: linked(() => this.props.value) };
    }

    handleInput(e) {
        this.state.text = e.target.value;
        // Use emitChange helper - handles stopPropagation and the CustomEvent
        this.emitChange(e, e.target.value);
    }

    template() {
        return html`
            <input
                type="text"
                value="${this.state.text}"
                placeholder="${this.props.placeholder}"
                on-input="handleInput">
        `;
    }
}
export default defineComponent('my-input', MyInput);
```

**The `emitChange()` helper** handles all the boilerplate for you:
- Calls `e.stopPropagation()` to prevent native event leakage
- Dispatches a CustomEvent with `detail: { value }` and proper bubbling

**Note:** The helper does NOT update `this.props.value` directly. Props are updated by the parent component when it handles the change event and re-renders with new prop values. This is the correct one-way data flow pattern.

**Manual approach** (if you need custom behavior):
```javascript
handleInput(e) {
    e.stopPropagation();  // Stop native event from bubbling
    // Do NOT set this.props.value - parent will update props via re-render
    this.dispatchEvent(new CustomEvent('change', {
        bubbles: true,
        composed: true,
        detail: { value: e.target.value }
    }));
}
```

**Using it with x-model:**

```javascript
template() {
    return html`
        <form>
            <!-- Simple! The framework handles the rest -->
            <my-input x-model="username" placeholder="Enter username"></my-input>
            <p>You typed: ${this.state.username}</p>
        </form>
    `;
}
```

**What happens behind the scenes:**

1. Framework binds `value` prop to `this.state.username`
2. Framework listens for `change` events
3. When `change` fires, framework reads `e.detail.value` and updates `this.state.username`; the commit then sets the component's `value`, so `propsChanged('value')` runs at the commit, after your `emitChange()` call has returned
4. A page that rewrites the value in its own `change` listener (strips a character, refuses a value) is a change of `value` too: the commit first gives the component what it sent, lets it render, then gives it the page's value, and the component shows the page's value (since 1.3)

So a component whose `change` the page rewrites gets two `propsChanged('value')` calls: the value it sent, then the page's ([the cases, against 1.2](upgrade-edge-cases.md#13-upgrading-8)). A `propsChanged` with a side effect (a fetch, an emit) runs for a value that is replaced at once. This applies to any component under `x-model`, not only `cl-*`.

**Important notes:**

- For custom components, the framework uses the `change` event (not `input`)
- **Use `this.emitChange(e, value)`** to emit change events
- Parent components should only receive your CustomEvent with `e.detail.value`, never the underlying native events

## Template Helpers

### when() - Conditional Rendering

Use `when()` to choose between templates:

```javascript
// Value form
${when(this.state.isLoggedIn,
    html`<p>Welcome!</p>`,
    html`<p>Please log in</p>`
)}

// Function form (preferred for performance)
${when(this.state.isLoggedIn,
    () => html`<p>Welcome!</p>`,
    () => html`<p>Please log in</p>`
)}
```

An inline ternary (`${cond ? html`…` : html`…`}`) renders correctly too, but state read in its branches re-runs the whole template. See [Inline ternaries](performance.md#inline-ternaries).

**The function form isolates its branch.** `when(cond, () => html`…`)` is evaluated by the slot it sits in. State you read in the branch re-runs only that slot, not the template, and a name captured outside the branch still updates. Three things are still read by the template: the condition, the branches of the value form (`when(cond, html`…`)`), and an `each()` callback, including a `when()` that is a whole `each()` item.

```javascript
// Value form - the template evaluates both branches, every time it runs
${when(condition, html`<a>...</a>`, html`<b>...</b>`)}

// Function form - the slot evaluates the active branch only
${when(condition, () => html`<a>...</a>`, () => html`<b>...</b>`)}
```

**A switch replaces.** When the condition changes, what the old branch showed is dropped and the new branch is built, also when both branches call one helper. The old branch's child components are removed and the new branch's are created; focus and typed text in it are lost. While the branch stays the same it is updated in place. This holds for both forms, for a `when()` that is a whole `each()` item, and for one that is the whole `template()`. Put a field that has to live through the switch outside the `when()`. A `memoEach()` with a `cache` of your own (deprecated) shows what that cache holds, whichever branch filled it.

**An inline ternary does not say which branch it shows.** Between templates written apart it replaces. Between two made by one helper, two `contain()` or two `memoEach()`, it patches or keeps the first: a field keeps its text, a `contain()` or a `memoEach()` row keeps the old branch. Use `when()` there. The same goes for a `when()` you hand to a component as a prop: the component gets the chosen template, not the branch.

**A helper can be the whole `template()`**: `return when(…)`, `contain(…)`, `each(…)` or `memoEach(…)` render as they do in a slot, and so does text. A `template()` that returns nothing shows nothing, and what it returns later.

**Nested conditionals:**
```javascript
${when(this.state.loading,
    html`<p>Loading...</p>`,
    when(this.state.error,
        html`<p class="error">${this.state.error}</p>`,
        html`<div>${this.state.content}</div>`
    )
)}
```

### each() - List Rendering

```javascript
${each(this.state.items, item => html`
    <li>${item.name}</li>
`)}
```

**With index:**
```javascript
${each(this.state.items, (item, index) => html`
    <li>${index + 1}. ${item.name}</li>
`)}
```

**With key function (preserves DOM state on reorder):**
```javascript
${each(this.state.items, item => html`
    <li>
        <input type="text" value="${item.name}"
               on-input="${(e) => item.name = e.target.value}">
    </li>
`, item => item.id)}
```

(Note: `x-model` only supports static dot-separated paths like `x-model="user.name"` - it cannot address individual list items, so use a `value` + `on-input` pair inside loops.)

**Never interpolate a bare array into markup.** `${this.state.items}` in a
slot is not a list - its items are inserted one after another, with nothing
between them and no keyed placeholders. An array of `html`` templates is refused outright
(`t8-list-control`); an array of primitives renders, and then goes stale: the
slot compares the array by reference, so a `push`, `splice` or index write
updates nothing, and neither `versionedList().touch()` nor `.replace()`
rescues it, because the reference never changed. Use `each()` for a list and
`${items.join(', ')}` if you genuinely want joined text - both are explicit
about which one you meant.

This is not lint-enforceable, which is why it is written down here: the
statically visible form, `${[a, b]}`, is a fresh array on every render and
therefore the *safe* one. The form that goes stale is `${someExpression}`,
which no source-level check can tell from a string.

(Arrays in **attribute** position are a different thing and entirely
supported - `items="${this.state.items}"` passes the array itself to a
component prop. The rule above is about markup position only. `props.children`
and named slots are also arrays in markup position, but they are the
framework's own: a stable array of per-child reactive descriptors, not a value
you mutate.)

The third parameter is a `keyFn` that returns a unique identifier for each item. This is **essential** when:
- Items can be reordered, inserted, or deleted
- List items contain form inputs (text boxes, checkboxes)
- List items have internal state that should be preserved

Without a key function, the framework uses array index for reconciliation, which can cause:
- Text inputs to "shift" content when items are reordered
- Checkbox states to appear on wrong items
- Focus to be lost during updates

**Filtering:**
```javascript
${each(this.state.items.filter(item => item.active), item => html`
    <li>${item.name}</li>
`)}
```

**What an item template may return:**

An item template must return a template built with `html`, or `null`/`undefined`/`false`
to skip the item. Anything else throws - a raw string, number, array or `raw()`
value has no keyed placeholder, so it would render nothing at all. The
`t9-list-item` lint check flags the common shapes statically.

An `each()` violation throws from `template()`, so it reaches the component's
`renderError()` boundary. `memoEach()` defers its item template into the slot
effect, so the same guard surfaces through the effect error handler - the
message is identical and lands on the console, but the error boundary does not
fire and the list stays empty. That routing is shared by every slot-level guard
in the framework.

`when()` is fine as the whole item, in either form. `each()` resolves it to the
branch template, and an item that switches branch is built anew; the others stay:

```javascript
${each(rows, row => when(row.urgent,
    () => html`<a class="pill bad" href="${row.url}">${row.label}</a>`,
    () => html`<span class="pill">${row.label}</span>`), row => row.key)}
```

`contain()` and `memoEach()` are not - their state (the isolated effect, the
memo cache) is owned by the slot they sit in, and an item root is not a slot.
Give them one by wrapping the item in an element:

```javascript
// ❌ throws
${each(sections, s => memoEach(s.rows, r => html`<b>${r}</b>`, r => r.id), s => s.id)}

// ✅
${each(sections, s => html`<div>${memoEach(s.rows, r => html`<b>${r}</b>`, r => r.id)}</div>`, s => s.id)}
```

#### Keyed moves and scroll

A keyed reorder moves rows instead of re-creating them. Where the browser has
`Element.moveBefore()` the move is atomic (components stay mounted, focus and open popovers
are kept); elsewhere the row is re-inserted and gets `unmounted()`/`mounted()`. Scroll inside
a moved row is the browser's: Chromium keeps it, Firefox and the insert reset it. To keep it,
opt the list in:

```javascript
import { keepScroll } from './vdx/lib/utils.js';

${each(this.state.rows, row => html`<div class="row">...</div>`, row => row.id, { onReorder: keepScroll })}
```

`onReorder(nodes)` is called once per update that moves a row, before the first move, with
the reused rows' nodes; the function it returns runs after the last move (also for
`memoEach()`'s options). It is also the place for a list's own conventions - a FLIP animation,
re-anchoring a windowed list.

### memoEach() - Memoized List Rendering

For large lists or expensive item rendering, use `memoEach()` to cache rendered items:

```javascript
${memoEach(this.state.songs, song => html`
    <div class="song-item">
        <span class="title">${song.title}</span>
        <span class="artist">${song.artist}</span>
    </div>
`, song => song.uuid)}
```

**How it works:**
- The cache lives at the slot level (the DOM location where the `${memoEach(...)}` appears) - safe to use in conditional rendering
- Caches rendered templates per item key
- Only re-renders items where the item reference changed (or, with `trustKey: true`, where the key changed)
- Stale cache entries are pruned automatically (a previous/current cache pair rotates each render)

**When to use:**
- Virtual scroll with large lists (100+ items)
- Expensive item templates (many conditionals, nested components)
- Lists that update frequently but individual items rarely change

**Choosing how to invalidate the cache** (composite keys vs `deps` vs version counters vs `trustKey`) is covered in depth in [performance.md](performance.md#choosing-a-memoeach-invalidation-strategy).

**Signature:**
```javascript
memoEach(array, mapFn, keyFn, [options])
```

- `array` - Array to iterate over
- `mapFn` - Function to render each item: `(item, index) => html\`...\``
- `keyFn` - Function to extract unique key: `item => item.id`. Without one, `memoEach()` renders as a plain unkeyed `each()`: nothing is memoized
- `options` - Optional options object (a bare `Map` is also accepted as an explicit cache for backward compatibility):
  - `cache` - **Deprecated** (still working in 1.x): each `${memoEach(...)}` slot keeps its own cache
  - `trustKey` - If `true`, compare by key alone instead of item reference. For an app that rebuilds every item object on each render; an item edited or refetched under the same key then keeps its old row.
  - `deps` - Array of external dependencies; when any value changes, ALL item caches are busted (see "External State Dependencies" below)

**Conditional rendering - safe:**
```javascript
// ✅ Safe - each ${memoEach(...)} slot has its own cache, not shared by call order
template() {
    return html`
        ${when(this.state.showSongs,
            html`${memoEach(this.state.songs, s => html`...`, s => s.id)}`
        )}
        ${memoEach(this.state.playlists, p => html`...`, p => p.id)}
    `;
}
```

**Example with virtual scroll:**
```javascript
// Render only visible items, memoize to avoid re-rendering unchanged items
const visibleSongs = this.state.songs.slice(visibleStart, visibleEnd);

${memoEach(visibleSongs, (song, idx) => {
    const actualIndex = visibleStart + idx;
    return this.renderSongItem(song, actualIndex);
}, song => song.uuid)}
```

**Note:** The `keyFn` is required for memoization. Without it, `memoEach` falls back to regular `each()` behavior.

**⚠️ External State Dependencies:**

Unlike `each()`, `memoEach()` defers execution of the mapFn to a later phase. This means **state accessed inside the mapFn closure does NOT create reactive dependencies** for the component. If your memoEach items depend on external state (not just the item itself), you must read that state outside the closure:

```javascript
// ❌ WRONG - selectedIndex accessed inside closure won't trigger re-renders
template() {
    return html`
        ${memoEach(this.state.items, (item, idx) => {
            const isSelected = idx === this.state.selectedIndex;  // NOT tracked!
            return html`<div class="${isSelected ? 'selected' : ''}">${item.name}</div>`;
        }, item => item.id)}
    `;
}

// ✅ CORRECT - Read external state outside the closure
template() {
    // Read HERE to create dependency (during template evaluation)
    const selectedIdx = this.state.selectedIndex;

    // memo: only the two rows that changed render again
    return html`
        ${memoEach(this.state.items, (item, idx) => {
            const isSelected = idx === selectedIdx;  // Uses captured value
            return html`<div class="${isSelected ? 'selected' : ''}">${item.name}</div>`;
        }, item => item.id, { memo: (item, idx) => idx === selectedIdx })}
    `;
}
```

**Why this matters:**
- `each()` executes mapFn immediately during template() - state access IS tracked
- `memoEach()` stores the closure and executes it later - state access is NOT tracked
- When external state changes but isn't tracked, the template won't re-render

**When to include external state in the key:**

If cached items should invalidate when external state changes, include it in the key:

```javascript
// Selection state changes which item looks "selected" - include in key
${memoEach(items, (item, idx) => {
    const isSelected = idx === selectedIdx;
    return html`<div class="${isSelected ? 'selected' : ''}">${item.name}</div>`;
}, (item, idx) => `${item.id}-${idx === selectedIdx}`)}
```

Alternatively, pass the external state as `deps` to bust ALL item caches when it changes (simpler, but re-renders every item):

```javascript
${memoEach(items, (item, idx) => {
    const isSelected = idx === selectedIdx;
    return html`<div class="${isSelected ? 'selected' : ''}">${item.name}</div>`;
}, item => item.id, { deps: [selectedIdx] })}
```

### contain() - Reactive Boundaries

Use `contain()` to isolate high-frequency state updates from the rest of the template. This prevents expensive parent re-renders when only a small part of the UI changes rapidly.

```javascript
import { defineComponent, html, contain, memoEach } from './vdx/lib/framework.js';

template() {
    return html`
        <div class="player">
            <!-- This list only re-renders when queue changes -->
            ${memoEach(this.state.queue, song => html`
                <div class="song">${song.title}</div>
            `, song => song.uuid)}

            <!-- This updates frequently but is isolated from the list -->
            ${contain(() => html`
                <div class="time">${this.stores.player.currentTime}</div>
            `)}
        </div>
    `;
}
```

**How it works:**
- Creates an isolated reactive boundary around the render function
- State accessed inside `contain()` only triggers re-renders inside the boundary
- Parent template does NOT re-render when contained state changes
- Effectively creates a mini-component without the overhead of a separate element

**When to use:**
- High-frequency updates (timers, progress bars, audio currentTime)
- Small UI sections that update independently from siblings
- Avoiding expensive sibling re-renders (e.g., long virtualized lists)

If the hot part is already conditional, `when(cond, () => …)` isolates it without a `contain()`.

**When NOT to use:**
- For one-off or infrequent updates (overhead not worth it)
- When you need a proper component with props/state (use a real component)
- For static content that never changes

**Comparison with components:**
```javascript
// contain() - Lightweight, inline reactive boundary
${contain(() => html`<span>${this.state.timer}</span>`)}

// Component - Full lifecycle, props, methods, reusable
<timer-display time="${this.state.timer}"></timer-display>
```

Use `contain()` when you just need isolation without the overhead of defining a full component.

### opt() - Automatic Fine-Grained Reactivity

**Deprecated** (still working in all of 1.x): `opt()` needs `eval()` at runtime. Split the template into components, or write `contain()` yourself.

The `opt()` function puts each `${}` of one template in a `contain()` of its own, except those listed below, so state a slot reads directly no longer re-runs the template.

```javascript
import { defineComponent, Component, html, when } from './vdx/lib/framework.js';
import { opt } from './vdx/lib/opt.js';

class Counter extends Component {
    state = { count: 0, name: 'Counter' };
}

// Assign the optimized template to the PROTOTYPE after the class declaration.
// A `template = eval(opt(...))` class FIELD would silently not render - the
// framework harvests template() from the prototype at registration time, before
// any instance field exists.
Counter.prototype.template = eval(opt(function() {
    return html`
        <div>
            <h1>${this.state.name}</h1>
            <p>Count: ${this.state.count}</p>
            <button on-click="${() => this.state.count++}">+</button>
        </div>
    `;
}));

export default defineComponent('opt-counter', Counter);
```

**What opt() does:**
- Changing `count` only updates the count display, and changing `name` only the heading
- State read in the template body still re-runs the template, and a name captured there freezes in the slots, as in any `contain()`
- In templates it transforms, event handlers are left alone, so `on-click="${this.inc}"` works, like `on-click="inc"` or an arrow
- Also left as written: arrow functions, `contain()`, `raw()`, `this.props.children` / `this.props.slots`, a slot with `await` or `yield`, and a whole `when()`, `each()` or `memoEach()` with everything inside it - state read in an `each()` row re-runs the template
- It reads source text, not JavaScript: a regex holding a brace or a quote in a slot breaks it, with a syntax error. An escape after an event attribute's `=` (`on-click=\n"${…}"`) leaves the handler dead, an `html` example inside a string is rewritten, and a comment beside the `=>` of `() => …` breaks the function or leaves it an arrow, without the component as `this`

**When to use opt():**
- Components with many independent reactive values
- High-frequency updates (timers, animations, real-time data)
- Large templates where full re-renders are expensive

**CSP Considerations:**

`opt()` requires `eval()`, so your Content Security Policy must allow `'unsafe-eval'`. For strict CSP environments, use manual `contain()` calls instead.

The [build](optimization.md#opt-deprecated) leaves `eval(opt())` as it is and names each call written so. To take it out of your source, run `node vdx/tools/scripts/remove-opt.mjs <files>`: the template is then an ordinary one, so state re-runs all of it, and a name captured in its body updates.

### Important: Reactive Access Inside contain()

**State must be read INSIDE a hand-written `contain()`, not before it.** The boundary re-runs without the template, so a name captured outside it keeps its first value:

```javascript
// ❌ BAD - captured outside the boundary
template() {
    const count = this.state.count;

    return html`
        ${contain(() => html`<p>${count}</p>`)}             <!-- This will NEVER update! -->
    `;
}

// ✅ GOOD - read inside it
template() {
    return html`
        ${contain(() => html`<p>${this.state.count}</p>`)}
    `;
}
```

`node vdx/tools/optimize.js -i ./src --lint-only` reports the first form ([what is an error, what a warning](optimization.md#captured-names)).

**In an ordinary slot a captured name is correct**: `${count}` updates, because the template re-runs when `count` changes.

**Note about when(), each(), and memoEach():**

A captured name is fine in a `when()` or `each()` callback: the template re-runs when the name's state changes, and hands the helper a new callback.

```javascript
template() {
    const isAdmin = this.stores.auth.isAdmin;

    return html`
        ${when(isAdmin, () => html`<admin-panel></admin-panel>`)}
        ${each(this.state.items, item => html`
            <div class="${isAdmin ? 'admin' : ''}">${item.name}</div>
        `)}
    `;
}
```

The exception is a `memoEach()` row: it keeps the names it captured until it is rendered again: its key, its item, its `memo` or the `deps` changed. Which of these isolate what they read: see [when()](#when---conditional-rendering) for the function form; `each()` does not.

**A computed value used in a `contain()`** follows the same rule: compute it inside, or in a getter or method:

```javascript
// ❌ BAD - computed outside the boundary
template() {
    const doubled = this.state.count * 2;
    return html`${contain(() => html`<p>${doubled}</p>`)}`;
}

// ✅ GOOD Option 1 - Compute it inside
template() {
    return html`${contain(() => html`<p>${this.state.count * 2}</p>`)}`;
}

// ✅ GOOD Option 2 - Getters become computeds (lazy, cached, read as properties)
get doubled() {
    return this.state.count * 2;
}
get fullName() {
    return `${this.state.firstName} ${this.state.lastName}`;
}
template() {
    return html`${contain(() => html`<p>${this.doubled}</p><p>${this.fullName}</p>`)}`;
}

// ✅ GOOD Option 3 - Plain methods (recomputed on every call)
doubled() {
    return this.state.count * 2;
}
template() {
    return html`${contain(() => html`<p>${this.doubled()}</p>`)}`;
}

// ⚠️ Legacy options format: computeds go in the `computed: {}` option and
// methods in `methods: {}`, both as plain functions - `get` accessors are not
// allowed there (method binding evaluates them at construction time and throws).
```

**Exception - memoEach external state:**

For `memoEach()`, external state that affects rendering is read outside the item callback, so that the template re-runs when it changes, and given to the cache as `memo` (or `deps`, or the key), so that the rows it affects render again:

```javascript
template() {
    // Capture external state OUTSIDE - this is correct for memoEach
    const selectedId = this.state.selectedId;

    return html`
        ${memoEach(this.state.items, (item) => {
            // Use captured value inside - memoEach handles the dependency
            const isSelected = item.id === selectedId;
            return html`<div class="${isSelected ? 'selected' : ''}">${item.name}</div>`;
        }, item => item.id, { memo: (item) => item.id === selectedId })}
    `;
}
```

See the [memoEach section](#memoeach---memoized-list-rendering) for more details on this pattern.

### raw() - Unsafe HTML

Only use for trusted, sanitized content:

```javascript
${raw(this.state.trustedHtmlContent)}
```

**When to use:**
- Backend-generated HTML
- Trusted API responses
- Pre-sanitized content

**When NOT to use:**
- ❌ User input
- ❌ URL parameters
- ❌ Any untrusted data
- ❌ Markdown: render its tokens as templates instead ([security.md](security.md#markdown-without-raw))

```javascript
// ✅ SAFE - Backend-generated HTML
${raw(this.state.passwordGeneratorResponse)}

// ❌ DANGEROUS - User input
${raw(this.state.userComment)}  // XSS!
```

Raw content is parsed via a `<template>` element, so context-sensitive fragments like `<tr>`, `<td>`, and `<li>` work correctly, and no wrapper element is added around the content.

## Template Parser Limitations

VDX parses `html\`\`` templates with its own lightweight parser. It matches browser behavior for normal markup, but intentionally omits some HTML parsing modes:

**No `<script>` or `<style>` support (RAWTEXT modes).** The parser has no raw-text mode, so a `<` inside inline script or style content is treated as a tag start and will corrupt the template:

```javascript
// ❌ NOT SUPPORTED - inline script/style in templates
html`<style>div > p { color: red; }</style>`   // may misparse
html`<script>if (a < b) { ... }</script>`      // will misparse

// ✅ Instead: use the component's `styles` option for CSS,
// and component methods/lifecycle hooks for behavior
```

**No implicit tag closing.** Browsers auto-close some elements (`<li>`, `<p>`, `<option>`, table sections); the VDX parser nests them instead. Always close these tags explicitly:

```javascript
// ❌ Relies on implicit closing - second <li> nests inside the first
html`<ul><li>One<li>Two</ul>`

// ✅ Explicit closing tags
html`<ul><li>One</li><li>Two</li></ul>`
```

## Boolean Attributes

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

> **No Lit-style `?attr` sugar.** VDX resolves boolean attributes from the value
> of a *plain* attribute (`disabled="${cond}"`), so there is no `?disabled=`
> binding form. Writing `?disabled="${cond}"` keeps the `?` in the attribute
> name and throws at render (`'?disabled' is not a valid attribute name`).
> Likewise there is no `@event`/`.prop` sugar — use `on-event` and plain
> attribute binding. The `t7-binding` lint check flags all three.

## The Attribute Contract

One rule decides everything below: **literal template text is HTML source, `${}`
passes the JS value.** `<button disabled="false">` is *disabled*, because in HTML
presence is what counts; `disabled="${false}"` is not.

The contract is machine-checked. `tests/attr-matrix/` walks the cross product of
element kind x attribute x value x transition and fails on any divergence -
`cd tests/e2e && node run-attr-matrix.js`. If this document and that run ever
disagree, the run is right.

### Native elements

Three kinds, and the difference that matters is what *absence* means.

| kind | examples | `${}` behaviour |
|------|----------|-----------------|
| **pure boolean** | `disabled`, `hidden`, `checked` | Plain JS `Boolean()`. Absence means off. |
| **enumerated** | `spellcheck`, `draggable`, `translate`, `contenteditable` | A string is that attribute's own vocabulary and passes through verbatim. Anything else coerces onto its on/off words. Nullish removes. |
| **plain** | `id`, `title`, `placeholder` | Stringified. Nullish **and `false`** remove the attribute; `null`/`undefined` are never written as text. |

Pure booleans follow JS truthiness, so a non-empty string is on:

```javascript
disabled="${'false'}"   // DISABLED - a non-empty string is truthy
disabled="${0}"         // not disabled
disabled="${''}"        // not disabled
```

Enumerated attributes are the trap. Removing one does **not** mean off - it means
*inherit the default*, and for `spellcheck` and `translate` the default is on. So
`${false}` writes the off-word rather than removing the attribute, and the word
is not guessable: `translate` spells off as `"no"`, not `"false"`.

```javascript
spellcheck="${false}"   // spellcheck="false"  - off
translate="${false}"    // translate="no"      - off, note the word
contenteditable=""      // ON: a valueless attribute parses to "", which
                        // contenteditable reads as true
```

### Components

**The prop is the contract; the attribute is a devtools mirror.** A `${}` value
reaches the prop with its type intact - objects, arrays and functions included.
The mirror can only hold a string, so a non-string shows *no attribute*. To
inspect one, read the node (`$0.propName`), not the DOM.

Which channel a name takes is decided by **ownership**:

| the name is | what happens |
|-------------|--------------|
| declared in `static props` | goes straight to the prop; the mirror is maintained for strings only |
| an inherited DOM name in its HTML spelling (`id`, `title`) | keeps native semantics, exactly as on any element |
| owned by nothing | goes to the attribute, which is where an unregistered tag will read it; a camelCase name (`fromUnit`, `ariaLabel`) goes to its kebab attribute (`from-unit`, `aria-label`), never to a DOM property; React's `className` and `tabIndex` go to `class` and `tabindex`; a capital-first one (`Hidden`, which has no kebab form) and one that already has a dash (`data-testId`, which HTML lowercases) as written. Write lowercase for a third-party element that expects an all-lowercase attribute |

Being a component does not make every name on it a prop. `tabindex="${0}"` still
makes the element focusable, because `tabindex` means what it means everywhere.
A native element takes the platform's spelling (`tabindex`, `for`, `aria-label`): the runtime
converts nothing, and `t16-native-case` reports the DOM-property and React spellings it knows
(`tabIndex`, `className`, `ariaLabel`).

Some names are handled by the host element before they reach your props and so do
*not* preserve their JS type - `class`, `style`, `aria-*`, `data-*`, the global
booleans and the enumerated attributes. On a component, a name is host-applied in its HTML spelling,
or with a dash in any case (`aria-Hidden`): a declared `contentEditable` or `className` is the
component's prop, not the built-in. See **Reserved host attributes** in
[FRAMEWORK.md](../FRAMEWORK.md).

Those names take the value as text, but "never write an object or a function
into the DOM" holds for them too: `data-config="${obj}"` sets no attribute
rather than the string `"[object Object]"`, which a component would otherwise
have received as its prop in place of the declared default.

A template may spell a camelCase prop in either form - `maxRows="${n}"` or
`max-rows="${n}"` - and both reach `props.maxRows` with the value intact, on
updates as well as the first render. The lowercase `maxrows` reaches it as text only. When the mirror shows anything at all (a
string value, per the rule above) it uses the kebab form.

### `undefined` means "not provided"

`undefined` resolves to the prop's declared default - on an update as well as on
the first render. `null` stays an explicit `null`.

```javascript
class Badge extends Component {
    static props = { tone: 'neutral' };
}

tone="${undefined}"     // props.tone === 'neutral'  (the default)
tone="${null}"          // props.tone === null       (explicitly nothing)
```

This is why `${maybeMissing}` cannot silently blow past a default the second time
it evaluates. One consequence: the mirror follows the *resolved* value, so a
string default shows up in the DOM where the template said `${undefined}`.

### Registration timing does not change a prop

A lazy `import()` that registers a component after its call site has already
rendered is ordinary. Identical markup either side of registration produces
identical props:

```javascript
// <lazy-widget> is still unknown here
html`<lazy-widget count="${5}" config="${obj}" onPick="${this.pick}"></lazy-widget>`

await import('./lazy-widget.js');   // registers, and the element upgrades

// props.count === 5      (a number, not "5")
// props.config === obj   (the object, not "[object Object]")
// props.onPick           callable
```

The values are held off to the side until the upgrade
(`lib/core/pending-props.js`) rather than routed through attributes, which could
only carry their string forms. The attribute still mirrors primitives so devtools
shows something readable, and is not written at all for an object or a function.

What the page itself wrote on the element before then (`el.count = 1`, `setAttribute`) gives way to a
defined template value, and wins over `undefined`.

**A third-party element is not VDX's to upgrade: load it first.** Until its class is defined it gets
attributes only. The real value arrives when the template next changes it, and the first attribute
stays. Make the promise once, outside the template: an inline `lazy()` makes a new one on every render.

```javascript
const thirdLoaded = lazy(() => import('./third.js'));   // module level

// in template():
${awaitThen(thirdLoaded, () => html`<third-el config="${obj}"></third-el>`, loading)}
```

## Form Handling

### Basic Form Pattern

```javascript
template() {
    return html`
        <form on-submit-prevent="handleSubmit">
            <input type="text" x-model="username">
            <input type="submit" value="Submit">
        </form>
    `;
}

async handleSubmit(e) {
    // preventDefault already called by on-submit-prevent;
    // x-model has kept this.state.username current - no DOM read
    await this.saveData();
}

// ✅ No afterRender() needed: x-model keeps the field and state in step
```

### Select Dropdowns

Use `value` attribute and let the framework handle syncing:

```javascript
template() {
    return html`
        <select on-change="handleChange" value="${this.state.selected}">
            <option value="opt1">Option 1</option>
            <option value="opt2">Option 2</option>
        </select>
    `;
}

handleChange(e) {
    this.state.selected = e.target.value;
}
```

### Form with x-model

```javascript
state = {
    username: '',
    email: '',
    agreed: false
};

template() {
    return html`
        <form on-submit-prevent="handleSubmit">
            <input type="text" x-model="username" placeholder="Username">
            <input type="email" x-model="email" placeholder="Email">
            <label>
                <input type="checkbox" x-model="agreed">
                I agree to terms
            </label>
            <button type="submit" disabled="${!this.state.agreed}">
                Submit
            </button>
        </form>
    `;
}

async handleSubmit(e) {
    // All form values are already in this.state!
    await api.register({
        username: this.state.username,
        email: this.state.email
    });
}
```

## See Also

- [components.md](components.md) - Component development patterns
- [reactivity.md](reactivity.md) - Reactive state management
- [security.md](security.md) - XSS protection and security best practices
- [api-reference.md](api-reference.md) - Complete API reference
