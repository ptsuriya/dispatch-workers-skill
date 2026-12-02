/**
 * Run-length coding of strings that contain no digits.
 * encode("aaabcc") === "3a1b2c"; encode("") === "".
 * decode("3a1b2c") === "aaabcc"; decode("") === "".
 * encode throws RangeError if the input contains a digit; non-string input throws TypeError.
 * decode accepts only repeated "<count><char>" pairs, count a positive integer without leading
 * zeros, char any non-digit; anything else throws RangeError. Non-string throws TypeError.
 */
export function encode(text) {
  throw new Error("not implemented");
}
export function decode(coded) {
  throw new Error("not implemented");
}
