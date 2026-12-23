#!/usr/bin/env bun
// Downloads everything the WoW: Forever dataset is built from, into one folder.
//
//   bun scripts/fetch-forever.mjs                     newest game build + newest QuestieDB
//   bun scripts/fetch-forever.mjs --check             print the versions as JSON, download nothing
//   bun scripts/fetch-forever.mjs --build 1.60.1.71619 --questie v1.1.16
//
// Sources:
//   wago.tools   the game client's own tables (DB2) as CSV. Its robots.txt and llms.txt allow
//                /api/ and /db2/<Table>/csv and nothing else, so nothing else is asked for --
//                in particular not /hotfixes, which is why the items the game server sends as
//                hotfixes come from a committed extract (scripts/extract-forever-cache.mjs).
//   QuestieDB    quests, NPCs, objects, spawns and who drops what (GitHub release; licence: see NOTICE.md).
//
// A table already in the folder for the same build is kept: wago asks callers to reuse an
// export rather than request it again.

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? null : process.argv[i + 1]; };
const OUT = arg("out") || process.env.FOREVER_DIR || join(ROOT, ".cache", "forever");
const WAGO = "https://wago.tools", QUESTIE = "Questie/QuestieDB";

export const TABLES = [
  // items
  "Item", "ItemSparse", "ItemEffect", "ItemXItemEffect", "ItemSet", "ItemSetSpell",
  "ItemModifiedAppearance", "ItemAppearance", "ItemLimitCategory",
  "ItemXBonusTree", "ItemBonusTreeNode", "ItemBonus", "ItemNameDescription", // "of the Bear" and the like
  // what an item's budget comes to (lib/forever-items.mjs)
  "RandPropPoints", "ItemArmorQuality", "ItemArmorTotal", "ItemArmorShield", "ArmorLocation",
  "ItemDamageOneHand", "ItemDamageOneHandCaster", "ItemDamageTwoHand", "ItemDamageTwoHandCaster",
  "ItemDamageRanged", "ItemDamageThrown", "ItemDamageWand", "ItemDamageAmmo",
  // spells
  "Spell", "SpellName", "SpellMisc", "SpellEffect", "SpellLevels", "SpellPower", "SpellCooldowns",
  "SpellAuraOptions", "SpellCategories", "SpellShapeshift", "SpellTargetRestrictions", "SpellReagents",
  "SpellCastTimes", "SpellDuration", "SpellRange", "SpellRadius", "SpellItemEnchantment",
  "SkillLine", "SkillLineAbility", "Talent", "TalentTab", "SpellDescriptionVariables", "SpellXDescriptionVariables",
  // the world
  "AreaTable", "Map", "UiMap", "UiMapAssignment", "Faction", "FactionTemplate", "Creature", "GameObjects", "Lock",
  "CreatureDisplayInfo", "ChrRaces", "ChrClasses", "CharBaseInfo", "QuestXP",
  // file ids -> names (icons), and the client's own words for the stats
  "ManifestInterfaceData", "GlobalStrings",
];

async function get(url, as, tries = 4) {
  for (let n = 1; ; n++) {
    const why = await fetch(url, { headers: process.env.GITHUB_TOKEN && url.startsWith("https://api.github.com/") ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {} })
      .then(async (r) => { if (r.ok) return { body: await r[as]() }; return { error: `HTTP ${r.status}`, final: r.status >= 400 && r.status < 500 && r.status !== 429 }; }, (e) => ({ error: e.message }));
    if ("body" in why) return why.body;
    if (why.final || n === tries) throw new Error(`${url}: ${why.error}`);
    await new Promise((ok) => setTimeout(ok, 2000 * 2 ** n));
  }
}

const build = arg("build") || (await get(`${WAGO}/api/builds/wowf/latest`, "json")).version;
if (!/^\d+\.\d+\.\d+\.\d+$/.test(build)) throw new Error(`not a game build: ${build}`);
const release = await get(`https://api.github.com/repos/${QUESTIE}/releases/${arg("questie") ? `tags/${arg("questie")}` : "latest"}`, "json");
if (!/^[\w.-]+$/.test(release.tag_name)) throw new Error(`not a release name: ${release.tag_name}`);
const source = { build, questie: release.tag_name };
if (process.argv.includes("--check")) { console.log(JSON.stringify(source)); process.exit(0); }

const stamp = join(OUT, "source.json");
const had = existsSync(stamp) ? JSON.parse(readFileSync(stamp, "utf8")) : {};
mkdirSync(join(OUT, "db2"), { recursive: true });
rmSync(stamp, { force: true }); // written again only once everything is in place
if (had.build !== build) rmSync(join(OUT, "db2"), { recursive: true, force: true });
mkdirSync(join(OUT, "db2"), { recursive: true });

const todo = TABLES.filter((t) => !existsSync(join(OUT, "db2", `${t}.csv`)));
console.log(`WoW: Forever ${build}: ${todo.length} of ${TABLES.length} tables to download`);
const missing = [];
const worker = async () => {
  for (let t; (t = todo.shift());) {
    const text = await get(`${WAGO}/db2/${t}/csv?version=${build}`, "text").catch((e) => { missing.push(`${t} (${e.message.split(": ").pop()})`); return null; });
    if (text === null) continue;
    if (!/^\w+(,\w+)*\r?\n/.test(text)) throw new Error(`${t}: not a CSV`);
    writeFileSync(join(OUT, "db2", `${t}.csv`), text);
  }
};
await Promise.all([worker(), worker(), worker()]); // three at a time: it is someone's free service
if (missing.length) console.log(`  not available in this build: ${missing.join(", ")}`);

const zip = join(OUT, "questiedb-forever.zip");
if (had.questie !== source.questie || !existsSync(zip)) {
  const a = release.assets.find((x) => /-Forever\.zip$/.test(x.name));
  if (!a) throw new Error(`${QUESTIE} ${release.tag_name} has no Forever package`);
  writeFileSync(zip, Buffer.from(await get(a.browser_download_url, "arrayBuffer")));
  console.log(`QuestieDB ${release.tag_name}: ${a.name}`);
}
writeFileSync(stamp, JSON.stringify(source, null, 2) + "\n");
console.log(`in ${OUT}`);
