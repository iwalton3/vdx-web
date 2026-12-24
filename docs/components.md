# Component Development

Complete guide to building components with the framework.

## Table of Contents

- [Class Components](#class-components)
- [Options Format (Legacy)](#options-format-legacy)
- [Props System](#props-system)
  - [Attribute strings and flags](#attribute-strings-and-flags)
  - [Values the user and the page share (linked)](#values-the-user-and-the-page-share-linked)
- [Passing Props to Child Components](#passing-props-to-child-components)
- [Children Props (React-style Composition)](#children-props-react-style-composition)
- [Refs (DOM References)](#refs-dom-references)
- [Waiting for the DOM (nextRender & whenMounted)](#waiting-for-the-dom-nextrender--whenmounted)
- [Async Tasks (createTask)](#async-tasks-createtask)
- [Stores (Auto-Subscribe)](#stores-auto-subscribe)
- [Computed Properties](#computed-properties)
- [Lifecycle Hooks](#lifecycle-hooks)
- [Component Styles](#component-styles)
- [Best Practices](#best-practices)

## Class Components

Components are ES classes extending `Component`, registered with
`defineComponent('tag-name', TheClass)`. This is the **default authoring format**. The class
is an authoring surface, not a different runtime: the class is translated into the options format at
registration, and `this` in your methods, template, and lifecycle hooks is the custom element
itself - all DOM APIs (`this.dispatchEvent`, `this.querySelector`, ...) are real. The payoff is
IDE support: `this.state.` and method names autocomplete, and TypeScript/JSDoc checking works
without annotations (see [typescript.md](typescript.md)).

```javascript
import { defineComponent, Component, html } from './vdx/lib/framework.js';
import { authStore } from './stores/auth.js';

export class UserCard extends Component {
    static props = { name: 'Anonymous', role: 'guest' };
    static stores = { auth: authStore };
    static styles = /*css*/`.card { padding: 12px; }`;

    // Runs at FIRST CONNECT, after attributes are parsed - props has real values
    constructor(props) {
        super(props);
        this.state = {
            expanded: false,
            displayName: props.name.trim() || 'Anonymous'
        };
    }

    // Getters become computed properties (lazy, cached, disposed on unmount)
    get initials() {
        return this.state.displayName.split(' ').map(w => w[0]).join('');
    }

    // Methods are auto-bound - safe to pass as ${this.toggle}
    toggle() {
        this.state.expanded = !this.state.expanded;
    }

    template() {
        return html`
            <div class="card" on-click="toggle">
                <span>${this.initials}</span>
                ${when(this.state.expanded, () => html`<p>${this.props.role}</p>`)}
            </div>
        `;
    }

    mounted() { /* DOM ready */ }
    unmounted() { /* cleanup */ }
}

// Default export registers; the named export lets consumers inherit
// or register under their own tag name to avoid collisions
export default defineComponent('user-card', UserCard);
```

### Class component rules

- **Never declare a prop as a class field.** Props get generated accessors; a same-named field
  shadows them. The framework deletes the field at mount and warns, and
  `node vdx/tools/optimize.js --lint-only` flags it statically. Ditto fields named `children`, `slots`,
  or `style`.
- **Don't name a prop or class field after a framework internal** (`_isMounted`, `_ready`, ...), or
  write one with `this._isMounted = ...`: the framework's value and yours overwrite each other. The
  framework does not check at runtime; the build's lint does (`node vdx/tools/optimize.js --lint-only`,
  `c2-internal-name`, a warning): a `static props` or options-format `props:` key, a class field, and a
  `this.<name> =` write in a component class's body.
- **The constructor runs once per element; `mounted()` runs on every connect.** Reconnection
  (moving the element in the DOM) does not re-run the constructor, and `mounted()`/`unmounted()`
  may fire several times around it. So seed state - from props or anything else - in the
  constructor, and only acquire and release resources (listeners, timers, controllers) in
  `mounted()`/`unmounted()`. State seeded in `mounted()` is reset by every move. A value the
  user can change that the page may also set is a [`linked()` field](#values-the-user-and-the-page-share-linked),
  not a copy in state.
- **Don't write to `el.state` before the element is connected** - class components create their
  state at first connect; pre-connect writes are discarded. Pass props instead.
- **Getters must read only `state`/`stores`/`props`** - they're cached and only invalidated by
  reactive changes. Never read refs, DOM measurements, or non-reactive instance fields in a
  getter: mixed reads cache on the reactive part and silently go stale on the rest (use a
  method instead). Getters are lazy - each runs at its first read, not at connect. Getters with
  no reactive dependency at all are detected at that first read and re-run on every read
  (correct, but uncached). `node tools/scripts/getters.mjs <dir>` lists getters that read a
  non-reactive field.
- **Migrating from `data()`? The timing differs.** `data()` ran at element construction and saw
  prop *defaults*; the class constructor runs at first connect and sees *real* prop values:

  ```javascript
  // Options: v is 'default' on first render, real value arrives via propsChanged
  data() { return { v: this.props.value }; }

  // Class: v is the real attribute/property value on first render
  constructor(props) { super(props); this.state = { v: props.value }; }
  ```

  This is usually the behavior you wanted all along, but when converting a component that
  *also* re-derives in `propsChanged()` or `mounted()`, check that seeding real data earlier
  doesn't double-apply or skip an initialization path.
- **`el instanceof MyComponent` is false** - the registered element class is a framework
  internal. Don't rely on component class identity at runtime.
- Store access, refs, `emitChange`, `propsChanged`, `renderError`, and every other instance
  feature documented on this page work identically in both formats.

## Options Format (Legacy)

Very old code may pass `defineComponent` an options object instead of a class:

```javascript
export default defineComponent('my-counter', {
    props: { title: 'Counter' },
    data() { return { count: 0 }; },
    methods: {
        increment() { this.state.count++; }
    },
    template() {
        return html`<button on-click="increment">${this.props.title}: ${this.state.count}</button>`;
    }
});
```

It still runs (classes are translated into it internally, so there is no cost to keeping it),
but the format is deprecated - don't write new code in it. `tools/scripts/convert-to-class.mjs`
converts existing files mechanically. One timing caveat to know when reading or converting old
code: `data()` runs at element construction, **before prop values arrive** - unlike a class
constructor, which runs at first connect and sees real values (see the migration bullet under
[Class component rules](#class-component-rules)). Computeds are declared as
`computed: { total() {...} }` with plain functions there, not `get` accessors.

## Props System

Components can define props that are reactive and can be set via HTML attributes or programmatically. **All props support full reactivity** - changes trigger automatic re-renders.

### Defining Props

Define props in the component definition with default values:

```javascript
class UserCard extends Component {
    static props = {
        username: '',           // String prop
        userId: 0,              // Number prop
        tags: [],               // Array prop
        onSave: null           // Function prop
    };

    template() {
        // Access props via this.props
        return html`
            <div class="card">
                <h2>${this.props.username}</h2>
                <p>ID: ${this.props.userId}</p>
                <p>Tags: ${this.props.tags.join(', ')}</p>
            </div>
        `;
    }
}

export default defineComponent('user-card', UserCard);
```

### Setting Props - Four Ways

**1. HTML Attributes (String Props)**

Props can be set via regular HTML attributes (values are always strings):

```html
<!-- In HTML or at root level -->
<user-card username="alice" user-id="123"></user-card>
<!-- Note: user-id="123" becomes this.props.userId = "123" (string) -->
```

**The name rule:**
- **A component's prop** is camelCase or kebab-case in a template (`userId="${id}"` or `user-id="${id}"`), kebab-case in a page and in attributes (`user-id`, `setAttribute('user-id', …)`, the mirror), and camelCase from JS (`el.userId`). The lowercase `userid` is read too, as text only, so a page's `userId="…"`, which HTML lowercases, binds. Prefer the kebab form: it is the mirror, and in a template `userid="${5}"` arrives as `"5"` and an object does not arrive at all (`t5-props` reports it there). The lowercase form is not read where HTML owns the name (`contenteditable`, `tabindex`, `onclick`), nor where the component declares another prop spelled that way.
- **A prop declared all-lowercase** (`iconpos`, `showvalue`) is spelled as declared everywhere; it has no camelCase or kebab form, so a template's `iconPos` does not reach it.
- **A built-in name: you get what you write.** `contenteditable` (the HTML spelling) is the built-in, on a component as anywhere. A prop declared with a built-in name in camelCase (`contentEditable`, `tabIndex`) is an ordinary prop: a template's `contentEditable="${x}"` sets that prop and its mirror `content-editable`, never the built-in `contenteditable`, and so does a JS write. Declare the name in its HTML spelling if the component means the built-in. All this is about a prop the component declares. On a component that does not declare the name, a camelCase one goes to its kebab attribute like any other, except React's `className` and `tabIndex`, which go to `class` and `tabindex`.
- **Names whose kebab form means something else in a template**: for an `on…` or `json…` prop, use the camelCase spelling in a template (`onRetry="${fn}"`): `on-retry` there binds an event, and `json-x` hydrates from a script. On a page `on-retry="…"` still binds the prop. A `json…` prop is for objects: `json-data` is the hydration attribute everywhere, so a string given as `json-data="hello"`, or as `jsonData="hello"` in a template, is lost with a console warning, and `jsonFoo="…"` on a component that does not declare it hydrates `foo`. A prop whose name starts with a capital has no kebab form and no mirror; its lowercase name is read, and JS sets it.

**How it works:**
- Each prop's kebab form, and its lowercase form where that is read, is registered as an `observedAttributes` entry
- Attribute values are always strings (use JavaScript properties for other types)
- Changes to attributes after mount trigger `propsChanged` and re-renders via `attributeChangedCallback` — `setAttribute('user-id', '456')` works from any vanilla JS
- When a string prop is set as a JS property, it is mirrored back to the kebab-case attribute (visible to CSS attribute selectors)

**2. JavaScript Properties**

Props can be set programmatically, triggering automatic re-renders:

```javascript
const card = document.querySelector('user-card');
card.username = 'bob';              // ✅ Triggers re-render
card.userId = 456;                  // ✅ Triggers re-render
card.tags = ['admin', 'developer']; // ✅ Triggers re-render
```

**How it works:**
- Framework creates property descriptors for each prop
- Setting `el.propName = value` updates `el.props.propName` and triggers re-render
- Works at any time (before or after mount)

**3. From Parent Templates**

When passed from a parent component template, complex types are passed by reference:

```javascript
// Parent component
template() {
    // tags: an array, passed directly; onSave: a function, passed directly
    return html`
        <user-card
            username="${this.state.currentUser}"
            userId="${this.state.userId}"
            tags="${this.state.userTags}"
            onSave="${this.handleSave}">
        </user-card>
    `;
}
```

**How it works:**
- Framework detects custom elements (tags with hyphens)
- Objects/arrays/functions are passed via property assignment, not stringified
- Strings/numbers are passed as strings (parsed by child component)

**4. JSON Hydration (for SSG)**

For static site generators, use `json-*` attributes either containing JSON or which reference JSON data in script tags:

```html
<!-- Component with json-* attribute -->
<country-list json-countries="my-data" title="Countries"></country-list>

<!-- JSON data (easy for SSG templates to generate) -->
<script type="application/json" id="my-data">
[{"name": "France"}, {"name": "Germany"}]
</script>
```

**How it works:**
- On mount, `json-countries` looks for `<script id="my-data" type="application/json">`
- Parses JSON and sets `this.props.countries`
- Removes the `json-*` attribute after processing
- The rest of the name is the prop's kebab form: `json-from-unit` fills `fromUnit`
- Script element remains (can be shared by multiple components)

### Reactivity Guarantees

**All these trigger re-renders:**
```javascript
// Via setAttribute
el.setAttribute('username', 'charlie');

// Via property setter
el.username = 'charlie';

// From parent re-render (automatic)
```

### Attribute strings and flags

An attribute is always a string, so `<my-tabs activeindex="2">` hands the component `"2"`, and
literal `disabled="false"` hands it the string `"false"`. `this.props.x` and `el.x` are the value
written. Parse where you read: a getter with its own name for a value you read in several places,
`boolProp(this.props.x)` for a flag (it is `false` for `"false"`, `null`, `undefined` and `false`).

```javascript
import { Component, defineComponent, html, boolProp } from './vdx/lib/framework.js';

class MyTabs extends Component {
    static props = { activeindex: 0, disabled: false };
    get activeIndexNum() { return parseInt(this.props.activeindex, 10) || 0; }
    template() {
        return html`<p class="${boolProp(this.props.disabled) ? 'off' : ''}">${this.activeIndexNum + 1}</p>`;
    }
}
```

### Values the user and the page share (linked)

Some values belong to both sides: a tab strip's open tab, a field's text, a tree's selection.
The user changes them, and the page may set them too - or may not care at all. Keep them in a
`linked()` state field (`lib/utils.js`):

```javascript
import { Component, defineComponent, html, each } from './vdx/lib/framework.js';
import { linked, resetLinked } from './vdx/lib/utils.js';

class MyTabs extends Component {
    static props = { tabs: [], activeindex: 0 };

    constructor(props) {
        super(props);
        this.state = {
            // the page's tab, until the user picks one; a new page value replaces the pick
            active: linked(() => parseInt(this.props.activeindex, 10) || 0,
                           { deps: () => [this.props.activeindex] })
        };
    }

    select(i) {
        this.state.active = i;                  // the user's choice
        this.emitChange(null, i);
    }

    reset(name) { resetLinked(this.state, name); }   // page-facing: follow the props again

    template() {
        return html`${each(this.props.tabs, (tab, i) => html`
            <button class="${i === this.state.active ? 'active' : ''}" on-click="${() => this.select(i)}">${tab}</button>`)}`;
    }
}
```

- `linked(value)` reads `value()` until the component writes the field, then the written value
  (`undefined` included) until what it follows changes, then `value()` again.
- **What "changes" means** is `value()`'s result, compared one level deep for arrays and plain
  objects - so a page passing an equal copy (`files="${{ ...defaults }}"` on every render) does
  not undo what the user did. Give `deps: () => [...]` to compare something else (above: the prop
  as written, not its parsed number), and `keep: (written, value) => bool` to let a written value
  stand through a change it still fits.
- **A page that writes the value back stays in step.** With `x-model`, or `prop + on-change`,
  the page's value and the user's are the same after each change. Write back synchronously in
  the event handler: a component's props are committed from the page's latest state when the
  render commits, so a synchronous write-back is never older than what the user has typed since.
  A debounced or awaited write-back can be, and replaces the user's newer value when it lands.
- **A page that only sets a starting value** (`activeindex="1"`, or `${}` without a write-back)
  keeps the user's choice across its own re-renders, because the prop does not change.
- **Moves keep it**, and a prop changed while the element is detached ends the written value as
  it would connected (`A -> B -> A` set on the element counts as a change). One limit: when a
  parent's own state goes `A -> B -> A` within one tick, its template binding runs once, with
  `A`, so the child sees no change and the user's value stands.
- **`children` and `slots` count as props**: a field following them settles when the page passes
  new content (no `propsChanged` is called for content, as in 1.2).
- **Following state, not only props: `live: true`.** Without it a field settles when a prop
  changes, and for anything else it follows (a store, the component's own state) at its next
  read - so a source that goes `A -> B -> A` between two reads keeps the user's value.
  `linked(value, { deps, live: true })` also compares at each write to what `deps()` reads
  (`value()` without `deps`), while a written value is held and the component is connected, so
  that round trip ends the user's value; an equal copy does not. The compare runs once the write
  has propagated (every getter over that source sees it), before the statement after the write.
  It runs per write - one proxy mutation, so adding or deleting a key or a `push()` is compared
  once, after all of it: a store method that writes `lo` then `hi` is compared after each, the
  first time with the new `lo` and the old `hi`. Writing another `linked()` field, or an accessor
  whose setter writes other reactive keys, is several writes: the compare after the first can end
  the held value. It stops listening while the
  component is detached (a source changed meanwhile is still seen at the first read after it
  reconnects; one that went `A -> B -> A` meanwhile is not). A user effect that loops through a
  live field (writes the state it follows from the field) is stopped by the loop stop, like any
  effect loop: nothing is disposed, and a later write starts it again
  ([reactivity.md](reactivity.md), The loop stop).
- **Reset:** `delete this.state.x` (or `resetLinked(this.state, 'x')`) drops the written value;
  `resetLinked(this.state)` drops every linked field's. Give your component a public `reset()`
  for pages that want to re-assert a value equal to the one they last passed (a "reset"
  button) - the `cl-*` components have `reset(name?)`. To start over completely, give the
  component a new `key` instead - a new element.
- `x-model="x"` binds to the field like any state key. `isWritten(this.state, 'x')` says whether
  it holds the component's value.
- **Running code when it changes**: the field is pulled, so nothing runs at a change by itself.
  Start a `watch(() => this.state.x, fn)` in `mounted()` and stop it in `unmounted()`; for a prop
  the field follows, `propsChanged` sees the new value too.
- **Limits:** only top-level keys of the initial state (assigned in the constructor, a `state =`
  field, or `data()`); the constructor itself reads the marker object, not the value - the field
  is installed when the constructor returns. **Do not write the field in the constructor**, or
  in a method it calls: the write replaces the marker and the field is plain state from then on.
  Apply a starting value in `mounted()`, or fold it into `value()`. `optimize.js --lint-only`
  reports a write in the constructor body or one call away (not deeper, nor through another
  module). A followed array or object comes back as the state proxy: it is `!==` the page's own
  object, and a `change` detail that carries it carries the proxy. A throw in `deps` or `keep` is
  logged and the field keeps the value it had (a write while `deps` throws is refused).
- **`value()`, `deps()` and `keep()` only read.** None may write the field it guards, or (with
  `live`) a source it follows: they run inside reads and writes of the field.

#### Derived values and drafts

What a component shows from a shared value is one of three kinds. Keeping them apart is what
lets it follow the page without losing what the user is typing (the `cl-*` components follow
this; `cl-calendar` is the worked example):

- **Derived** - a pure function of props and state (the selected day, a label): a getter. A
  getter reads current values while the element is detached; in the constructor it reads
  `undefined`, so code the constructor runs calls plain methods.
- **A draft** - what the user is in the middle of (typed text, a half-picked range): another
  `linked()` field that follows the derived text, with `deps` naming its inputs and `keep`
  saying when typed text still stands for the value (`"03/10/2026"` stands for `2026-03-10`;
  `"03/1"` stands for nothing). The component's own edits write the draft first and the value
  second, so they never end it.
- **View state that follows the value** (the month a calendar shows): a `linked()` field whose
  `deps` is the value, so it moves when the value changes, even while a draft stands.

```javascript
this.state = {
    value: linked(() => this.props.value),
    text: linked(() => this.formatValue(this.state.value), {
        deps: () => [this.state.value, this.props.format],
        keep: (typed) => typed === this.formatValue(this.state.value)
    })
};
```

Some values are none of these: a `selectedIndex` that keeps the last pick on `-1` depends on
history, so it is remembered state checked against the last index seen, not a getter.

### A value that follows another late (debounced)

A field that a heavy reader follows, but later: `debounced(read)` (`lib/utils.js`) lands what
`read()` returns after the next paint, or with `{ delay }` that many ms after it last changed.

```javascript
this.state = { q: '', shown: debounced(() => this.state.q, { delay: 150 }) };
get rows() { return filterRows(this.state.shown); }
```

- As a top-level key of the initial state it starts following from its first read while connected, and
  is kept across moves (a field that was following when the component was moved starts again when it
  comes back); it stops when the component is removed. It cannot be written (a write throws);
  `delete` leaves it as it is. The constructor reads the marker, not the value (the field is
  installed when the constructor returns): **do not write it in the constructor** - the write
  replaces it, and the field is plain state from then on (`optimize.js --lint-only` reports this
  for `linked()` only). A `watch()` of it started in the constructor reads the marker too and hears
  nothing: start it in `mounted()`.
- In a store or a module it is the standalone form: read `.value`; it follows from the first read
  until `dispose()`, which is final. In a component use the field above. A component that needs the
  standalone form creates it in `mounted()` and `dispose()`s it in `unmounted()`, like a store
  [`subscribe()` by hand](#unmounted); the first render runs before `mounted()` and has none to read.
- A throw in `read` is logged, naming the field, and the field keeps the last value `read` returned,
  as `linked()` reports its throws: that line is not sent to an installed `setEffectErrorHandler()`.
  A read while detached throws to the reader. A `read` that removes its own component, or disposes
  its own copy, during its first run leaves the value `undefined`: a stopped start writes nothing.
- Follow the cheap input (`() => this.state.q`), not the heavy result. When to use it, and its
  limits: [performance.md, Heavy readers](performance.md#heavy-readers-a-lagging-copy).

### Complete Example

```javascript
import { Component, defineComponent, html, boolProp } from './vdx/lib/framework.js';

// Define component with props
class ProductCard extends Component {
    static props = {
        name: '',
        price: 0,
        inStock: true,
        tags: [],
        onBuy: null
    };

    // a flag: from static HTML it arrives as the string "true" or "false"
    get inStock() { return boolProp(this.props.inStock); }

    handleBuyClick() {
        if (this.props.onBuy) {
            this.props.onBuy(this.props.name, this.props.price);
        }
    }

    template() {
        return html`
            <div class="product">
                <h3>${this.props.name}</h3>
                <p class="price">$${this.props.price}</p>
                <p class="stock">${this.inStock ? 'In Stock' : 'Out of Stock'}</p>
                <p class="tags">${this.props.tags.join(', ')}</p>
                <button on-click="handleBuyClick" disabled="${!this.inStock}">
                    Buy Now
                </button>
            </div>
        `;
    }
}

export default defineComponent('product-card', ProductCard);

// Use in HTML (textual props)
<product-card name="Widget" price="29.99" in-stock="true"></product-card>

// Use programmatically
const card = document.createElement('product-card');
card.name = 'Gadget';
card.price = 49.99;
card.inStock = true;
card.tags = ['electronics', 'new'];
card.onBuy = (name, price) => console.log(`Buying ${name} for $${price}`);
document.body.appendChild(card);

// Use in parent template
template() {
    // tags: an array, passed directly; onBuy: a function, passed directly
    return html`
        <product-card
            name="${product.name}"
            price="${product.price}"
            inStock="${product.inStock}"
            tags="${product.tags}"
            onBuy="${this.handleProductPurchase}">
        </product-card>
    `;
}
```

### Security Note

The framework includes security protections for props:
- Reserved property names (constructor, __proto__, etc.) are blocked
- URL attributes are sanitized automatically

## Passing Props to Child Components

### Automatic Object/Function Passing for Custom Elements

The framework **automatically** passes objects, arrays, and functions to custom elements (Web Components) without stringification. Just use regular `${}` interpolation:

```javascript
template() {
    return html`
        <!-- ✅ CORRECT - Arrays/objects/functions passed automatically -->
        <x-select-box
            options="${this.state.lengthOptions}"
            value="${this.state.length}"
            on-change="handleChange">
        </x-select-box>

        <!-- ✅ Functions work too! -->
        <virtual-list
            items="${this.state.items}"
            renderItem="${this.renderItem}">   <!-- methods are already bound -->
        </virtual-list>
    `;
}
```

**How it works:**
- Framework detects custom elements (tags with hyphens like `x-select-box`)
- For custom element attributes, objects/arrays/functions are passed by reference automatically
- For native HTML elements (`<input>`, `<div>`, etc.), values are converted to strings as normal
- You can pass any JavaScript expression: `"${this.state.items.filter(x => x.active)}"`

### Examples

```javascript
handleItemRender(item, index) {
    return html`<div>${item.name}</div>`;
}

template() {
    return html`
        <!-- Custom elements: objects/functions passed automatically -->
        <x-select-box options="${this.state.options}"></x-select-box>
        <my-list items="${this.getFilteredItems()}"></my-list>
        <data-table rows="${this.state.rows}" config="${{ sortable: true }}"></data-table>

        <!-- Methods are auto-bound - just pass them directly! -->
        <virtual-list items="${this.state.items}" renderItem="${this.handleItemRender}"></virtual-list>

        <!-- Native HTML: values converted to strings -->
        <input value="${this.state.username}">
        <div data-count="${this.state.count}"></div>
    `;
}
```

**Important:** Methods are **automatically bound** to the component instance in the constructor. Just pass them directly like `this.methodName` - no manual binding needed!

### ❌ Don't Use JSON.stringify or Manual Binding

```javascript
// ❌ WRONG - Don't stringify (framework does it automatically)
<x-select-box options="${JSON.stringify(this.state.options)}">

// ❌ WRONG - Don't manually bind (methods are already bound!)
mounted() {
    this._boundRender = this.handleRender.bind(this);
}

// ✅ CORRECT - Just pass the method directly
template() {
    return html`
        <virtual-list renderItem="${this.handleRender}">
    `;
}

// ❌ WRONG - Don't manually set props in afterRender
afterRender() {
    this.querySelector('x-select-box').props.options = this.state.options;
}
```

Stringifying hands the child a string it has to parse back and defeats
reference-based change detection; the bound copy is a *different* function from
`this.handleRender`, so `removeEventListener(..., this.handleRender)` would miss
it. The `t11-attr-stringify` and `t12-manual-bind` lint checks flag both — see
[Banned Patterns](tutorial.md#banned-patterns) for the full list.

## Children Props (React-style Composition)

The framework supports **React-style children props** for component composition. This enables powerful component composition patterns.

### Basic Children

Children passed to a component are automatically available as `this.props.children`:

```javascript
// Define a wrapper component
class MyWrapper extends Component {
    template() {
        return html`
            <div class="wrapper">
                ${this.props.children}
            </div>
        `;
    }
}

defineComponent('my-wrapper', MyWrapper);

// Usage
<my-wrapper>
    <p>Hello, World!</p>
    <p>This content is passed as children</p>
</my-wrapper>
```

### Named Slots

Use the `slot="name"` attribute to pass children to specific named slots. Named slots are accessed via `this.props.slots`:

```javascript
// Usage
<my-dialog>
    <div slot="header">Dialog Title</div>
    <p>Main content goes here</p>
    <div slot="footer">
        <button>OK</button>
        <button>Cancel</button>
    </div>
</my-dialog>

// Component definition
class MyDialog extends Component {
    template() {
        // children is always an array of default slot children
        // slots is an object with named slot children
        const headerSlot = this.props.slots.header || [];
        const footerSlot = this.props.slots.footer || [];

        return html`
            <div class="dialog">
                <div class="header">${headerSlot}</div>
                <div class="body">${this.props.children}</div>
                ${when(footerSlot.length > 0, html`
                    <div class="footer">${footerSlot}</div>
                `)}
            </div>
        `;
    }
}

defineComponent('my-dialog', MyDialog);
```

### Children and Slots API Reference

**`this.props.children`** - Default slot children (always an array)

Always available, even if no children are provided (defaults to empty array `[]`).

```javascript
this.props.children // [vnode1, vnode2, ...] - always an array
```

**`this.props.slots`** - Named slot children (always an object)

Always available, even if no named slots are provided (defaults to empty object `{}`).

```javascript
this.props.slots.header  // Named slot "header" children array (or undefined)
this.props.slots.footer  // Named slot "footer" children array (or undefined)
```

### Conditional Rendering and State Preservation

**⚠️ Important:** When using `when()` to conditionally render children, child components will **unmount and lose state** when hidden.

To preserve state, use CSS hiding instead:

```javascript
// ✅ PRESERVES STATE - Use CSS display:none
template() {
    return html`
        <div class="tab1 ${this.state.activeTab === 'tab1' ? '' : 'hidden'}">
            ${this.props.slots.tab1}
        </div>
        <div class="tab2 ${this.state.activeTab === 'tab2' ? '' : 'hidden'}">
            ${this.props.slots.tab2}
        </div>
    `;
}
static styles = /*css*/`
    .hidden { display: none; }
`;

// ❌ LOSES STATE - Unmounts component when hidden
template() {
    return html`
        ${when(this.state.activeTab === 'tab1', html`
            <div>${this.props.slots.tab1}</div>
        `)}
    `;
}
```

### Using raw() with Children

The `raw()` function works with children for rendering HTML you trust, such as a password generator's. For markdown see
[security.md](security.md#markdown-without-raw):

```javascript
class PasswordGenerator extends Component {
    state = {
        password: 'aB3$xY9!',
        passwordHtml: '<code>aB3$xY9!</code>'
    };

    copyPassword() {
        navigator.clipboard.writeText(this.state.password);
    }

    template() {
        return html`
            <password-display>
                <h3>Your Generated Password:</h3>
                ${raw(this.state.passwordHtml)}
                <button on-click="copyPassword">Copy</button>
            </password-display>
        `;
    }
}

defineComponent('password-generator', PasswordGenerator);
```

**Security Note:** Only use `raw()` with HTML you trust (your own generated content). Never use it with user input without sanitization.

### Empty Children Handling

Handle empty children gracefully:

```javascript
template() {
    return html`
        <div class="wrapper">
            ${when(this.props.children.length > 0, html`
                <div class="has-children">
                    ${this.props.children}
                </div>
            `, html`
                <div class="empty">No content provided</div>
            `)}
        </div>
    `;
}
```

## Refs (DOM References)

Use the `ref` attribute to get direct references to DOM elements:

```javascript
class MyForm extends Component {
    focusInput() {
        this.refs.nameInput.focus();
    }

    playVideo() {
        this.refs.videoPlayer.play();
    }

    template() {
        return html`
            <div>
                <input type="text" ref="nameInput" placeholder="Name">
                <button on-click="focusInput">Focus Input</button>

                <video ref="videoPlayer" src="movie.mp4"></video>
                <button on-click="playVideo">Play</button>
            </div>
        `;
    }
}

defineComponent('my-form', MyForm);
```

**Key points:**
- Refs are available in `this.refs` after the component mounts
- Ref names must be unique within the component
- Refs are automatically cleaned up when elements unmount
- Use refs for imperative DOM operations (focus, play, scroll, etc.)
- **Refs are for already-mounted nodes.** A `ref` on a node that is *conditionally shown this tick* is populated once the branch mounts: right after `flushSync(() => this.state.editing = true)` or `await this.nextRender()` (see [What flushSync guarantees](reactivity.md#what-flushsync-guarantees)). Prefer `this.querySelector(...)` over `this.refs` for nodes in a freshly-swapped template branch (see the next section)

**When to use refs:**
- Focusing form inputs
- Controlling media elements (video, audio)
- Measuring element dimensions
- Integrating with third-party DOM libraries

**When NOT to use refs:**
- Reading input values (use `x-model` instead)
- Changing element content (use reactive state)
- Toggling classes (use template interpolation)

## Waiting for the DOM (nextRender & whenMounted)

### this.nextRender()

Resolves after the next effect flush AND DOM commit complete - **including newly mounted conditional branches**. This is the default way to run code against the DOM a state change just produced:

```javascript
async startEdit() {
    this.state.editing = true;
    await this.nextRender();               // DOM committed, new branches mounted
    const input = this.querySelector('.my-input');
    if (input) { input.focus(); input.select(); }
}
```

**Key points:**
- If no flush is pending, one is scheduled - `mutate; await this.nextRender()` always works
- Waits through `mounted()` hooks of newly mounted children: state they write during `mounted()` is rendered by the time the promise resolves
- Delegates to the global `nextRender()` export (rendering is globally batched - there is no per-component variant)
- `flushSync()` is for genuinely synchronous needs (tests, synchronous scroll handoff); it mounts new branches too (see [What flushSync guarantees](reactivity.md#what-flushsync-guarantees))

### this.whenMounted(selectorOrElement)

Waits for a **child component** to be fully ready. Resolves when a matched element exists in this component's subtree, its custom element is defined (covers lazy `import()`ed definitions), and the child's first render + `mounted()` have completed:

```javascript
async mounted() {
    const list = await this.whenMounted('cl-virtual-list');
    if (!list) return;                     // this component unmounted while waiting
    list.scrollToIndex(this.props.startIndex);
}
```

**Parameters:**
- `selectorOrElement` (string | Element) - CSS selector queried within this component's subtree, or a specific element to wait on

**Returns:** `Promise<Element|null>`

**Key points:**
- Never rejects. Resolves `null` if **this** component (the waiter) unmounts while waiting - callers write `if (!el) return;`, no try/catch
- Never resolves a **detached** element: if the awaited element unmounts mid-wait (e.g. a DOM move in a browser without `moveBefore()`), the wait continues until it re-mounts (fresh render + `mounted()`) or the waiter unmounts
- Works with lazily loaded definitions: it waits through `customElements.whenDefined()` for a not-yet-defined tag
- A defined **non-VDX** custom element (third-party) has no first-render promise; it resolves after one render lap - "defined + present" is the strongest guarantee it can offer
- Use it instead of `nextRender()` when you need a child's `mounted()` to have run (e.g. before calling its methods), not just the DOM to exist

## Async Tasks (createTask)

`this.createTask(fn)` creates a **latest-wins** async task bound to the component's lifetime - the primitive for imperative async flows where a newer request should replace an older one (search-as-you-type, re-fetch on navigation). **A task carries status, never data**: there is no `task.value` - the body commits results to real state (`this.state` / a store):

```javascript
class SearchPage extends Component {
    search = this.createTask(async (signal, query) => {
        const r = await fetch('/api/search?q=' + encodeURIComponent(query), { signal });
        this.state.hits = (await r.json()).hits;   // reached only if still current
    });

    onInput(e, value) { this.search.run(value); }

    template() {
        return html`
            ${when(this.search.pending, () => html`<cl-spinner></cl-spinner>`)}
            ${each(this.state.hits, h => html`...`, h => h.id)}
        `;
    }
}
```

**Task shape:** `{ run(...args), cancel(), pending, error, dispose() }` - `pending` and `error` are reactive, so templates track them directly. There is **no `value` property**.

**How latest-wins works:**
- `run()` aborts the previous in-flight run and calls `fn(signal, ...args)`. Abort **throws** through abort-aware awaits (`fetch(url, { signal })` rejects with `AbortError` the moment the run is superseded), so a superseded body never reaches its commit lines - direct state commits need no gating
- After a **non-abort-aware** await, call `signal.throwIfAborted()` - the one discipline point, and a standard DOM API
- `await task.run(q)` **never rejects**: it resolves the body's return value when the run completed and is still current, or `undefined` when superseded, aborted, or failed
- Failures of the *current* run land on reactive `task.error` (cleared when a new run starts); `AbortError` is the mechanism, never a failure - it never lands on `error`
- `task.cancel()` aborts the in-flight run and clears `pending`
- `this.createTask(fn)` auto-cancels its in-flight run at unmount, but the task **stays usable** - a task created once in the constructor keeps working when the element is moved in the DOM (disconnect/reconnect). The standalone `createTask(fn)` export (for stores/tests) needs a manual `task.dispose()`

**Not for appends.** The litmus test for misuse: *if aborting the previous run would lose data, it's not a createTask.* Overlapping `loadMore()` pages are the canonical counter-example - latest-wins would abort page N's fetch because page N+1 was requested, leaving a hole in the list. Append flows use a busy-guard plus a re-check instead:

```javascript
async loadMore() {
    if (!this.state.hasMore || this.state.isLoading) return;  // drop-if-busy
    this.state.isLoading = true;
    try {
        await this.fetchNextPage();
    } finally {
        this.state.isLoading = false;
    }
    this.maybeLoadMore();   // re-check after each load completes
}
```

> For *declarative* async rendering (show a promise's pending/resolved/error states), use `awaitThen()` instead - see [templates in api-reference.md](api-reference.md#awaitthenpromiseorvalue-thenfn-pendingcontent-catchfn). Tasks exist for the imperative replacement flows `awaitThen` can't express.

## Stores (Auto-Subscribe)

The `stores` option automatically subscribes to external stores and syncs their state:

```javascript
import { loginStore } from './auth/auth.js';
import { themeStore } from './utils.js';

class UserDashboard extends Component {
    static stores = {
        login: loginStore,
        theme: themeStore
    };

    template() {
        return html`
            <div class="${this.stores.theme.dark ? 'dark' : 'light'}">
                ${when(this.stores.login.user, html`
                    <h1>Welcome, ${this.stores.login.user.name}!</h1>
                    <button on-click="handleLogout">Logout</button>
                `, html`
                    <p>Please log in</p>
                `)}
            </div>
        `;
    }

    async handleLogout() {
        await this.stores.login.logoff();
    }
}

defineComponent('user-dashboard', UserDashboard);
```

**How it works:**
1. `this.stores[name]` is a direct reference to the store (no subscription is created): for class stores (`extends Store`) it is the store instance - promoted state fields, computed getters, and methods all hang off it; for `createStore()` factory stores it is the store's reactive state
2. Template reads like `this.stores.login.user` track only those specific properties (fine-grained reactivity)
3. Changes to store state automatically trigger re-renders of just the affected bindings
4. Effect cleanup on unmount is automatic - no manual unsubscribe needed

**Benefits over manual subscription:**
```javascript
// ❌ OLD WAY - Manual subscribe/unsubscribe
mounted() {
    this.unsubscribe = loginStore.subscribe(state => {
        this.state.user = state.user;
    });
}
unmounted() {
    if (this.unsubscribe) this.unsubscribe();
}

// ✅ NEW WAY - Automatic with stores option
static stores = {
    login: loginStore
};
// Access via this.stores.login.user
// Cleanup is automatic!
```

## Computed Properties

Declare derived values as `get` accessors. Each getter becomes a lazy, cached computed - read it as a property (`this.total`, not `this.total()`):

```javascript
class CartSummary extends Component {
    state = { items: [] };

    get total() {
        return this.state.items.reduce((sum, i) => sum + i.price, 0);
    }

    get itemCount() {
        return this.state.items.length;
    }

    template() {
        return html`<p>${this.itemCount} items - $${this.total}</p>`;
    }
}

defineComponent('cart-summary', CartSummary);
```

**Behavior:**
- **Lazy + cached** - the getter only re-runs when a reactive dependency changed and the property is read again
- **Always fresh** - reading a computed right after mutating its dependencies returns the new value (safe to use in methods that mutate state then emit an event with a derived value)
- **Tracked** - dependencies on state, stores, and props are detected automatically; templates reading a computed re-render when it invalidates
- **Auto-disposed** - cleaned up on unmount (and recreated if the element reconnects)
- **Read only state/stores/props** - a getter that mixes a reactive dependency with a non-reactive read (a ref, a DOM measurement, a plain instance field) caches on the reactive dependency and silently goes stale on the rest
- Names that collide with props or methods are skipped with a console warning

> In the legacy options format, computeds are declared with the `computed: { total() {...} }` option using **plain functions** - `get` accessors are not allowed there (they would be evaluated at construction time and throw). In class components, getters are the computed pattern.

## Lifecycle Hooks

`Component` defines `mounted()`, `unmounted()`, `afterRender()` and `propsChanged()` as empty
methods, so a subclass can always call `super.mounted()` (and the others) at runtime, whether or
not a class in between defines the hook. A component that declares none of them is never called.
In `framework.d.ts` the hooks are optional, as in 1.2, so under TypeScript's `--strict` write
`super.mounted?.()`.

### mounted()

Called after component is added to DOM, after the commit of the render that added it: what that
render wrote to elements around it (a container's size, a wrapper's class) is applied, so
measuring and focusing work. It runs in its own turn, or in a `flushSync()` that settles it, and
`await nextRender()` waits for it. A prop written from outside the component before `mounted()` -
by script or by the parent's render - is stored at once, so `mounted()` reads the latest value;
each change is then delivered to `propsChanged()` after `mounted()` (see
[writes before mounted()](#writes-before-mounted)). A component created and removed within one
commit never runs `mounted()`, `propsChanged()` or `unmounted()`, as `append(el); el.remove()` in
one task does not. Perfect for:
- Loading initial data
- Setting up subscriptions
- Starting timers/intervals
- Third-party library initialization

```javascript
mounted() {
    this.state.loading = true;
    this.fetchData().then(data => {
        this.state.items = data;
        this.state.loading = false;
    });

    // Store state needs no subscription: declare `static stores` and read this.stores.x
    // in the template (see Stores). subscribe() by hand only for a side effect:
    this.unsubscribe = myStore.subscribe(state => { document.title = state.title; });
}
```

Need a child component fully ready before touching it? Use `await this.whenMounted('child-tag')` - see [Waiting for the DOM](#waiting-for-the-dom-nextrender--whenmounted).

### unmounted()

Called before component is removed from DOM. **CRITICAL for cleanup:**
- Unsubscribe from a store you `subscribe()` to by hand (`static stores` needs no cleanup)
- Clear timers/intervals
- Remove global event listeners
- Clean up third-party libraries

```javascript
unmounted() {
    // ✅ REQUIRED - Clean up to prevent memory leaks
    if (this._interval) clearInterval(this._interval);
    if (this.unsubscribe) this.unsubscribe();
}
```

Tasks created with `this.createTask()` have their in-flight runs cancelled automatically at unmount (and keep working if the element reconnects) - no manual cleanup needed for those.

### Reconnection (DOM moves)

Moving an element in the DOM (drag-reorder, re-parenting, list re-keying) may disconnect and reconnect it, **synchronously** when it does. The framework guarantees:

- A move **may or may not** deliver `unmounted()` then `mounted()`, depending on the browser. Where the browser has `Element.moveBefore()` (Chromium 133+, Firefox 144+), the framework's keyed `each()`/`memoEach()` reorders and `moveNode()` move rows atomically: no lifecycle callback fires, and focus and open popovers are kept. Elsewhere, and for moves the framework does not make (`appendChild` of a connected element, re-parenting), the element disconnects and reconnects. Components must handle both
- When they fire, `mounted()`/`unmounted()` are **balanced pairs**; `unmounted()` is never delivered for a mount that didn't complete
- The class constructor still runs **once per element** - re-initialize per-connect resources in `mounted()`, release them in `unmounted()`
- `props.children`/`props.slots` keep the original light-DOM capture (the component's own rendered output is never re-captured)
- `propsChanged` runs only while the element is connected: a prop or attribute changed while it is detached is stored, read by the next render, and never delivered to `propsChanged`; 1.2 differed only for a write made from an ancestor's `disconnectedCallback`, which it delivered to the detached element (see [the upgrade notes](upgrade-edge-cases.md#13-upgrading-5)). Reads see it: getters, effects and [`linked()` fields](#values-the-user-and-the-page-share-linked) read the new value while detached, and a changed prop ends a linked field's written value then
- State, including what the component wrote to its linked fields, is kept across a move

### propsChanged(prop, newValue, oldValue)

Called when a prop changes from a parent component. Useful for:
- Responding to external prop changes with a side effect (a chart library, a scroll position)
- Re-initializing something outside the component's state based on new prop values

State that follows a prop needs no `propsChanged`: make it a
[`linked()` field](#values-the-user-and-the-page-share-linked).

**Parameters:**
- `prop` - The name of the prop that changed
- `newValue` - The new value of the prop
- `oldValue` - The previous value of the prop

```javascript
propsChanged(prop, newValue, oldValue) {
    if (prop === 'options') {
        // Re-initialize a third-party widget when options change
        this._chart.setOptions(newValue);
    }
}
```

**Important notes:**
- Called BEFORE the component re-renders with the new props
- Not called on initial mount - use `mounted()` for initial setup
- Called only while the element is connected - a change made while it is detached is not delivered (read it in a getter or a [`linked()` field](#values-the-user-and-the-page-share-linked), which see it) - a write from an ancestor's `disconnectedCallback` (the element is already detached there) is not delivered either
- Not called if the prop value is the same as before (strict equality)
- Multiple prop changes in a single update will result in multiple calls, made after every prop of the update is stored (a sibling prop read in the callback is current)
- A queued call whose prop no longer holds the queued value is skipped, so `newValue` always equals the prop: a component that writes its own prop `b` in `propsChanged('a')` is told about its own write, not the parent's earlier value for `b`. A prop that changes and changes back before the call runs (`A -> B -> A`, in the component's own handler) is delivered again, with the older `oldValue`
- A handler that disconnects its element (removing it or an ancestor) ends that element's batch: the remaining props are stored, but their `propsChanged` is not called
- A throw does not stop the other calls; the first error goes to whoever made the change (`setProps()`, `flushSync()`), the rest to `window.onerror` (see [reactivity.md](reactivity.md#what-flushsync-guarantees))

#### Writes before mounted()

A write from outside the component - a setter, `setAttribute`, `setProps`, or the parent's
render - made after it connects but before its `mounted()` runs:
- is stored at once: the setter reads it back, and `mounted()` sees the latest value;
- is delivered after `mounted()`, one `propsChanged` per change, in write order, each with its own
  `oldValue` (`v = 1; v = 2; v = 1` gives `0->1`, `1->2`, `2->1`). A call whose prop has changed
  since by a write not in the queue (`mounted()`'s own, or an earlier handler's) is skipped;
- is delivered even when `mounted()` throws, and is kept across a disconnect and reconnect when it
  was made while connected; a later write to the same prop made while detached (an ancestor's
  `disconnectedCallback` included) is not queued, and the earlier calls for that prop are skipped;
- is not delivered inside the setter: the setter's caller sees the handler's effects at the next
  microtask or `flushSync()`, and a handler's error goes to a timer (`window.onerror`), not to the
  setter's caller;
- reaches a handler that reads sibling props at their latest values, not their values at the time
  of the write (as on 1.2).

Two cases differ:
- a write to the component's prop during its constructor or first render - its own, or a
  child's its render creates - still reaches `propsChanged` before `mounted()`, as on 1.2;
- a component that subscribes in `mounted()` and re-subscribes in `propsChanged` subscribes twice
  when the value changed before its hook (a script write before mount, the creating flush also
  writing the prop, another hook's `flushSync()` writing it) - the same end state as 1.2. Make
  `propsChanged` release what `mounted()` took, or read the value in one place: 1.4 plans a
  component effect hook for this.

**Wrapping a text field.** A component that binds an inner field to a prop
(`<input value="${this.props.value}">`) shows the prop only when the prop changes. A parent that
clamps or rejects what was typed often leaves the prop where it was, so the field keeps the typed
text. If your parent may do that,
keep the value in a [`linked()` field](#values-the-user-and-the-page-share-linked) - a parent that
corrects the text then shows it, and one that rejects it outright can call your component's
`reset()`.

### afterRender()

Called after each render. **Use sparingly** - the framework handles most DOM sync automatically.

**When to use:**
- Imperative DOM APIs (focus, scroll position)
- Third-party library integration (charts, maps)
- Reading DOM measurements

**When NOT to use:**
- ❌ Value syncing (bind `value`/`checked`, or use `x-model`)
- ❌ Event binding (use `on-*` attributes)
- ❌ Setting select values (use `value` attribute)

```javascript
// ✅ CORRECT - Focus input after render
afterRender() {
    if (this.state.shouldFocus) {
        this.querySelector('input').focus();
        this.state.shouldFocus = false;
    }
}

// ❌ WRONG - bind the value instead: <select value="${this.state.selected}">
afterRender() {
    this.querySelector('select').value = this.state.selected;
}

// ❌ WRONG - Use on-* attributes instead
afterRender() {
    this.querySelector('button').addEventListener('click', this.handleClick);
}
```

### renderError(error) - Error Boundary

Optional handler called when this component's own `template()` throws. What it returns is shown in place of the component's content. (It is also called when the template cannot be built the first time, for example for an `on-click` that names no method; the component then ends up empty.)

**What it does not catch.** An error anywhere else while rendering is logged to the console, and everything else keeps rendering:
- in a `contain()`, a function-form `when()` branch, a `memoEach()` row, a value read for an attribute: that place keeps what it showed (nothing, if it had not shown anything yet) and runs again when its state changes;
- in building what a place shows next (an `on-click` that names no method): the old content is gone by then, so the place is empty. A slot or a whole template can stay empty until another branch or template is shown;
- in a component below: that component's own `renderError()` is asked, never this one. A render error does not go up to a parent.

Event handlers, `mounted()`, `afterRender()`, `propsChanged()` and effects of your own are not render errors either.

**Parameters:**
- `error` - The Error object that was thrown

**Return value:**
- Return an `html` template to render as fallback UI
- Return nothing/null to render nothing (component will be empty)

```javascript
class DataWidget extends Component {
    template() {
        // This might throw if data is malformed
        return html`<div>${this.processComplexData()}</div>`;
    }

    // Optional: gracefully handle render errors
    renderError(error) {
        console.error('Widget render failed:', error);
        return html`
            <div class="error-state">
                <p>Unable to display widget</p>
                <button on-click="retry">Retry</button>
            </div>
        `;
    }

    retry() {
        this.state.forceRefresh = Date.now();
    }
}

defineComponent('data-widget', DataWidget);
```

**Coming back.** After an error on the component's first render, a write to its state (the retry above), a
change in a store it declares, or a new prop renders the template again. After an error on a later update the
fallback stays until a prop changes: a state write does not bring the template back then.

A loop stop does not call `renderError()`, and its
error is never thrown into a `template()`: it goes on a timer. See **The loop stop** in
[reactivity.md](reactivity.md).

**Behavior without renderError:**
- Every error is logged to console with component tag name
- On its first render the component renders nothing (empty), and renders when its state, a declared store or a
  prop changes. After an error on an update it keeps what it showed, and goes on updating
- Sibling components continue to render normally
- Component sets `_hasRenderError = true` flag

**Error isolation:** Even without `renderError`, one component failing won't crash the entire application. The component tree continues rendering other components.

## Component Styles

Styles are automatically scoped to the component tag name:

```javascript
class MyButton extends Component {
    template() {
        return html`
            <button class="primary">Click Me</button>
        `;
    }

    static styles = /*css*/`
        /* Scoped to my-button */
        .primary {
            background: #007bff;
            color: white;
            padding: 10px 20px;
            border: none;
            border-radius: 4px;
        }

        .primary:hover {
            background: #0056b3;
        }

        /* Use :host for component root */
        :host {
            display: block;
            margin: 10px 0;
        }

        /* Dark theme support */
        :host-context(body.dark) .primary {
            background: #444;
            color: #ccc;
        }
    `;
}

defineComponent('my-button', MyButton);
```

### :host Selector Transformation

The `:host` selector is transformed to the component's tag name at runtime. This is **not** Shadow DOM - it's a convenience feature for styling the component's root element.

```javascript
// In your component
static styles = /*css*/`
    :host {
        display: block;
        padding: 20px;
    }
    :host(.active) {
        border: 2px solid blue;
    }
`;

// Becomes (at runtime)
// my-component {
//     display: block;
//     padding: 20px;
// }
// my-component.active {
//     border: 2px solid blue;
// }
```

**Important:** Since this isn't Shadow DOM:
- Styles can still be overridden by external CSS
- Use specific class names to avoid conflicts
- `:host-context(X)` styles the component when an **ancestor** matches `X` (e.g., dark mode): `:host-context(body.dark) .primary` becomes `my-button:is(body.dark *) .primary`. Unlike Shadow DOM it does not match the element itself - use `:host(X)` for that

### Keyframe Animation Scoping

Keyframe animations defined in component styles are automatically namespaced to prevent conflicts between components:

```javascript
class ClSpinner extends Component {
    static styles = /*css*/`
        .spinner {
            animation: spin 1s linear infinite;
        }

        @keyframes spin {
            from { transform: rotate(0deg); }
            to { transform: rotate(360deg); }
        }
    `;
}

defineComponent('cl-spinner', ClSpinner);
```

The framework transforms this to:

```css
cl-spinner .spinner {
    animation: cl-spinner--spin 1s linear infinite;
}

@keyframes cl-spinner--spin {
    from { transform: rotate(0deg); }
    to { transform: rotate(360deg); }
}
```

**Benefits:**
- Multiple components can define `@keyframes spin` without conflicts
- Animation references in `animation` and `animation-name` properties are automatically updated
- Both `@keyframes` and `@-webkit-keyframes` are handled

## Best Practices

### Naming Conventions

```javascript
// ✅ Component names: kebab-case tag, PascalCase class
class UserProfile extends Component { ... }
defineComponent('user-profile', UserProfile);
class XSelectBox extends Component { ... }  // x- prefix for reusable UI components
defineComponent('x-select-box', XSelectBox);

// ✅ Methods: descriptive camelCase
loadUserData() { ... }
handleFormSubmit() { ... }
updateUserProfile() { ... }

// ❌ Avoid abbreviations
upd() { ... }          // Bad: unclear
ld() { ... }           // Bad: cryptic
hdlClick() { ... }     // Bad: hard to read

// ✅ Private properties: underscore prefix
this._interval = setInterval(...);
this._cleanups = [];
this._unsubscribe = null;
```

### Error Handling

```javascript
// ✅ CORRECT - Proper error handling
async loadData() {
    try {
        this.state.loading = true;
        const data = await api.getData();
        this.state.items = data;
    } catch (error) {
        console.error('[MyComponent] Failed to load data:', error);
        notify(`Error: ${error.message}`, 'error');
        this.state.items = [];  // Fallback state
    } finally {
        this.state.loading = false;
    }
}

// ❌ WRONG - Silent failure
async loadData() {
    const data = await api.getData();  // No error handling!
    this.state.items = data;
}
```

### Loading Data Pattern

```javascript
state = {
    items: [],
    loading: false,
    error: null
};

async mounted() {
    this.state.loading = true;
    this.state.error = null;

    try {
        const response = await fetch('/api/items');
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        this.state.items = await response.json();
    } catch (error) {
        console.error('Failed to load:', error);
        this.state.error = error.message;
    } finally {
        this.state.loading = false;
    }
}

template() {
    return html`
        ${when(this.state.loading,
            html`<p>Loading...</p>`,
            when(this.state.error,
                html`<p class="error">Error: ${this.state.error}</p>`,
                html`<ul>${each(this.state.items, item => html`
                    <li>${item.name}</li>
                `)}</ul>`
            )
        )}
    `;
}
```

### Documentation

```javascript
/**
 * User Profile Component
 *
 * Displays and edits user profile information with validation.
 *
 * Props:
 *   - userId: ID of the user to display (required)
 *   - editable: Whether profile can be edited (default: false)
 *
 * Events:
 *   - save: Emitted when profile is successfully saved
 *   - cancel: Emitted when user cancels editing
 *
 * @example
 * <user-profile user-id="123" editable="true"></user-profile>
 */
class UserProfile extends Component {
    static props = {
        userId: '',
        editable: false
    };
    // ...
}

export default defineComponent('user-profile', UserProfile);
```

## Common Patterns

### Select Boxes with Custom Components

Use inline event handlers - no afterRender() needed:

```javascript
template() {
    return html`
        <x-select-box
            value="${this.state.selected}"
            options="${this.state.options}"
            on-change="${(e) => { this.state.selected = e.detail.value; }}">
        </x-select-box>
    `;
}

// ✅ No afterRender() needed!
```

**Note:** Custom components like `x-select-box` emit CustomEvents with `detail: { value }`. They automatically stop propagation of native events, so you'll only receive the clean CustomEvent.

### For Native Select Elements

Use value attribute and on-change:

```javascript
template() {
    return html`
        <select on-change="handleChange" value="${this.state.selected}">
            ${each(this.state.options, opt => html`
                <option value="${opt}">${opt}</option>
            `)}
        </select>
    `;
}

handleChange(e) {
    this.state.selected = e.target.value;
}
```

## See Also

- [templates.md](templates.md) - Template system, x-model, event binding
- [reactivity.md](reactivity.md) - Reactive state management
- [api-reference.md](api-reference.md) - Complete API reference
