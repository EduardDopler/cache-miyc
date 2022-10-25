import { Cache } from "./Cache.mjs";
import { Logger } from "./Logger.mjs";

const caches = new Map();
let logger = new Logger();

/**
 * @param {string} id
 * @returns {Cache}
 */
export function openCache(id) {
  if (caches.has(id)) {
    logger.log(`openCache("${id})": return existing cache`);
    return caches.get(id);
  }

  logger.log(`openCache("${id})": return existing cache`);
  const newCache = new Cache(id);
  caches.set(id, newCache);
  return newCache;
}

/**
 * @param {string} id
 */
export function discardCache(id) {
  if (!caches.has(id)) {
    logger.log(`discardCache("${id}") ignored: not found`);
    return;
  }
  caches.delete(id);
}

export function clearCaches() {
  caches.clear();
}

/**
 * @param {boolean} enable
 */
export function setGlobalLogEnabled(enable) {
  logger.enabled = enable;
}

/**
 * @param {LogFunction} logFunction
 */
export function setGlobalLogFunction(logFunction) {
  logger.logFn = logFunction;
}
