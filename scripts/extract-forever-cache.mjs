#!/usr/bin/env bun
// LOCAL: what WoW: Forever's game server sends on top of the client files ->
//   scripts/data/forever-items.json      items the client files do not contain at all
//   scripts/data/forever-hotfixes.json   what the server changed in tables the client does have
//
//   bun scripts/extract-forever-cache.mjs            FOREVER_CLIENT overrides the client folder
//
// Blizzard ships about 40% of Forever's items without a name or stats and has the server send
// them as HOTFIXES when a character logs in; the client keeps them in Cache/ADB/<locale>/
// DBCache.bin. That includes every drop of the new dungeons. Balance changes between two
// patches come the same way, and the build number does not move for them, so nothing that
// watches builds can see one. No public address offers them for download (see
// fetch-forever.mjs), so they are committed. To refresh: log in with a character, quit the
// game, run this, commit both files; the push to main rebuilds the dataset.
//
// Records are merged over the committed ones, so what another session saw is not lost; what
// the client files say themselves by now is dropped.
//
// The decoder is checked on every run: nearly all records that exist in the client's table
// too must come out identical, field by field.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readCsv } from "./lib/csv.mjs";
import { dbdLayout, decodeRecord, eachHotfix } from "./lib/db2defs.mjs";
import { sameValue } from "./lib/forever-client.mjs";
import { TABLES } from "./lib/forever-tables.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIR = process.env.FOREVER_DIR || join(ROOT, ".cache", "forever");
const CLIENT = process.env.FOREVER_CLIENT || "F:/Game/World of Warcraft/_forever_";
const ITEMS = join(ROOT, "scripts", "data", "forever-items.json");
const HOTFIXES = join(ROOT, "scripts", "data", "forever-hotfixes.json");
const DEFS = "https://raw.githubusercontent.com/wowdev/WoWDBDefs/master";
const VALID = 1; // the other states take a record back or say that it is not public

const cache = join(CLIENT, "Cache", "ADB", "enUS", "DBCache.bin");
if (!existsSync(cache)) throw new Error(`no hotfix cache at ${cache} -- log in once, or set FOREVER_CLIENT`);
const { build } = JSON.parse(readFileSync(join(DIR, "source.json"), "utf8"));
const get = async (path) => { const r = await fetch(`${DEFS}/${path}`); if (!r.ok) throw new Error(`WoWDBDefs ${path}: HTTP ${r.status}`); return r; };
const old = (file, key) => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8"))[key] : {});
const tidy = (v) => (typeof v === "number" && !Number.isInteger(v) ? +v.toPrecision(7) : v);

const tableOf = new Map((await (await get("manifest.json")).json()).filter((t) => t.tableHash).map((t) => [parseInt(t.tableHash, 16) >>> 0, t.tableName]));
const found = new Map(TABLES.map((t) => [t, new Map()])); // table -> id -> newest record
const head = eachHotfix(readFileSync(cache), (r) => {
  const of = found.get(tableOf.get(r.tableHash));
  if (of && !(of.get(r.id)?.push > r.push)) of.set(r.id, r);
});
// Against another build's tables, that build's own changes would pass for hotfixes.
if (!build.endsWith(`.${head.build}`)) throw new Error(`the game last ran as build ${head.build}, the tables in ${DIR} are of ${build} -- fetch-forever.mjs gets the newest, or log in once more`);

const used = [...found].filter(([t, of]) => of.size && existsSync(join(DIR, "db2", `${t}.csv`)));
const defs = new Map(await Promise.all(used.map(async ([t]) => [t, await (await get(`definitions/${t}.dbd`)).text()])));
let items = old(ITEMS, "items");
const before = old(HOTFIXES, "tables"), tables = {};
let same = 0;
for (const [t, of] of used) {
  const layout = dbdLayout(defs.get(t), build);
  if (!layout) throw new Error(`WoWDBDefs does not know ${t} of build ${build} yet`);
  const { cols, rows } = readCsv(readFileSync(join(DIR, "db2", `${t}.csv`), "utf8"));
  const client = new Map(rows.map((r) => [+r[cols.get("ID")], r]));
  // From earlier sessions: only what the client still has not caught up with.
  const changed = Object.fromEntries(Object.entries(before[t]?.changed || {}).filter(([id, fix]) => client.has(+id) && Object.entries(fix).some(([c, [was]]) => cols.has(c) && sameValue(was, client.get(+id)[cols.get(c)]))));
  const added = Object.fromEntries(Object.entries(before[t]?.added || {}).filter(([id]) => !client.has(+id)));
  const isItem = t === "ItemSparse";
  if (isItem) items = Object.fromEntries(Object.entries(items).filter(([id]) => !client.has(+id)));
  let equal = 0, differ = 0, fresh = 0;
  for (const [id, r] of of) {
    if (r.status !== VALID || !r.data.length) continue;
    const rec = decodeRecord(r.data, layout, id), c = client.get(id);
    if (!rec) throw new Error(`${t} ${id}: the record does not fit the layout of build ${head.build}`);
    if (c) {
      const fix = [...cols].filter(([n, i]) => rec[n] !== undefined && !sameValue(rec[n], c[i])).map(([n, i]) => [n, [typeof rec[n] === "string" ? c[i] : +c[i], tidy(rec[n])]]);
      if (fix.length) { differ++; changed[id] = Object.fromEntries(fix); } else { equal++; delete changed[id]; }
    } else if (isItem) {
      if (!items[id]) fresh++;
      // Most of the ~110 columns are 0 on any one item: keep the ones that say something.
      items[id] = Object.fromEntries(Object.entries(rec).filter(([k, v]) => k !== "ID" && v !== 0 && v !== "").map(([k, v]) => [k, tidy(v)]));
    } else {
      fresh++;
      added[id] = Object.fromEntries(Object.entries(rec).filter(([k]) => k !== "ID" && cols.has(k)).map(([k, v]) => [k, tidy(v)]));
    }
  }
  // A hotfix touches a few records; a wrong layout nearly all of them.
  if (differ > Math.max(10, equal * 0.05)) throw new Error(`${t}: ${differ} of ${equal + differ} known records decode differently from the client's table`);
  same += equal;
  const out = { ...(Object.keys(changed).length && { changed }), ...(Object.keys(added).length && { added }) };
  if (Object.keys(out).length) tables[t] = out;
  if (differ || fresh) console.log(`  ${t}: ${differ} changed, ${fresh} new`);
}

const byId = (o) => Object.entries(o).sort((a, b) => a[0] - b[0]).map(([id, v]) => `${JSON.stringify(id)}:${JSON.stringify(v)}`).join(",\n");
writeFileSync(ITEMS, `{"build":${head.build},"items":{\n${byId(items)}\n}}\n`);
writeFileSync(HOTFIXES, `{"build":${head.build},"tables":{\n${Object.entries(tables).map(([t, kinds]) => `${JSON.stringify(t)}:{${Object.entries(kinds).map(([k, o]) => `${JSON.stringify(k)}:{\n${byId(o)}\n}`).join(",")}}`).join(",\n")}\n}}\n`);
console.log(`build ${head.build}: ${Object.keys(items).length} items the client lacks, hotfixes to ${Object.keys(tables).length} tables; checked against ${same} records that did not change\n  -> ${ITEMS}\n  -> ${HOTFIXES}`);
