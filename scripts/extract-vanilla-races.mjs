// What races were in plain 1.12: who could play what, and each racial's text. The race pages
// say "New" / "Changed" / "Removed" against it. LOCAL: build the vanilla dataset first
// (SQL_SOURCE=cmangos DATA_SUBDIR=data-vanilla-cmangos bun scripts/build-db.mjs), then run this
// and commit scripts/data/vanilla-races.json. Re-run when lib/spelltext.mjs words a text
// differently, or an unchanged racial reads as changed.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { openDatabase } from "./lib/sqlite.mjs";
import { resolveSpellText } from "../src/render.js";

const root = new URL("..", import.meta.url);
const db = await openDatabase(fileURLToPath(new URL("public/data-vanilla-cmangos/tortoise.sqlite", root)));
const classes = {}, racials = {};
for (const r of db.prepare(`SELECT race, class FROM race_class ORDER BY race, class`).all()) (classes[r.race] ||= []).push(r.class);
for (const r of db.prepare(`SELECT r.race, s.* FROM race_spell r JOIN spells s ON s.entry = r.spell WHERE r.kind = 'racial' ORDER BY r.race, s.entry`).all()) {
  (racials[r.race] ||= []).push({ id: r.entry, name: r.name, text: resolveSpellText(r.description, r), cd: Math.max(r.cooldown_ms || 0, r.cat_cooldown_ms || 0) });
}
writeFileSync(new URL("scripts/data/vanilla-races.json", root), `${JSON.stringify({ classes, racials }, null, 1)}\n`);
console.log(`${Object.keys(classes).length} races, ${Object.values(racials).flat().length} racials`);
