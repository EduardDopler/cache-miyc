/**
 * Any object with a `Temporal.Duration`-compatible `total()` method.
 * Typed structurally, so neither Temporal support nor its type definitions are required.
 *
 * @typedef {{ total(options: { unit: "milliseconds" }): number }} DurationLike
 */

/**
 * A duration in milliseconds, or a `Temporal.Duration`.
 *
 * @typedef {number | DurationLike} Duration
 */

/**
 * Converts a duration option to milliseconds.
 *
 * @param {unknown} value
 * @param {string} name Option name, used in error messages.
 * @returns {number | undefined} `undefined` if `value` is `undefined`.
 * @throws {TypeError} If `value` is neither a number nor a duration object.
 * @throws {RangeError} If `value` is negative, NaN or uses calendar units.
 */
export function toMs(value, name) {
  if (value === undefined) return undefined;

  let ms;
  if (typeof value === "number") {
    ms = value;
  } else if (isDurationLike(value)) {
    try {
      ms = value.total({ unit: "milliseconds" });
    } catch (cause) {
      throw new RangeError(
        `${name}: only durations without calendar units (years, months, weeks) are supported`,
        { cause },
      );
    }
  } else {
    throw new TypeError(
      `${name} must be a number of milliseconds or a Temporal.Duration`,
    );
  }

  if (typeof ms !== "number" || Number.isNaN(ms) || ms < 0) {
    throw new RangeError(`${name} must be a non-negative number`);
  }
  return ms;
}

/**
 * @param {unknown} value
 * @returns {value is DurationLike}
 */
function isDurationLike(value) {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (/** @type {{ total?: unknown }} */ (value).total) === "function"
  );
}
