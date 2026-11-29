// Browser smoke test: loads the unbundled sources as native ES modules and checks
// the main features in a real browser. Results are shown on the page and stored
// in `window.testResults` for automation.
import { Cache, createCache, memoize, memoizeSync } from "../../src/index.mjs";

/** @type {{ name: string, status: "pass" | "fail" | "skip", error?: string }[]} */
const results = [];

/**
 * @param {unknown} condition
 * @param {string} [message]
 * @returns {asserts condition}
 */
function assert(condition, message = "assertion failed") {
  if (!condition) throw new Error(message);
}

/**
 * @param {unknown} actual
 * @param {unknown} expected
 */
function equal(actual, expected) {
  assert(
    Object.is(actual, expected),
    `expected ${String(expected)}, got ${String(actual)}`,
  );
}

/**
 * Resolves to the rejection reason of `promise`; throws if it fulfills.
 *
 * @param {Promise<unknown>} promise
 * @returns {Promise<unknown>}
 */
async function rejects(promise) {
  return promise.then(
    () => {
      throw new Error("expected the promise to reject");
    },
    (error) => error,
  );
}

/**
 * @param {string} name
 * @param {() => unknown} fn
 * @param {string | false} [skip] Reason to skip, if any.
 */
async function test(name, fn, skip = false) {
  if (skip) {
    results.push({ name: `${name} (${skip})`, status: "skip" });
    return;
  }
  try {
    await fn();
    results.push({ name, status: "pass" });
  } catch (error) {
    results.push({
      name,
      status: "fail",
      error:
        error instanceof Error ? (error.stack ?? error.message) : String(error),
    });
  }
}

function fakeClock(start = 1_000_000) {
  let time = start;
  return {
    now: () => time,
    /** @param {number} ms */
    advance: (ms) => {
      time += ms;
    },
  };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

await test("module loads and exports the public API", () => {
  assert(typeof createCache === "function");
  assert(typeof memoize === "function");
  assert(typeof memoizeSync === "function");
  assert(createCache() instanceof Cache);
});

await test("set, get, has, peek, delete", () => {
  const cache = createCache();
  cache.set("a", 0);
  equal(cache.get("a"), 0);
  equal(cache.has("a"), true);
  equal(cache.peek("a"), 0);
  equal(cache.delete("a"), true);
  equal(cache.get("a"), undefined);
});

await test("getOrResolve deduplicates concurrent misses", async () => {
  const cache = createCache();
  let calls = 0;
  const resolver = async () => {
    calls++;
    await flush();
    return 42;
  };
  const values = await Promise.all([
    cache.getOrResolve("a", resolver),
    cache.getOrResolve("a", resolver),
  ]);
  equal(values[0], 42);
  equal(values[1], 42);
  equal(calls, 1);
});

await test("stale-while-revalidate", async () => {
  const clock = fakeClock();
  const cache = createCache({ freshFor: 10, maxAge: 100, now: clock.now });
  let next = 1;
  const resolver = () => next++;
  equal(await cache.getOrResolve("a", resolver), 1);
  clock.advance(10);
  equal(await cache.getOrResolve("a", resolver), 1);
  await flush();
  equal(cache.get("a"), 2);
  equal(cache.stats().revalidations, 1);
});

await test("stale-if-error keeps the stale value", async () => {
  const clock = fakeClock();
  /** @type {unknown[]} */
  const errors = [];
  const cache = createCache({
    freshFor: 10,
    now: clock.now,
    onError: (error) => errors.push(error),
  });
  cache.set("a", 1, { resolver: () => Promise.reject(new Error("down")) });
  clock.advance(10);
  equal(cache.get("a"), 1);
  await flush();
  equal(cache.get("a"), 1);
  equal(errors.length, 1);
});

await test("LRU eviction", () => {
  const cache = createCache({ maxEntries: 2 });
  cache.set("a", 1).set("b", 2);
  cache.get("a");
  cache.set("c", 3);
  equal(cache.has("b"), false);
  equal(cache.has("a"), true);
});

await test("resolverTimeout aborts with a TimeoutError", async () => {
  const cache = createCache({ resolverTimeout: 20 });
  /** @type {AbortSignal | undefined} */
  let received;
  const error = await rejects(
    cache.getOrResolve("a", ({ signal }) => {
      received = signal;
      return new Promise(() => {});
    }),
  );
  equal(/** @type {Error} */ (error).name, "TimeoutError");
  equal(received?.aborted, true);
});

await test("abortable fetch with the resolver signal", async () => {
  const cache = createCache();
  const html = await cache.getOrResolve("page", ({ signal }) =>
    fetch(location.href, { signal }).then((response) => response.text()),
  );
  assert(html.includes("cache-miyc browser test"));
});

await test("sync API", async () => {
  const clock = fakeClock();
  const cache = createCache({ freshFor: 10, now: clock.now });
  equal(
    cache.getOrResolveSync("a", () => 1),
    1,
  );
  clock.advance(10);
  equal(
    cache.getOrResolveSync("a", () => 2),
    1,
  );
  await flush();
  equal(cache.get("a"), 2);
  let threw = false;
  try {
    cache.getOrResolveSync("b", () => Promise.resolve(1));
  } catch (error) {
    threw = error instanceof TypeError;
  }
  assert(threw, "expected TypeError for promise resolver");
});

await test("memoize and memoizeSync", async () => {
  let calls = 0;
  const double = memoize(async (/** @type {number} */ n) => {
    calls++;
    return n * 2;
  });
  equal(await double(2), 4);
  equal(await double(2), 4);
  equal(calls, 1);
  const square = memoizeSync((/** @type {number} */ n) => n * n);
  equal(square(3), 9);
  equal(square.cache.get(3), 9);
});

await test("sweepInterval works without unref()", async () => {
  const cache = createCache({ maxAge: 1, sweepInterval: 5 });
  cache.set("a", 1);
  await new Promise((resolve) => setTimeout(resolve, 50));
  equal(cache.size, 0);
  cache.dispose();
});

await test(
  "Symbol.dispose",
  () => {
    const cache = createCache();
    cache.set("a", 1);
    cache[Symbol.dispose]();
    equal(cache.size, 0);
  },
  typeof Symbol.dispose !== "symbol" && "Symbol.dispose not supported",
);

await test(
  "dispose() without Symbol.dispose leaves no stray method",
  () => {
    assert(!("undefined" in Cache.prototype));
  },
  typeof Symbol.dispose === "symbol" && "Symbol.dispose supported",
);

await test(
  "Temporal.Duration as duration",
  () => {
    const { Duration } = /** @type {any} */ (globalThis).Temporal;
    const clock = fakeClock();
    const cache = createCache({
      maxAge: Duration.from({ seconds: 1 }),
      now: clock.now,
    });
    cache.set("a", 1);
    clock.advance(999);
    equal(cache.get("a"), 1);
    clock.advance(1);
    equal(cache.get("a"), undefined);
  },
  typeof (/** @type {any} */ (globalThis).Temporal) === "undefined" &&
    "Temporal not supported",
);

await test("debug logging via console.debug", () => {
  const original = console.debug;
  /** @type {unknown[]} */
  const logged = [];
  console.debug = (message) => logged.push(message);
  try {
    createCache({ debug: true, name: "browser" });
  } finally {
    console.debug = original;
  }
  assert(String(logged[0]).startsWith("[cache-miyc:browser] "));
});

// Render results
const failed = results.filter((result) => result.status === "fail").length;
const passed = results.filter((result) => result.status === "pass").length;
const skipped = results.filter((result) => result.status === "skip").length;
document.getElementById("env").textContent = navigator.userAgent;
const summary = document.getElementById("summary");
summary.textContent = `${passed} passed, ${failed} failed, ${skipped} skipped`;
summary.className = failed ? "fail" : "pass";
const list = document.getElementById("results");
for (const result of results) {
  const item = document.createElement("li");
  item.className = result.status;
  item.textContent = `${result.status.toUpperCase()} ${result.name}`;
  if (result.error) {
    const pre = document.createElement("pre");
    pre.textContent = result.error;
    item.append(pre);
  }
  list.append(item);
}
Object.assign(window, {
  testResults: { passed, failed, skipped, results, done: true },
});
