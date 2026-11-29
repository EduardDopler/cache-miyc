# cache-miyc

**Cache Me If You Can.** A tiny, dependency-free in-memory cache with **stale-while-revalidate** semantics for Node.js and browsers.

- **Stale-while-revalidate:** serve cached data instantly and refresh it in the background
- **Async and sync:** resolvers may return promises; a synchronous API is available for codebases without async/await
- **Request deduplication:** concurrent requests for the same key share one resolver call
- **Stale-if-error:** if a refresh fails, the last good value keeps being served
- **Bounded:** optional `maxEntries` with LRU eviction
- **Cancellable:** resolvers get an `AbortSignal`, with an optional timeout
- **No timers per entry:** expiry is checked lazily, and the optional sweep timer never keeps your process alive
- **Temporal-ready:** durations can be given in milliseconds or as `Temporal.Duration`
- **Tiny:** ~7 kB minified (< 3 kB gzipped), zero dependencies
- **Tree-shakeable and side-effect free:** unused exports are dropped by your bundler, and importing the package without using it adds nothing
- **ESM, TypeScript types included**

## Install

```sh
npm install cache-miyc
```

## Compatibility

cache-miyc uses only standard JavaScript (ES2022) and no Node.js-specific APIs, so the same package runs everywhere:

- **Node.js** ≥ 22.12 (ESM; `require()` works too, thanks to Node's built-in `require(esm)` support)
- **Browsers:** current versions of Chrome, Edge, Firefox and Safari, via a bundler (Vite, webpack, esbuild, …) or as a native ES module
- **Other runtimes:** Deno, Bun, Cloudflare Workers and similar

`Temporal` and `Symbol.dispose` are used only where the runtime provides them.

## Quick start

```js
import { createCache } from "cache-miyc";

const users = createCache({
  freshFor: 30_000, // serve without revalidating for 30 s
  maxAge: 5 * 60_000, // after that, serve stale and revalidate for up to 5 min
  maxEntries: 1_000, // evict least recently used entries beyond this
});

// On a miss, the resolver runs. While fresh, the cached value is returned.
// While stale, the cached value is returned immediately and refreshed in the background.
const user = await users.getOrResolve("user:42", () => fetchUser(42));
```

Or wrap a function directly:

```js
import { memoize } from "cache-miyc";

const getUser = memoize((id) => fetchUser(id), {
  freshFor: 30_000,
  maxAge: 300_000,
});
const user = await getUser(42);
```

### Without async/await

```js
import { createCache, memoizeSync } from "cache-miyc";

const config = createCache({ freshFor: 60_000 });
const value = config.getOrResolveSync("theme", () => readThemeSync());

const slugify = memoizeSync((title) => expensiveSlugify(title));
```

A stale value is still returned immediately; the synchronous resolver then runs in a microtask, after your code has continued.

## How entries age

```
set / resolve           + freshFor                + maxAge
├──────── fresh ────────┼───────── stale ─────────┼───── expired ──────►
│ returned as-is        │ returned immediately,   │ removed,
│                       │ revalidated in the      │ treated as a miss
│                       │ background              │
```

| Use case                            | Options                                          |
| ----------------------------------- | ------------------------------------------------ |
| Classic TTL cache                   | `{ maxAge }` (no stale phase)                    |
| Stale-while-revalidate              | `{ freshFor, maxAge }`                           |
| Never expire, revalidate when stale | `{ freshFor }` (`maxAge` defaults to `Infinity`) |
| Plain (LRU) cache, never expires    | `{}` or `{ maxEntries }`                         |

Stale entries are only revalidated if a resolver is known: the one passed to `getOrResolve` / `getOrResolveSync`, or the one stored with `set(key, value, { resolver })`.

## Durations

All durations are **milliseconds** or a **`Temporal.Duration`**:

```js
createCache({
  freshFor: Temporal.Duration.from({ seconds: 30 }),
  maxAge: Temporal.Duration.from({ minutes: 5 }),
});
```

Durations with calendar units (years, months, weeks) are rejected with a `RangeError`, because their length in milliseconds is ambiguous. Days count as 24 hours. Temporal is optional: any object with a compatible `total({ unit: "milliseconds" })` method works, including polyfills.

## API

### `createCache(options?)`

Returns a new `Cache`. Same as `new Cache(options)`. In TypeScript, use `createCache<Key, Value>(…)` to type the entries.

| Option            | Type                           | Default         | Description                                                                       |
| ----------------- | ------------------------------ | --------------- | --------------------------------------------------------------------------------- |
| `freshFor`        | duration                       | `maxAge`        | How long an entry is fresh                                                        |
| `maxAge`          | duration                       | `Infinity`      | Total lifetime of an entry; must be ≥ `freshFor`                                  |
| `maxEntries`      | `number`                       | `Infinity`      | Max. number of entries (LRU eviction)                                             |
| `resolverTimeout` | duration                       | `Infinity`      | Abort a resolver call after this duration                                         |
| `sweepInterval`   | duration                       | `0` (off)       | Periodically remove expired entries                                               |
| `onError`         | `(error, key) => void`         | –               | Called when a background revalidation fails                                       |
| `onRevalidate`    | `(key, value) => void`         | –               | Called after a successful revalidation                                            |
| `onEvict`         | `(key, value, reason) => void` | –               | Called when an entry is removed: `"expired"`, `"lru"`, `"deleted"` or `"cleared"` |
| `name`            | `string`                       | –               | Shown in debug log messages                                                       |
| `debug`           | `boolean`                      | `false`         | Log internal events                                                               |
| `logFn`           | `(message) => void`            | `console.debug` | Custom log function                                                               |
| `now`             | `() => number`                 | `Date.now`      | Clock in milliseconds, e.g. for tests                                             |

Invalid options throw a `TypeError` or `RangeError`. Errors thrown by the hooks are ignored, so they cannot break the cache.

### Instance methods

| Method                            | Description                                                                                                                                  |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `getOrResolve(key, resolver)`     | Returns a promise of the cached value, or calls `resolver({ signal })` on a miss. Concurrent calls for the same key share one resolver call. |
| `getOrResolveSync(key, resolver)` | Same for synchronous resolvers; returns the value directly. Throws a `TypeError` if the resolver returns a promise.                          |
| `get(key)`                        | Returns the cached value or `undefined`. Triggers background revalidation if the entry is stale and has a resolver.                          |
| `getMany(keys)`                   | Like `get` for several keys; returns a `Map` of the keys found.                                                                              |
| `peek(key)`                       | Returns the cached value without revalidation, without updating LRU order and without counting stats.                                        |
| `has(key)`                        | `true` if a non-expired entry exists.                                                                                                        |
| `set(key, value, options?)`       | Stores a value. Options: `resolver`, `freshFor`, `maxAge`. Returns the cache.                                                                |
| `setMany(entries, options?)`      | Like `set` for an iterable of `[key, value]` pairs.                                                                                          |
| `refresh(key, resolver?)`         | Revalidates an entry now, with the given or the stored resolver. Resolves to the new value.                                                  |
| `delete(key)`                     | Removes an entry. Returns `true` if it existed.                                                                                              |
| `clear()`                         | Removes all entries.                                                                                                                         |
| `prune()`                         | Removes all expired entries now. Returns how many were removed.                                                                              |
| `size`                            | Number of entries, including expired entries that have not been removed yet.                                                                 |
| `stats()`                         | Counters, see below.                                                                                                                         |
| `dispose()`                       | Stops the sweep timer, aborts pending resolvers and clears the cache. Also available as `Symbol.dispose` (`using cache = …`).                |

If a key is set, deleted or cleared while its resolver is running, the resolver's result is returned to the callers that are waiting for it, but not cached.

### `stats()`

| Counter         | Counts                                             |
| --------------- | -------------------------------------------------- |
| `hits`          | Reads that found a fresh entry                     |
| `staleHits`     | Reads that found a stale entry                     |
| `misses`        | Reads that found no entry                          |
| `revalidations` | Successful revalidations (background or `refresh`) |
| `errors`        | Failed resolver calls                              |
| `evictions`     | Entries removed because they expired or by LRU     |

`peek()` and `has()` are not counted.

### `memoize(fn, options?)` and `memoizeSync(fn, options?)`

Return a function with the same parameters as `fn`, backed by a cache. `memoize` returns promises; `memoizeSync` returns values directly. They take all `createCache` options plus `key: (...args) => key` to derive the cache key from the arguments (default: the first argument). The underlying cache is available as `memoized.cache`.

### Resolvers and cancellation

Resolvers receive `{ signal }`, an `AbortSignal` that is aborted when `resolverTimeout` is exceeded or the cache is disposed. Pass it on to `fetch()` and similar APIs:

```js
await users.getOrResolve("user:42", ({ signal }) =>
  fetch("/api/users/42", { signal }).then((response) => response.json()),
);
```

When the timeout is exceeded, the call rejects with a `DOMException` named `"TimeoutError"`; on `dispose()`, with one named `"AbortError"`.

### Error handling

- If the resolver throws or rejects on a **miss**, the error is passed to the caller and nothing is cached.
- If a **background revalidation** fails, the stale value stays in the cache until `maxAge`, and `onError` is called.
- If `refresh()` fails, the cached value is kept and the returned promise rejects.

## License

[MIT](LICENSE) © Eduard Dopler
