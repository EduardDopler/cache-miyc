/** Largest delay `setTimeout` / `setInterval` accept without overflowing. */
export const MAX_TIMER_DELAY = 2 ** 31 - 1;

/**
 * @param {unknown} value
 * @param {string} name
 * @returns {asserts value is Function}
 */
export function assertFunction(value, name) {
  if (typeof value !== "function") {
    throw new TypeError(`${name} must be a function`);
  }
}

/**
 * @template {Function} F
 * @param {F | undefined} value
 * @param {string} name
 * @returns {F | undefined}
 */
export function optionalFunction(value, name) {
  if (value !== undefined) assertFunction(value, name);
  return value;
}

/**
 * Formats a cache key for log and error messages. Works for every key type, including symbols.
 *
 * @param {unknown} key
 * @returns {string}
 */
export function formatKey(key) {
  return typeof key === "string" ? JSON.stringify(key) : String(key);
}

/**
 * @param {unknown} value
 * @returns {value is PromiseLike<unknown>}
 */
export function isThenable(value) {
  return (
    (typeof value === "object" || typeof value === "function") &&
    value !== null &&
    typeof (/** @type {{ then?: unknown }} */ (value).then) === "function"
  );
}
