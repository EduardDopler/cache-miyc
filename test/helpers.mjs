/**
 * Collects log messages in an array.
 *
 * @returns {{ log: string[], logFn: (message: string) => void }}
 */
export function customLog() {
  /** @type {string[]} */
  const log = [];
  const logFn = (/** @type {string} */ message) => {
    log.push(message);
  };
  return { log, logFn };
}

/**
 * A manually advanced clock for the `now` option.
 *
 * @param {number} [start]
 */
export function fakeClock(start = 1_000_000) {
  let time = start;
  return {
    now: () => time,
    /** @param {number} ms */
    advance(ms) {
      time += ms;
    },
  };
}

/** Waits until all pending microtasks (e.g. background revalidations) have run. */
export function flush() {
  return new Promise((resolve) => setImmediate(resolve));
}

/**
 * A promise that can be settled from the outside.
 *
 * @returns {PromiseWithResolvers<any>}
 */
export function deferred() {
  return Promise.withResolvers();
}
