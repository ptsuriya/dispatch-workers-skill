/**
 * Compare two semantic versions: returns -1, 0 or 1.
 * Format MAJOR.MINOR.PATCH with optional "-prerelease" and "+build". Numbers have no leading zeros
 * (0 is fine). Prerelease is dot-separated identifiers [0-9A-Za-z-], numeric identifiers without
 * leading zeros. Build metadata is ignored in the comparison.
 * Order: compare major, minor, patch numerically. A version with a prerelease is lower than the same
 * version without one. Prereleases compare identifier by identifier: numeric ones numerically,
 * alphanumeric ones by plain string order, numeric lower than alphanumeric; if all shared identifiers
 * are equal, the one with fewer identifiers is lower.
 * Invalid input or non-string throws RangeError (TypeError for non-string).
 */
export function compare(a, b) {
  throw new Error("not implemented");
}
