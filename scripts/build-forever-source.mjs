#!/usr/bin/env bun
// WoW: Forever as a database the normal build can read.
//
//   bun scripts/fetch-forever.mjs            client tables + QuestieDB into .cache/forever
//   CMANGOS_DB=…/classicmangos.sqlite bun scripts/build-forever-source.mjs
//   then build-db with the environment this prints
//
// There is no server for this game, so no world database to import. What there is:
//   the client     every item, spell, item set, profession, faction, zone and map: exact
//   Questie        quests, NPCs, objects, where they stand, who drops and sells what: collected
//                  by players, no drop chances
//   cMaNGOS        the vanilla world the game started from: the NPC stats, loot chances and
//                  quest texts of whatever Forever kept
// They are laid over each other into a copy of the cMaNGOS database: client first, then
// Questie, then vanilla. Build-db reads that copy through the same adapter as cMaNGOS itself.
//
// Written next to the downloads: forever.sqlite (the world), dbc.json (what the adapter takes
// from a client), client/*.json (the per-client lookups of scripts/data, see build-db's
// clientData) and zones.json.

import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { openDatabase } from "./lib/sqlite.mjs";
import { clientSpells, clientTables } from "./lib/forever-client.mjs";
import { itemArmor, itemBudget, itemDamage, itemStats, shares } from "./lib/forever-items.mjs";
import { statsFromColumns } from "./lib/itemstats.mjs";
import { each, nth, readQuestieDb, readQuestXp } from "./lib/questiedb.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIR = process.env.FOREVER_DIR || join(ROOT, ".cache", "forever");
const VANILLA = process.env.CMANGOS_DB;
if (!VANILLA || !existsSync(VANILLA)) { console.error("CMANGOS_DB must name classicmangos.sqlite (github.com/cmangos/classic-db/releases)"); process.exit(1); }
const { build, questie } = JSON.parse(readFileSync(join(DIR, "source.json"), "utf8"));
console.log(`WoW: Forever ${build}, QuestieDB ${questie}`);

// What the game server changed since that client was built (scripts/extract-forever-cache.mjs).
const hotfixes = JSON.parse(readFileSync(join(ROOT, "scripts", "data", "forever-hotfixes.json"), "utf8")).tables;
const table = clientTables(join(DIR, "db2"), hotfixes);
const rowsBy = (name, cols) => new Map(table(name, cols).map((r) => [r[0], r]));
const Q = readQuestieDb(join(DIR, "questiedb-forever.zip"));

const OUT = join(DIR, "forever.sqlite");
rmSync(OUT, { force: true });
copyFileSync(VANILLA, OUT);
const db = await openDatabase(OUT);
for (const p of ["journal_mode = OFF", "synchronous = OFF", "temp_store = MEMORY", "cache_size = -262144"]) db.pragma(p);
const all = (sql) => db.prepare(sql).all();
const insert = (name, cols) => {
  const st = db.prepare(`INSERT OR REPLACE INTO ${name} (${cols.join(",")}) VALUES (${cols.map(() => "?").join(",")})`);
  return (o) => st.run(cols.map((c) => o[c] ?? null));
};
const inOne = (fn) => { db.exec("BEGIN"); const r = fn(); db.exec("COMMIT"); return r; };
const seq = (n, f) => Array.from({ length: n }, (_, i) => f(i + 1)).flat();

// The two sides of the new race are races of their own (95 and 96, race bits 32 and 33): past
// what a 32-bit mask holds. Nobody plays Forever as race 9 or 10, so they take those places.
const raceMask = (lo, hi) => {
  if (lo === -1 && hi === -1) return -1;
  return (lo & 0xff) | ((hi & 1) << 8) | ((hi & 2) << 8);
};
const raceMask53 = (m) => raceMask(m % 2 ** 32 | 0, Math.floor(m / 2 ** 32));

const lookups = {}; // file name -> what goes in it, for the "client lookups" below

// ---- file ids -> names of icons ----
const iconName = new Map();
for (const [id, path, file] of table("ManifestInterfaceData", ["ID", "$FilePath", "$FileName"]))
  if (/^interface[\\/]icons[\\/]?$/i.test(path)) iconName.set(id, file.replace(/\.\w+$/, "").toLowerCase());

// ---- spells ----
const spells = clientSpells(table);
{
  db.exec("DELETE FROM spell_template");
  const stance = new Map(table("SpellShapeshift", ["SpellID", "ShapeshiftMask_0"]));
  const put = insert("spell_template", ["Id", "School", "Category", "Dispel", "Mechanic", "Attributes", "AttributesEx", "Stances", "TargetCreatureType", "CastingTimeIndex",
    "RecoveryTime", "CategoryRecoveryTime", "StartRecoveryTime", "ProcChance", "ProcCharges", "MaxLevel", "BaseLevel", "SpellLevel", "DurationIndex", "PowerType", "ManaCost", "ManaCostPercentage",
    "ManaPerSecond", "RangeIndex", "Speed", "StackAmount", "MaxTargetLevel", "MaxAffectedTargets", "SpellIconID", "SpellName", "Rank1",
    ...seq(8, (n) => [`Reagent${n}`, `ReagentCount${n}`]),
    ...seq(3, (n) => ["Effect", "EffectDieSides", "EffectBaseDice", "EffectBasePoints", "EffectRealPointsPerLevel", "EffectMechanic", "EffectImplicitTargetA", "EffectImplicitTargetB", "EffectRadiusIndex",
      "EffectApplyAuraName", "EffectAmplitude", "EffectMultipleValue", "EffectChainTarget", "EffectItemType", "EffectMiscValue", "EffectTriggerSpell", "EffectPointsPerComboPoint"].map((c) => c + n))]);
  // the magic school of a mixed mask, as the adapter does for TBC
  const school = (m) => [2, 4, 8, 16, 32, 64].findIndex((b) => m & b) + 1;
  inOne(() => {
    for (const s of spells.values()) {
      const [, mana, pct, power, perSec] = s.powers.sort((a, b) => a[0] - b[0])[0] || [];
      const r = { Id: s.id, School: school(s.school), Category: s.category, Dispel: s.dispel, Mechanic: s.mechanic, Attributes: s.attr, AttributesEx: s.attrEx, Stances: stance.get(s.id), TargetCreatureType: s.creatureType,
        CastingTimeIndex: s.cast, RecoveryTime: s.cd, CategoryRecoveryTime: s.categoryCd, StartRecoveryTime: s.gcd, ProcChance: s.proc ?? 101, ProcCharges: s.charges, MaxLevel: s.maxLevel, BaseLevel: s.baseLevel,
        SpellLevel: s.level, DurationIndex: s.durIndex, PowerType: power || 0, ManaCost: mana || 0, ManaCostPercentage: pct || 0, ManaPerSecond: perSec || 0, RangeIndex: s.range, Speed: s.speed,
        StackAmount: s.stack, MaxTargetLevel: s.maxTargetLevel, MaxAffectedTargets: s.targets, SpellIconID: s.iconFile, SpellName: s.name, Rank1: s.rank };
      s.reagents.forEach(([item, count], i) => { r[`Reagent${i + 1}`] = item; r[`ReagentCount${i + 1}`] = count; });
      for (let k = 0; k < 3; k++) {
        const e = s.eff[k], n = k + 1;
        if (!e) continue;
        Object.assign(r, { [`Effect${n}`]: e.effect, [`EffectBasePoints${n}`]: e.min - 1, [`EffectDieSides${n}`]: e.max > e.min ? e.max - e.min + 1 : 1, [`EffectBaseDice${n}`]: 1, [`EffectRealPointsPerLevel${n}`]: e.perLevel,
          [`EffectMechanic${n}`]: e.mechanic, [`EffectImplicitTargetA${n}`]: e.targetA, [`EffectImplicitTargetB${n}`]: e.targetB, [`EffectRadiusIndex${n}`]: e.radiusIndex, [`EffectApplyAuraName${n}`]: e.aura,
          [`EffectAmplitude${n}`]: e.period, [`EffectMultipleValue${n}`]: e.amp, [`EffectChainTarget${n}`]: e.chain, [`EffectItemType${n}`]: e.item, [`EffectMiscValue${n}`]: e.misc, [`EffectTriggerSpell${n}`]: e.trigger,
          [`EffectPointsPerComboPoint${n}`]: e.combo });
      }
      put(r);
    }
  });
  console.log(`  spells: ${spells.size}, ${[...spells.values()].filter((s) => s.desc).length} with text (${spells.failed.size} could not be worked out)`);
}

// ---- items ----
const vanillaItem = new Map(all("SELECT * FROM item_template").map((r) => [r.entry, r]));
const displayIcon = new Map(); // display id -> icon, as item_display_info wants it
const itemInfo = rowsBy("Item", ["ID", "ClassID", "SubclassID", "InventoryType", "IconFileDataID", "SheatheType", "Material", "ItemPetFoodID"]);
{
  const F = ["ID", "$Display_lang", "$Description_lang", "OverallQualityID", "ItemLevel", "RequiredLevel", "InventoryType", "AllowableClass", "AllowableRace_0", "AllowableRace_1", "Stackable", "MaxCount",
    "SellPrice", "BuyPrice", "VendorStackCount", "Flags_0", "Flags_1", "Flags_4", "ItemSet", "LockID", "PageID", "ItemDelay", "ItemRange", "MinFactionID", "MinReputation", "RequiredSkill", "RequiredSkillRank",
    "RequiredAbility", "SheatheType", "Material", "Bonding", "DamageType", "ContainerSlots", "RequiredPVPMedal", "RequiredPVPRank", "AmmunitionType", "StartQuestID", "BagFamily", "DurationInInventory",
    "DmgVariance", "QualityModifier", "LanguageID", "PageMaterialID", "InstanceBound", "ZoneBound_0",
    ...seq(10, (n) => [`StatModifier_bonusStat_${n - 1}`, `StatPercentEditor_${n - 1}`])];
  const names = F.map((c) => c.replace("$", ""));
  // Items the game server adds on top of the client (scripts/extract-forever-cache.mjs): the
  // client's own row wins where both have one, it is the newer build.
  const extra = JSON.parse(readFileSync(join(ROOT, "scripts", "data", "forever-items.json"), "utf8"));
  const sparse = new Map();
  for (const [id, r] of Object.entries(extra.items)) sparse.set(+id, { ID: +id, ...r });
  for (const r of table("ItemSparse", F)) sparse.set(r[0], Object.fromEntries(names.map((c, i) => [c, r[i]])));

  const num = (name) => new Map(table(name, head(name)).map((r, _, a) => [r[head(name).indexOf(/^(ItemDamage|ItemArmor(Total|Shield))/.test(name) ? "ItemLevel" : "ID")], Object.fromEntries(head(name).map((c, i) => [c, r[i]]))]));
  function head(name) { return readFileSync(join(DIR, "db2", `${name}.csv`), "utf8").split(/\r?\n/, 1)[0].split(","); }
  const tables = {
    randProp: num("RandPropPoints"), armorShield: num("ItemArmorShield"), armorLocation: num("ArmorLocation"), armorTotal: num("ItemArmorTotal"), armorQuality: num("ItemArmorQuality"),
    damage: Object.fromEntries(["OneHand", "OneHandCaster", "TwoHand", "TwoHandCaster", "Ranged", "Thrown", "Wand"].map((k) => [`ItemDamage${k}`, num(`ItemDamage${k}`)])),
  };

  const effect = rowsBy("ItemEffect", ["ID", "LegacySlotIndex", "TriggerType", "Charges", "CoolDownMSec", "CategoryCoolDownMSec", "SpellCategoryID", "SpellID"]);
  const effects = new Map();
  for (const [item, id] of table("ItemXItemEffect", ["ItemID", "ItemEffectID"])) {
    const e = effect.get(id);
    if (e && spells.has(e[7])) (effects.get(item) || effects.set(item, []).get(item)).push(e);
  }

  // The look: two items can share a display and not the icon, and the site keeps icons by display.
  const appearance = rowsBy("ItemAppearance", ["ID", "ItemDisplayInfoID", "DefaultIconFileDataID"]), look = new Map();
  for (const [item, id] of table("ItemModifiedAppearance", ["ItemID", "ItemAppearanceID", "OrderIndex"]).sort((a, b) => a[2] - b[2])) if (!look.has(item)) look.set(item, appearance.get(id));
  const byIcon = new Map();
  let free = 10_000_000;
  const displayOf = (id) => {
    const icon = iconName.get(itemInfo.get(id)?.[4] || look.get(id)?.[2]) || null, real = look.get(id)?.[1] || 0;
    if (real && (displayIcon.get(real) ?? icon) === icon) { if (icon) displayIcon.set(real, icon); return real; }
    if (!icon) return real;
    const key = `${real}:${icon}`;
    if (!byIcon.has(key)) { byIcon.set(key, ++free); displayIcon.set(free, icon); }
    return byIcon.get(key);
  };

  // What the client does not say about gear but vanilla did, by quality and item level.
  const typical = (value, where) => {
    const m = new Map();
    for (const r of vanillaItem.values()) {
      if (!r[value] || !where(r)) continue;
      const k = `${r.Quality}:${r.ItemLevel}`, c = m.get(k) || m.set(k, new Map()).get(k);
      c.set(r[value], (c.get(r[value]) || 0) + 1);
    }
    return (r) => { // the nearest item level of the same quality that vanilla had
      for (let d = 0; d <= 8; d++) for (const s of d ? [-d, d] : [0]) { const c = m.get(`${r.Quality}:${r.ItemLevel + s}`); if (c) return [...c].sort((a, b) => b[1] - a[1])[0][0]; }
      return 0;
    };
  };
  const isGear = (r) => r.class === 2 || r.class === 4;
  const blockOf = typical("block", (r) => r.InventoryType === 14);
  const shard = { 2: typical("DisenchantID", (r) => r.class === 2), 4: typical("DisenchantID", (r) => r.class === 4) };

  // Random suffixes: an item's bonus tree lists them, each a name and shares of the item's own
  // budget. So the same "of the Bear" is worth something else on every item: one row per
  // suffix and budget, and one pool per tree and budget.
  const bonus = new Map(), tree = new Map(), suffixes = {}, pools = new Map(), suffixIds = new Map();
  for (const [list, type, a, b] of table("ItemBonus", ["ParentItemBonusListID", "Type", "Value_0", "Value_1"])) (bonus.get(list) || bonus.set(list, []).get(list)).push([type, a, b]);
  for (const [parent, list] of table("ItemBonusTreeNode", ["ParentItemBonusTreeID", "ChildItemBonusListID"])) if (list) (tree.get(parent) || tree.set(parent, []).get(parent)).push(list);
  const suffixName = new Map(table("ItemNameDescription", ["ID", "$Description_lang"]));
  const STAT = 2, NAME = 5;
  const pooled = new Map();
  db.exec("DELETE FROM item_enchantment_template");
  const putPool = insert("item_enchantment_template", ["entry", "ench", "chance"]);
  const poolOf = (treeId, budget) => {
    const key = `${treeId}:${budget}`;
    if (pools.has(key)) return pools.get(key);
    const ids = [];
    for (const list of tree.get(treeId) || []) {
      const rows = bonus.get(list) || [], name = suffixName.get(rows.find((r) => r[0] === NAME)?.[1]);
      const stats = shares(rows.filter((r) => r[0] === STAT).map((r) => [r[1], r[2]]), budget);
      if (!name || !stats.length) continue;
      const sk = `${name}:${stats.join(";")}`;
      if (!suffixIds.has(sk)) { suffixIds.set(sk, suffixIds.size + 1); suffixes[suffixIds.size] = { suffix: name, stats: statsFromColumns(Object.fromEntries(stats.flatMap(([m, v], i) => [[`stat_type${i + 1}`, m], [`stat_value${i + 1}`, v]]))) }; }
      ids.push(suffixIds.get(sk));
    }
    const pool = ids.length ? pools.size + 1 : 0;
    pools.set(key, pool);
    for (const ench of new Set(ids)) putPool({ entry: pool, ench, chance: null });
    return pool;
  };
  for (const [item, t] of table("ItemXBonusTree", ["ItemID", "ItemBonusTreeID"])) pooled.set(item, t);
  const RES = { 51: "fire_res", 52: "frost_res", 53: "holy_res", 54: "shadow_res", 55: "nature_res", 56: "arcane_res" };

  db.exec("DELETE FROM item_template");
  const COLS = ["entry", "class", "subclass", "name", "description", "displayid", "Quality", "Flags", "BuyCount", "BuyPrice", "SellPrice", "InventoryType", "AllowableClass", "AllowableRace", "ItemLevel", "RequiredLevel",
    "RequiredSkill", "RequiredSkillRank", "requiredspell", "requiredhonorrank", "RequiredCityRank", "RequiredReputationFaction", "RequiredReputationRank", "maxcount", "stackable", "ContainerSlots",
    ...seq(10, (n) => [`stat_type${n}`, `stat_value${n}`]), "dmg_min1", "dmg_max1", "dmg_type1", "armor", "holy_res", "fire_res", "nature_res", "frost_res", "shadow_res", "arcane_res", "block",
    "delay", "RangedModRange", "ammo_type", ...seq(5, (n) => ["spellid_", "spelltrigger_", "spellcharges_", "spellcooldown_", "spellcategory_", "spellcategorycooldown_"].map((c) => c + n)),
    "bonding", "PageText", "LanguageID", "PageMaterial", "startquest", "lockid", "Material", "sheath", "RandomProperty", "itemset", "MaxDurability", "area", "Map", "BagFamily", "ScriptName", "DisenchantID", "FoodType",
    "minMoneyLoot", "maxMoneyLoot", "Duration", "ExtraFlags"];
  const put = insert("item_template", COLS);
  const asVanilla = [];
  let named = 0, gone = 0, unnamed = 0;
  inOne(() => {
    for (const [id, [, cls, sub, inv, , sheath, material]] of itemInfo) {
      const s = sparse.get(id), v = vanillaItem.get(id), n = (c) => s?.[c] ?? 0;
      if (!s?.Display_lang) {
        // Neither the client nor the server says what it is. Vanilla may.
        if (v) { put({ ...v, class: cls, subclass: sub, displayid: displayOf(id) || v.displayid, RandomProperty: 0 }); asVanilla.push(id); } else unnamed++;
        continue;
      }
      const it = { cls, sub, inv: n("InventoryType") || inv, quality: n("OverallQualityID"), ilvl: n("ItemLevel"), flags1: n("Flags_1"), flags4: n("Flags_4"), delay: n("ItemDelay"), variance: n("DmgVariance"),
        qualityMod: n("QualityModifier"), stats: seq(10, (k) => [[n(`StatModifier_bonusStat_${k - 1}`), n(`StatPercentEditor_${k - 1}`)]]).filter(([m, p]) => m > 0 && p) };
      const r = {
        entry: id, class: cls, subclass: sub, name: s.Display_lang, description: s.Description_lang || "", displayid: displayOf(id), Quality: it.quality, Flags: n("Flags_0"), BuyCount: n("VendorStackCount") || 1,
        BuyPrice: n("BuyPrice"), SellPrice: n("SellPrice"), InventoryType: it.inv, AllowableClass: n("AllowableClass") || -1, AllowableRace: raceMask(n("AllowableRace_0"), n("AllowableRace_1")) || -1, ItemLevel: it.ilvl,
        RequiredLevel: n("RequiredLevel"), RequiredSkill: n("RequiredSkill"), RequiredSkillRank: n("RequiredSkillRank"), requiredspell: n("RequiredAbility"), requiredhonorrank: n("RequiredPVPRank"),
        RequiredCityRank: n("RequiredPVPMedal"), RequiredReputationFaction: n("MinFactionID"), RequiredReputationRank: n("MinReputation"), maxcount: n("MaxCount"), stackable: n("Stackable") || 1,
        ContainerSlots: n("ContainerSlots"), armor: itemArmor(it, tables), delay: it.delay, RangedModRange: n("ItemRange"), ammo_type: n("AmmunitionType"), bonding: n("Bonding"), PageText: n("PageID"),
        LanguageID: n("LanguageID"), PageMaterial: n("PageMaterialID"), startquest: n("StartQuestID"), lockid: n("LockID"), Material: n("Material") || material, sheath: n("SheatheType") || sheath, itemset: n("ItemSet"),
        MaxDurability: v?.MaxDurability, area: n("ZoneBound_0"), Map: n("InstanceBound"), BagFamily: n("BagFamily"), FoodType: v?.FoodType, minMoneyLoot: v?.minMoneyLoot, maxMoneyLoot: v?.maxMoneyLoot,
        Duration: n("DurationInInventory"), ExtraFlags: v?.ExtraFlags,
      };
      for (const c of ["holy_res", "fire_res", "nature_res", "frost_res", "shadow_res", "arcane_res"]) r[c] = 0;
      let k = 0;
      for (const [mod, value] of itemStats(it, tables)) {
        if (RES[mod]) r[RES[mod]] += value;
        else if (k < 10) { r[`stat_type${++k}`] = mod; r[`stat_value${k}`] = value; }
      }
      const d = itemDamage(it, tables);
      if (d) Object.assign(r, { dmg_min1: d.min, dmg_max1: d.max, dmg_type1: n("DamageType") });
      if (cls === 4 && sub === 6) r.block = blockOf(r);
      if (isGear(r) && it.quality >= 2 && it.quality <= 4) r.DisenchantID = v ? v.DisenchantID : shard[cls](r);
      (effects.get(id) || []).sort((a, b) => a[1] - b[1]).slice(0, 5).forEach(([, , trigger, charges, cd, catCd, cat, spell], i) =>
        Object.assign(r, { [`spellid_${i + 1}`]: spell, [`spelltrigger_${i + 1}`]: trigger, [`spellcharges_${i + 1}`]: charges, [`spellcooldown_${i + 1}`]: cd, [`spellcategory_${i + 1}`]: cat, [`spellcategorycooldown_${i + 1}`]: catCd }));
      const t = pooled.get(id);
      if (t) r.RandomProperty = poolOf(t, itemBudget(it, tables));
      put(r); named++;
    }
    for (const id of vanillaItem.keys()) if (!itemInfo.has(id)) gone++;
  });
  lookups["random-suffix.json"] = suffixes;
  lookups["as-vanilla.json"] = asVanilla;
  lookups["source.json"] = { game: build, questie }; // -> version.json, the page's footer
  console.log(`  items: ${named} named + ${asVanilla.length} as vanilla had them | left out: ${unnamed} without a name, ${gone} vanilla ones the client dropped | ${Object.keys(suffixes).length} random suffixes in ${pools.size} pools`);
}
const items = new Set(all("SELECT entry FROM item_template").map((r) => r.entry));

// ---- the races: who can play what, and what they are born with ----
{
  const SLOT = { 95: 9, 96: 10 }, ALLIANCE = [1, 3, 4, 7, 9];
  const combos = table("CharBaseInfo", ["RaceID", "ClassID"]).filter(([race]) => race < 9 || SLOT[race]).map(([race, c]) => [SLOT[race] || race, c]);
  const linesLike = (re) => new Set(table("SkillLine", ["ID", "$DisplayName_lang"]).filter(([, name]) => re.test(name)).map(([id]) => id));
  const racial = linesLike(/\bracial\b/i), language = linesLike(/^Language/);
  const racials = table("SkillLineAbility", ["SkillLine", "Spell", "ClassMask", "RaceMasks_0", "RaceMasks_1"]).filter(([line, spell]) => racial.has(line) && spells.has(spell));
  const isRacial = new Set([...racials.map((r) => r[1]), ...Object.values(JSON.parse(readFileSync(join(ROOT, "scripts/data/vanilla-races.json"), "utf8")).racials).flat().map((r) => r.id)]);

  // The rest of a new character's spells is vanilla's. A new pair gets what everyone of the
  // class starts with, plus what everyone of the race (or, for a new race, of its side) does.
  const start = new Map(), knew = new Map();
  for (const r of all("SELECT * FROM playercreateinfo")) { start.set(r.race, r); knew.set(`${r.race}/${r.class}`, { ...r, spells: new Set() }); }
  for (const r of all("SELECT race, class, Spell FROM playercreateinfo_spell")) if (!isRacial.has(r.Spell)) knew.get(`${r.race}/${r.class}`)?.spells.add(r.Spell);
  const tongue = new Set(table("SkillLineAbility", ["SkillLine", "Spell"]).filter(([line]) => language.has(line)).map((r) => r[1]));
  const shared = (is) => [...knew.values()].filter(is).map((k) => k.spells).reduce((a, b) => new Set([...a].filter((x) => b.has(x))));
  const spellsOf = (race, c) => knew.get(`${race}/${c}`)?.spells
    ?? new Set([...[...shared((k) => k.class === c)].filter((s) => !tongue.has(s)), ...shared((k) => (start.has(race) ? k.race === race : ALLIANCE.includes(k.race) === ALLIANCE.includes(race)))]);

  const born = combos.flatMap(([race, c]) => [...spellsOf(race, c), ...racials.filter(([, , classes, lo, hi]) => raceMask(lo, hi) & (1 << (race - 1)) && (!classes || classes & (1 << (c - 1)))).map((r) => r[1])]
    .map((Spell) => ({ race, class: c, Spell, Note: "" })));
  db.exec("DELETE FROM playercreateinfo; DELETE FROM playercreateinfo_spell");
  const put = insert("playercreateinfo", ["race", "class", "map", "zone", "position_x", "position_y", "position_z", "orientation"]), learn = insert("playercreateinfo_spell", ["race", "class", "Spell", "Note"]);
  inOne(() => {
    // Both kinds of Skyborne start on Zephras Isle.
    for (const [race, c] of combos) put({ ...(start.get(race) || { map: 2991, zone: 16593, position_x: 0, position_y: 0, position_z: 0, orientation: 0 }), race, class: c });
    for (const b of born) learn(b);
  });
  console.log(`  races: ${combos.length} pairs of race and class, ${combos.filter(([r, c]) => !knew.has(`${r}/${c}`)).length} of them new`);
}

// ---- the talent trees ----
{
  const CLASS = Object.fromEntries(table("ChrClasses", ["ID", "$Name_lang"]).map(([id, name]) => [1 << (id - 1), name]));
  const tabs = new Map(table("TalentTab", ["ID", "$Name_lang", "OrderIndex", "ClassMask"]).filter((r) => CLASS[r[3]])
    .map(([id, name, order, mask]) => [id, { id, name, order, mask, talents: [] }]));
  const ranks = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => `SpellRank_${i}`);
  for (const [id, tab, row, col, req, reqRank, ...spells] of table("Talent", ["ID", "TabID", "TierID", "ColumnIndex", "PrereqTalent_0", "PrereqRank_0", ...ranks]))
    if (tabs.has(tab) && spells[0]) tabs.get(tab).talents.push({ id, row, col, ranks: spells.filter(Boolean), ...(req && { req, reqRank: reqRank + 1 }) });
  const classes = {};
  for (const { mask, ...t } of [...tabs.values()].sort((a, b) => a.order - b.order)) {
    t.talents.sort((a, b) => a.row - b.row || a.col - b.col);
    (classes[CLASS[mask].toLowerCase()] ||= { name: CLASS[mask], mask, tabs: [] }).tabs.push(t);
  }
  lookups["talents.json"] = { maxPoints: 51, classes };
}

// ---- the client lookups ----
const PARENT = new Map(table("SkillLine", ["ID", "ParentSkillLineID"]).filter((r) => r[1]));
{
  const dbc = {
    areas: table("AreaTable", ["ID", "$AreaName_lang", "ContinentID", "ParentAreaID"]).map(([entry, name, map_id, zone_id]) => ({ entry, name, map_id, zone_id })),
    maps: table("Map", ["ID", "$MapName_lang", "InstanceType"]).map(([entry, map_name, map_type]) => ({ entry, map_name, map_type })),
    faction: table("Faction", ["ID", "$Name_lang", "ReputationIndex"]).map(([id, name1, reputation_list_id]) => ({ id, name1, reputation_list_id })),
    faction_template: table("FactionTemplate", ["ID", "Faction", "FactionGroup"]).map(([id, faction_id, our_mask]) => ({ id, faction_id, our_mask })),
    item_display_info: [...displayIcon].map(([ID, icon]) => ({ ID, icon })),
    skill_line_ability: table("SkillLineAbility", ["ID", "SkillLine", "Spell", "RaceMasks_0", "RaceMasks_1", "ClassMask", "MinSkillLineRank", "SupercedesSpell", "AcquireMethod", "TrivialSkillLineRankHigh", "TrivialSkillLineRankLow"])
      .filter((r) => spells.has(r[2])).map(([id, skill, spell_id, r0, r1, class_mask, req_skill_value, superseded_by_spell, acquire, max_value, min_value]) =>
        ({ id, skill_id: PARENT.get(skill) || skill, spell_id, race_mask: Math.max(0, raceMask(r0, r1)), class_mask, req_skill_value, superseded_by_spell, learn_on_get_skill: acquire === 2 ? 1 : 0, max_value, min_value, req_train_points: 0 })),
    spell_text: [...spells.values()].map((s) => ({ entry: s.id, description: s.desc, auraDescription: s.aura })),
    spell_item_enchantment: table("SpellItemEnchantment", ["ID", "$Name_lang", ...seq(3, (n) => [`Effect_${n - 1}`, `EffectPointsMin_${n - 1}`, `EffectArg_${n - 1}`])])
      .map(([id, name, ...e]) => ({ id, name: name.replace(/\$k(\d)/g, (_, n) => e[(n - 1) * 3 + 1] ?? 0), eff: [0, 1, 2].map((k) => ({ type: e[k * 3], amount: e[k * 3 + 1], arg: e[k * 3 + 2] })).filter((t) => t.type) })),
  };
  writeFileSync(join(DIR, "dbc.json"), JSON.stringify(dbc));

  const client = join(DIR, "client");
  rmSync(client, { recursive: true, force: true });
  mkdirSync(client);
  const save = (name, o) => writeFileSync(join(client, name), JSON.stringify(o));
  save("skill-lines.json", Object.fromEntries(table("SkillLine", ["ID", "CategoryID", "$DisplayName_lang"]).map(([id, cat, name]) => [id, { cat, name }])));
  save("spell-icon-map.json", Object.fromEntries([...new Set([...spells.values()].map((s) => s.iconFile))].filter((f) => iconName.has(f)).map((f) => [f, iconName.get(f)])));
  save("spell-lookups.json", {
    castTime: Object.fromEntries(table("SpellCastTimes", ["ID", "Base"])), duration: Object.fromEntries(table("SpellDuration", ["ID", "Duration"])), radius: Object.fromEntries(table("SpellRadius", ["ID", "Radius"])),
    range: Object.fromEntries(table("SpellRange", ["ID", "RangeMin_0", "RangeMax_0", "$DisplayName_lang"]).map(([id, min, max, name]) => [id, { min, max, name }])),
  });
  const bonuses = new Map();
  for (const [set, pieces, spell] of table("ItemSetSpell", ["ItemSetID", "Threshold", "SpellID"])) if (spells.has(spell)) (bonuses.get(set) || bonuses.set(set, []).get(set)).push([pieces, spell]);
  save("item-sets.json", Object.fromEntries(table("ItemSet", ["ID", "$Name_lang", ...seq(17, (n) => `ItemID_${n - 1}`)])
    .map(([id, name, ...list]) => [id, { name, bonuses: (bonuses.get(id) || []).sort((a, b) => a[0] - b[0]), items: list.filter((i) => items.has(i)) }]).filter(([, s]) => s.name && s.items.length)));
  // Lock: which profession opens it (LockType 2 herbalism, 3 mining), "key type" 2 = a skill
  save("locks.json", Object.fromEntries(table("Lock", ["ID", ...seq(8, (n) => [`Type_${n - 1}`, `_Index_${n - 1}`])]).flatMap(([id, ...t]) => {
    for (let k = 0; k < 8; k++) if (t[2 * k] === 2 && (t[2 * k + 1] === 2 || t[2 * k + 1] === 3)) return [[id, t[2 * k + 1] === 2 ? "herbalism" : "mining"]];
    return [];
  })));
  for (const [name, o] of Object.entries(lookups)) save(name, o);
}

// ---- who teaches: the client dropped the "learn" spells the trainers' lists name ----
{
  const taught = new Map();
  const van = await openDatabase(VANILLA);
  for (const r of van.prepare("SELECT Id, EffectTriggerSpell1 AS t FROM spell_template WHERE Effect1 = 36 AND EffectTriggerSpell1 > 0").all()) taught.set(r.Id, r.t);
  van.close();
  let n = 0, lost = 0;
  inOne(() => {
    for (const t of ["npc_trainer", "npc_trainer_template"]) {
      const set = db.prepare(`UPDATE OR IGNORE ${t} SET spell = ? WHERE spell = ?`), del = db.prepare(`DELETE FROM ${t} WHERE spell = ?`);
      for (const { spell } of all(`SELECT DISTINCT spell FROM ${t}`)) {
        if (spells.has(spell)) continue;
        const real = taught.get(spell);
        if (spells.has(real)) { set.run(real, spell); n++; } else { del.run(spell); lost++; }
      }
    }
  });
  console.log(`  trainers: ${n} spells follow their new ids, ${lost} are gone`);
}

// ---- the world: NPCs, objects, quests ----
const areaMap = new Map(table("AreaTable", ["ID", "ContinentID", "ParentAreaID"]).map(([id, map, parent]) => [id, { map, parent }]));
const instanceOf = new Map(table("Map", ["AreaTableID", "ID", "InstanceType"]).filter((r) => r[0]).map(([area, map]) => [area, map]));
const zones = [];
{
  const NAMES = new Map(table("UiMap", ["ID", "$Name_lang", "Type"]).map((r) => [r[0], r]));
  const seen = new Set();
  for (const [ui, mapId, areaId, locbottom, locright, loctop, locleft] of table("UiMapAssignment", ["UiMapID", "MapID", "AreaID", "Region_0", "Region_1", "Region_3", "Region_4"])) {
    if (!areaId || seen.has(areaId)) continue;
    seen.add(areaId);
    zones.push({ wmaId: ui, areaId, mapId, dir: NAMES.get(ui)[1].replace(/[^A-Za-z]/g, ""), locleft, locright, loctop, locbottom, w: 1002, h: 668 });
  }
  writeFileSync(join(DIR, "zones.json"), JSON.stringify(zones));
}
const zoneOf = new Map(zones.map((z) => [z.areaId, z]));

// Where Questie saw it (percent of the zone's map) -> world coordinates. A point vanilla's own
// database already has in that zone is not repeated: that one is exact.
function place(kind, id, spawns, known, put) {
  let n = 0;
  for (const [area, points] of Object.entries(spawns || {})) {
    const z = zoneOf.get(+area);
    if (!z) { // an instance: which one is known, where in it is not
      const map = instanceOf.get(+area) ?? areaMap.get(+area)?.map;
      if (map === undefined || known.some((p) => p.map === map)) continue;
      put({ id, map, zone_hint: null }); n++;
      continue;
    }
    if (known.some((p) => p.map === z.mapId && p.position_x >= z.locbottom && p.position_x <= z.loctop && p.position_y >= z.locright && p.position_y <= z.locleft)) continue;
    for (const p of each(points)) {
      const px = nth(p, 1), py = nth(p, 2);
      if (!(px >= 0 && py >= 0)) continue;
      put({ id, map: z.mapId, position_x: z.loctop - (py / 100) * (z.loctop - z.locbottom), position_y: z.locleft - (px / 100) * (z.locleft - z.locright), zone_hint: z.areaId });
      n++;
    }
  }
  return n;
}
const spawnsOf = (t) => { const m = new Map(); for (const r of all(`SELECT id, map, position_x, position_y FROM ${t}`)) (m.get(r.id) || m.set(r.id, []).get(r.id)).push(r); return m; };
for (const t of ["creature", "gameobject"]) db.exec(`ALTER TABLE ${t} ADD COLUMN zone_hint INTEGER`);

{
  const extra = rowsBy("Creature", ["ID", "CreatureType", "CreatureFamily", "DisplayID_0", "$Name_lang"]);
  const old = new Map(all("SELECT Entry, Name, MinLevel, LootId FROM creature_template").map((r) => [r.Entry, r]));
  const known = spawnsOf("creature");
  const upd = db.prepare(`UPDATE creature_template SET Name = ?, SubName = ?, MinLevel = ?, MaxLevel = ?, Rank = ?, Faction = ?, NpcFlags = COALESCE(?, NpcFlags), LootId = CASE WHEN LootId > 0 THEN LootId ELSE Entry END WHERE Entry = ?`);
  const add = insert("creature_template", ["Entry", "Name", "SubName", "MinLevel", "MaxLevel", "Rank", "Faction", "NpcFlags", "LootId", "CreatureType", "Family", "DisplayId1", "UnitClass"]);
  let guid = db.prepare("SELECT MAX(guid) g FROM creature").get().g, spawned = 0, fresh = 0;
  const putSpawn = insert("creature", ["guid", "id", "map", "position_x", "position_y", "position_z", "zone_hint"]);
  inOne(() => {
    for (const [id, n] of Q.Npc) {
      const lo = n[4] || n[5] || 0, hi = Math.max(lo, n[5] || 0);
      if (old.has(id)) upd.run(n[1] || old.get(id).Name, n[14] ?? "", lo || old.get(id).MinLevel, hi || old.get(id).MinLevel, n[6] || 0, n[12] || 0, n[15] ?? null, id);
      else {
        const x = extra.get(id) || [];
        add({ Entry: id, Name: n[1] || x[4] || `NPC ${id}`, SubName: n[14] ?? "", MinLevel: lo, MaxLevel: hi, Rank: n[6] || 0, Faction: n[12] || 0, NpcFlags: n[15] || 0, LootId: id, CreatureType: x[1] || 0, Family: x[2] || 0, DisplayId1: x[3] || 0, UnitClass: 1 });
        fresh++;
      }
      spawned += place("c", id, n[7], known.get(id) || [], (o) => putSpawn({ guid: ++guid, ...o }));
    }
    for (const id of old.keys()) if (!Q.Npc.has(id)) { db.prepare("DELETE FROM creature_template WHERE Entry = ?").run(id); db.prepare("DELETE FROM creature WHERE id = ?").run(id); }
  });
  console.log(`  NPCs: ${Q.Npc.size} (${fresh} new, ${[...old.keys()].filter((i) => !Q.Npc.has(i)).length} vanilla ones gone), ${spawned} spawns added`);
}
{
  const old = new Set(all("SELECT entry FROM gameobject_template").map((r) => r.entry)), known = spawnsOf("gameobject");
  const holds = new Set([...Q.Item.values()].flatMap((i) => each(i[3])));
  const add = insert("gameobject_template", ["entry", "type", "displayId", "name", "data0", "data1"]);
  const CHEST = 3, QUESTGIVER = 2, GENERIC = 5;
  let guid = db.prepare("SELECT MAX(guid) g FROM gameobject").get().g, spawned = 0, fresh = 0;
  const putSpawn = insert("gameobject", ["guid", "id", "map", "position_x", "position_y", "position_z", "orientation", "rotation0", "rotation1", "rotation2", "rotation3", "zone_hint"]);
  inOne(() => {
    for (const [id, o] of Q.Object) {
      if (!old.has(id)) {
        add({ entry: id, type: holds.has(id) ? CHEST : o[2] || o[3] ? QUESTGIVER : GENERIC, displayId: 0, name: o[1] || "", data0: 0, data1: holds.has(id) ? id : 0 });
        fresh++;
      }
      spawned += place("o", id, o[4], known.get(id) || [], (p) => putSpawn({ guid: ++guid, ...p }));
    }
  });
  console.log(`  objects: ${Q.Object.size} in Questie (${fresh} new), ${spawned} spawns added`);
}
{
  const old = new Map(all("SELECT * FROM quest_template").map((r) => [r.entry, r]));
  const text = (v) => each(v).map(String).filter(Boolean).join("$B");
  db.exec("ALTER TABLE quest_template ADD COLUMN RewXP INTEGER");
  const COLS = [...Object.keys([...old.values()][0]).filter((c) => c !== "RequiredCondition"), "RewXP"], xp = readQuestXp(join(DIR, "questiedb-forever.zip"));
  const put = insert("quest_template", COLS);
  const rewards = new Map();
  for (const [id, i] of Q.Item) if (items.has(id)) for (const q of each(i[6])) (rewards.get(q) || rewards.set(q, []).get(q)).push(id);
  let fresh = 0;
  inOne(() => {
    for (const [id, q] of Q.Quest) {
      const was = old.get(id), r = was ? { ...was } : { entry: id, Method: 2, Type: 0, Details: "", OfferRewardText: "", RequestItemsText: "", EndText: "" };
      Object.assign(r, { Title: q[1] || r.Title, MinLevel: q[4] ?? r.MinLevel, QuestLevel: q[5] ?? r.QuestLevel ?? 0, RequiredRaces: raceMask53(q[6] || 0), RequiredClasses: q[7] || 0, ZoneOrSort: q[17] ?? r.ZoneOrSort ?? 0,
        NextQuestInChain: q[22] || r.NextQuestInChain || 0, SrcItemId: q[11] || r.SrcItemId || 0, QuestFlags: q[23] ?? r.QuestFlags ?? 0, SpecialFlags: q[24] ?? r.SpecialFlags ?? 0 });
      r.RewXP = xp.get(id) || 0;
      if (q[13]) r.PrevQuestId = each(q[13])[0];
      if (!was) {
        fresh++;
        r.Objectives = text(q[8]);
        // How many it wants is only in the text ("Bring 8 Tough Wolf Meat").
        const howMany = (name) => { const m = name && new RegExp(`(\\d+)\\s+(?:\\w+ of )?${name.slice(0, 12).replace(/[^\w ]/g, ".")}`, "i").exec(r.Objectives); return m ? +m[1] : 1; };
        each(nth(q[10], 1)).slice(0, 4).forEach((o, i) => { const e = nth(o, 1); r[`ReqCreatureOrGOId${i + 1}`] = e; r[`ReqCreatureOrGOCount${i + 1}`] = howMany(Q.Npc.get(e)?.[1]); r[`ObjectiveText${i + 1}`] = nth(o, 2) || ""; });
        each(nth(q[10], 3)).slice(0, 4).forEach((o, i) => { const e = nth(o, 1); r[`ReqItemId${i + 1}`] = e; r[`ReqItemCount${i + 1}`] = howMany(Q.Item.get(e)?.[1]); });
        each(q[26]).filter((x) => nth(x, 2) && nth(x, 1)).slice(0, 5).forEach((x, i) => { r[`RewRepFaction${i + 1}`] = nth(x, 1); r[`RewRepValue${i + 1}`] = nth(x, 2); });
        if (q[18]) { r.RequiredSkill = nth(q[18], 1); r.RequiredSkillValue = nth(q[18], 2); }
      }
      // Rewards: Questie knows which items, not whether they are a choice.
      const has = new Set([1, 2, 3, 4, 5, 6].flatMap((n) => [r[`RewChoiceItemId${n}`], r[`RewItemId${n}`]]).filter(Boolean));
      for (const item of rewards.get(id) || []) {
        if (has.has(item)) continue;
        const slot = [1, 2, 3, 4, 5, 6].find((n) => !r[`RewChoiceItemId${n}`]);
        if (slot) { r[`RewChoiceItemId${slot}`] = item; r[`RewChoiceItemCount${slot}`] = 1; continue; }
        const fixed = [1, 2, 3, 4].find((n) => !r[`RewItemId${n}`]);
        if (fixed) { r[`RewItemId${fixed}`] = item; r[`RewItemCount${fixed}`] = 1; }
      }
      put(r);
    }
  });
  for (const [t, kind] of [["creature_questrelation", "Npc"], ["creature_involvedrelation", "Npc"], ["gameobject_questrelation", "Object"], ["gameobject_involvedrelation", "Object"]]) {
    const field = t.includes("quest") ? 2 : 3, at = kind === "Npc" ? 1 : 2;
    db.exec(`DELETE FROM ${t}`);
    const st = db.prepare(`INSERT OR IGNORE INTO ${t} (id, quest) VALUES (?, ?)`);
    inOne(() => { for (const [quest, q] of Q.Quest) for (const id of each(nth(q[field], at))) if (Q[kind].has(id)) st.run(id, quest); });
  }
  console.log(`  quests: ${Q.Quest.size} (${fresh} new)`);
}

// ---- who sells, who drops ----
{
  for (const t of all("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE '%_loot_template'").map((r) => r.name))
    db.exec(`DELETE FROM ${t} WHERE mincountOrRef >= 0 AND item NOT IN (SELECT entry FROM item_template)`);
  for (const t of ["npc_vendor", "npc_vendor_template"]) db.exec(`DELETE FROM ${t} WHERE item NOT IN (SELECT entry FROM item_template)`);

  const sold = [...Q.Item].filter(([id, i]) => items.has(id) && each(i[14]).length);
  const clear = db.prepare("DELETE FROM npc_vendor WHERE item = ?"), sell = db.prepare("INSERT INTO npc_vendor (entry, item, maxcount, incrtime, slot, condition_id, comments) VALUES (?, ?, 0, 0, 0, 0, '')");
  // Every (owner, item) pair Questie knows. Build-db adds the ones the vanilla loot tables do
  // not have, without a chance: nobody has published any for this game.
  db.exec("CREATE TABLE extra_drop (src TEXT, owner INTEGER, item INTEGER)");
  const drop = db.prepare("INSERT INTO extra_drop VALUES (?, ?, ?)");
  let nv = 0, nd = 0;
  const loot = new Map(all("SELECT Entry, LootId FROM creature_template").map((r) => [r.Entry, r.LootId]));
  const chest = new Map(all("SELECT entry, data1 FROM gameobject_template WHERE type IN (3, 25) AND data1 > 0").map((r) => [r.entry, r.data1]));
  inOne(() => {
    for (const [id, i] of sold) { clear.run(id); for (const npc of new Set(each(i[14]))) if (Q.Npc.has(npc)) { sell.run(npc, id); nv++; } }
    for (const [id, i] of Q.Item) {
      if (!items.has(id)) continue;
      const pairs = new Set([...each(i[2]).map((n) => `c:${loot.get(n)}`), ...each(i[3]).map((n) => `o:${chest.get(n)}`), ...each(i[4]).map((n) => `i:${items.has(n) ? n : undefined}`)]);
      for (const p of pairs) { const [src, owner] = p.split(":"); if (owner !== "undefined") { drop.run(src, +owner, id); nd++; } }
    }
  });
  console.log(`  vendors: ${nv} from Questie | drops: ${nd} pairs`);
}
db.close();

console.log(`Now build the viewer database:
  SQL_SOURCE=cmangos EXPANSION=forever CMANGOS_DB=${OUT} CMANGOS_DBC=${join(DIR, "dbc.json")} CLIENT_DATA_DIR=${join(DIR, "client")} ZONES_FILE=${join(DIR, "zones.json")} DATA_SUBDIR=data-forever bun scripts/build-db.mjs`.replaceAll("\\", "/"));
