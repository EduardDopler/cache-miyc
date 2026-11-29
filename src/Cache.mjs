import { Logger } from "./Logger.mjs";
import { toMs } from "./duration.mjs";
import {
  MAX_TIMER_DELAY,
  assertFunction,
  formatKey,
  isThenable,
  optionalFunction,
} from "./util.mjs";

/** @typedef {import("./duration.mjs").Duration} Duration */
/** @typedef {import("./Logger.mjs").LogFunction} LogFunction */

/**
 * Why an entry was removed from the cache.
 *
 * @typedef {"expired" | "lru" | "deleted" | "cleared"} EvictionReason
 */

/**
 * @typedef {object} ResolverContext
 * @property {AbortSignal} signal Aborted when `resolverTimeout` is exceeded or the cache is disposed.
 */

/**
 * Loads the value for a key. May return the value or a promise of it.
 *
 * @template V
 * @typedef {(context: ResolverContext) => V | PromiseLike<V>} Resolver
 */

/**
 * @template K, V
 * @typedef {object} CacheOptions
 * @property {Duration} [freshFor] How long an entry is fresh. Defaults to `maxAge`.
 * @property {Duration} [maxAge] Total lifetime of an entry. Defaults to `Infinity`.
 * @property {number} [maxEntries] Max. number of entries; the least recently used are evicted. Defaults to `Infinity`.
 * @property {Duration} [resolverTimeout] Abort resolver calls after this duration. Defaults to `Infinity`.
 * @property {Duration} [sweepInterval] Interval for removing expired entries. `0` (default) disables sweeping.
 * @property {(error: unknown, key: K) => void} [onError] Called when a background revalidation fails.
 * @property {(key: K, value: V) => void} [onRevalidate] Called after a successful revalidation.
 * @property {(key: K, value: V, reason: EvictionReason) => void} [onEvict] Called when an entry is removed.
 * @property {string} [name] Name shown in debug log messages.
 * @property {boolean} [debug] Log internal events. Defaults to `false`.
 * @property {LogFunction} [logFn] Custom log function. Defaults to `console.debug`.
 * @property {() => number} [now] Clock returning the current time in milliseconds. Defaults to `Date.now`.
 */

/**
 * @typedef {object} EntryOptions
 * @property {Duration} [freshFor] Overrides the cache's `freshFor` for this entry.
 * @property {Duration} [maxAge] Overrides the cache's `maxAge` for this entry.
 */

/**
 * @template V
 * @typedef {EntryOptions & { resolver?: Resolver<V> }} SetOptions
 */

/**
 * @typedef {object} CacheStats
 * @property {number} hits Reads that found a fresh entry.
 * @property {number} misses Reads that found no entry.
 * @property {number} staleHits Reads that found a stale entry.
 * @property {number} revalidations Successful revalidations (background or `refresh()`).
 * @property {number} errors Failed resolver calls.
 * @property {number} evictions Entries removed because they expired or by LRU.
 */

/**
 * @typedef {object} Ttl
 * @property {number} freshFor
 * @property {number} maxAge
 */

/**
 * @template V
 * @typedef {object} Entry
 * @property {V} value
 * @property {Resolver<V> | undefined} resolver
 * @property {Ttl} ttl
 * @property {number} freshUntil
 * @property {number} expiresAt
 */

/**
 * @template V
 * @typedef {object} Load
 * @property {AbortController} controller
 * @property {Promise<V>} promise
 */

/**
 * In-memory cache with stale-while-revalidate semantics.
 *
 * @template [K=unknown]
 * @template [V=unknown]
 */
export class Cache {
  /** @type {Map<K, Entry<V>>} */
  #store = new Map();

  /** @type {Map<K, Load<V>>} */
  #inflight = new Map();

  /** @type {Ttl} */
  #ttl;

  /** @type {number} */
  #maxEntries;

  /** @type {number} */
  #resolverTimeout;

  /** @type {CacheOptions<K, V>["onError"]} */
  #onError;

  /** @type {CacheOptions<K, V>["onRevalidate"]} */
  #onRevalidate;

  /** @type {CacheOptions<K, V>["onEvict"]} */
  #onEvict;

  /** @type {() => number} */
  #now;

  /** @type {Logger | undefined} */
  #logger;

  /** @type {ReturnType<typeof setInterval> | undefined} */
  #sweepTimer;

  #disposed = false;

  /** @type {CacheStats} */
  #stats = {
    hits: 0,
    misses: 0,
    staleHits: 0,
    revalidations: 0,
    errors: 0,
    evictions: 0,
  };

  /**
   * @param {CacheOptions<K, V>} [options]
   * @throws {TypeError | RangeError} If an option is invalid.
   */
  constructor(options = {}) {
    if (typeof options !== "object" || options === null) {
      throw new TypeError("options must be an object");
    }

    const maxAge = toMs(options.maxAge, "maxAge") ?? Infinity;
    const freshFor = toMs(options.freshFor, "freshFor") ?? maxAge;
    if (freshFor > maxAge) throw new RangeError("maxAge must be >= freshFor");
    this.#ttl = { freshFor, maxAge };

    this.#maxEntries = validateMaxEntries(options.maxEntries);

    const resolverTimeout =
      toMs(options.resolverTimeout, "resolverTimeout") ?? Infinity;
    if (resolverTimeout === 0) {
      throw new RangeError("resolverTimeout must be greater than 0");
    }
    this.#resolverTimeout = validateTimerDelay(
      resolverTimeout,
      "resolverTimeout",
    );

    this.#onError = optionalFunction(options.onError, "onError");
    this.#onRevalidate = optionalFunction(options.onRevalidate, "onRevalidate");
    this.#onEvict = optionalFunction(options.onEvict, "onEvict");
    this.#now = optionalFunction(options.now, "now") ?? Date.now;

    if (options.debug) {
      const logger = new Logger();
      if (options.logFn !== undefined) {
        logger.logFn = options.logFn;
      } else if (options.name) {
        logger.prefix = `[cache-miyc:${options.name}] `;
      }
      this.#logger = logger;
    }

    const sweepInterval = validateTimerDelay(
      toMs(options.sweepInterval, "sweepInterval") ?? 0,
      "sweepInterval",
    );
    if (sweepInterval > 0 && sweepInterval !== Infinity) {
      this.#sweepTimer = setInterval(() => this.prune(), sweepInterval);
      // Never keep a Node.js process alive just for sweeping (no-op in browsers).
      /** @type {{ unref?: () => void }} */ (this.#sweepTimer).unref?.();
    }

    this.#log(
      `created (freshFor: ${freshFor}, maxAge: ${maxAge}, ` +
        `maxEntries: ${this.#maxEntries}, sweepInterval: ${sweepInterval})`,
    );
  }

  /** Number of entries, including expired entries that have not been removed yet. */
  get size() {
    return this.#store.size;
  }

  /**
   * Returns the cached value, or calls `resolver` on a miss and caches its result.
   * A stale value is returned immediately and revalidated in the background.
   * Concurrent misses for the same key share one resolver call.
   *
   * @param {K} key
   * @param {Resolver<V>} resolver
   * @returns {Promise<V>} Rejects if the resolver fails on a miss; nothing is cached then.
   */
  async getOrResolve(key, resolver) {
    assertFunction(resolver, "resolver");
    const entry = this.#read(key, resolver);
    if (entry) return entry.value;

    const pending = this.#inflight.get(key);
    if (pending) {
      this.#log(`getOrResolve: ${formatKey(key)} already loading, joining`);
      return pending.promise;
    }
    this.#log(`getOrResolve: ${formatKey(key)} not cached, resolving`);
    return this.#load(key, resolver, this.#ttl, false);
  }

  /**
   * Synchronous variant of {@link getOrResolve} for synchronous resolvers.
   * A stale value is returned immediately; the resolver is then called in a microtask.
   *
   * @param {K} key
   * @param {(context: ResolverContext) => V} resolver Must not return a promise.
   * @returns {V}
   * @throws {TypeError} If the resolver returns a promise.
   */
  getOrResolveSync(key, resolver) {
    assertFunction(resolver, "resolver");
    const entry = this.#read(key, resolver);
    if (entry) return entry.value;

    this.#log(`getOrResolveSync: ${formatKey(key)} not cached, resolving`);
    let value;
    try {
      value = resolver({ signal: new AbortController().signal });
    } catch (error) {
      this.#stats.errors++;
      throw error;
    }
    if (isThenable(value)) {
      // Prevent an unhandled rejection of a promise we refuse to handle.
      Promise.resolve(value).catch(() => {});
      throw new TypeError(
        "getOrResolveSync: resolver returned a promise; use getOrResolve() instead",
      );
    }
    this.#inflight.delete(key);
    this.#write(key, value, resolver, this.#ttl);
    return value;
  }

  /**
   * Returns the cached value or `undefined`.
   * A stale entry with a resolver is revalidated in the background.
   *
   * @param {K} key
   * @returns {V | undefined}
   */
  get(key) {
    return this.#read(key)?.value;
  }

  /**
   * Like {@link get} for several keys.
   *
   * @param {Iterable<K>} keys
   * @returns {Map<K, V>} Contains only the keys that were found.
   */
  getMany(keys) {
    /** @type {Map<K, V>} */
    const result = new Map();
    for (const key of keys) {
      const entry = this.#read(key);
      if (entry) result.set(key, entry.value);
    }
    return result;
  }

  /**
   * Returns the cached value without revalidating it, updating LRU order or counting stats.
   *
   * @param {K} key
   * @returns {V | undefined}
   */
  peek(key) {
    const entry = this.#store.get(key);
    return entry && !this.#isExpired(entry) ? entry.value : undefined;
  }

  /**
   * @param {K} key
   * @returns {boolean} `true` if a non-expired entry exists (fresh or stale).
   */
  has(key) {
    const entry = this.#store.get(key);
    return entry !== undefined && !this.#isExpired(entry);
  }

  /**
   * Stores a value. A resolver loading the same key at that moment is ignored.
   *
   * @param {K} key
   * @param {V} value
   * @param {SetOptions<V>} [options]
   * @returns {this}
   */
  set(key, value, options = {}) {
    const { resolver, ...entryOptions } = options;
    optionalFunction(resolver, "resolver");
    const ttl = this.#entryTtl(entryOptions);
    this.#log(`set: ${formatKey(key)}`);
    this.#inflight.delete(key);
    this.#write(key, value, resolver, ttl);
    return this;
  }

  /**
   * Like {@link set} for several entries.
   *
   * @param {Iterable<readonly [K, V]>} entries
   * @param {SetOptions<V>} [options] Applied to every entry.
   * @returns {this}
   */
  setMany(entries, options) {
    for (const [key, value] of entries) this.set(key, value, options);
    return this;
  }

  /**
   * Revalidates an entry now. If the key is already loading, returns that load instead.
   *
   * @param {K} key
   * @param {Resolver<V>} [resolver] Defaults to the entry's resolver.
   * @returns {Promise<V>} Rejects if the resolver fails; the cached value is kept then.
   */
  async refresh(key, resolver) {
    optionalFunction(resolver, "resolver");
    const pending = this.#inflight.get(key);
    if (pending) return pending.promise;

    const stored = this.#store.get(key);
    const entry = stored && !this.#isExpired(stored) ? stored : undefined;
    const fn = resolver ?? entry?.resolver;
    if (!fn) {
      throw new TypeError(`refresh: no resolver for key ${formatKey(key)}`);
    }
    this.#log(`refresh: ${formatKey(key)}`);
    return this.#load(key, fn, entry?.ttl ?? this.#ttl, true);
  }

  /**
   * @param {K} key
   * @returns {boolean} `true` if an entry was removed.
   */
  delete(key) {
    this.#inflight.delete(key);
    const entry = this.#store.get(key);
    if (!entry) return false;
    this.#remove(key, entry, "deleted");
    return true;
  }

  /** Removes all entries. Pending resolver results are ignored. */
  clear() {
    this.#inflight.clear();
    const entries = [...this.#store];
    this.#store.clear();
    this.#log(`clear: removed ${entries.length} entries`);
    for (const [key, entry] of entries) {
      this.#emit(this.#onEvict, key, entry.value, "cleared");
    }
  }

  /**
   * Removes all expired entries. Called automatically when `sweepInterval` is set.
   *
   * @returns {number} Number of removed entries.
   */
  prune() {
    let removed = 0;
    for (const [key, entry] of this.#store) {
      if (this.#isExpired(entry)) {
        this.#remove(key, entry, "expired");
        removed++;
      }
    }
    return removed;
  }

  /** @returns {CacheStats} A snapshot of the counters. */
  stats() {
    return { ...this.#stats };
  }

  /** Stops the sweep timer, aborts pending resolvers and clears the cache. */
  dispose() {
    if (this.#sweepTimer !== undefined) clearInterval(this.#sweepTimer);
    this.#sweepTimer = undefined;
    this.#disposed = true;
    for (const load of this.#inflight.values()) {
      load.controller.abort(new DOMException("Cache disposed", "AbortError"));
    }
    this.clear();
    this.#log("disposed");
  }

  /** Same as {@link dispose}; enables `using cache = createCache()`. */
  [Symbol.dispose]() {
    this.dispose();
  }

  /**
   * Looks up a key for a read: removes it if expired, updates LRU order and stats,
   * and starts a background revalidation if it is stale.
   *
   * @param {K} key
   * @param {Resolver<V>} [resolver] Used for revalidation instead of the entry's resolver.
   * @returns {Entry<V> | undefined}
   */
  #read(key, resolver) {
    const entry = this.#store.get(key);
    if (!entry) {
      this.#stats.misses++;
      return undefined;
    }
    if (this.#isExpired(entry)) {
      this.#remove(key, entry, "expired");
      this.#stats.misses++;
      return undefined;
    }

    // Move to the end of the Map, which is the most recently used position.
    this.#store.delete(key);
    this.#store.set(key, entry);

    if (this.#now() < entry.freshUntil) {
      this.#stats.hits++;
      return entry;
    }
    this.#stats.staleHits++;
    const revalidationResolver = resolver ?? entry.resolver;
    if (revalidationResolver) {
      this.#revalidate(key, revalidationResolver, entry.ttl);
    }
    return entry;
  }

  /**
   * Starts a background revalidation unless one is already running for the key.
   *
   * @param {K} key
   * @param {Resolver<V>} resolver
   * @param {Ttl} ttl
   */
  #revalidate(key, resolver, ttl) {
    if (this.#inflight.has(key)) return;
    this.#log(`${formatKey(key)} is stale, revalidating in the background`);
    this.#load(key, resolver, ttl, true).catch((error) => {
      if (this.#disposed) return;
      this.#emit(this.#onError, error, key);
    });
  }

  /**
   * Calls the resolver and caches its result, unless the key was set, deleted or
   * cleared in the meantime.
   *
   * @param {K} key
   * @param {Resolver<V>} resolver
   * @param {Ttl} ttl
   * @param {boolean} isRevalidation
   * @returns {Promise<V>}
   */
  #load(key, resolver, ttl, isRevalidation) {
    /** @type {Load<V>} */
    const load = {
      controller: new AbortController(),
      promise: /** @type {Promise<V>} */ (/** @type {unknown} */ (undefined)),
    };
    // Register before running, so that concurrent callers join this load.
    this.#inflight.set(key, load);
    load.promise = this.#runLoad(key, resolver, ttl, isRevalidation, load);
    return load.promise;
  }

  /**
   * @param {K} key
   * @param {Resolver<V>} resolver
   * @param {Ttl} ttl
   * @param {boolean} isRevalidation
   * @param {Load<V>} load
   * @returns {Promise<V>}
   */
  async #runLoad(key, resolver, ttl, isRevalidation, load) {
    // Never call the resolver synchronously, so a read never blocks on it.
    await Promise.resolve();

    const { signal } = load.controller;
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let timer;
    try {
      /** @type {Promise<never>} */
      const aborted = new Promise((_, reject) => {
        if (signal.aborted) reject(signal.reason);
        signal.addEventListener("abort", () => reject(signal.reason), {
          once: true,
        });
      });
      if (this.#resolverTimeout !== Infinity) {
        const timeout = this.#resolverTimeout;
        timer = setTimeout(() => {
          load.controller.abort(
            new DOMException(
              `Resolver for key ${formatKey(key)} timed out after ${timeout} ms`,
              "TimeoutError",
            ),
          );
        }, timeout);
      }

      const value = await Promise.race([resolver({ signal }), aborted]);

      if (this.#inflight.get(key) === load) {
        this.#write(key, value, resolver, ttl);
        if (isRevalidation) {
          this.#stats.revalidations++;
          this.#log(`${formatKey(key)} revalidated`);
          this.#emit(this.#onRevalidate, key, value);
        }
      } else {
        this.#log(
          `${formatKey(key)} was set, deleted or cleared while resolving; result not cached`,
        );
      }
      return value;
    } catch (error) {
      this.#stats.errors++;
      this.#log(`resolver for ${formatKey(key)} failed: ${String(error)}`);
      throw error;
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      if (this.#inflight.get(key) === load) this.#inflight.delete(key);
    }
  }

  /**
   * @param {K} key
   * @param {V} value
   * @param {Resolver<V> | undefined} resolver
   * @param {Ttl} ttl
   */
  #write(key, value, resolver, ttl) {
    const now = this.#now();
    this.#store.delete(key);
    this.#store.set(key, {
      value,
      resolver,
      ttl,
      freshUntil: now + ttl.freshFor,
      expiresAt: now + ttl.maxAge,
    });

    while (this.#store.size > this.#maxEntries) {
      // The first key in a Map is the least recently used one.
      const [oldestKey, oldest] = /** @type {[K, Entry<V>]} */ (
        this.#store.entries().next().value
      );
      this.#remove(oldestKey, oldest, "lru");
    }
  }

  /**
   * @param {K} key
   * @param {Entry<V>} entry
   * @param {EvictionReason} reason
   */
  #remove(key, entry, reason) {
    this.#store.delete(key);
    if (reason === "expired" || reason === "lru") this.#stats.evictions++;
    this.#log(`${formatKey(key)} removed (${reason})`);
    this.#emit(this.#onEvict, key, entry.value, reason);
  }

  /**
   * @param {EntryOptions} options
   * @returns {Ttl}
   */
  #entryTtl({ freshFor, maxAge }) {
    if (freshFor === undefined && maxAge === undefined) return this.#ttl;
    const entryMaxAge = toMs(maxAge, "maxAge") ?? this.#ttl.maxAge;
    const entryFreshFor =
      toMs(freshFor, "freshFor") ?? Math.min(this.#ttl.freshFor, entryMaxAge);
    if (entryFreshFor > entryMaxAge) {
      throw new RangeError("maxAge must be >= freshFor");
    }
    return { freshFor: entryFreshFor, maxAge: entryMaxAge };
  }

  /**
   * @param {Entry<V>} entry
   * @returns {boolean}
   */
  #isExpired(entry) {
    return this.#now() >= entry.expiresAt;
  }

  /**
   * Calls a user hook. Errors thrown by hooks are ignored (and logged in debug mode),
   * so they cannot break the cache.
   *
   * @template {unknown[]} A
   * @param {((...args: A) => void) | undefined} hook
   * @param {A} args
   */
  #emit(hook, ...args) {
    if (!hook) return;
    try {
      hook(...args);
    } catch (error) {
      this.#log(`hook threw an error (ignored): ${String(error)}`);
    }
  }

  /** @param {string} message */
  #log(message) {
    this.#logger?.log(message);
  }
}

// `Symbol.dispose` is not available in every runtime yet. There, the computed method
// name above evaluates to "undefined"; remove that stray method again.
if (typeof Symbol.dispose !== "symbol") {
  Reflect.deleteProperty(Cache.prototype, "undefined");
}

/**
 * @param {unknown} value
 * @returns {number}
 */
function validateMaxEntries(value) {
  if (value === undefined) return Infinity;
  if (typeof value !== "number") {
    throw new TypeError("maxEntries must be a number");
  }
  if (value !== Infinity && !(Number.isInteger(value) && value >= 1)) {
    throw new RangeError("maxEntries must be a positive integer or Infinity");
  }
  return value;
}

/**
 * @param {number} ms
 * @param {string} name
 * @returns {number}
 */
function validateTimerDelay(ms, name) {
  if (ms !== Infinity && ms > MAX_TIMER_DELAY) {
    throw new RangeError(
      `${name} must be <= ${MAX_TIMER_DELAY} ms or Infinity`,
    );
  }
  return ms;
}
