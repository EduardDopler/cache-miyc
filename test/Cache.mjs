import test from "node:test";
import assert from "node:assert/strict";
import { Cache } from "../src/Cache.mjs";
import { customDataResolver, customLog } from "./test-utils.mjs";

test("new Cache(id) succeeds", () => {
  assert.doesNotThrow(() => new Cache("theId"));
});

test("Cache works with custom log function", () => {
  const { log, logFn } = customLog();
  new Cache("theId", { debug: true, logFn });
  assert.equal(log.length, 1);
  assert.equal(typeof log[0], "string");
});

test("Cache doesn't log by default", () => {
  const { log, logFn } = customLog();
  // if debug mode was enabled, this would log something like "Cache created"
  new Cache("theId", { logFn });
  assert.equal(log.length, 0);
});

test("x", () => {
  const { log, logFn } = customLog();
  const cache = new Cache("theId", { debug: true, logFn });

  const key = "cacheKey1";
  const f = (a) => ({ o: 123, z: "zzz", aaa: a });
  const x = cache.getOrResolve(key, customDataResolver);
  const y = cache.getOrResolve(key + "2", () => f(true));

  const getForKey = cache.getOrResolve(key, () => {});
  assert.deepEqual(getForKey, customDataResolver());

  const getForKey2 = cache.getOrResolve(key + "2", () => {});
  assert.deepEqual(getForKey2, f(true));
});
