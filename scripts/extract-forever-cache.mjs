#!/usr/bin/env bun
// LOCAL: the items WoW: Forever's client files do not contain -> scripts/data/forever-items.json.
//
//   bun scripts/extract-forever-cache.mjs            FOREVER_CLIENT overrides the client folder
//
// Blizzard ships about 40% of Forever's items without a name or stats and has the server send
// them as HOTFIXES when a character logs in; the client keeps them in Cache/ADB/<locale>/
// DBCache.bin. That includes every drop of the new dungeons. No public address offers them for
// download (see fetch-forever.mjs), so they are committed. To refresh after a patch: log in
// with a character, quit the game, run this, commit the file.
//
// Only ItemSparse is taken. The cache also holds spells and effects, but those are complete in
// the client's own tables. The records are merged over the committed ones, so an item another
// session saw is not lost; an item the client files have by now is dropped from the file.
//
// The decoder is checked on every run: records that exist in the client's table too must come
// out identical, field by field.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readCsv } from "./lib/csv.mjs";
import { dbdLayout, decodeRecord, eachHotfix } from "./lib/db2defs.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIR = process.env.FOREVER_DIR || join(ROOT, ".cache", "forever");
const CLIENT = process.env.FOREVER_CLIENT || "F:/Game/World of Warcraft/_forever_";
const OUT = join(ROOT, "scripts", "data", "forever-items.json");
const ITEM_SPARSE = 0x919be54e; // the table's name, hashed

const cache = join(CLIENT, "Cache", "ADB", "enUS", "DBCache.bin");
if (!existsSync(cache)) throw new Error(`no hotfix cache at ${cache} -- log in once, or set FOREVER_CLIENT`);
const { build } = JSON.parse(readFileSync(join(DIR, "source.json"), "utf8"));
const defs = await fetch("https://raw.githubusercontent.com/wowdev/WoWDBDefs/master/definitions/ItemSparse.dbd");
if (!defs.ok) throw new Error(`WoWDBDefs: HTTP ${defs.status}`);

const found = new Map(); // id -> newest record
const head = eachHotfix(readFileSync(cache), (r) => {
  if (r.tableHash !== ITEM_SPARSE || r.status !== 1 || !r.data.length) return;
  if (!(found.get(r.id)?.push > r.push)) found.set(r.id, r);
});
const layout = dbdLayout(await defs.text(), `${build.split(".").slice(0, 3).join(".")}.${head.build}`);
if (!layout) throw new Error(`WoWDBDefs does not know build ${head.build} yet`);

const { cols, rows } = readCsv(readFileSync(join(DIR, "db2", "ItemSparse.csv"), "utf8"));
const client = new Map(rows.map((r) => [+r[cols.get("ID")], r]));
const near = (a, b) => (typeof a === "string" ? a.replace(/\r/g, "") === b.replace(/\r/g, "") : Math.abs(a - +b) <= 1e-3 * Math.max(1, Math.abs(a)));

const old = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")).items : {};
const items = Object.fromEntries(Object.entries(old).filter(([id]) => !client.has(+id)));
let same = 0, differ = 0, added = 0;
for (const [id, r] of found) {
  const rec = decodeRecord(r.data, layout, id);
  if (!rec) throw new Error(`item ${id}: the record does not fit the layout of build ${head.build}`);
  const c = client.get(id);
  if (c) { if ([...cols].every(([n, i]) => rec[n] === undefined || near(rec[n], c[i]))) same++; else differ++; continue; }
  if (!items[id]) added++;
  // Most of the ~110 columns are 0 on any one item: keep the ones that say something.
  items[id] = Object.fromEntries(Object.entries(rec).filter(([k, v]) => k !== "ID" && v !== 0 && v !== "").map(([k, v]) => [k, typeof v === "number" && !Number.isInteger(v) ? +v.toPrecision(7) : v]));
}
// A few records can really be newer than the client's; more than that is a wrong layout.
if (differ > same * 0.05) throw new Error(`${differ} of ${same + differ} known items decode differently from the client's table`);
const lines = Object.entries(items).sort((a, b) => a[0] - b[0]).map(([id, v]) => `${JSON.stringify(id)}:${JSON.stringify(v)}`);
writeFileSync(OUT, `{"build":${JSON.stringify(head.build)},"items":{\n${lines.join(",\n")}\n}}\n`);
console.log(`${lines.length} items the client lacks (${added} new to the file); checked ${same} known ones, ${differ} differ\n  -> ${OUT}`);
