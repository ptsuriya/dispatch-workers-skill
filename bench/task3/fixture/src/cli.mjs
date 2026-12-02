import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { price } from "./cart.mjs";
import { receiptLines } from "./format.mjs";

export function main(argv, { now = new Date(), readFile = (p) => readFileSync(p, "utf8") } = {}) {
  const [file] = argv;
  if (!file) return { code: 1, out: [], err: "usage: cli.mjs cart.json" };
  const items = JSON.parse(readFile(file));
  return { code: 0, out: receiptLines(price(items)), err: "" };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const r = main(process.argv.slice(2));
  if (r.out.length) console.log(r.out.join("\n"));
  if (r.err) console.error(r.err);
  process.exitCode = r.code;
}
