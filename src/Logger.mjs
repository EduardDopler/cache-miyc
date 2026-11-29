/**
 * @callback LogFunction
 * @param {string} message
 * @returns {void}
 */

/** Minimal logger used for debug output. */
export class Logger {
  #enabled = true;
  /** @type {LogFunction} */
  #logFn = console.debug;
  #prefix = "[cache-miyc] ";

  /**
   * @param {string} message
   * @param {string} [prefix] Overrides the configured prefix for this message.
   */
  log(message, prefix) {
    if (!this.#enabled || !message) return;
    this.#logFn((prefix ?? this.#prefix) + message);
  }

  /** @param {boolean} enable */
  set enabled(enable) {
    this.#enabled = Boolean(enable);
  }

  /** @returns {boolean} */
  get enabled() {
    return this.#enabled;
  }

  /**
   * Sets a custom log function. This also removes the prefix; add your own if needed.
   *
   * @param {LogFunction} logFn
   */
  set logFn(logFn) {
    if (typeof logFn !== "function") {
      throw new TypeError("logFn must be a function");
    }
    this.#logFn = logFn;
    this.#prefix = "";
  }

  /** @param {string | false | null | undefined} value A falsy value removes the prefix. */
  set prefix(value) {
    this.#prefix = value ? String(value) : "";
  }

  /** @returns {string} */
  get prefix() {
    return this.#prefix;
  }
}
