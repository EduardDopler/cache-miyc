import { Logger } from "./Logger.mjs";
import { Cacheable } from "./Cacheable.mjs";

export const CacheMode = {
  freshStaleDelete: "freshStaleDelete",
  freshStale: "freshStale",
  freshDelete: "freshDelete",
};

/**
 * @typedef {object} CacheSettings
 * @property {string} [mode="freshStaleDelete"]
 * @property {CacheModeSettings} [modeSettings]
 * @property {boolean} [debug=false]
 * @property {LogFunction} [logFn]
 */

/**
 * @typedef {object} CacheModeSettings
 * @property {number} [syncedTimeoutCheckInterval]
 * @property {number} [staleAfter]
 * @property {number} [deleteAfter]
 * @property {number} [maxItems]
 */

export class Cache {
  /** @type {Map<string, Cacheable>} */
  #store = new Map();

  /** @type {string} */
  #id;

  /** @type {boolean} */
  #debug = false;

  /** @type {Logger} */
  #logger;

  /** @type {string} */
  #mode;

  /** @type {CacheModeSettings} */
  #modeSettings;

  /**
   * @param {string} id
   * @param {CacheSettings} [options]
   */
  constructor(
    id,
    {
      mode = CacheMode.freshStaleDelete,
      modeSettings,
      debug = false,
      logFn,
    } = {}
  ) {
    this.#id = id;
    this.#initMode(mode, modeSettings);
    this.#debug = debug;
    this.#initLogger(logFn);
    this.#log("Cache created");
  }

  /**
   * @param {string} key
   * @param {() => any} dataResolver
   * @returns {any}
   */
  getOrResolve(key, dataResolver) {
    if (this.#store.has(key)) {
      this.#log(`getOrResolve: key "${key}" found in cache, returning`);
      return this.#store.get(key).obj;
    }
    const data = dataResolver();
    const cacheable = new Cacheable(key, data, dataResolver, {
      log: this.#log,
    });
    this.#store.set(key, cacheable);
    return data;
  }

  /**
   * @param {string} key
   * @param {any} value
   * @param {boolean} [reset=false]
   */
  put(key, value, { reset = false }) {
    if (this.#store.has(key)) {
      if (reset) {
        this.#log(
          `put: object with key "${key}" already present, overriding with ` +
            `new value, removing potential resolvers and timeouts (because ` +
            `reset=true)`
        );
        const cacheable = new Cacheable(key, value);
        this.#store.set(key, cacheable);
      } else {
        this.#log(
          `put: object with key "${key}" already present, overriding with ` +
            `new value, keeping metadata`
        );
        const cacheable = this.#store.get(key);
        cacheable.obj = value;
      }
    } else {
      this.#log(`put: adding previously uncached key "${key}"`);
      const cacheable = new Cacheable(key, value);
      this.#store.set(key, cacheable);
    }
  }

  /**
   * @param {string} mode
   * @param {CacheModeSettings} [settings]
   */
  #initMode(mode, settings) {
    if (mode === CacheMode.freshStaleDelete) {
      this.#initModeFreshStaleDelete(settings);
      return;
    }
    this.#log(`initMode: unknown mode "${mode}"`);
  }

  /**
   * @param {CacheModeSettings} settings
   */
  #initModeFreshStaleDelete(settings) {
    const { staleAfter, deleteAfter, syncedTimeoutCheckInterval } = settings;
    this.#log(
      `#initModeFreshStaleDelete: settings: ` +
        `{ staleAfter: ${staleAfter}, deleteAfter: ${deleteAfter}, ` +
        `syncedTimeoutCheckInterval: ${syncedTimeoutCheckInterval} }`
    );
    this.#mode = CacheMode.freshStaleDelete;

    // checks
    if (staleAfter >= deleteAfter) {
      this.#log(
        `#initModeFreshStaleDelete: "deleteAfter" must be greater than ` +
          `"staleAfter".`
      );
      throw new Error("deleteAfter must be greater than staleAfter");
    }

    // set only necessary values for this mode
    this.#modeSettings.staleAfter = staleAfter;
    this.#modeSettings.deleteAfter = deleteAfter;

    if (syncedTimeoutCheckInterval) {
      this.#initSyncTimeoutCheckInterval(syncedTimeoutCheckInterval);
    }
  }

  /**
   * @param {number} interval
   */
  #initSyncTimeoutCheckInterval(interval) {
    if (interval < 100) {
      throw new Error("check interval for synced timeouts too small");
    }
    if (interval < 1000) {
      this.#log(
        "initSyncTimeoutCheckInterval: small check interval for synced timeouts, " +
          "expect performance issued"
      );
    }
    this.#modeSettings.syncedTimeoutCheckInterval = interval;

    setTimeout(this.syncedTimeoutCheck, interval);
  }

  syncedTimeoutCheck() {
    const now = new Date().getTime();
    const freshUntil = now + this.#modeSettings.staleAfter;
    const keepUntil = now + this.#modeSettings.deleteAfter;
    for (const value of this.#store.values()) {
      if (value.refreshed > freshUntil) {
        value.stale = true;
      }
    }

    // set new timeout (setInterval has too many drawbacks)
    setTimeout(
      this.syncedTimeoutCheck,
      this.#modeSettings.syncedTimeoutCheckInterval
    );
  }

  /**
   * @param {LogFunction} [logFn]
   */
  #initLogger(logFn) {
    const logger = new Logger();
    if (logFn) {
      logger.logFn = logFn;
    } else {
      // set prefix only for default logger
      logger.prefix = `${logger.prefix.trim()}[${this.#id}] `;
    }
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

  /**
   * @returns {string}
   */
  get mode() {
    return this.#mode;
  }
}
