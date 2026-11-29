import { it } from "node:test";
import assert from "node:assert/strict";
import * as api from "../src/index.mjs";

it("exports exactly the public API", () => {
  assert.deepEqual(Object.keys(api).sort(), [
    "Cache",
    "createCache",
    "memoize",
    "memoizeSync",
  ]);
});
