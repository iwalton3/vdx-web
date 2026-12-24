# Router

Complete guide to client-side routing with the framework.

## Table of Contents

- [Basic Setup](#basic-setup)
- [Defining Routes](#defining-routes)
- [Nested Routes](#nested-routes)
- [Route Parameters](#route-parameters)
- [Redirects](#redirects)
- [Query Parameters](#query-parameters)
- [Reactive Navigation](#reactive-navigation)
- [Lazy Loading](#lazy-loading)
- [Navigation](#navigation)
- [HTML5 Routing](#html5-routing)
- [Route Guards](#route-guards)
- [Router Cleanup](#router-cleanup)

## Basic Setup

```javascript
import { enableRouting } from './vdx/lib/router.js';

// Get the router outlet element
const outlet = document.querySelector('router-outlet');

// Create router with routes - outlet and link components are auto-registered
const router = enableRouting(outlet, {
    '/': {
        component: 'home-page'
    },
    '/about/': {
        component: 'about-page'
    },
    '/users/:id/': {
        component: 'user-profile'
    }
});
```

**In your HTML:**
```html
<router-outlet></router-outlet>
```

## Defining Routes

Routes are defined in `app.js` or your main entry file:

```javascript
const router = enableRouting(outlet, {
    '/': {
        component: 'home-page'
    },
    '/admin/': {
        component: 'admin-page',
        require: 'admin'  // Capability check
    },
    '/users/:id/': {
        component: 'user-profile'
    },
    '/search/': {
        component: 'search-page'
    }
});
```

## Nested Routes

Routes can be nested to create hierarchical URL structures. The framework automatically flattens nested routes:

```javascript
const router = enableRouting(outlet, {
    '/': { component: 'home-page' },

    // Nested admin routes
    '/admin/': {
        routes: {
            '/': { component: 'admin-dashboard' },  // /admin/
            '/users/': { component: 'admin-users' },  // /admin/users/
            '/users/:id/': { component: 'admin-user-edit' },  // /admin/users/123/
            '/settings/': { component: 'admin-settings' }  // /admin/settings/
        }
    },

    // Nested product routes
    '/products/': {
        routes: {
            '/': { component: 'product-list' },  // /products/
            '/:category/': { component: 'product-category' },  // /products/electronics/
            '/:category/:sku/': { component: 'product-detail' }  // /products/electronics/abc123/
        }
    }
});
```

**How nesting works:**
1. The `routes` property contains child routes
2. Child paths are prefixed with the parent path
3. A parent route may have its own `component` - it renders at the parent path
   *unless* the children include an index route (`'/'`), which takes precedence
   (defining both logs a warning; keep one)
4. Routes are flattened internally: `/admin/users/` becomes a single route entry
5. Children inherit the parent's `require` ([below](#capability-based-access-control)); nothing else is inherited

**Use cases:**
- Admin sections with shared layouts
- Multi-level product categories
- User account areas with multiple pages
- Any hierarchical URL structure

## Route Parameters

Define routes with `:param` syntax to capture URL segments:

```javascript
const router = enableRouting(outlet, {
    '/': { component: 'home-page' },
    '/users/:id/': { component: 'user-profile' },
    '/products/:category/:sku/': { component: 'product-detail' }
});
```

### Accessing Route Parameters

Parameters are automatically passed to components as the `params` prop:

```javascript
class UserProfile extends Component {
    static props = {
        params: {},  // { id: '123' }
        query: {}    // Query string parameters
    };

    loadUser(userId) {
        console.log('Loading user:', userId);
        // Fetch user data...
    }

    mounted() {
        // Access route params from props
        this.loadUser(this.props.params.id);
    }
}

defineComponent('user-profile', UserProfile);
```

### Multiple Parameters

Routes can have multiple parameters:

```javascript
// Route: /products/:category/:sku/
// URL: /products/electronics/ABC123/

class ProductDetail extends Component {
    static props = {
        params: {},
        query: {}
    };

    mounted() {
        const { category, sku } = this.props.params;
        console.log(`Category: ${category}, SKU: ${sku}`);
        // category = 'electronics', sku = 'ABC123'
    }
}

defineComponent('product-detail', ProductDetail);
```

### Wildcard Parameters

Use `:param*` to capture multiple path segments in a single parameter:

```javascript
const router = enableRouting(outlet, {
    '/files/:path*/': { component: 'file-browser' }
});

// URL: /files/docs/reports/2024/
// this.props.params.path === 'docs/reports/2024'
```

A wildcard matches one or more segments (the trailing slash is not included in the captured value).

## Redirects

Routes can redirect to another path with the `redirect` option. Captured params can be substituted using `$1`, `$2`, ... (positional) or `:name` (named):

```javascript
const router = enableRouting(outlet, {
    '/home/': { redirect: '/' },
    '/user/:id/': { redirect: '/users/$1/' },      // positional
    '/profile/:id/': { redirect: '/users/:id/' }   // named
});
```

Redirects use `replace()`, so they don't add a history entry. Query parameters are preserved across the redirect. Substituted values are re-encoded (slashes in wildcard params preserved), so a param round-trips the redirect without double-decoding; `$10` and repeated tokens substitute correctly, and `:id` never eats into a longer name like `:idx`.

## Query Parameters

Query strings are parsed and passed as the `query` prop. This works in both hash mode (`#/path?q=1`) and HTML5 mode (`/path?q=1`):

```javascript
// URL: /search?q=hello&page=2

class SearchPage extends Component {
    static props = {
        params: {},
        query: {}  // { q: 'hello', page: '2' }
    };

    performSearch(term) {
        console.log('Searching for:', term);
        // Use this.props.query.page for pagination
    }

    mounted() {
        if (this.props.query.q) {
            this.performSearch(this.props.query.q);
        }
    }
}

defineComponent('search-page', SearchPage);
```

### Hash Mode Query Strings

In hash mode, query strings work after the hash:

```
#/search?q=hello&page=2
```

The router correctly parses both the path (`/search`) and query (`{ q: 'hello', page: '2' }`).

## Reactive Navigation

When navigating to the same component with different parameters or query strings, the router **updates the existing component's props** instead of recreating it. This enables reactive updates:

```javascript
class UserProfile extends Component {
    static props = {
        params: {},
        query: {}
    };

    state = {
        user: null
    };

    async loadUser() {
        const userId = this.props.params.id;
        this.state.user = await fetchUser(userId);
    }

    mounted() {
        this.loadUser();
    }

    // A navigation to this route with another id hands the component new params.
    // A side effect belongs here, not in template() (a render must not start work)
    propsChanged(prop, params, oldParams) {
        if (prop === 'params' && params.id !== (oldParams && oldParams.id)) {
            this.loadUser();
        }
    }

    template() {
        return html`
            <div>
                ${when(this.state.user, html`
                    <h1>${this.state.user.name}</h1>
                `, html`
                    <p>Loading user ${this.props.params.id}...</p>
                `)}
            </div>
        `;
    }
}

defineComponent('user-profile', UserProfile);
```

### Navigation Between Items

When clicking links to different items of the same type, the component receives updated props:

```javascript
// In a list component
template() {
    return html`
        <ul>
            ${each(this.state.users, user => html`
                <li>
                    <router-link to="/users/${user.id}/">${user.name}</router-link>
                </li>
            `)}
        </ul>
    `;
}
```

Clicking different users updates the `user-profile` component's `params.id` without unmounting/remounting it.

## Lazy Loading

For better performance, routes can be lazy-loaded using dynamic imports. This improves Time to First Contentful Paint by only loading the requested route initially:

```javascript
const router = enableRouting(outlet, {
    '/': {
        component: 'home-page',
        load: () => import('./home.js')  // Lazy load on demand
    },
    '/admin/': {
        component: 'admin-page',
        require: 'admin',
        load: () => import('./admin.js')  // Component loads its own dependencies
    },
    '/users/:id/': {
        component: 'user-profile',
        load: () => import('./user-profile.js')
    }
});
```

**How it works:**
1. When a route is visited for the first time, the router calls the `load` function
2. The component module is dynamically imported
3. Component is cached in `router.loadedComponents` Set
4. Subsequent visits to the same route are instant (no re-download)

**Benefits:**
- Only the initial route loads on page load
- Other routes load on-demand when navigated to
- Components manage their own dependencies via import statements
- ES module caching ensures no duplicate downloads

**Component dependencies:**

Each lazy-loaded component should import its own dependencies:

```javascript
// In home.js
import { defineComponent, Component } from './vdx/lib/framework.js';
import './components/tiles.js';     // Component imports what it needs
import './auth/user-tools.js';

class HomePage extends Component {
    // ...
}

export default defineComponent('home-page', HomePage);
```

The browser's ES module system automatically caches all imports, so there's no performance penalty for components importing their dependencies.

## Navigation

### Declarative Navigation

Use `router-link` for navigation:

```javascript
<router-link to="/about/">About</router-link>
<router-link to="/users/123/">User Profile</router-link>
```

A modified or non-primary click (new tab, download) is left to the browser, and so is a click
something else already cancelled with `preventDefault()`: a control inside a link that calls
`preventDefault()` without `stopPropagation()` keeps the link from navigating. To follow a link
from script, click its inner `<a>` (`link.querySelector('a').click()`); the `<router-link>`
element's own `.click()` does nothing. In HTML5 mode a bare `new Event('click')` has no primary
button and the link ignores it.

### Programmatic Navigation

Navigate via JavaScript:

```javascript
import { Router } from './vdx/lib/router.js';

// Assuming router is accessible (e.g., global or imported)
goToProfile(userId) {
    router.navigate(`/users/${userId}/`);
}

goToSearch(query) {
    router.navigate('/search/', { q: query, page: '1' });
}
```

**With query parameters:**
```javascript
router.navigate('/search/', { q: 'test', page: '2' });
// Results in: /search/?q=test&page=2
```

## HTML5 Routing

The router uses hash routing (`/#/`) by default. To use HTML5 routing, add a `<base>` tag:

```html
<base href="/">
```

The router automatically:
- Switches to real paths (no `#`)
- Redirects hash routes to clean URLs
- Handles browser back/forward buttons
- Falls back to hash routing if no `<base>` tag

### Server Configuration for HTML5 Routing

**Apache** (`.htaccess`):
```apache
RewriteEngine on
RewriteCond %{REQUEST_FILENAME} -s [OR]
RewriteCond %{REQUEST_FILENAME} -l [OR]
RewriteCond %{REQUEST_FILENAME} -d
RewriteRule ^.*$ - [NC,L]
RewriteRule ^(.*) index.html [NC,L]
```

**Nginx**:
```nginx
location / {
    try_files $uri $uri/ /index.html;
}
```

**For development**, any static server works in hash mode (`python3 -m http.server 8000`). HTML5
mode needs one that serves `index.html` for unknown paths, like the rules above.

## Route Guards

### Capability-Based Access Control

Require specific capabilities for routes:

```javascript
const router = enableRouting(outlet, {
    '/': {
        component: 'home-page'
    },
    '/admin/': {
        component: 'admin-page',
        require: 'admin'  // Only users with 'admin' capability
    },
    '/moderator/': {
        component: 'moderator-page',
        require: 'moderator'
    }
});
```

**How it works:**
- The router calls your `checkCapability` function (sync or async) before rendering any route with a `require` field
- **Fails closed**: if a route has `require` but no `checkCapability` is configured, navigation is denied with a console warning
- On denial, `onUnauthorized` is called if provided; otherwise the `/404` route (or `page-not-found`) is rendered
- The check runs before `beforeEach` hooks - denied routes never reach your hooks
- **Nested routes inherit `require`.** A child with its own `require` is checked for that one only, not for both.
  `require: null` (or `false`) opens a child and the routes nested in it; `undefined` inherits

A restrictive default, with an open login page below it:

```javascript
'/app/': {
    require: 'user',
    routes: {
        '/': { component: 'app-home' },                          // user
        '/admin/': { component: 'app-admin', require: 'admin' }, // admin
        '/login/': { component: 'app-login', require: null }     // anyone
    }
}
```

`require` decides what the page shows. The server still has to check every request.

**Configuring the capability check:**

```javascript
// In auth/auth.js
class LoginStore extends Store {
    constructor() {
        super();
        this.state = { user: null, capabilities: [] };
    }

    // ... auth methods
}
const login = new LoginStore();

// Pass via options so the initial route is also checked
const router = enableRouting(outlet, routes, {
    checkCapability: (required) => login.state.capabilities.includes(required),

    // Optional: called with { path, query, params, require, route } on denial
    onUnauthorized: ({ path, require }) => {
        console.log(`Access denied to ${path} - requires: ${require}`);
        router.navigate('/login/');
    }
});
```

Both can also be assigned after construction (`router.checkCapability = fn`), but the options form is preferred so the initial route is checked too. For access rules beyond simple capability strings, use a `beforeEach` hook instead (below).

### Custom Route Guards

You can implement custom route guards using the `beforeEach` hook:

```javascript
router.beforeEach(async ({ path, query, route }) => {
    // Return false to prevent navigation
    if (path === '/private/' && !isAuthenticated()) {
        router.navigate('/login/');
        return false;
    }
    return true;
});
```

When a hook returns `false`, the router rolls the address bar back to the last
successfully committed URL, so the URL never points at content that was refused.
(In hash mode the rollback re-runs `handleRoute` for the committed URL - keep
`beforeEach` hooks idempotent for the routes they allow.)

## Best Practices

### Route Organization

```javascript
// ✅ GOOD - Organized by feature
const router = enableRouting(outlet, {
    // Public routes
    '/': { component: 'home-page', load: () => import('./home.js') },
    '/about/': { component: 'about-page', load: () => import('./about.js') },

    // User routes
    '/users/': { component: 'user-list', load: () => import('./users/list.js') },
    '/users/:id/': { component: 'user-profile', load: () => import('./users/profile.js') },

    // Admin routes (protected)
    '/admin/': { component: 'admin-page', require: 'admin', load: () => import('./admin/index.js') },
    '/admin/users/': { component: 'admin-users', require: 'admin', load: () => import('./admin/users.js') }
});
```

### Use Lazy Loading for Large Apps

```javascript
// ✅ GOOD - Lazy load all routes
const router = enableRouting(outlet, {
    '/': {
        component: 'home-page',
        load: () => import('./home.js')  // Only loads when visited
    },
    // ... more routes
});
```

### Trailing Slashes

Be consistent with trailing slashes:

```javascript
// ✅ GOOD - Consistent trailing slashes
'/about/'
'/users/:id/'

// ❌ BAD - Inconsistent
'/about'
'/users/:id/'
```

## Debugging

Log route changes with an `afterEach` hook:

```javascript
router.afterEach(({ path, query, params }) => {
    console.log('[Router] Navigated to:', path, { query, params });
});
```

## Router Cleanup

When your application needs to dispose of the router (e.g., in tests, SPAs with multiple routers, or micro-frontends), use the `destroy()` method:

```javascript
// Create router
const router = enableRouting(outlet, routes);

// Later, when cleaning up:
router.destroy();
```

**What `destroy()` does:**
- Removes `popstate` event listeners (browser back/forward buttons)
- Removes `hashchange` event listeners (hash routing mode)
- Clears internal state
- Prevents memory leaks from lingering event handlers
- Releases the singleton, allowing `enableRouting()` to be called again

**Note:** The first `enableRouting()` call creates the singleton router. Calling it again warns and merges: new routes fold into the existing table (definitions for already-registered paths replace the old ones, keeping their pattern-matching position; new paths are appended after existing patterns, including wildcards), provided options are applied, and the outlet is reattached. `router.addRoutes(routes)` does the route merging directly. Call `getRouter().destroy()` first if you genuinely want a fresh router.

**When to call `destroy()`:**
- In test teardown/cleanup
- When unmounting a micro-frontend
- Before creating a new router instance
- When switching between different router configurations

```javascript
// Example: Test cleanup
afterEach(() => {
    if (router) {
        router.destroy();
        router = null;
    }
});

// Example: Hot module replacement
if (module.hot) {
    module.hot.dispose(() => {
        router.destroy();
    });
}
```

**Important:** Failing to call `destroy()` when re-creating routers can cause:
- Memory leaks from accumulated event listeners
- Multiple route handlers firing for single navigation
- Unexpected behavior from stale router instances

## See Also

- [components.md](components.md) - Component development patterns
- [api-reference.md](api-reference.md) - Complete API reference
