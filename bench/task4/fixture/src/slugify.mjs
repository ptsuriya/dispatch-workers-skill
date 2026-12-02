/**
 * URL slug from text.
 * - Non-string input throws TypeError.
 * - Remove accents (decompose with NFD and drop combining marks), lowercase.
 * - Every run of characters outside a-z and 0-9 becomes a single "-".
 * - No leading or trailing "-". Empty result is "".
 * - Optional `max` (positive integer): cut the slug to at most `max` characters, then drop a trailing "-".
 */
export function slugify(text, max) {
  throw new Error("not implemented");
}
