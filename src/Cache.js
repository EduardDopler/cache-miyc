import { Logger } from "./Logger.mjs";

export class Cache {
  /** @type Object */
  #store = new Object(null);

  /** @type string */
  #id;

  /** @type boolean */
  #debug = false;

  /** @type Logger */
  #logger;

  /**
   * @param {string} id
   * @param {{debug: boolean, logger: (Function|undefined)}} [options]
   */
  constructor(id, { debug = false, logFn = undefined } = {}) {
    this.#id = id;
    this.#debug = debug;
    this.#initLogger(logFn);
    this.#log("Cache created");
  }

  /**
   * @param {Function} [logFn]
   */
  #initLogger(logFn) {
    const logger = new Logger();
    if (logFn) {
      logger.logFn = logFn;
    }
    // prefix will be ignored if custom log function is set
    logger.prefix = `${logger.prefix}[${this.#id}]`;
    logger.enabled = this.#debug;
    this.#logger = logger;
  }

  /**
   * @param {string} message
   */
  #log(message) {
    if (!this.#debug) return;
    this.#logger.log(message);
  }

  /**
   * @param {boolean} enable
   */
  set debug(enable) {
    this.#debug = enable;
  }
}
