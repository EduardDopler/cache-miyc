/**
 * @callback LogFunction
 * @param {string} message
 */

export class Logger {
  #enabled = true;
  #logFn = console.debug;
  #prefix = "[cache] ";

  /**
   * @param {string} message
   * @param {string} [prefix]
   */
  log(message, prefix) {
    if (!this.#enabled || !message) return;
    this.#logFn((prefix ?? this.#prefix) + message);
  }

  /**
   * @param {boolean} enable
   */
  set enabled(enable) {
    this.#enabled = Boolean(enable);
  }

  /**
   * @returns {boolean}
   */
  get enabled() {
    return this.#enabled;
  }

  /**
   * @param {LogFunction} logFn
   */
  set logFn(logFn) {
    if (!(logFn instanceof Function)) {
      throw new TypeError(
        "Cannot set log function; must be instanceof Function"
      );
    }
    this.#logFn = logFn;
    // disable prefix because if you want a custom logger you can add it yourself
    this.#prefix = "";
  }

  /**
   * @param {(string|false)} value
   */
  set prefix(value) {
    // disable in case of null, false and so on
    if (!value) {
      this.#prefix = "";
      return;
    }
    this.#prefix = String(value);
  }

  /**
   * @returns {string}
   */
  get prefix() {
    return this.#prefix;
  }
}
