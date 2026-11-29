import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { toMs } from "../src/duration.mjs";
import { createCache } from "../src/index.mjs";
import { fakeClock } from "./helpers.mjs";

const hasTemporal = typeof globalThis.Temporal !== "undefined";

describe("toMs", () => {
  it("passes numbers and undefined through", () => {
    assert.equal(toMs(0, "x"), 0);
    assert.equal(toMs(1500, "x"), 1500);
    assert.equal(toMs(Infinity, "x"), Infinity);
    assert.equal(toMs(undefined, "x"), undefined);
  });

  it("rejects negative numbers and NaN", () => {
    assert.throws(() => toMs(-1, "maxAge"), {
      name: "RangeError",
      message: /maxAge/,
    });
    assert.throws(() => toMs(NaN, "maxAge"), RangeError);
  });

  it("rejects other types", () => {
    for (const value of ["1000", null, true, {}, () => 1]) {
      assert.throws(() => toMs(value, "maxAge"), TypeError);
    }
  });

  it("accepts objects with a Temporal.Duration-like total() method", () => {
    const duration = {
      total: (/** @type {{ unit: string }} */ options) => {
        assert.deepEqual(options, { unit: "milliseconds" });
        return 2500;
      },
    };
    assert.equal(toMs(duration, "x"), 2500);
  });

  it("wraps errors from total() in a RangeError", () => {
    const cause = new RangeError("needs relativeTo");
    const duration = {
      total: () => {
        throw cause;
      },
    };
    assert.throws(() => toMs(duration, "maxAge"), {
      name: "RangeError",
      message: /calendar units/,
      cause,
    });
  });

  it("rejects negative durations", () => {
    assert.throws(() => toMs({ total: () => -1 }, "x"), RangeError);
  });
});

describe("Temporal.Duration", { skip: !hasTemporal && "no Temporal" }, () => {
  it("converts time-based durations", () => {
    const { Duration } = globalThis.Temporal;
    assert.equal(toMs(Duration.from({ minutes: 5 }), "x"), 300_000);
    assert.equal(toMs(Duration.from({ days: 1 }), "x"), 86_400_000);
  });

  it("rejects calendar units", () => {
    const { Duration } = globalThis.Temporal;
    assert.throws(() => toMs(Duration.from({ months: 1 }), "x"), RangeError);
    assert.throws(() => toMs(Duration.from({ weeks: 1 }), "x"), RangeError);
  });

  it("works as cache option", () => {
    const { Duration } = globalThis.Temporal;
    const clock = fakeClock();
    const cache = createCache({
      maxAge: Duration.from({ seconds: 1 }),
      now: clock.now,
    });
    cache.set("a", 1, { maxAge: Duration.from({ seconds: 2 }) });
    clock.advance(1999);
    assert.equal(cache.get("a"), 1);
    clock.advance(1);
    assert.equal(cache.get("a"), undefined);
  });
});
