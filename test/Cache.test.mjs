import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { Cache, createCache } from "../src/index.mjs";
import { customLog, deferred, fakeClock, flush } from "./helpers.mjs";

/**
 * Creates a cache with a fake clock.
 *
 * @param {import("../src/index.mjs").CacheOptions<any, any>} [options]
 */
function setup(options = {}) {
  const clock = fakeClock();
  const cache = createCache({ now: clock.now, ...options });
  return { cache, clock };
}

describe("options", () => {
  it("creates a cache without options", () => {
    const cache = createCache();
    assert.ok(cache instanceof Cache);
    assert.equal(cache.size, 0);
  });

  it("never expires entries by default", () => {
    const { cache, clock } = setup();
    cache.set("a", 1);
    clock.advance(10 * 365 * 24 * 3600 * 1000);
    assert.equal(cache.get("a"), 1);
    assert.equal(cache.stats().hits, 1);
  });

  it("uses maxAge as freshFor if only maxAge is set (no stale phase)", () => {
    const { cache, clock } = setup({ maxAge: 100 });
    cache.set("a", 1);
    clock.advance(99);
    assert.equal(cache.get("a"), 1);
    assert.equal(cache.stats().staleHits, 0);
    clock.advance(1);
    assert.equal(cache.get("a"), undefined);
  });

  it("never expires stale entries if only freshFor is set", () => {
    const { cache, clock } = setup({ freshFor: 100 });
    cache.set("a", 1);
    clock.advance(1_000_000);
    assert.equal(cache.get("a"), 1);
    assert.equal(cache.stats().staleHits, 1);
  });

  it("rejects freshFor > maxAge", () => {
    assert.throws(() => createCache({ freshFor: 2, maxAge: 1 }), RangeError);
  });

  it("rejects invalid durations", () => {
    assert.throws(() => createCache({ maxAge: -1 }), RangeError);
    assert.throws(() => createCache({ freshFor: NaN }), RangeError);
    // @ts-expect-error invalid on purpose
    assert.throws(() => createCache({ maxAge: "1s" }), TypeError);
  });

  it("rejects invalid maxEntries", () => {
    assert.throws(() => createCache({ maxEntries: 0 }), RangeError);
    assert.throws(() => createCache({ maxEntries: 1.5 }), RangeError);
    // @ts-expect-error invalid on purpose
    assert.throws(() => createCache({ maxEntries: "3" }), TypeError);
    assert.doesNotThrow(() => createCache({ maxEntries: Infinity }));
  });

  it("rejects invalid timer durations", () => {
    assert.throws(() => createCache({ resolverTimeout: 0 }), RangeError);
    assert.throws(() => createCache({ resolverTimeout: 2 ** 31 }), RangeError);
    assert.throws(() => createCache({ sweepInterval: 2 ** 31 }), RangeError);
    assert.doesNotThrow(() => createCache({ sweepInterval: Infinity }));
  });

  it("rejects non-function hooks", () => {
    // @ts-expect-error invalid on purpose
    assert.throws(() => createCache({ onError: 1 }), TypeError);
    // @ts-expect-error invalid on purpose
    assert.throws(() => createCache({ onEvict: {} }), TypeError);
    // @ts-expect-error invalid on purpose
    assert.throws(() => createCache({ now: 5 }), TypeError);
  });

  it("rejects non-object options", () => {
    // @ts-expect-error invalid on purpose
    assert.throws(() => new Cache(null), TypeError);
    // @ts-expect-error invalid on purpose
    assert.throws(() => new Cache(5), TypeError);
  });
});

describe("basic operations", () => {
  it("sets, gets, checks and deletes entries", () => {
    const { cache } = setup();
    assert.equal(cache.set("a", 1), cache);
    assert.equal(cache.get("a"), 1);
    assert.equal(cache.has("a"), true);
    assert.equal(cache.peek("a"), 1);
    assert.equal(cache.size, 1);
    assert.equal(cache.delete("a"), true);
    assert.equal(cache.delete("a"), false);
    assert.equal(cache.has("a"), false);
    assert.equal(cache.get("a"), undefined);
  });

  it("caches falsy values", () => {
    const { cache } = setup();
    for (const [key, value] of [
      ["zero", 0],
      ["empty", ""],
      ["false", false],
      ["null", null],
    ]) {
      cache.set(key, value);
      assert.equal(cache.get(key), value);
    }
    cache.set("undef", undefined);
    assert.equal(cache.has("undef"), true);
  });

  it("does not call the resolver for cached falsy values", async () => {
    const { cache } = setup();
    let calls = 0;
    const resolver = () => {
      calls++;
      return 0;
    };
    assert.equal(await cache.getOrResolve("a", resolver), 0);
    assert.equal(await cache.getOrResolve("a", resolver), 0);
    assert.equal(calls, 1);
  });

  it("supports non-string keys", () => {
    const { cache } = setup({ debug: true, logFn: () => {} });
    const objectKey = {};
    const symbolKey = Symbol("key");
    cache.set(objectKey, "object").set(symbolKey, "symbol").set(42, "number");
    assert.equal(cache.get(objectKey), "object");
    assert.equal(cache.get(symbolKey), "symbol");
    assert.equal(cache.get(42), "number");
  });

  it("clears all entries", () => {
    /** @type {unknown[][]} */
    const evicted = [];
    const { cache } = setup({ onEvict: (...args) => evicted.push(args) });
    cache.set("a", 1).set("b", 2);
    cache.clear();
    assert.equal(cache.size, 0);
    assert.deepEqual(evicted, [
      ["a", 1, "cleared"],
      ["b", 2, "cleared"],
    ]);
  });

  it("gets and sets many entries", () => {
    const { cache } = setup();
    cache.setMany([
      ["a", 1],
      ["b", 2],
    ]);
    assert.deepEqual(
      cache.getMany(["a", "b", "c"]),
      new Map([
        ["a", 1],
        ["b", 2],
      ]),
    );
  });

  it("applies options to all entries in setMany", () => {
    const { cache, clock } = setup();
    cache.setMany(
      [
        ["a", 1],
        ["b", 2],
      ],
      { maxAge: 10 },
    );
    clock.advance(10);
    assert.equal(cache.getMany(["a", "b"]).size, 0);
  });

  it("rejects a non-function resolver in set", () => {
    const { cache } = setup();
    // @ts-expect-error invalid on purpose
    assert.throws(() => cache.set("a", 1, { resolver: "x" }), TypeError);
  });
});

describe("expiry", () => {
  it("removes expired entries on read and reports them", () => {
    /** @type {unknown[][]} */
    const evicted = [];
    const { cache, clock } = setup({
      maxAge: 100,
      onEvict: (...args) => evicted.push(args),
    });
    cache.set("a", 1);
    clock.advance(100);
    assert.equal(cache.get("a"), undefined);
    assert.equal(cache.size, 0);
    assert.deepEqual(evicted, [["a", 1, "expired"]]);
    assert.equal(cache.stats().evictions, 1);
    assert.equal(cache.stats().misses, 1);
  });

  it("does not remove expired entries in has() and peek()", () => {
    const { cache, clock } = setup({ maxAge: 100 });
    cache.set("a", 1);
    clock.advance(100);
    assert.equal(cache.has("a"), false);
    assert.equal(cache.peek("a"), undefined);
    assert.equal(cache.size, 1);
  });

  it("removes expired entries with prune()", () => {
    const { cache, clock } = setup({ maxAge: 100 });
    cache.set("a", 1).set("b", 2, { maxAge: 1000 });
    clock.advance(100);
    assert.equal(cache.prune(), 1);
    assert.equal(cache.size, 1);
    assert.equal(cache.get("b"), 2);
  });

  it("supports per-entry freshFor and maxAge", () => {
    const { cache, clock } = setup({ freshFor: 10, maxAge: 100 });
    cache.set("long", 1, { freshFor: 50, maxAge: 500 });
    clock.advance(20);
    cache.get("long");
    assert.equal(cache.stats().hits, 1);
    clock.advance(200);
    assert.equal(cache.get("long"), 1);
    assert.equal(cache.stats().staleHits, 1);
  });

  it("limits the default freshFor to a shorter per-entry maxAge", () => {
    const { cache, clock } = setup({ freshFor: 100, maxAge: 1000 });
    cache.set("a", 1, { maxAge: 50 });
    clock.advance(50);
    assert.equal(cache.get("a"), undefined);
  });

  it("rejects per-entry freshFor > maxAge", () => {
    const { cache } = setup();
    assert.throws(
      () => cache.set("a", 1, { freshFor: 10, maxAge: 5 }),
      RangeError,
    );
  });

  it("returns a stale value from get() without a resolver", () => {
    const { cache, clock } = setup({ freshFor: 10, maxAge: 100 });
    cache.set("a", 1);
    clock.advance(10);
    assert.equal(cache.get("a"), 1);
    assert.equal(cache.stats().revalidations, 0);
  });
});

describe("getOrResolve", () => {
  it("resolves and caches a value on a miss", async () => {
    const { cache } = setup();
    assert.equal(await cache.getOrResolve("a", async () => 1), 1);
    assert.equal(cache.get("a"), 1);
    assert.deepEqual(cache.stats(), {
      hits: 1,
      misses: 1,
      staleHits: 0,
      revalidations: 0,
      errors: 0,
      evictions: 0,
    });
  });

  it("works with synchronous resolvers", async () => {
    const { cache } = setup();
    assert.equal(await cache.getOrResolve("a", () => 1), 1);
  });

  it("does not call the resolver on a fresh hit", async () => {
    const { cache } = setup();
    cache.set("a", 1);
    const value = await cache.getOrResolve("a", () => assert.fail());
    assert.equal(value, 1);
  });

  it("shares one resolver call between concurrent misses", async () => {
    const { cache } = setup();
    const load = deferred();
    let calls = 0;
    const resolver = () => {
      calls++;
      return load.promise;
    };
    const first = cache.getOrResolve("a", resolver);
    const second = cache.getOrResolve("a", resolver);
    load.resolve(42);
    assert.deepEqual(await Promise.all([first, second]), [42, 42]);
    assert.equal(calls, 1);
  });

  it("passes an AbortSignal to the resolver", async () => {
    const { cache } = setup();
    await cache.getOrResolve("a", ({ signal }) => {
      assert.ok(signal instanceof AbortSignal);
      assert.equal(signal.aborted, false);
      return 1;
    });
  });

  it("does not cache rejections", async () => {
    const { cache } = setup();
    const error = new Error("boom");
    await assert.rejects(
      cache.getOrResolve("a", async () => {
        throw error;
      }),
      error,
    );
    assert.equal(cache.has("a"), false);
    assert.equal(cache.stats().errors, 1);
    assert.equal(await cache.getOrResolve("a", () => 2), 2);
  });

  it("turns synchronous resolver errors into rejections", async () => {
    const { cache } = setup();
    const promise = cache.getOrResolve("a", () => {
      throw new Error("sync");
    });
    assert.ok(promise instanceof Promise);
    await assert.rejects(promise, /sync/);
    assert.equal(cache.has("a"), false);
  });

  it("rejects a missing resolver", async () => {
    const { cache } = setup();
    // @ts-expect-error invalid on purpose
    await assert.rejects(cache.getOrResolve("a"), TypeError);
  });

  it("returns stale values immediately and revalidates in the background", async () => {
    const revalidated = /** @type {unknown[][]} */ ([]);
    const { cache, clock } = setup({
      freshFor: 10,
      maxAge: 100,
      onRevalidate: (...args) => revalidated.push(args),
    });
    await cache.getOrResolve("a", () => 1);
    clock.advance(10);

    const load = deferred();
    let calls = 0;
    const resolver = () => {
      calls++;
      return load.promise;
    };
    assert.equal(await cache.getOrResolve("a", resolver), 1);
    assert.equal(await cache.getOrResolve("a", resolver), 1);
    assert.equal(cache.get("a"), 1);

    load.resolve(2);
    await flush();
    assert.equal(calls, 1);
    assert.equal(cache.get("a"), 2);
    assert.deepEqual(revalidated, [["a", 2]]);
    const stats = cache.stats();
    assert.equal(stats.staleHits, 3);
    assert.equal(stats.revalidations, 1);
    assert.equal(stats.hits, 1);
  });

  it("never calls the resolver synchronously", async () => {
    const { cache, clock } = setup({ freshFor: 10 });
    cache.set("a", 1);
    clock.advance(10);
    let called = false;
    const promise = cache.getOrResolve("a", () => {
      called = true;
      return 2;
    });
    assert.equal(called, false);
    assert.equal(await promise, 1);
    await flush();
    assert.equal(called, true);
  });

  it("keeps the stale value and calls onError if revalidation fails", async () => {
    const errors = /** @type {unknown[][]} */ ([]);
    const { cache, clock } = setup({
      freshFor: 10,
      maxAge: 100,
      onError: (...args) => errors.push(args),
    });
    cache.set("a", 1);
    clock.advance(10);
    const error = new Error("boom");
    assert.equal(await cache.getOrResolve("a", () => Promise.reject(error)), 1);
    await flush();
    assert.deepEqual(errors, [[error, "a"]]);
    assert.equal(cache.get("a"), 1);
    assert.equal(cache.stats().errors, 1);
    clock.advance(90);
    assert.equal(cache.get("a"), undefined);
  });

  it("revalidates stale entries in get() with the stored resolver", async () => {
    const { cache, clock } = setup({ freshFor: 10 });
    let next = 1;
    await cache.getOrResolve("a", () => next++);
    clock.advance(10);
    assert.equal(cache.get("a"), 1);
    await flush();
    assert.equal(cache.get("a"), 2);
  });

  it("keeps the TTL of an entry when revalidating it", async () => {
    const { cache, clock } = setup({ freshFor: 10, maxAge: 100 });
    cache.set("a", 1, { freshFor: 50, maxAge: 500, resolver: () => 2 });
    clock.advance(50);
    cache.get("a");
    await flush();
    clock.advance(49);
    assert.equal(cache.get("a"), 2);
    assert.equal(cache.stats().hits, 1);
  });

  it("ignores the resolver result if the key was set meanwhile", async () => {
    const { cache } = setup();
    const load = deferred();
    const promise = cache.getOrResolve("a", () => load.promise);
    cache.set("a", "manual");
    load.resolve("resolved");
    assert.equal(await promise, "resolved");
    assert.equal(cache.get("a"), "manual");
  });

  it("ignores the resolver result if the key was deleted meanwhile", async () => {
    const { cache } = setup();
    const load = deferred();
    const promise = cache.getOrResolve("a", () => load.promise);
    cache.delete("a");
    load.resolve(1);
    await promise;
    assert.equal(cache.has("a"), false);
  });

  it("ignores the resolver result if the cache was cleared meanwhile", async () => {
    const { cache } = setup();
    const load = deferred();
    const promise = cache.getOrResolve("a", () => load.promise);
    cache.clear();
    load.resolve(1);
    await promise;
    assert.equal(cache.has("a"), false);
  });

  it("ignores errors thrown by hooks", async () => {
    const { log, logFn } = customLog();
    const { cache, clock } = setup({
      freshFor: 10,
      debug: true,
      logFn,
      onRevalidate: () => {
        throw new Error("hook");
      },
      onEvict: () => {
        throw new Error("hook");
      },
    });
    cache.set("a", 1, { resolver: () => 2 });
    clock.advance(10);
    cache.get("a");
    await flush();
    assert.equal(cache.get("a"), 2);
    assert.doesNotThrow(() => cache.delete("a"));
    assert.ok(log.some((message) => message.includes("hook threw")));
  });
});

describe("resolverTimeout", () => {
  it("aborts and rejects resolvers that take too long", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const { cache } = setup({ resolverTimeout: 100 });
    /** @type {AbortSignal | undefined} */
    let receivedSignal;
    const promise = cache.getOrResolve("a", ({ signal }) => {
      receivedSignal = signal;
      return new Promise(() => {});
    });
    await flush();
    t.mock.timers.tick(100);
    await assert.rejects(promise, { name: "TimeoutError" });
    assert.equal(receivedSignal?.aborted, true);
    assert.equal(cache.has("a"), false);
    assert.equal(cache.stats().errors, 1);
  });

  it("does not affect resolvers that finish in time", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const { cache } = setup({ resolverTimeout: 100 });
    assert.equal(await cache.getOrResolve("a", async () => 1), 1);
    t.mock.timers.tick(200);
    assert.equal(cache.get("a"), 1);
  });
});

describe("getOrResolveSync", () => {
  it("resolves and caches a value synchronously", () => {
    const { cache } = setup();
    assert.equal(
      cache.getOrResolveSync("a", () => 1),
      1,
    );
    assert.equal(
      cache.getOrResolveSync("a", () => assert.fail()),
      1,
    );
  });

  it("returns stale values and revalidates afterwards", async () => {
    const { cache, clock } = setup({ freshFor: 10 });
    cache.getOrResolveSync("a", () => 1);
    clock.advance(10);
    let called = false;
    assert.equal(
      cache.getOrResolveSync("a", () => {
        called = true;
        return 2;
      }),
      1,
    );
    assert.equal(called, false);
    await flush();
    assert.equal(cache.get("a"), 2);
  });

  it("rejects resolvers that return a promise", () => {
    const { cache } = setup();
    assert.throws(
      () => cache.getOrResolveSync("a", () => Promise.reject(new Error("x"))),
      TypeError,
    );
    assert.equal(cache.has("a"), false);
  });

  it("rethrows resolver errors without caching", () => {
    const { cache } = setup();
    assert.throws(
      () =>
        cache.getOrResolveSync("a", () => {
          throw new Error("boom");
        }),
      /boom/,
    );
    assert.equal(cache.has("a"), false);
    assert.equal(cache.stats().errors, 1);
  });
});

describe("LRU eviction", () => {
  it("evicts the least recently used entry", () => {
    /** @type {unknown[][]} */
    const evicted = [];
    const { cache } = setup({
      maxEntries: 2,
      onEvict: (...args) => evicted.push(args),
    });
    cache.set("a", 1).set("b", 2);
    cache.get("a");
    cache.set("c", 3);
    assert.deepEqual(evicted, [["b", 2, "lru"]]);
    assert.equal(cache.has("a"), true);
    assert.equal(cache.has("c"), true);
    assert.equal(cache.stats().evictions, 1);
  });

  it("does not update LRU order in peek() and has()", () => {
    const { cache } = setup({ maxEntries: 2 });
    cache.set("a", 1).set("b", 2);
    cache.peek("a");
    cache.has("a");
    cache.set("c", 3);
    assert.equal(cache.has("a"), false);
  });

  it("counts overwriting an entry as use", () => {
    const { cache } = setup({ maxEntries: 2 });
    cache.set("a", 1).set("b", 2).set("a", 3).set("c", 4);
    assert.equal(cache.get("a"), 3);
    assert.equal(cache.has("b"), false);
  });
});

describe("refresh", () => {
  it("revalidates with the stored resolver", async () => {
    const revalidated = /** @type {unknown[][]} */ ([]);
    const { cache } = setup({
      onRevalidate: (...args) => revalidated.push(args),
    });
    let next = 1;
    await cache.getOrResolve("a", () => next++);
    assert.equal(await cache.refresh("a"), 2);
    assert.equal(cache.get("a"), 2);
    assert.deepEqual(revalidated, [["a", 2]]);
  });

  it("accepts an explicit resolver, also for missing keys", async () => {
    const { cache } = setup();
    assert.equal(await cache.refresh("a", () => 5), 5);
    assert.equal(cache.get("a"), 5);
  });

  it("rejects if there is no resolver", async () => {
    const { cache } = setup();
    cache.set("a", 1);
    await assert.rejects(cache.refresh("a"), TypeError);
    await assert.rejects(cache.refresh("missing"), TypeError);
  });

  it("joins a load already in progress", async () => {
    const { cache } = setup();
    const load = deferred();
    let calls = 0;
    const promise = cache.getOrResolve("a", () => {
      calls++;
      return load.promise;
    });
    const refreshed = cache.refresh("a", () => {
      calls++;
      return 0;
    });
    load.resolve(1);
    assert.deepEqual(await Promise.all([promise, refreshed]), [1, 1]);
    assert.equal(calls, 1);
  });

  it("keeps the cached value if the refresh fails", async () => {
    const { cache } = setup();
    cache.set("a", 1);
    await assert.rejects(cache.refresh("a", () => Promise.reject(new Error())));
    assert.equal(cache.get("a"), 1);
  });
});

describe("sweepInterval", () => {
  it("removes expired entries periodically", (t) => {
    t.mock.timers.enable({ apis: ["setInterval"] });
    const { cache, clock } = setup({ maxAge: 100, sweepInterval: 1000 });
    cache.set("a", 1);
    clock.advance(100);
    assert.equal(cache.size, 1);
    t.mock.timers.tick(1000);
    assert.equal(cache.size, 0);
    cache.dispose();
  });

  it("stops sweeping after dispose()", (t) => {
    t.mock.timers.enable({ apis: ["setInterval"] });
    const { cache, clock } = setup({ maxAge: 100, sweepInterval: 1000 });
    cache.dispose();
    cache.set("a", 1);
    clock.advance(100);
    t.mock.timers.tick(5000);
    assert.equal(cache.size, 1);
  });

  it("does not keep the Node.js process alive", () => {
    const url = new URL("../src/index.mjs", import.meta.url).href;
    const script = `import { createCache } from ${JSON.stringify(url)};
      createCache({ sweepInterval: 60_000 }).set("a", 1);`;
    // Throws if the process does not exit before the timeout.
    execFileSync(process.execPath, ["--input-type=module", "-e", script], {
      timeout: 5000,
    });
  });
});

describe("dispose", () => {
  it("aborts pending resolvers and clears the cache", async () => {
    const errors = /** @type {unknown[]} */ ([]);
    const { cache, clock } = setup({
      freshFor: 10,
      onError: (error) => errors.push(error),
    });
    cache.set("stale", 1, { resolver: () => new Promise(() => {}) });
    clock.advance(10);
    cache.get("stale");

    /** @type {AbortSignal | undefined} */
    let receivedSignal;
    const promise = cache.getOrResolve("a", ({ signal }) => {
      receivedSignal = signal;
      return new Promise(() => {});
    });
    await flush();
    cache.dispose();

    await assert.rejects(promise, { name: "AbortError" });
    assert.equal(receivedSignal?.aborted, true);
    assert.equal(cache.size, 0);
    await flush();
    assert.deepEqual(errors, []);
  });

  it("is available as Symbol.dispose", () => {
    const { cache } = setup();
    cache.set("a", 1);
    cache[Symbol.dispose]();
    assert.equal(cache.size, 0);
  });
});

describe("debug logging", () => {
  it("does not log by default", () => {
    const { log, logFn } = customLog();
    const { cache } = setup({ logFn });
    cache.set("a", 1);
    assert.deepEqual(log, []);
  });

  it("logs to a custom log function without prefix", () => {
    const { log, logFn } = customLog();
    const { cache } = setup({ debug: true, logFn });
    cache.set("a", 1);
    assert.ok(log.length >= 2);
    assert.ok(log.some((message) => message === 'set: "a"'));
  });

  it("logs to console.debug with the cache name as prefix", (t) => {
    const debug = t.mock.method(console, "debug", () => {});
    createCache({ debug: true, name: "users" });
    assert.match(
      String(debug.mock.calls[0]?.arguments[0]),
      /^\[cache-miyc:users\] created/,
    );
  });
});
