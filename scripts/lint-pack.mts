import { existsSync, readFileSync } from "node:fs";
import { lintPack } from "../lib/content/pack.ts";

const files = process.argv.slice(2);
if (files.length === 0) {
  console.error("usage: node scripts/lint-pack.mts <pack.json>...");
  process.exit(2);
}
// Packs are local and untracked, so an unmatched glob (as in CI) is not an error.
if (files.length === 1 && files[0].includes("*") && !existsSync(files[0])) {
  console.log("no local packs to lint");
  process.exit(0);
}
let failed = false;
for (const file of files) {
  const issues = lintPack(JSON.parse(readFileSync(file, "utf8")));
  if (issues.length === 0) console.log(`${file}: ok`);
  else {
    failed = true;
    for (const i of issues) console.error(`${file}: ${i.where}: ${i.message}`);
  }
}
process.exit(failed ? 1 : 0);
