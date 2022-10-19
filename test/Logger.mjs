import test from "node:test";
import assert from "node:assert/strict";
import { Logger } from "../src/Logger.mjs";

test("new Logger() succeeds", () => {
  assert.doesNotThrow(() => new Logger());
});

test("new Logger() is enabled by default", () => {
  const logger = new Logger();
  assert.equal(logger.enabled, true);
});

test("Logger.enabled getter/setter work correctly", () => {
  const logger = new Logger();
  const wasEnabled = logger.enabled;
  logger.enabled = !logger.enabled;
  const newEnabled = logger.enabled;
  assert.equal(newEnabled, !wasEnabled);
});

test("Logger works with custom log function", () => {
  const logger = new Logger();
  const { log, logFn } = createCustomLog();
  logger.logFn = logFn;

  const message = "Dummy Log Message";
  logger.log(message);

  assert.equal(log.length, 1);
  assert.equal(log[0], message);
});

test("Logger works with prefix", () => {
  const logger = new Logger();
  const { log, logFn } = createCustomLog();
  logger.logFn = logFn;

  const prefix = "_CACHE_";
  logger.prefix = prefix;

  const message = "Dummy Log Message";
  logger.log(message);

  assert.equal(log.length, 1);
  assert.equal(log[0], prefix + message);

  // disabling it again, also works
  logger.prefix = false;
  logger.log(message);
  assert.equal(log.length, 2);
  assert.equal(log[1], message);
});

test("Logger throws TypeError if custom log function is not a function", () => {
  const logger = new Logger();
  // noinspection JSValidateTypes
  assert.throws(() => (logger.logFn = {}), TypeError);
});

test("Logger doesn't log if it is not enabled", () => {
  const logger = new Logger();
  const { log, logFn } = createCustomLog();
  logger.logFn = logFn;

  logger.enabled = false;
  logger.log("something");
  assert.equal(log.length, 0);

  logger.enabled = true;
  logger.log("something");
  assert.equal(log.length, 1);
});

test("Logger returns current prefix correctly", () => {
  const logger = new Logger();
  const prefix1 = "abc";
  logger.prefix = prefix1;
  assert.equal(logger.prefix, prefix1);

  // disable prefix
  logger.prefix = false;
  assert.equal(logger.prefix, "");

  // re-enable different prefix
  const prefix2 = "def";
  logger.prefix = prefix2;
  assert.equal(logger.prefix, prefix2);
});

function createCustomLog() {
  const log = [];
  const logFn = (message) => log.push(message);
  return { log, logFn };
}
