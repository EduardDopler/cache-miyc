import { Cache } from "./Cache.mjs";

export { Cache };
export { memoize, memoizeSync } from "./memoize.mjs";

/** @typedef {import("./duration.mjs").Duration} Duration */
/** @typedef {import("./duration.mjs").DurationLike} DurationLike */
/** @typedef {import("./Cache.mjs").EvictionReason} EvictionReason */
/** @typedef {import("./Cache.mjs").ResolverContext} ResolverContext */
/** @typedef {import("./Cache.mjs").EntryOptions} EntryOptions */
/** @typedef {import("./Cache.mjs").CacheStats} CacheStats */
/** @typedef {import("./Logger.mjs").LogFunction} LogFunction */
/**
 * @template V
 * @typedef {import("./Cache.mjs").Resolver<V>} Resolver
 */
/**
 * @template V
 * @typedef {import("./Cache.mjs").SetOptions<V>} SetOptions
 */
/**
 * @template K, V
 * @typedef {import("./Cache.mjs").CacheOptions<K, V>} CacheOptions
 */
/**
 * @template {unknown[]} A
 * @template R
 * @typedef {import("./memoize.mjs").MemoizeOptions<A, R>} MemoizeOptions
 */

/**
 * Creates a cache. Same as `new Cache(options)`.
 *
 * @template [K=unknown]
 * @template [V=unknown]
 * @param {CacheOptions<K, V>} [options]
 * @returns {Cache<K, V>}
 */
export function createCache(options) {
  return new Cache(options);
}
