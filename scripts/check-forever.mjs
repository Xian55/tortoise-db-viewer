#!/usr/bin/env bun
// Is the WoW: Forever database fit to replace the one that is live? It is rebuilt without
// anybody looking (deploy-forever.yml), from a client that changes under us, so a build that
// lost something has to stop here rather than reach the site.
//
//   bun scripts/check-forever.mjs [--before <counts.json of the live one>]
//
// 1. Numbers Blizzard's own armory shows for items (2026-12): the client says "36% of the
//    budget" and lib/forever-items.mjs does the sums, so a change of its rules shows here
//    first. A few may be rebalanced by a patch; most of them at once is our mistake.
// 2. Nothing may be missing or have shrunk by a tenth against the live one.
// Writes counts.json beside the database, for the next run to compare with.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { openDatabase } from "./lib/sqlite.mjs";

const DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "public", process.env.DATA_SUBDIR || "data-forever");
const at = process.argv.indexOf("--before");
const db = await openDatabase(join(DIR, "tortoise.sqlite"));
const one = (sql) => Object.values(db.prepare(sql).get())[0];
const wrong = [];

// ---- 1. the armory ----
const ARMORY = {
  280062: "Cloak of the Fleshborer | int 6 agi 6 str 6 sta 6 spi 6 armor 43",
  16666: "Vest of Elements | int 20 sta 13 sp 23 spPen 2 armor 370",
  13070: "Sapphiron's Scale Boots | agi 9 str 14 sta 14 armor 417",
  226975: "Soulforge Gauntlets | int 10 str 9 sta 10 crit 14 sp 9 armor 393",
  12587: "Eye of Rend | str 15 sta 17 hit 5 crit 21 armor 143",
  272406: "Channeler's Ring | int 14 hit 10 sp 9",
  270275: "Cleansed Vilebranch Medallion | hit 7",
  16728: "Lightforge Legplates | int 12 agi 9 str 20 sta 14 mp5 3 armor 557",
  18205: "Eskhandar's Collar | sta 12 crit 14 ap 22 apHumanoid 27",
  18103: "Band of Rumination | crit 14 mp5 5",
  12927: "Truestrike Shoulders | sta 10 hit 15 ap 24 armor 129",
  226971: "Soulforge Belt | int 11 str 10 sta 11 hit 10 sp 8 armor 380",
  279494: "Vambraces of Echoing Stone | int 7 sta 8 crit 14 sp 23 armor 208",
  12583: "Blackhand Doomsaw | dmg_min1 151 dmg_max1 227",
};
let right = 0;
const off = [];
for (const [id, line] of Object.entries(ARMORY)) {
  const [name, stats] = line.split(" | ");
  const it = db.prepare("SELECT name, dmg_min1, dmg_max1 FROM items WHERE entry = ?").get(+id) || {};
  const have = { ...it, ...Object.fromEntries(db.prepare("SELECT stat, value FROM item_stats WHERE item = ?").all(+id).map((r) => [r.stat, r.value])) };
  const bad = [...stats.matchAll(/(\w+) (\d+)/g)].filter(([, k, v]) => Math.round(have[k] ?? 0) !== +v).map(([, k, v]) => `${k} ${v}, here ${have[k] ?? "none"}`);
  if (it.name === name && !bad.length) right++; else off.push(`${name}: ${it.name === name ? bad.join("; ") : `here "${it.name}"`}`);
}
const asked = Object.keys(ARMORY).length;
console.log(`armory: ${right} of ${asked} items carry Blizzard's numbers${off.map((l) => `\n  ${l}`).join("")}`);
if (right < asked * 0.7) wrong.push(`only ${right} of ${asked} armory items are right`);

// ---- 2. what is in it ----
const COUNTED = { // table (or a part of one) -> the least that makes sense at all
  items: 20000, creatures: 12000, gameobjects: 5000, quests: 5000, spells: 20000, drops: 250000, spawn_points: 100000, npc_vendor: 10000,
  item_sets: 100, zones: 40, factions: 40, item_stats: 20000, spell_creates: 1200, races: 10, race_class: 40, race_spell: 40, class_spell: 1000, talent_trees: 1, pet_families: 10,
  "items WHERE display_id IN (SELECT ID FROM item_display_info WHERE icon <> '')": 18000,
  "quests WHERE xp > 0": 3000,
  "creatures WHERE custom = 1": 3000,
  "items WHERE custom = 1": 5000,
};
const before = at > 0 && existsSync(process.argv[at + 1]) ? JSON.parse(readFileSync(process.argv[at + 1], "utf8")) : {};
const counts = {};
for (const [what, least] of Object.entries(COUNTED)) {
  const n = counts[what] = one(`SELECT count(*) FROM ${what}`), was = before[what];
  console.log(`${String(n).padStart(8)}  ${what}${was === undefined || was === n ? "" : `  (${n > was ? "+" : ""}${n - was})`}`);
  if (n < least) wrong.push(`${what}: ${n}, expected at least ${least}`);
  else if (was && n < was * 0.9) wrong.push(`${what}: ${n}, was ${was}`);
}

if (wrong.length) { console.error(`\nNOT FIT TO PUBLISH\n  ${wrong.join("\n  ")}`); process.exit(1); }
writeFileSync(join(DIR, "counts.json"), JSON.stringify(counts) + "\n");
console.log("fit to publish");
