#!/usr/bin/env bun
/**
 * Publish a generated per-entity JSON tree (the public API, the tooltip JSON) to R2,
 * sending only the files whose CONTENT changed. CI runs it from deploy.yml.
 *
 *   bun scripts/sync-json.mjs <dir> <prefix> [--dry-run] [--concurrency 64] [--budget 600]
 *
 * It replaces `aws s3 sync --size-only`, which was wrong as well as slow. A file whose
 * content changed at the same length was skipped, and that included manifest.json -- so
 * the "is R2 already current?" check in front of it never matched, every deploy spent
 * ~80s per tree listing 74k keys to upload nothing, and the public API served July's data
 * in December.
 *
 *  - Changed = the local MD5 differs from the object's ETag, which for a single PUT is the
 *    MD5 of its bytes. The bucket is the index, so there is no state to drift.
 *  - manifest.json goes LAST, after everything else succeeded. A matching manifest
 *    therefore means a complete tree, and the next run is one HEAD-sized request.
 *  - An interrupted run (cancelled deploy, spent --budget, failed PUTs) leaves the old
 *    manifest in place and the next run continues with what is still missing.
 *
 * Deletes what the build no longer produces, under <prefix>/<local subdir>/ only. That is
 * safe HERE because these trees are regenerated from the DB; never point this at the asset
 * sets in lib/assets.mjs, where R2 is the only copy.
 */
import { createHash } from "node:crypto";
import { readdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { r2FromEnv } from "./lib/r2.mjs";

const SYNCABLE = ["api", "tt"];
const argv = process.argv.slice(2);
const optOf = (n) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv.splice(i, 2)[1] : null; };
const CONCURRENCY = Number(optOf("concurrency")) || 64;   // see publish-assets.mjs for the measurement
const BUDGET = Number(optOf("budget")) || Infinity;       // seconds of uploading before leaving the rest
const DRY = argv.includes("--dry-run");
const [dir, prefix] = argv.filter((a) => !a.startsWith("--"));
if (!dir || !SYNCABLE.includes(prefix)) {
  console.error(`usage: sync-json.mjs <dir> <${SYNCABLE.join("|")}> [--dry-run] [--concurrency N] [--budget SECONDS]`);
  process.exit(1);
}

const started = Date.now();
const secs = () => (Date.now() - started) / 1000;
const md5 = (buf) => createHash("md5").update(buf).digest("hex");
const r2 = r2FromEnv();
const META = { contentType: "application/json", cacheControl: "public,max-age=86400" };

async function pool(items, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, async () => {
    while (i < items.length) await fn(items[i++]);
  }));
}

let throttled = 0;
async function retry(fn) {
  for (let attempt = 1; ; attempt++) {
    try { return await fn(); } catch (e) {
      const limited = /\b(429|503)\b/.test(e.message);
      if (limited) throttled++;
      if (attempt === 5 || /-> 40[0134] /.test(e.message)) throw e;   // a bad token won't get better
      await new Promise((r) => setTimeout(r, (limited ? 500 : 200) * 2 ** (attempt - 1) + Math.random() * 100));
    }
  }
}

const manifest = await readFile(join(dir, "manifest.json"));
const manifestKey = `${prefix}/manifest.json`;
if ((await retry(() => r2.list(manifestKey))).get(manifestKey) === md5(manifest)) {
  console.log(`${prefix}: unchanged, nothing to do (${secs().toFixed(1)}s)`);
  process.exit(0);
}

// Local tree and remote listing at the same time. The listing is split by the id's first
// digit because S3 pages are sequential: 74 pages in one chain is what cost the minute.
const subdirs = readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
const files = subdirs.flatMap((d) => readdirSync(join(dir, d)).map((f) => `${d}/${f}`));
const local = new Map(), remote = new Map();
await Promise.all([
  pool(files, async (f) => { local.set(`${prefix}/${f}`, { path: join(dir, f), md5: md5(await readFile(join(dir, f))) }); }),
  pool(subdirs.flatMap((d) => [..."0123456789"].map((n) => `${prefix}/${d}/${n}`)), async (p) => {
    for (const [k, etag] of await retry(() => r2.list(p))) remote.set(k, etag);
  }),
]);
const changed = [...local.keys()].filter((k) => remote.get(k) !== local.get(k).md5);
const gone = [...remote.keys()].filter((k) => !local.has(k));
console.log(`${prefix}: ${local.size} local, ${remote.size} on R2 -> ${changed.length} to upload, ${gone.length} to delete (${secs().toFixed(1)}s)`);

// A build that lost most of its rows is a broken build, not a big cleanup.
if (gone.length > 1000 && gone.length > remote.size / 10) {
  console.error(`refusing to delete ${gone.length} of ${remote.size} objects -- is ${dir} complete?`);
  process.exit(1);
}
if (DRY) process.exit(0);

const t0 = Date.now();
let sent = 0, skipped = 0;
const failures = [];
const attempt = async (k, fn) => {
  if ((Date.now() - t0) / 1000 > BUDGET) { skipped++; return; }
  try { await retry(fn); if (++sent % 5000 === 0) console.log(`  ${sent}/${changed.length + gone.length}`); }
  catch (e) { failures.push(e.message); }
};
await pool(changed, (k) => attempt(k, async () => r2.put(k, await readFile(local.get(k).path), META)));
await pool(gone, (k) => attempt(k, () => r2.delete(k)));

const took = (Date.now() - t0) / 1000;
console.log(`${prefix}: ${sent} done in ${took.toFixed(1)}s (${(sent / Math.max(took, 0.001)).toFixed(0)}/s)${throttled ? `, ${throttled} throttled and retried` : ""}`);
if (failures.length) {
  console.error(`${failures.length} FAILED, manifest not updated; the next run retries them:\n${failures.slice(0, 5).join("\n")}`);
  process.exit(1);
}
if (skipped) {
  console.log(`::warning::${prefix}: ${skipped} files left after the ${BUDGET}s budget; the next deploy continues with them`);
  process.exit(0);
}
await retry(() => r2.put(manifestKey, manifest, META));
console.log(`${prefix}: complete (${secs().toFixed(1)}s)`);
