// WoW enum tables used to render item tooltips. Baseline is 1.12; the few entries that
// actually differ in TBC are keyed off EXPANSION (the active dataset's game version --
// see the config.js DATASETS registry). Everything else is shared: TBC only ADDS ids
// (gem item class, relic slot, rating stat types), and a vanilla row never carries them,
// so those tables stay merged rather than forked.
import { CORE, EXPANSION } from "./config.js";

// Who added what vanilla did not have (the `custom` flag): the name of the game and its badge.
export const ORIGIN = EXPANSION === "forever" ? { name: "WoW: Forever", tag: "New" } : { name: "Turtle WoW", tag: "TW" };
export const originTag = (custom, full = false) => (custom
  ? ` <span class="tagx tw-tag" title="Added by ${ORIGIN.name} (not in vanilla 1.12)">${full ? ORIGIN.name : ORIGIN.tag}</span>` : "");
// Whose world the home page promises.
export const WORLD = EXPANSION === "forever" ? "World of Warcraft: Forever" : "Turtle-WoW's world";
// Forever's own chances are not known to anybody: what there is comes from the vanilla tables.
export const CHANCE = EXPANSION === "forever" ? "Classic chance" : "Chance";

export const QUALITY = [
  { name: "Poor", color: "#9d9d9d" },
  { name: "Common", color: "#ffffff" },
  { name: "Uncommon", color: "#1eff00" },
  { name: "Rare", color: "#0070dd" },
  { name: "Epic", color: "#a335ee" },
  { name: "Legendary", color: "#ff8000" },
  { name: "Artifact", color: "#e6cc80" },
  { name: "Heirloom", color: "#e6cc80" },
];

export const ITEM_CLASS = {
  0: "Consumable", 1: "Container", 2: "Weapon", 3: "Gem", 4: "Armor",
  5: "Reagent", 6: "Projectile", 7: "Trade Goods", 8: "Generic", 9: "Recipe",
  10: "Money", 11: "Quiver", 12: "Quest", 13: "Key", 14: "Permanent", 15: "Miscellaneous",
};

export const WEAPON_SUBCLASS = {
  0: "One-Handed Axe", 1: "Two-Handed Axe", 2: "Bow", 3: "Gun",
  4: "One-Handed Mace", 5: "Two-Handed Mace", 6: "Polearm",
  7: "One-Handed Sword", 8: "Two-Handed Sword", 10: "Staff",
  13: "Fist Weapon", 14: "Miscellaneous", 15: "Dagger", 16: "Thrown",
  17: "Spear", 18: "Crossbow", 19: "Wand", 20: "Fishing Pole",
};

export const ARMOR_SUBCLASS = {
  0: "Miscellaneous", 1: "Cloth", 2: "Leather", 3: "Mail", 4: "Plate",
  6: "Shield", 7: "Libram", 8: "Idol", 9: "Totem", 10: "Sigil",
};

// The other classes with a subclass of their own. 8 and 9 of the containers are Turtle's.
export const CONTAINER_SUBCLASS = {
  0: "Bag", 1: "Soul Bag", 2: "Herb Bag", 3: "Enchanting Bag", 4: "Engineering Bag", 5: "Gem Bag",
  6: "Mining Bag", 7: "Leatherworking Bag", 8: "Cooking Bag", 9: "Fishing Bag",
};
export const ITEM_SUBCLASS = {
  1: CONTAINER_SUBCLASS, 2: WEAPON_SUBCLASS, 4: ARMOR_SUBCLASS,
  3: { 0: "Red", 1: "Blue", 2: "Yellow", 3: "Purple", 4: "Green", 5: "Orange", 6: "Meta", 7: "Simple", 8: "Prismatic" },
  6: { 2: "Arrow", 3: "Bullet" },
  9: { 0: "Book", 1: "Leatherworking", 2: "Tailoring", 3: "Engineering", 4: "Blacksmithing", 5: "Cooking",
    6: "Alchemy", 7: "First Aid", 8: "Enchanting", 9: "Fishing", 10: "Jewelcrafting" },
  11: { 2: "Quiver", 3: "Ammo Pouch" },
};

// Consumables, trade goods and miscellaneous items have no usable subclass, so the build
// works out a kind for them (items.kind, scripts/lib/itemkind.mjs). In menu order.
export const ITEM_KIND = {
  potion: "Potion", elixir: "Elixir", flask: "Flask", food: "Food & Drink", bandage: "Bandage",
  restore: "Healing & Mana", scroll: "Scroll", poison: "Poison",
  cloth: "Cloth", leather: "Leather", metal: "Metal & Stone", gem: "Gem", herb: "Herb", meat: "Cooking",
  elemental: "Elemental", enchanting: "Enchanting", jewel: "Jewelcrafting", parts: "Parts",
  explosives: "Explosives", devices: "Devices", enhancement: "Item Enhancement", supplies: "Vendor Supplies",
  mount: "Mount", pet: "Companion Pet", toy: "Toy", cosmetic: "Cosmetic", firework: "Firework", holiday: "Holiday",
  book: "Recipe & Spell Book", openable: "Openable", queststart: "Starts a Quest", turnin: "Quest Turn-in",
  material: "Crafting Material", reagent: "Reagent", readable: "Book & Letter", junk: "Junk", other: "Other",
};
export const KIND_CLASSES = new Set([0, 7, 15]);
/** "Potion", "Herb Bag", "Two-Handed Sword"...; "" where the class has no parts. */
export const itemSubtype = (it) => ITEM_KIND[it.kind] || ITEM_SUBCLASS[it.class]?.[it.subclass] || "";

// inventory_type -> equip slot label
export const INV_TYPE = {
  1: "Head", 2: "Neck", 3: "Shoulder", 4: "Shirt", 5: "Chest", 6: "Waist", 7: "Legs",
  8: "Feet", 9: "Wrist", 10: "Hands", 11: "Finger", 12: "Trinket", 13: "One-Hand",
  14: "Off Hand", 15: "Ranged (Bow)", 16: "Back", 17: "Two-Hand", 18: "Bag", 19: "Tabard",
  20: "Chest", 21: "Main Hand", 22: "Off Hand", 23: "Held In Off-hand", 24: "Ammo",
  25: "Thrown", 26: "Ranged (Gun/Wand)", 28: "Relic",
};

// stat_type -> label. 1.12 only ever uses 0-7; TBC (2.0) introduced the combat-rating
// stats, which most TBC gear carries. Additive, not forked -- a vanilla item never
// stores 12+, so listing them here can't affect the vanilla datasets, and omitting them
// would leave most TBC gear with blank stat lines.
export const STAT_TYPE = {
  0: "Mana", 1: "Health", 3: "Agility", 4: "Strength", 5: "Intellect",
  6: "Spirit", 7: "Stamina",
  12: "Defense Rating", 13: "Dodge Rating", 14: "Parry Rating", 15: "Block Rating",
  16: "Melee Hit Rating", 17: "Ranged Hit Rating", 18: "Spell Hit Rating",
  19: "Melee Crit Rating", 20: "Ranged Crit Rating", 21: "Spell Crit Rating",
  22: "Melee Hit Avoidance Rating", 23: "Ranged Hit Avoidance Rating",
  24: "Spell Hit Avoidance Rating", 25: "Melee Crit Avoidance Rating",
  26: "Ranged Crit Avoidance Rating", 27: "Spell Crit Avoidance Rating",
  28: "Melee Haste Rating", 29: "Ranged Haste Rating", 30: "Spell Haste Rating",
  31: "Hit Rating", 32: "Crit Rating", 33: "Hit Avoidance Rating",
  34: "Crit Avoidance Rating", 35: "Resilience Rating", 36: "Haste Rating",
  37: "Expertise Rating", 38: "Attack Power", 39: "Ranged Attack Power",
  40: "Feral Attack Power", 41: "Spell Healing Done", 42: "Spell Damage Done",
  43: "Mana Regeneration", 44: "Armor Penetration Rating", 45: "Spell Power",
};
// WoW: Forever writes nearly everything an item does here, and says it without "Rating".
if (EXPANSION === "forever") Object.assign(STAT_TYPE, {
  12: "Defense", 13: "Dodge", 14: "Parry", 15: "Block", 31: "Hit", 32: "Critical Strike", 36: "Haste", 37: "Expertise",
  41: "Spell Healing", 42: "Spell Damage", 43: "Mana per 5 sec.", 46: "Health per 5 sec.", 47: "Spell Piercing", 48: "Block Value", 50: "Armor",
  83: "Physical Damage", 84: "Holy Damage", 85: "Fire Damage", 86: "Nature Damage", 87: "Frost Damage", 88: "Shadow Damage", 89: "Arcane Damage",
  ...Object.fromEntries(["Two-Handed Axes", "Two-Handed Maces", "Two-Handed Swords", "Axes", "Bows", "Crossbows", "Daggers", "Dual Wield", "Fist Weapons",
    "Guns", "Maces", "Polearms", "Staves", "Swords", "Thrown", "Wands", "Alchemy", "Blacksmithing", "Enchanting", "Engineering", "Jewelcrafting",
    "Leatherworking", "Herbalism", "Mining", "Skinning", "Cooking", "First Aid", "Fishing", "Tailoring"].map((n, i) => [90 + i, `${n} Skill`])),
  119: "Fire Piercing", 120: "Nature Piercing", 121: "Frost Piercing", 122: "Shadow Piercing", 123: "Arcane Piercing", 124: "Spell Resistance",
  ...Object.fromEntries(["Humanoids", "Elementals", "Demons", "Undead", "Dragonkin", "Giants", "Beasts", "Mechanicals"].flatMap((n, i) =>
    [[125 + i, `Attack Power vs. ${n}`], [133 + i, `Spell Damage vs. ${n}`]])),
});

// TBC socket colours. item_template.socketColor_N and GemProperties.Type share this
// bitmask, and a gem may satisfy several colours at once (a purple gem is Red|Blue=10,
// a prismatic 14). A socket is drawn by its single colour; a GEM is described by the
// set of sockets it fits, hence the mask handling in socketColorName.
export const SOCKET_COLOR = { 1: "Meta", 2: "Red", 4: "Yellow", 8: "Blue" };
export const SOCKET_HEX = { 1: "#d8d8d8", 2: "#ff4d4d", 4: "#ffd34d", 8: "#4d9bff" };
/**
 * "Red", or "Red, Yellow or Blue" for a multi-colour gem; null when nothing is set.
 * Phrased the way the client does it ("Matches a Red, Yellow or Blue Socket.") rather
 * than with ampersands -- a gem matches ANY of its colours, it doesn't need all of them.
 */
export function socketColorName(mask) {
  if (!mask) return null;
  const names = Object.entries(SOCKET_COLOR).filter(([b]) => mask & b).map(([, n]) => n);
  if (!names.length) return null;
  if (names.length === 1) return names[0];
  return `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`;
}

export const BONDING = {
  1: "Binds when picked up", 2: "Binds when equipped",
  3: "Binds when used", 4: "Quest Item",
};

export const DMG_SCHOOL = {
  0: "", 1: "Holy", 2: "Fire", 3: "Nature", 4: "Frost", 5: "Shadow", 6: "Arcane",
};

export const SPELL_TRIGGER = {
  0: "Use:", 1: "Equip:", 2: "Chance on hit:", 5: "Use:",
};

// allowable_class bitmask (1.12)
export const CLASS_MASK = [
  [1, "Warrior"], [2, "Paladin"], [4, "Hunter"], [8, "Rogue"], [16, "Priest"],
  [64, "Shaman"], [128, "Mage"], [256, "Warlock"], [1024, "Druid"],
];

// profession skill_id -> name. Covers crafting + gathering (Jewelcrafting 755 is
// backported on Tortoise). Used by the "Requires profession" browse filter
// (items.required_skill) and the crafted-by profession shown on the item page.
const PROFESSIONS = [
  [171, "Alchemy"], [164, "Blacksmithing"], [185, "Cooking"], [333, "Enchanting"],
  [202, "Engineering"], [129, "First Aid"], [356, "Fishing"], [182, "Herbalism"],
  [755, "Jewelcrafting"], [165, "Leatherworking"], [186, "Mining"], [393, "Skinning"],
  [142, "Survival"], [197, "Tailoring"],
];
export const PROFESSION_LABEL = Object.fromEntries(PROFESSIONS);
// What the menus and filters offer: Survival is Turtle's own, Jewelcrafting Turtle's and TBC's.
const NO_PROFESSION = CORE === "turtle" ? [] : EXPANSION === "tbc" ? [142] : [142, 755];
export const PROFESSION = PROFESSIONS.filter(([id]) => !NO_PROFESSION.includes(id));
// Gathering professions produce no crafted item (no spell_creates rows), so the
// Crafting browse lists their learnable abilities + trainers instead of recipes.
export const GATHERING_SKILLS = new Set([356, 182, 393]); // Fishing, Herbalism, Skinning
// Trade-skill proficiency tiers, for sorting the learnable-abilities table.
export const SKILL_RANK_ORDER = { Apprentice: 1, Journeyman: 2, Expert: 3, Artisan: 4, Master: 5 };
// Max skill a profession can reach: World::GetConfigMaxSkillValue() = maxPlayerLevel*5
// (60 * 5 on Tortoise). Anything requiring more needs +Skinning gear.
// (60 * 5 on Tortoise; TBC raises the cap to 375 at level 70.)
export const MAX_SKILL = EXPANSION === "tbc" ? 375 : 300;
// Level cap. Drives the character sheet's level input and its upgrade look-ahead --
// a TBC loadout is routinely 61-70, and clamping those to 60 silently discarded the
// level the GearExport addon reported.
export const MAX_LEVEL = EXPANSION === "tbc" ? 70 : 60;
// Minimum Skinning skill needed to skin a creature of `level`. Server-exact --
// mangos `Spell::CheckCast` (SPELL_EFFECT_SKINNING) computes
//   ReqValue = (skillValue < 100 ? (level - 10) * 10 : level * 5)
// and fails with SPELL_FAILED_LOW_CASTLEVEL when ReqValue > skillValue. Which
// branch applies depends on the SKINNER's own skill, so the real gate is the
// easier of the two reachable requirements: the branches cross at level 20, so a
// level>=20 creature effectively needs level*5 and a lower one (level-10)*10.
export const skinningReq = (level) => (level >= 20 ? level * 5 : Math.max(1, (level - 10) * 10));

// resistance column -> tooltip label
export const RESISTANCES = [
  ["holy_res", "Holy"], ["fire_res", "Fire"], ["nature_res", "Nature"],
  ["frost_res", "Frost"], ["shadow_res", "Shadow"], ["arcane_res", "Arcane"],
];

// Multi-criteria gear filter (item browse): ordered groups mirroring the keys in
// the derived item_stats table. Keys MUST match item_stats.stat and the maps in
// scripts/lib/itemstats.mjs.
// 1.12 itemises avoidance/crit/hit as PERCENTAGES ("+1% Crit"); TBC replaced them with
// RATINGS ("+20 Crit Rating"), which are the same stat key but a different unit and an
// order of magnitude larger. The key stays stable so saved filters and weight sets keep
// resolving -- only the label changes, so the browse column doesn't claim a rating is a
// percent. Resilience and Expertise exist ONLY in TBC, so they are appended there
// rather than shown as permanently-empty options on a 1.12 dataset.
const TBC_RATING_LABEL = {
  def: "Defense Rating", dodge: "Dodge Rating", parry: "Parry Rating", block: "Block Rating",
  crit: "Crit Rating", spCrit: "Spell Crit Rating", hit: "Hit Rating", spHit: "Spell Hit Rating",
  haste: "Haste Rating",
};
const rate = (k, label) => [k, EXPANSION === "tbc" ? (TBC_RATING_LABEL[k] || label) : label];
const tbcOnly = (opts) => (EXPANSION === "tbc" ? opts : []);

const VERSUS = [["Undead", "Undead"], ["Demon", "Demons"], ["Beast", "Beasts"], ["Dragon", "Dragonkin"], ["Elemental", "Elementals"], ["Humanoid", "Humanoids"], ["Giant", "Giants"], ["Mechanical", "Mechanicals"]];
// Forever: one Hit and one Crit for blows and spells alike, both as points, and a few stats
// vanilla only had as text.
const FOREVER_CRITERIA = [
  { group: "Base Stats", options: [["str", "Strength"], ["agi", "Agility"], ["sta", "Stamina"], ["int", "Intellect"], ["spi", "Spirit"]] },
  { group: "Defense", options: [["armor", "Armor"], ["def", "Defense"], ["dodge", "Dodge"], ["parry", "Parry"], ["block", "Block"], ["blockVal", "Block Value"], ["firRes", "Fire Res"], ["natRes", "Nature Res"], ["froRes", "Frost Res"], ["shaRes", "Shadow Res"], ["arcRes", "Arcane Res"]] },
  { group: "Offensive", options: [["ap", "Attack Power"], ["rangedAp", "Ranged Attack Power"], ["feralAp", "Feral Attack Power"], ["sp", "Spell Power"], ["heal", "Healing Power"], ["crit", "Critical Strike"], ["hit", "Hit"], ["haste", "Haste"], ["expertise", "Expertise"], ["spPen", "Spell Piercing"], ["physDmg", "Physical Dmg"], ["dps", "Weapon DPS"]] },
  { group: "Spell School", options: [["spHoly", "Holy Dmg"], ["spFire", "Fire Dmg"], ["spFrost", "Frost Dmg"], ["spShadow", "Shadow Dmg"], ["spNature", "Nature Dmg"], ["spArcane", "Arcane Dmg"]] },
  { group: "Attack Power against", options: VERSUS.map(([k, n]) => [`ap${k}`, `AP vs. ${n}`]) },
  { group: "Spell Damage against", options: VERSUS.filter(([k]) => k !== "Giant" && k !== "Mechanical").map(([k, n]) => [`sp${k}`, `Spell Dmg vs. ${n}`]) },
  { group: "Utility", options: [["mp5", "Mana per 5"], ["hp5", "Health per 5"], ["runSpeed", "Run Speed %"], ["swimSpeed", "Swim Speed %"], ["mountSpeed", "Mount Speed %"]] },
  { group: "Weapon Skill", options: [["wSwords", "Swords"], ["wAxes", "Axes"], ["wMaces", "Maces"], ["wDaggers", "Daggers"], ["wFist", "Fist Weapons"], ["wPolearms", "Polearms"], ["w2hSwords", "2H Swords"], ["w2hAxes", "2H Axes"], ["w2hMaces", "2H Maces"], ["wBows", "Bows"]] },
  { group: "Profession Skill", options: [["skinning", "Skinning"], ["herbalism", "Herbalism"], ["mining", "Mining"]] },
];

export const GEAR_CRITERIA = EXPANSION === "forever" ? FOREVER_CRITERIA : [
  { group: "Base Stats", options: [["str", "Strength"], ["agi", "Agility"], ["sta", "Stamina"], ["int", "Intellect"], ["spi", "Spirit"]] },
  { group: "Defense", options: [["armor", "Armor"], rate("def", "Defense"), rate("dodge", "Dodge %"), rate("parry", "Parry %"), rate("block", "Block %"), ...tbcOnly([["resil", "Resilience Rating"]]), ["firRes", "Fire Res"], ["natRes", "Nature Res"], ["froRes", "Frost Res"], ["shaRes", "Shadow Res"], ["arcRes", "Arcane Res"]] },
  { group: "Offensive", options: [["ap", "Attack Power"], ["rangedAp", "Ranged Attack Power"], ["feralAp", "Feral Attack Power"], ["sp", "Spell Power"], ["heal", "Healing Power"], rate("crit", "Crit %"), rate("spCrit", "Spell Crit %"), rate("hit", "Hit %"), rate("spHit", "Spell Hit %"), ...tbcOnly([["expertise", "Expertise Rating"]]), ["dps", "Weapon DPS"]] },
  // School-specific spell power (aura 13, single-school mask). Generic "Spell Power"
  // above is the all-schools bonus; these only help spells of that school, so the
  // gear scorer counts them for matching specs only (e.g. Fire Dmg for a Fire mage).
  { group: "Spell School", options: [["spHoly", "Holy Dmg"], ["spFire", "Fire Dmg"], ["spFrost", "Frost Dmg"], ["spShadow", "Shadow Dmg"], ["spNature", "Nature Dmg"], ["spArcane", "Arcane Dmg"]] },
  { group: "Utility", options: [["mp5", "Mana per 5"], ["hp5", "Health per 5"], rate("haste", "Haste %"), ["leech", "Vampirism %"], ["runSpeed", "Run Speed %"], ["swimSpeed", "Swim Speed %"], ["mountSpeed", "Mount Speed %"]] },
  { group: "Weapon Skill", options: [["wSwords", "Swords"], ["wAxes", "Axes"], ["wMaces", "Maces"], ["wDaggers", "Daggers"], ["wPolearms", "Polearms"], ["w2hSwords", "2H Swords"], ["w2hAxes", "2H Axes"], ["w2hMaces", "2H Maces"], ["wBows", "Bows"], ["wGuns", "Guns"], ["wCrossbows", "Crossbows"]] },
  // Gathering-skill bonuses (MOD_SKILL auras, see itemstats.mjs SKILL_STAT). They
  // gate content rather than combat: skinning a level 61+ boss needs more than the
  // 300 cap, so the NPC page's Skinning requirement links here. Fishing is absent
  // on purpose -- browse has a dedicated `fishing` column for poles.
  { group: "Profession Skill", options: [["skinning", "Skinning"], ["herbalism", "Herbalism"], ["mining", "Mining"]] },
];

// flat key -> label (column headers + valid-key whitelist for the stats= URL param)
export const GEAR_STAT_LABEL = Object.fromEntries(GEAR_CRITERIA.flatMap((g) => g.options));

// Stat-weight presets for the gear-ranking Score column (aowow-style "best gear
// for spec"). Weights are relative multipliers on the item_stats values; % stats
// (crit/hit) carry higher weights than raw stats since their values are small, and
// armor a tiny one since its values are large. Rough starting points -- users tune
// them freely in the UI. Keys MUST be GEAR_STAT_LABEL keys.
const VANILLA_PRESETS = [
  // Max-level class/spec starters (standard 1.12 Classic theorycraft, approximate).
  // Existing ids kept so saved builds keep resolving. Customize any of them.
  { id: "warrior-dps", group: "Max level", label: "Warrior · Fury/Arms", weights: { str: 2, ap: 1, crit: 14, hit: 12, dps: 3, agi: 1 } },
  { id: "warrior-tank", group: "Max level", label: "Warrior · Protection", weights: { sta: 2, def: 12, dodge: 10, parry: 10, block: 6, str: 0.5, armor: 0.05 } },
  { id: "paladin-ret", group: "Max level", label: "Paladin · Retribution", weights: { str: 2, ap: 1, crit: 12, hit: 12, dps: 3, sp: 0.3 } },
  { id: "paladin-prot", group: "Max level", label: "Paladin · Protection", weights: { sta: 2, def: 12, dodge: 10, parry: 8, block: 6, str: 1, sp: 0.5, int: 0.3, armor: 0.05 } },
  { id: "paladin-holy", group: "Max level", label: "Paladin · Holy", weights: { heal: 1, mp5: 0.6, int: 0.3, sp: 0.4, spCrit: 6, spi: 0.2 } },
  { id: "hunter-dps", group: "Max level", label: "Hunter · Ranged", weights: { agi: 2, ap: 1, rangedAp: 1, crit: 12, hit: 12, dps: 2, int: 0.5 } },
  { id: "rogue-dps", group: "Max level", label: "Rogue · Combat/Assassination", weights: { agi: 2, ap: 1, crit: 14, hit: 12, dps: 3 } },
  { id: "priest-shadow", group: "Max level", label: "Priest · Shadow", weights: { sp: 1, spShadow: 1, spCrit: 8, spHit: 10, int: 0.3, mp5: 0.3, sta: 0.5 } },
  { id: "priest-heal", group: "Max level", label: "Priest · Holy/Discipline", weights: { heal: 1, mp5: 0.6, int: 0.3, sp: 0.4, spi: 0.3 } },
  { id: "shaman-enh", group: "Max level", label: "Shaman · Enhancement", weights: { ap: 1, str: 1.5, agi: 1, crit: 10, hit: 12, dps: 3, int: 0.3 } },
  { id: "shaman-ele", group: "Max level", label: "Shaman · Elemental", weights: { sp: 1, spNature: 1, spFire: 0.5, spCrit: 10, spHit: 10, int: 0.4, mp5: 0.3 } },
  { id: "shaman-resto", group: "Max level", label: "Shaman · Restoration", weights: { heal: 1, mp5: 0.6, int: 0.3, sp: 0.3, spi: 0.2 } },
  { id: "mage-fire", group: "Max level", label: "Mage · Fire", weights: { sp: 1, spFire: 1, spCrit: 12, spHit: 10, int: 0.4, mp5: 0.3 } },
  { id: "mage-frost", group: "Max level", label: "Mage · Frost/Arcane", weights: { sp: 1, spFrost: 1, spArcane: 0.5, spCrit: 8, spHit: 10, int: 0.5, mp5: 0.3 } },
  { id: "warlock-dps", group: "Max level", label: "Warlock · DPS", weights: { sp: 1, spShadow: 1, spFire: 1, spCrit: 10, spHit: 10, int: 0.4, mp5: 0.3, sta: 0.5, leech: 2 } },
  { id: "druid-balance", group: "Max level", label: "Druid · Balance", weights: { sp: 1, spNature: 1, spArcane: 1, spCrit: 10, spHit: 10, int: 0.4, mp5: 0.3 } },
  // Feral druids gain attack power from BOTH generic AP and druid-form-only ("feral")
  // AP, so these are the only presets that weight `feralAp` (see itemstats.mjs). Every
  // other spec omits it, so form-gated weapon AP no longer inflates their scores.
  { id: "feral-dps", group: "Max level", label: "Druid · Feral DPS", weights: { agi: 2, str: 1.5, ap: 1, feralAp: 1, crit: 12, hit: 10, leech: 2 } },
  { id: "druid-feral-tank", group: "Max level", label: "Druid · Feral Tank", weights: { sta: 2, agi: 1.5, feralAp: 0.5, armor: 0.06, def: 8, dodge: 8 } },
  { id: "druid-resto", group: "Max level", label: "Druid · Restoration", weights: { heal: 1, mp5: 0.6, int: 0.3, sp: 0.3, spi: 0.2 } },
  // Generic caster/leveling-caster don't know the school, so they weight every school
  // (behaves like the old all-schools "sp"); pick a specific spec for school filtering.
  { id: "caster-dps", group: "Max level", label: "Caster · DPS (generic)", weights: { sp: 1, spHoly: 1, spFire: 1, spFrost: 1, spShadow: 1, spNature: 1, spArcane: 1, spCrit: 14, spHit: 10, int: 0.3, mp5: 0.4 } },
  { id: "healer", group: "Max level", label: "Healer (generic)", weights: { heal: 1, mp5: 0.6, sp: 0.5, int: 0.3, spi: 0.2 } },
  { id: "tank-avoid", group: "Max level", label: "Tank · Avoidance (generic)", weights: { def: 12, dodge: 10, parry: 10, sta: 1.5, armor: 0.05, block: 5 } },
  // Leveling: survival (Stamina) + primary stat + weapon throughput dominate; hit/crit
  // matter less than at 60, and mana regen (spi/mp5) keeps casters killing between drinks.
  { id: "lvl-melee", group: "Leveling", label: "Leveling · Melee (Str)", weights: { sta: 2, str: 2, ap: 1, dps: 4, crit: 5, leech: 2 } },
  { id: "lvl-melee-agi", group: "Leveling", label: "Leveling · Melee (Agi)", weights: { sta: 2, agi: 2, ap: 1, dps: 4, crit: 5, leech: 2 } },
  { id: "lvl-hunter", group: "Leveling", label: "Leveling · Hunter", weights: { agi: 2, sta: 1.5, ap: 1, rangedAp: 1, dps: 3, int: 0.4 } },
  { id: "lvl-caster", group: "Leveling", label: "Leveling · Caster", weights: { sta: 1.5, sp: 1, spHoly: 1, spFire: 1, spFrost: 1, spShadow: 1, spNature: 1, spArcane: 1, int: 0.6, spi: 0.6, spCrit: 5, leech: 2 } },
  { id: "lvl-healer", group: "Leveling", label: "Leveling · Healer", weights: { sta: 1, heal: 1, int: 0.6, spi: 0.6, mp5: 0.6 } },
  { id: "lvl-tank", group: "Leveling", label: "Leveling · Tank", weights: { sta: 3, armor: 0.06, str: 1, def: 6, dodge: 5, block: 4 } },
  // Paladin tank: leveling tank base, but a NEGATIVE weapon-speed weight favours
  // fast 1H (faster swings -> more Spiritual Attunement / Seal mana regen + threat),
  // plus a little Intellect for the mana pool. (speed = swing time in seconds.)
  { id: "lvl-pala-tank", group: "Leveling", label: "Leveling · Paladin Tank", weights: { sta: 3, def: 6, dodge: 5, block: 4, str: 1, armor: 0.06, int: 0.5, speed: -3 } },
];

// ---- TBC (2.4.3) presets ------------------------------------------------------
//
// A separate set is not cosmetic: 1.12 itemises avoidance/crit/hit as PERCENTAGES and
// TBC as RATINGS, under the SAME stat keys. A vanilla preset's `crit: 14` means "14 per
// 1% crit"; applied to a TBC item carrying +20 crit RATING it scores 280 instead of ~13,
// so the vanilla set doesn't merely lose accuracy on TBC -- it mis-ranks gear by ~20x.
//
// Rather than hand-pick 20 sets of magic numbers, the weights below are written in the
// SAME "per 1%" terms as the vanilla presets and converted to per-rating-point by one
// table. That keeps the two sets directly comparable, puts the conversion in a single
// auditable place, and means a reviewer only has to check the game constants.
//
// Level-70 rating conversions (2.4.3 gameplay constants): rating points per 1% of the
// thing the stat buys. `def` is the exception and is per 1 point of defense SKILL,
// because the vanilla weights it converts are themselves per skill point.
//
// expertise is 15.77 rather than the more familiar 3.94 on purpose: 3.94 rating = 1
// expertise, but 1 expertise = 0.25% of attacks no longer dodged, so a full 1% costs
// 3.94 / 0.25 = 15.77 rating. Using 3.94 here would silently value expertise 4x its
// worth. That it lands on the same number as hit is the real result, not a coincidence
// -- both buy "attacks that connect", so a spec's expertise weight equals its hit one.
const RATING_CONV = {
  crit: 22.08, spCrit: 22.08, hit: 15.77, spHit: 12.62, haste: 15.77,
  resil: 39.42, def: 2.37, dodge: 18.92, parry: 23.65, block: 7.88, expertise: 15.77,
};
const toRatings = (w) => Object.fromEntries(Object.entries(w).map(([k, v]) =>
  [k, RATING_CONV[k] ? Math.round((v / RATING_CONV[k]) * 1000) / 1000 : v]));
const tbc = (id, group, label, weights) => ({ id, group, label, weights: toRatings(weights) });

const TBC_PRESETS = [
  // Ids match the vanilla set wherever the spec exists in both, so a saved build or a
  // shared ?weights= link keeps resolving when the dataset changes.
  // Melee anchor: ap = 1. TBC gives 1 Str = 2 AP for warrior/paladin, 1 for the rest.
  tbc("warrior-dps", "Max level", "Warrior · Fury/Arms", { str: 2, ap: 1, crit: 14, hit: 18, expertise: 18, haste: 12, dps: 3, agi: 1 }),
  tbc("warrior-tank", "Max level", "Warrior · Protection", { sta: 2.5, def: 14, dodge: 10, parry: 10, block: 6, resil: 4, str: 0.5, armor: 0.05, expertise: 8 }),
  tbc("paladin-ret", "Max level", "Paladin · Retribution", { str: 2, ap: 1, crit: 12, hit: 18, expertise: 18, haste: 10, dps: 3, sp: 0.5 }),
  tbc("paladin-prot", "Max level", "Paladin · Protection", { sta: 2.5, def: 14, dodge: 8, parry: 6, block: 6, str: 1, sp: 0.6, int: 0.3, armor: 0.05 }),
  tbc("paladin-holy", "Max level", "Paladin · Holy", { heal: 1, mp5: 0.8, int: 0.4, sp: 0.4, spCrit: 6, haste: 6, spi: 0.1 }),
  // Hunters scale off Agility (crit + ranged AP) and are hit-capped hard; ranged AP is
  // tracked separately from melee AP (see itemstats.mjs), so both are weighted.
  tbc("hunter-dps", "Max level", "Hunter · Ranged", { agi: 2, ap: 1, rangedAp: 1, crit: 12, hit: 20, haste: 10, dps: 2, int: 0.3 }),
  tbc("rogue-dps", "Max level", "Rogue · Combat/Assassination", { agi: 2, ap: 1, crit: 14, hit: 20, expertise: 20, haste: 12, dps: 3 }),
  tbc("priest-shadow", "Max level", "Priest · Shadow", { sp: 1, spShadow: 1, spCrit: 6, spHit: 14, haste: 8, int: 0.3, mp5: 0.2, sta: 0.5, spi: 0.2 }),
  tbc("priest-heal", "Max level", "Priest · Holy/Discipline", { heal: 1, mp5: 0.8, int: 0.4, sp: 0.4, spi: 0.4, haste: 6, spCrit: 4 }),
  tbc("shaman-enh", "Max level", "Shaman · Enhancement", { ap: 1, str: 1, agi: 1.5, crit: 10, hit: 20, expertise: 20, haste: 14, dps: 3, int: 0.3 }),
  tbc("shaman-ele", "Max level", "Shaman · Elemental", { sp: 1, spNature: 1, spFire: 0.5, spCrit: 10, spHit: 14, haste: 8, int: 0.4, mp5: 0.2 }),
  tbc("shaman-resto", "Max level", "Shaman · Restoration", { heal: 1, mp5: 0.8, int: 0.4, sp: 0.3, haste: 6, spi: 0.2 }),
  tbc("mage-fire", "Max level", "Mage · Fire", { sp: 1, spFire: 1, spCrit: 12, spHit: 14, haste: 8, int: 0.4, mp5: 0.2 }),
  tbc("mage-frost", "Max level", "Mage · Frost/Arcane", { sp: 1, spFrost: 1, spArcane: 0.5, spCrit: 8, spHit: 14, haste: 8, int: 0.5, mp5: 0.2 }),
  tbc("warlock-dps", "Max level", "Warlock · DPS", { sp: 1, spShadow: 1, spFire: 1, spCrit: 8, spHit: 14, haste: 8, int: 0.4, mp5: 0.2, sta: 0.5 }),
  tbc("druid-balance", "Max level", "Druid · Balance", { sp: 1, spNature: 1, spArcane: 1, spCrit: 10, spHit: 14, haste: 8, int: 0.4, mp5: 0.2 }),
  tbc("feral-dps", "Max level", "Druid · Feral DPS", { agi: 2, str: 1.5, ap: 1, feralAp: 1, crit: 12, hit: 18, expertise: 18, haste: 10 }),
  tbc("druid-feral-tank", "Max level", "Druid · Feral Tank", { sta: 2.5, agi: 2, feralAp: 0.5, armor: 0.06, def: 8, dodge: 10, resil: 4 }),
  tbc("druid-resto", "Max level", "Druid · Restoration", { heal: 1, mp5: 0.8, int: 0.4, sp: 0.3, haste: 6, spi: 0.2 }),
  tbc("caster-dps", "Max level", "Caster · DPS (generic)", { sp: 1, spHoly: 1, spFire: 1, spFrost: 1, spShadow: 1, spNature: 1, spArcane: 1, spCrit: 10, spHit: 14, haste: 8, int: 0.3, mp5: 0.3 }),
  tbc("healer", "Max level", "Healer (generic)", { heal: 1, mp5: 0.8, sp: 0.5, int: 0.4, spi: 0.3, haste: 6 }),
  tbc("tank-avoid", "Max level", "Tank · Avoidance (generic)", { def: 14, dodge: 10, parry: 10, block: 5, sta: 2, armor: 0.05, resil: 4 }),
  // Arena/PvP: resilience is TBC's defining PvP stat and has no 1.12 counterpart, so
  // these three have no vanilla equivalent and use new ids.
  tbc("pvp-melee", "PvP", "PvP · Melee", { resil: 14, sta: 2.5, ap: 1, str: 1.5, agi: 1.5, crit: 8, hit: 14, expertise: 14, dps: 2 }),
  tbc("pvp-caster", "PvP", "PvP · Caster", { resil: 14, sta: 2.5, sp: 1, spCrit: 8, spHit: 12, haste: 6, int: 0.3 }),
  tbc("pvp-healer", "PvP", "PvP · Healer", { resil: 14, sta: 2.5, heal: 1, mp5: 0.6, int: 0.4, haste: 6, spi: 0.2 }),
  // Leveling 60-70: survival + primary stat + throughput. Ratings are scarce and
  // near-worthless at these levels, so they stay low.
  tbc("lvl-melee", "Leveling", "Leveling · Melee (Str)", { sta: 2, str: 2, ap: 1, dps: 4, crit: 5 }),
  tbc("lvl-melee-agi", "Leveling", "Leveling · Melee (Agi)", { sta: 2, agi: 2, ap: 1, dps: 4, crit: 5 }),
  tbc("lvl-hunter", "Leveling", "Leveling · Hunter", { agi: 2, sta: 1.5, ap: 1, rangedAp: 1, dps: 3, int: 0.4 }),
  tbc("lvl-caster", "Leveling", "Leveling · Caster", { sta: 1.5, sp: 1, spHoly: 1, spFire: 1, spFrost: 1, spShadow: 1, spNature: 1, spArcane: 1, int: 0.6, spi: 0.6, spCrit: 5 }),
  tbc("lvl-healer", "Leveling", "Leveling · Healer", { sta: 1, heal: 1, int: 0.6, spi: 0.6, mp5: 0.6 }),
  tbc("lvl-tank", "Leveling", "Leveling · Tank", { sta: 3, armor: 0.06, str: 1, def: 6, dodge: 5, block: 4 }),
];

// ---- WoW: Forever -------------------------------------------------------------
// The vanilla sets, said in its units: points of Hit and Crit that serve blows and spells
// alike. Points per 1% at level 60, from the client's combat rating table; a point of Defense
// is still a point of Defense.
const FOREVER_CONV = { crit: 14, hit: 10, haste: 10, dodge: 12, parry: 15, block: 5 };
const FOREVER_PRESETS = EXPANSION !== "forever" ? [] : VANILLA_PRESETS.map((p) => {
  const { spCrit, spHit, leech, ...w } = p.weights;
  if (spCrit) w.crit = Math.max(w.crit || 0, spCrit);
  if (spHit) w.hit = Math.max(w.hit || 0, spHit);
  return { ...p, weights: Object.fromEntries(Object.entries(w).map(([k, v]) => [k, FOREVER_CONV[k] ? Math.round((v / FOREVER_CONV[k]) * 1000) / 1000 : v])) };
});

export const STAT_WEIGHT_PRESETS = { tbc: TBC_PRESETS, forever: FOREVER_PRESETS }[EXPANSION] || VANILLA_PRESETS;
export const STAT_WEIGHT_PRESET_MAP = Object.fromEntries(STAT_WEIGHT_PRESETS.map((p) => [p.id, p]));

// item acquisition sources (key/label, in display order) — powers the browse
// Source filter + tag column and the item-detail header tags. Derived at build
// time into the item_sources table (see scripts/build-db.mjs).
export const ITEM_SOURCE = [
  ["drop", "Drop"], ["skin", "Skinning"], ["pick", "Pickpocket"],
  ["object", "Object"], ["container", "Container"], ["disenchant", "Disenchant"],
  ["vendor", "Vendor"], ["quest", "Quest"], ["crafted", "Crafted"], ["pvp", "PvP"],
  ["worlddrop", "World Drop"], ["unobtainable", "Unobtainable"],
];

export const CREATURE_TYPE = {
  1: "Beast", 2: "Dragonkin", 3: "Demon", 4: "Elemental", 5: "Giant", 6: "Undead",
  7: "Humanoid", 8: "Critter", 9: "Mechanical", 10: "Not specified", 11: "Totem",
  12: "Non-combat Pet", 13: "Gas Cloud",
};

export const CREATURE_RANK = {
  1: "Elite", 2: "Rare Elite", 3: "World Boss", 4: "Rare",
};

// npc_flags bits. TBC renumbered nearly all of them, so the same bit means different things:
// 128 is an innkeeper in 1.12 and a vendor in TBC. WoW: Forever's data keeps the 1.12 ones.
export const NPC_FLAG = EXPANSION === "tbc"
  ? { quest: 2, trainer: 16, vendor: 128, repair: 4096, flight: 8192, inn: 65536, bank: 131072, auction: 2097152, stable: 4194304 }
  : { quest: 2, trainer: 16, vendor: 4, repair: 16384, flight: 8, inn: 128, bank: 256, auction: 4096, stable: 8192 };
const NPC_ROLE = {
  quest: "Quest Giver", trainer: "Trainer", vendor: "Vendor", repair: "Repair", flight: "Flight Master",
  inn: "Innkeeper", bank: "Banker", auction: "Auctioneer", stable: "Stable Master",
};

/** Which of an item's equip spells (their texts, in order) always hold. "+14 Attack Power. This
 *  effect is tripled in Forest areas" is two spells: 14 with that text, and 28 with none, which
 *  the game switches on in a forest. */
export function alwaysOn(texts) {
  const some = texts.some((t) => /\b(doubled|tripled|additional \d+)\b/i.test(t || ""));
  return texts.map((t) => !!t || !some);
}

export function npcRoles(flags) {
  if (!flags) return [];
  return Object.keys(NPC_ROLE).filter((k) => flags & NPC_FLAG[k]).map((k) => NPC_ROLE[k]);
}

export function classRestrictions(mask) {
  if (mask === -1 || mask === 0) return null;
  const out = [];
  for (const [bit, name] of CLASS_MASK) if (mask & bit) out.push(name);
  // all classes set == no restriction; don't render the line
  if (!out.length || out.length === CLASS_MASK.length) return null;
  return out;
}

// Representative class mask for an item set: the smallest positive member mask
// (the real class bit; skips all-classes shared pieces like a set trinket).
// Returns 0 when no member is class-restricted. Pair with classRestrictions().
export function setClassMask(members) {
  let m = 0;
  for (const x of members || []) {
    const a = x.ac;
    if (a > 0 && (m === 0 || a < m)) m = a;
  }
  return m;
}

// Playable races: ChrRaces id, name, side (1 Alliance, 2 Horde) and home faction. A race's
// bit in a race mask is 1 << (id - 1). Per dataset, because the games DISAGREE: 10 is Turtle's
// High Elf (ALLIANCE) and TBC's Blood Elf (HORDE), and only Turtle has a playable Goblin.
const RACES_VANILLA = [
  [1, "Human", 1, "Stormwind"], [2, "Orc", 2, "Orgrimmar"], [3, "Dwarf", 1, "Ironforge"], [4, "Night Elf", 1, "Darnassus"],
  [5, "Undead", 2, "Undercity"], [6, "Tauren", 2, "Thunder Bluff"], [7, "Gnome", 1, "Gnomeregan Exiles"], [8, "Troll", 2, "Darkspear Trolls"],
];
const RACES_ADDED = EXPANSION === "tbc" ? [[10, "Blood Elf", 2, "Silvermoon City"], [11, "Draenei", 1, "Exodar"]]
  // ids 95 and 96 in the client: see raceMask in scripts/build-forever-source.mjs
  : EXPANSION === "forever" ? [[9, "High Order Skyborne", 1, ""], [10, "Windshaper Skyborne", 2, ""]]
  : CORE === "turtle" ? [[9, "Goblin", 2, "Durotar Labor Union"], [10, "High Elf", 1, "Silvermoon Remnant"]] : [];
export const RACES = [...RACES_VANILLA, ...RACES_ADDED].map(([id, name, team, home]) => ({ id, name, team, home, bit: 1 << (id - 1) }));
const sideMask = (team) => RACES.filter((r) => r.team === team).reduce((m, r) => m | r.bit, 0);
export const RACE_ALLIANCE_ALL = sideMask(1), RACE_HORDE_ALL = sideMask(2);
const RACE_ALL = RACE_ALLIANCE_ALL | RACE_HORDE_ALL;

// Names for an allowable-race gate: a whole side by its name, null when everyone may.
// Server masks carry bits of races the dataset does not have, hence the & first.
export function raceRestrictions(mask) {
  const m = mask & RACE_ALL;
  if (!m || m === RACE_ALL) return null;
  if (m === RACE_ALLIANCE_ALL) return ["Alliance"];
  if (m === RACE_HORDE_ALL) return ["Horde"];
  return RACES.filter((r) => m & r.bit).map((r) => r.name);
}

// The side a quest is offered to, from its race gate (quests.reqraces), as an NPC's `team`:
// 1 Alliance, 2 Horde, 0 anyone (no gate, or races of both sides).
export function questTeam(reqraces) {
  const a = reqraces & RACE_ALLIANCE_ALL, h = reqraces & RACE_HORDE_ALL;
  return a && !h ? 1 : h && !a ? 2 : 0;
}

// quest_template.Type -> label (1.12 subset present in the data; unknown -> blank)
export const QUEST_TYPE = { 1: "Group", 41: "PvP", 62: "Raid", 81: "Dungeon", 82: "World Event" };

// map id -> continent label (open-world). Others are instances.
export const CONTINENT = { 0: "Eastern Kingdoms", 1: "Kalimdor", 530: "Outland" };

// gameobject_template.type -> label (1.12; only the player-facing ones named).
export const GAMEOBJECT_TYPE = {
  0: "Door", 1: "Button", 2: "Quest Giver", 3: "Chest", 5: "Generic", 6: "Trap",
  7: "Chair", 8: "Spell Focus", 9: "Text", 10: "Goober", 11: "Transport",
  17: "Fishing Node", 18: "Summoning Ritual", 19: "Mailbox", 22: "Spell Caster",
  23: "Meeting Stone", 25: "Fishing Hole",
};

// reputation standing index (required_reputation_rank / quest gates)
export const REP_STANDING = {
  0: "Hated", 1: "Hostile", 2: "Unfriendly", 3: "Neutral",
  4: "Friendly", 5: "Honored", 6: "Revered", 7: "Exalted",
};
// Cumulative reputation (from the start of Neutral) needed to REACH each standing.
// Classic spans: Neutral 3000, Friendly 6000, Honored 12000, Revered 21000.
export const REP_TO_STANDING = { 4: 3000, 5: 9000, 6: 21000, 7: 42000 };
export const REP_EXALTED = 42000;
// highest standing index a cumulative rep total reaches (from Neutral).
export function repStandingReached(rep) {
  let st = 3;
  for (const s of [4, 5, 6, 7]) if (rep >= REP_TO_STANDING[s]) st = s;
  return st;
}

// Negative ZoneOrSort -> category, from the client QuestSort.dbc (positive
// ZoneOrSort is an areas.entry zone name instead). Authoritative, extracted once.
export const QUEST_SORT = {
  "-1": "Epic", "-22": "Seasonal", "-24": "Herbalism", "-25": "Survival",
  "-61": "Warlock", "-81": "Warrior", "-82": "Shaman", "-101": "Fishing",
  "-121": "Blacksmithing", "-141": "Paladin", "-161": "Mage", "-162": "Rogue",
  "-181": "Alchemy", "-182": "Leatherworking", "-201": "Engineering", "-221": "Treasure Map",
  "-241": "Daily Quest", "-261": "Hunter", "-262": "Priest", "-263": "Druid",
  "-264": "Tailoring", "-284": "Special", "-304": "Cooking", "-324": "First Aid",
  "-344": "Legendary", "-364": "Darkmoon Faire", "-365": "Ahn'Qiraj War",
  "-366": "Lunar Festival", "-367": "Reputation", "-368": "Invasion",
  "-369": "Midsummer", "-371": "Inscription", "-374": "Noblegarden",
  // WoW: Forever
  "-641": "Nightmare Incursions", "-644": "Blackrock Eruption", "-660": "The High Order", "-666": "Camping", "-676": "Night Elf",
};

// Quest "zone" field: positive -> area name (passed in), negative -> sort category.
export function questZoneLabel(zone, zoneName) {
  if (zone > 0) return zoneName || "";
  if (zone < 0) return QUEST_SORT[zone] || "";
  return "";
}

export function money(copper) {
  const g = Math.floor(copper / 10000);
  const s = Math.floor((copper % 10000) / 100);
  const c = copper % 100;
  return { g, s, c };
}

// ---- Spell detail (WoW 1.12 enums) ----
// Maps are partial by design: the spell page falls back to "#N" for unmapped
// values, so only high-confidence entries are listed (no fabricated labels).
export const SPELL_SCHOOL = { 0: "Physical", 1: "Holy", 2: "Fire", 3: "Nature", 4: "Frost", 5: "Shadow", 6: "Arcane" };
// spell-browse category buckets, in the order build-db assigns them (skill-line)
export const SPELL_CATEGORIES = ["Class Skills", "Professions", "Secondary Skills", "Weapon Skills", "Armor Proficiencies", "Languages", "Racial Traits"];
export const POWER_TYPE = { 0: "Mana", 1: "Rage", 2: "Focus", 3: "Energy", 4: "Happiness" };
export const SPELL_DISPEL = { 1: "Magic", 2: "Curse", 3: "Disease", 4: "Poison", 5: "Stealth", 6: "Invisibility" };
export const SPELL_MECHANIC = {
  1: "Charmed", 2: "Disoriented", 3: "Disarmed", 4: "Distracted", 5: "Fleeing",
  6: "Fumbling", 7: "Rooted", 8: "Pacified", 9: "Silenced", 10: "Asleep",
  11: "Ensnared", 12: "Stunned", 13: "Frozen", 14: "Incapacitated", 15: "Bleeding",
  16: "Healing", 17: "Polymorphed", 18: "Banished", 19: "Shielded", 20: "Shackled",
  21: "Mounted", 23: "Slowed", 24: "Horrified", 25: "Invulnerable", 26: "Interrupted",
  27: "Dazed", 28: "Discovery", 29: "Immune Shield", 30: "Sapped", 31: "Enraged",
};
// Spell effect + aura type names, generated from the server source enums
// (SpellDefines.h SpellEffects / SpellAuraDefines.h AuraType, 1.12). Authoritative
// for this MaNGOS fork; ids beyond the enums (Turtle-custom auras >=200) fall back
// to "Aura #id" in the viewer.
export const SPELL_EFFECT = {
  0: "None", 1: "Instakill", 2: "School Damage", 3: "Dummy", 4: "Portal Teleport", 5: "Teleport Units",
  6: "Apply Aura", 7: "Environmental Damage", 8: "Power Drain", 9: "Health Leech", 10: "Heal", 11: "Bind",
  12: "Portal", 13: "Ritual Base", 14: "Ritual Specialize", 15: "Ritual Activate Portal", 16: "Quest Complete",
  17: "Weapon Damage Noschool", 18: "Resurrect", 19: "Add Extra Attacks", 20: "Dodge", 21: "Evade",
  22: "Parry", 23: "Block", 24: "Create Item", 25: "Weapon", 26: "Defense", 27: "Persistent Area Aura",
  28: "Summon", 29: "Leap", 30: "Energize", 31: "Weapon % Damage", 32: "Trigger Missile", 33: "Open Lock",
  34: "Summon Change Item", 35: "Apply Area Aura Party", 36: "Learn Spell", 37: "Spell Defense", 38: "Dispel",
  39: "Language", 40: "Dual Wield", 41: "Summon Wild", 42: "Summon Guardian", 43: "Teleport Units Face Caster",
  44: "Skill Step", 45: "Add Honor", 46: "Spawn", 47: "Trade Skill", 48: "Stealth", 49: "Detect",
  50: "Trans Door", 51: "Force Critical Hit", 52: "Guarantee Hit", 53: "Enchant Item",
  54: "Enchant Item Temporary", 55: "Tamecreature", 56: "Summon Pet", 57: "Learn Pet Spell",
  58: "Weapon Damage", 59: "Open Lock Item", 60: "Proficiency", 61: "Send Event", 62: "Power Burn",
  63: "Threat", 64: "Trigger Spell", 65: "Health Funnel", 66: "Power Funnel", 67: "Heal Max Health",
  68: "Interrupt Cast", 69: "Distract", 70: "Pull", 71: "Pickpocket", 72: "Add Farsight",
  73: "Summon Possessed", 74: "Summon Totem", 75: "Heal Mechanical", 76: "Summon Object Wild",
  77: "Script Effect", 78: "Attack", 79: "Sanctuary", 80: "Add Combo Points", 81: "Create House",
  82: "Bind Sight", 83: "Duel", 84: "Stuck", 85: "Summon Player", 86: "Activate Object",
  87: "Summon Totem Slot1", 88: "Summon Totem Slot2", 89: "Summon Totem Slot3", 90: "Summon Totem Slot4",
  91: "Threat All", 92: "Enchant Held Item", 93: "Summon Phantasm", 94: "Self Resurrect", 95: "Skinning",
  96: "Charge", 97: "Summon Critter", 98: "Knock Back", 99: "Disenchant", 100: "Inebriate", 101: "Feed Pet",
  102: "Dismiss Pet", 103: "Reputation", 104: "Summon Object Slot1", 105: "Summon Object Slot2",
  106: "Summon Object Slot3", 107: "Summon Object Slot4", 108: "Dispel Mechanic", 109: "Summon Dead Pet",
  110: "Destroy All Totems", 111: "Durability Damage", 112: "Summon Demon", 113: "Resurrect New",
  114: "Attack Me", 115: "Durability Damage %", 116: "Skin Player Corpse", 117: "Spirit Heal", 118: "Skill",
  119: "Apply Area Aura Pet", 120: "Teleport Graveyard", 121: "Normalized Weapon Dmg", 123: "Send Taxi",
  124: "Player Pull", 125: "Modify Threat %", 128: "Apply Area Aura Friend", 129: "Apply Area Aura Enemy",
  130: "Despawn Object", 131: "Nostalrius", 132: "Apply Area Aura Raid", 133: "Apply Area Aura Owner",
};
export const SPELL_AURA = {
  0: "None", 1: "Bind Sight", 2: "Mod Possess", 3: "Periodic Damage", 4: "Dummy", 5: "Mod Confuse",
  6: "Mod Charm", 7: "Mod Fear", 8: "Periodic Heal", 9: "Mod Attackspeed", 10: "Mod Threat", 11: "Mod Taunt",
  12: "Mod Stun", 13: "Mod Damage Done", 14: "Mod Damage Taken", 15: "Damage Shield", 16: "Mod Stealth",
  17: "Mod Stealth Detect", 18: "Mod Invisibility", 19: "Mod Invisibility Detection", 20: "Obs Mod Health",
  21: "Obs Mod Mana", 22: "Mod Resistance", 23: "Periodic Trigger Spell", 24: "Periodic Energize",
  25: "Mod Pacify", 26: "Mod Root", 27: "Mod Silence", 28: "Reflect Spells", 29: "Mod Stat", 30: "Mod Skill",
  31: "Mod Increase Speed", 32: "Mod Increase Mounted Speed", 33: "Mod Decrease Speed",
  34: "Mod Increase Health", 35: "Mod Increase Energy", 36: "Mod Shapeshift", 37: "Effect Immunity",
  38: "State Immunity", 39: "School Immunity", 40: "Damage Immunity", 41: "Dispel Immunity",
  42: "Proc Trigger Spell", 43: "Proc Trigger Damage", 44: "Track Creatures", 45: "Track Resources",
  46: "Mod Parry Skill", 47: "Mod Parry %", 48: "Mod Dodge Skill", 49: "Mod Dodge %", 50: "Mod Block Skill",
  51: "Mod Block %", 52: "Mod Crit %", 53: "Periodic Leech", 54: "Mod Hit Chance", 55: "Mod Spell Hit Chance",
  56: "Transform", 57: "Mod Spell Crit Chance", 58: "Mod Increase Swim Speed", 59: "Mod Damage Done Creature",
  60: "Mod Pacify Silence", 61: "Mod Scale", 62: "Periodic Health Funnel", 63: "Periodic Mana Funnel",
  64: "Periodic Mana Leech", 65: "Mod Casting Speed Not Stack", 66: "Feign Death", 67: "Mod Disarm",
  68: "Mod Stalked", 69: "School Absorb", 70: "Extra Attacks", 71: "Mod Spell Crit Chance School",
  72: "Mod Power Cost School %", 73: "Mod Power Cost School", 74: "Reflect Spells School", 75: "Mod Language",
  76: "Far Sight", 77: "Mechanic Immunity", 78: "Mounted", 79: "Mod Damage % Done", 80: "Mod % Stat",
  81: "Split Damage %", 82: "Water Breathing", 83: "Mod Base Resistance", 84: "Mod Regen",
  85: "Mod Power Regen", 86: "Channel Death Item", 87: "Mod Damage % Taken", 88: "Mod Health Regen %",
  89: "Periodic Damage %", 90: "Mod Resist Chance", 91: "Mod Detect Range", 92: "Prevents Fleeing",
  93: "Mod Unattackable", 94: "Interrupt Regen", 95: "Ghost", 96: "Spell Magnet", 97: "Mana Shield",
  98: "Mod Skill Talent", 99: "Mod Attack Power", 100: "Auras Visible", 101: "Mod Resistance %",
  102: "Mod Melee Attack Power Versus", 103: "Mod Total Threat", 104: "Water Walk", 105: "Feather Fall",
  106: "Hover", 107: "Add Flat Modifier", 108: "Add % Modifier", 109: "Add Target Trigger",
  110: "Mod Power Regen %", 111: "Add Caster Hit Trigger", 112: "Override Class Scripts",
  113: "Mod Ranged Damage Taken", 114: "Mod Ranged Damage Taken %", 115: "Mod Healing",
  116: "Mod Regen During Combat", 117: "Mod Mechanic Resistance", 118: "Mod Healing %",
  119: "Share Pet Tracking", 120: "Untrackable", 121: "Empathy", 122: "Mod Offhand Damage %",
  123: "Mod Target Resistance", 124: "Mod Ranged Attack Power", 125: "Mod Melee Damage Taken",
  126: "Mod Melee Damage Taken %", 127: "Ranged Attack Power Attacker Bonus", 128: "Mod Possess Pet",
  129: "Mod Speed Always", 130: "Mod Mounted Speed Always", 131: "Mod Ranged Attack Power Versus",
  132: "Mod Increase Energy %", 133: "Mod Increase Health %", 134: "Mod Mana Regen Interrupt",
  135: "Mod Healing Done", 136: "Mod Healing Done %", 137: "Mod Total Stat Percentage", 138: "Mod Melee Haste",
  139: "Force Reaction", 140: "Mod Ranged Haste", 141: "Mod Ranged Ammo Haste", 142: "Mod Base Resistance %",
  143: "Mod Resistance Exclusive", 144: "Safe Fall", 145: "Charisma", 146: "Persuaded",
  147: "Mechanic Immunity Mask", 148: "Retain Combo Points", 149: "Resist Pushback",
  150: "Mod Shield Blockvalue %", 151: "Track Stealthed", 152: "Mod Detected Range", 153: "Split Damage Flat",
  154: "Mod Stealth Level", 155: "Mod Water Breathing", 156: "Mod Reputation Gain", 157: "Pet Damage Multi",
  158: "Mod Shield Blockvalue", 159: "No Pvp Credit", 160: "Mod Aoe Avoidance",
  161: "Mod Health Regen In Combat", 162: "Power Burn Mana", 163: "Mod Crit Damage Bonus",
  165: "Melee Attack Power Attacker Bonus", 166: "Mod Attack Power %", 167: "Mod Ranged Attack Power %",
  168: "Mod Damage Done Versus", 169: "Mod Crit % Versus", 170: "Detect Amore", 171: "Mod Speed Not Stack",
  172: "Mod Mounted Speed Not Stack", 173: "Allow Champion Spells", 174: "Mod Spell Damage Of Stat %",
  175: "Mod Spell Healing Of Stat %", 176: "Spirit Of Redemption", 177: "Aoe Charm",
  178: "Mod Debuff Resistance", 179: "Mod Attacker Spell Crit Chance", 180: "Mod Flat Spell Damage Versus",
  181: "Mod Flat Spell Crit Damage Versus", 182: "Mod Resistance Of Stat %", 183: "Mod Critical Threat",
  184: "Mod Attacker Melee Hit Chance", 185: "Mod Attacker Ranged Hit Chance",
  186: "Mod Attacker Spell Hit Chance", 187: "Mod Attacker Melee Crit Chance",
  188: "Mod Attacker Ranged Crit Chance", 189: "Mod Rating", 190: "Mod Faction Reputation Gain",
  191: "Use Normal Movement Speed", 192: "Aura Spell", 193: "Split Damage Group %",
  194: "Mod Aoe Damage % Taken", 195: "Mod Honor Gain", 196: "Enable Flying",
  197: "Mod Periodic Damage % Taken", 198: "Mod Crit Damage Bonus Taken", 199: "Mod Spell Healing Of Armor %",
};
// Decoded spell flags: [field, bitmask, label]. field 'a' = attributes, 'e' = attributesEx.
// Curated to high-confidence vanilla bits; unrecognized bits are simply not shown.
export const SPELL_FLAGS = [
  ["a", 0x00000002, "On Next Ranged"], ["a", 0x00000010, "Ability"], ["a", 0x00000020, "Trade Spell"],
  ["a", 0x00000040, "Passive"], ["a", 0x00000080, "No Aura Icon"], ["a", 0x00000100, "Hidden in Combat Log"],
  ["a", 0x00001000, "Daytime Only"], ["a", 0x00002000, "Night Only"], ["a", 0x00004000, "Indoors Only"],
  ["a", 0x00008000, "Outdoors Only"], ["a", 0x00010000, "Cannot be used while shapeshifted"],
  ["a", 0x00020000, "Only while Stealthed"], ["a", 0x00100000, "Stops Attack"],
  ["a", 0x00200000, "Cannot Dodge/Parry/Block"], ["a", 0x00800000, "Castable while Dead"],
  ["a", 0x01000000, "Castable while Mounted"], ["a", 0x04000000, "All spell effects are harmful"],
  ["a", 0x08000000, "Castable while Sitting"], ["a", 0x10000000, "Cannot be used in Combat"],
  ["a", 0x80000000, "Cannot Cancel"],
  ["e", 0x00000001, "Dismiss Pet"], ["e", 0x00000002, "Drains all Power"], ["e", 0x00000004, "Channeled"],
  ["e", 0x00000008, "Cannot be Redirected"], ["e", 0x00000020, "Does not break Stealth"],
  ["e", 0x00000040, "Channeled"], ["e", 0x00000080, "Cannot be reflected"], ["e", 0x00000200, "No initial Threat"],
  ["e", 0x00010000, "Cannot Crit"], ["e", 0x00100000, "Cannot be Stolen"],
];
