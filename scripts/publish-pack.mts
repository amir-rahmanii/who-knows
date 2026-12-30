// Operator-only. Needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the shell, never in web assets.
// usage: node scripts/publish-pack.mts <pack.json> [--apply] [--review <name>] [--retire <version>]
import { readFileSync } from "node:fs";
import { lintPack } from "../lib/content/pack.ts";

const args = process.argv.slice(2);
const file = args.find((a) => a.endsWith(".json"));
const apply = args.includes("--apply");
const flag = (n: string) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined);
const reviewer = flag("--review");
const retire = flag("--retire");

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

async function rpc(fn: string, body: unknown) {
  if (!url || !key) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required");
  const res = await fetch(`${url}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${fn} failed (${res.status}): ${text}`);
  return JSON.parse(text);
}

if (retire) {
  if (!apply) console.log(`dry run: would retire all pack versions = ${retire}`);
  else console.log(`retired ${await rpc("retire_pack_version", { p_version: Number(retire) })} rows`);
  process.exit(0);
}
if (!file) {
  console.error("usage: node scripts/publish-pack.mts <pack.json> [--apply] [--review <name>] [--retire <version>]");
  process.exit(2);
}
const pack = JSON.parse(readFileSync(file, "utf8"));
const issues = lintPack(pack);
if (issues.length) {
  for (const i of issues) console.error(`${i.where}: ${i.message}`);
  process.exit(1);
}
if (!apply) {
  console.log(
    `dry run ok: ${pack.questions.length} questions pass lint. Add --apply to import${reviewer ? " and publish" : " as drafts"}.`,
  );
  process.exit(0);
}
console.log(await rpc("import_pack", { p_pack: pack, p_publish: Boolean(reviewer), p_reviewer: reviewer ?? null }));
