import { Cache } from "./Cache.mjs";
import { assertFunction } from "./util.mjs";

/**
 * @template {unknown[]} A
 * @template R
 * @typedef {import("./Cache.mjs").CacheOptions<unknown, R> & {
 *   key?: (...args: A) => unknown
 * }} MemoizeOptions
 */

/**
 * Wraps a function with a cache. Calls with the same key share one cached result.
 *
 * @template {unknown[]} A
 * @template R
 * @param {(...args: A) => R | PromiseLike<R>} fn
 * @param {MemoizeOptions<A, R>} [options] Cache options, plus `key` to derive the cache key
 *   from the arguments (default: the first argument).
 * @returns {((...args: A) => Promise<R>) & { cache: Cache<unknown, R> }}
 */
export function memoize(fn, options = {}) {
  assertFunction(fn, "fn");
  const { key = firstArgument, ...cacheOptions } = options;
  assertFunction(key, "key");
  /** @type {Cache<unknown, R>} */
  const cache = new Cache(cacheOptions);
  /** @param {A} args */
  const memoized = (...args) =>
    cache.getOrResolve(key(...args), () => fn(...args));
  return Object.assign(memoized, { cache });
}

/**
 * Synchronous variant of {@link memoize} for synchronous functions.
 *
 * @template {unknown[]} A
 * @template R
 * @param {(...args: A) => R} fn Must not return a promise.
 * @param {MemoizeOptions<A, R>} [options]
 * @returns {((...args: A) => R) & { cache: Cache<unknown, R> }}
 */
export function memoizeSync(fn, options = {}) {
  assertFunction(fn, "fn");
  const { key = firstArgument, ...cacheOptions } = options;
  assertFunction(key, "key");
  /** @type {Cache<unknown, R>} */
  const cache = new Cache(cacheOptions);
  /** @param {A} args */
  const memoized = (...args) =>
    cache.getOrResolveSync(key(...args), () => fn(...args));
  return Object.assign(memoized, { cache });
}

/**
 * @param {...unknown} args
 * @returns {unknown}
 */
function firstArgument(...args) {
  return args[0];
}
