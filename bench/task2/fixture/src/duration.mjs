/**
 * Convert a duration string to whole seconds.
 *
 * Format: one or more parts "<integer><unit>" with units d (86400 s), h (3600 s), m (60 s), s (1 s).
 * Units are lowercase, appear at most once, and in the order d, h, m, s. Parts have no spaces
 * between them. Leading and trailing whitespace is ignored. Examples: "90s" -> 90, "1h30m" -> 5400.
 * Anything else (empty string, no unit, unknown unit, decimals, negatives, repeated or
 * out-of-order units) throws a RangeError. A non-string argument throws a TypeError.
 *
 * @param {string} input
 * @returns {number}
 */
export function parseDuration(input) {
  throw new Error("not implemented");
}
