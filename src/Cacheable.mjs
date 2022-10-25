export class Cacheable {
  /** @type {string|undefined} */
  #key;

  /** @type {any} */
  #obj;

  /** @type {LogFunction} */
  #log;

  /** @type {Date} */
  #created = new Date();

  /** @type {Date|undefined} */
  #refreshed;

  /** @type {(() => any)|undefined} */
  #dataResolver;

  /** @type {boolean} */
  stale = false;

  /** @type {number} */
  staleAfter;

  staleTimer;

  /**
   * @param {string} key
   * @param {any} obj
   * @param {() => any} [dataResolver]
   * @param {{ freshForSec: number|undefined, log: LogFunction|undefined }} [settings]
   */
  constructor(key, obj, dataResolver, { freshForSec, log } = {}) {
    this.#key = key;
    this.#obj = obj;
    this.#log = log;
    this.#dataResolver = dataResolver;
    this.staleAfter = new Date().getTime() + freshForSec * 1000;
  }

  /**
   * @param {any} newObj
   */
  set obj(newObj) {
    this.#obj = newObj;
    this.#refreshed = new Date();
    this.stale = false;
  }

  /**
   * @returns {any}
   */
  get obj() {
    return this.#obj;
  }

  checkFreshness() {
    if (this.isFresh()) {
      this.#log(`checkFreshness: cacheable "${this.#key}" is fresh, continue`);
      return;
    }
    this.#log(`checkFreshness: cacheable "${this.#key}" is stale, `);
  }

  isFresh() {
    const now = new Date().getTime();
    return now <= this.staleAfter;
  }

  /**
   * @param {boolean} [force=false]
   */
  refresh({ force = false }) {
    // TODO: race conditions
    if (!force && !this.stale) return;
    this.obj = this.#dataResolver();
  }

  get created() {
    return this.#created;
  }

  get refreshed() {
    return this.#refreshed;
  }
}
