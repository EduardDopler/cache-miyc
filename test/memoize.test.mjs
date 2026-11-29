import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Cache, memoize, memoizeSync } from "../src/index.mjs";
import { deferred } from "./helpers.mjs";

describe("memoize", () => {
  it("caches results by the first argument", async () => {
    let calls = 0;
    const double = memoize(async (/** @type {number} */ n) => {
      calls++;
      return n * 2;
    });
    assert.equal(await double(2), 4);
    assert.equal(await double(2), 4);
    assert.equal(await double(3), 6);
    assert.equal(calls, 2);
  });

  it("shares one call between concurrent calls", async () => {
    const load = deferred();
    let calls = 0;
    const fn = memoize(() => {
      calls++;
      return load.promise;
    });
    const results = Promise.all([fn(), fn()]);
    load.resolve("x");
    assert.deepEqual(await results, ["x", "x"]);
    assert.equal(calls, 1);
  });

  it("supports a custom key function", async () => {
    let calls = 0;
    const add = memoize(
      (/** @type {number} */ a, /** @type {number} */ b) => {
        calls++;
        return a + b;
      },
      { key: (a, b) => `${a}+${b}` },
    );
    assert.equal(await add(1, 2), 3);
    assert.equal(await add(1, 3), 4);
    assert.equal(await add(1, 2), 3);
    assert.equal(calls, 2);
  });

  it("passes cache options on and exposes the cache", async () => {
    let time = 0;
    const fn = memoize((/** @type {string} */ id) => id, {
      maxAge: 10,
      now: () => time,
    });
    await fn("a");
    assert.ok(fn.cache instanceof Cache);
    assert.equal(fn.cache.get("a"), "a");
    time = 10;
    assert.equal(fn.cache.get("a"), undefined);
  });

  it("rejects invalid arguments", () => {
    // @ts-expect-error invalid on purpose
    assert.throws(() => memoize("x"), TypeError);
    // @ts-expect-error invalid on purpose
    assert.throws(() => memoize(() => 1, { key: 1 }), TypeError);
  });
});

describe("memoizeSync", () => {
  it("caches results synchronously", () => {
    let calls = 0;
    const square = memoizeSync((/** @type {number} */ n) => {
      calls++;
      return n * n;
    });
    assert.equal(square(3), 9);
    assert.equal(square(3), 9);
    assert.equal(calls, 1);
    assert.equal(square.cache.get(3), 9);
  });

  it("supports a custom key function", () => {
    const join = memoizeSync(
      (/** @type {string[]} */ ...parts) => parts.join("-"),
      { key: (...parts) => parts.join("|") },
    );
    assert.equal(join("a", "b"), "a-b");
    assert.equal(join.cache.get("a|b"), "a-b");
  });

  it("rejects invalid arguments", () => {
    // @ts-expect-error invalid on purpose
    assert.throws(() => memoizeSync(null), TypeError);
    // @ts-expect-error invalid on purpose
    assert.throws(() => memoizeSync(() => 1, { key: "x" }), TypeError);
  });
});
