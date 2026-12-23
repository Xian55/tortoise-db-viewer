// items.kind: what kind of consumable, trade good or miscellaneous item this is.
//
// Weapons, armor, containers, projectiles, quivers and recipes carry a real subclass.
// These three classes do not: 1.12 files nearly every consumable and most trade goods
// under subclass 0. So the kind is read from what the item DOES (its Use spell and the
// shared cooldown it is on) and from where it comes and goes (disenchanting, skinning,
// gathering nodes, vendors, the professions that use it). No item ids, so new items sort
// themselves. TBC did split these classes; there its own subclass is asked first.
// The labels are ITEM_KIND in src/constants.js.

const NATIVE = {
  0: { 1: "potion", 2: "elixir", 3: "flask", 4: "scroll", 5: "food", 6: "enhancement", 7: "bandage" },
  7: { 4: "jewel", 5: "cloth", 6: "leather", 7: "metal", 8: "meat", 9: "herb", 10: "elemental", 12: "enchanting" },
  15: { 1: "reagent", 2: "pet", 3: "holiday" },
};
const SKILL = { firstaid: 129, smith: 164, leather: 165, alchemy: 171, cooking: 185, mining: 186, tailor: 197, engineer: 202, enchant: 333, jewel: 755 };
// bag_family: the profession bag the item goes in (a plain number in 1.12, bits in TBC).
const BAG = { 6: "herb", 7: "enchanting", 8: "parts", 10: "meat", 12: "leather", 13: "metal" };
// the cooldown group (spell category) an item's Use shares with others of its kind
const COOLDOWN = { 4: "potion", 11: "food", 59: "food", 79: "elixir", 150: "bandage" };
const OPENABLE = 4;                // item flag: right click to open
const DEATH_PERSISTENT = 0x100000; // spell attr_ex3: a flask survives death, an elixir does not
const METAL = [1, 2, 6];           // item material: solid, metal, plate
const ROGUE = 8;                   // allowable_class bit
const FX = { damage: 2, heal: 10, energize: 30, learn: 36, critter: 97, drunk: 100, aura: 6, enchant: 53, enchantTemp: 54 };

function consumable(it, x) {
  const fx = (...ids) => x.effects.some((e) => ids.includes(e.effect));
  if (fx(FX.drunk)) return "food";
  if (/^Flask of /.test(it.name)) return "flask";
  if (/\bPotion$/.test(it.name)) return "potion";
  if (fx(FX.enchant, FX.enchantTemp)) return it.allowable_class === ROGUE ? "poison" : "enhancement";
  const cd = COOLDOWN[it.spellcategory_1];
  if (cd === "elixir" && x.attrEx3 & DEATH_PERSISTENT) return "flask";
  if (cd) return cd;
  if (/^Elixir of | Elixir$/.test(it.name)) return "elixir";
  if (it.food_type) return "food";
  if (x.teaches || fx(FX.learn)) return "book";
  if (/^Scroll of /.test(it.name) && fx(FX.aura)) return "scroll";
  if (/^(Hair Dye|Change Appearance)$/.test(x.spell)) return "cosmetic";
  if (/firework|rocket/i.test(x.spell) || /\bfirework|\brocket( cluster)?$/i.test(it.name)) return "firework";
  if (it.flags & OPENABLE) return "openable";
  if (fx(FX.heal, FX.energize)) return "restore";
  if (it.start_quest) return "queststart";
  if (x.made.has(SKILL.engineer)) return fx(FX.damage) ? "explosives" : "devices";
  return x.turnIn ? "turnin" : "other";
}

function tradeGood(it, x) {
  const own = { 1: "parts", 2: "explosives", 3: "devices", 9: "herb" }[it.subclass];
  if (own) return own;
  if (x.from.has("e")) return "enchanting";
  if (x.from.has("herbalism")) return "herb";
  const metal = x.made.has(SKILL.mining) || x.uses.has(SKILL.mining);
  // Gems share the mining bag and the veins with ore: they are the ones nobody smelts,
  // of better than common quality.
  const mined = x.from.has("mining") || it.bag_family === 13 || (it.bag_family === 8 && !x.made.size);
  if (it.subclass === 7 || (!x.native && !metal && mined && it.quality > 1 && !it.material)) return "gem";
  if (metal || x.from.has("mining")) return "metal"; // before the bag: cmangos puts bars in the engineering one
  if (!x.native && BAG[it.bag_family]) return BAG[it.bag_family];
  if (x.effects.some((e) => e.effect === FX.enchant || e.effect === FX.enchantTemp)) return "enhancement";
  if (x.made.has(SKILL.tailor) || (x.uses.has(SKILL.tailor) && x.uses.has(SKILL.firstaid))) return "cloth";
  const sources = (it.sources || "").split(",");
  if (sources.includes("vendor") && !sources.includes("worlddrop") && !sources.includes("skin")) return "supplies"; // thread, dye, flux, vials
  if (x.from.has("s")) return "leather";
  if (x.main === SKILL.cooking) return "meat";
  if (x.main === SKILL.tailor && it.quality === 1 && !x.made.size) return "cloth"; // spider silk, felcloth
  if (x.main === SKILL.leather) return "leather";
  if (x.made.has(SKILL.jewel)) return "jewel";
  if (x.made.has(SKILL.smith) || METAL.includes(it.material)) return "metal";
  if (x.main === SKILL.enchant || x.made.has(SKILL.enchant)) return "enchanting";
  return x.turnIn ? "turnin" : "other";
}

function misc(it, x) {
  if (it.subclass === 2 || /^Add Companion/.test(x.spell) || x.effects.some((e) => e.effect === FX.critter)) return "pet";
  if (/^Add Toy/.test(x.spell)) return "toy";
  if (/^Add Illusion/.test(x.spell)) return "cosmetic";
  if (it.flags & OPENABLE) return "openable";
  if (it.start_quest) return "queststart";
  if (x.turnIn) return "turnin";
  if (x.uses.size) return "material";
  if (it.page_text) return "readable";
  if (it.quality === 0) return "junk";
  return "other";
}

/** entry -> kind, for every item of the three classes. One scan per source table. */
export function itemKinds(db, { native = false } = {}) {
  const all = (sql) => db.prepare(sql).all();
  const group = (rows, key, val) => {
    const m = new Map();
    for (const r of rows) (m.get(r[key]) || m.set(r[key], new Set()).get(r[key])).add(r[val]);
    return m;
  };
  const NONE = new Set();
  const from = group([
    ...all(`SELECT DISTINCT item, src FROM drops WHERE src IN ('e','s')`),
    ...all(`SELECT DISTINCT d.item, g.gather AS src FROM gameobjects g JOIN drops d ON d.src = 'o' AND d.owner = g.entry WHERE g.gather IS NOT NULL`),
  ], "item", "src");
  const made = group(all(`SELECT c.item, s.skill FROM spell_creates c JOIN spells s ON s.entry = c.spell WHERE s.skill IS NOT NULL`), "item", "skill");
  // most-used profession first, so the first one of the set is the main one
  const uses = group(all(`SELECT r.item, s.skill, COUNT(*) n FROM spell_reagent r JOIN spells s ON s.entry = r.spell
    WHERE s.skill IS NOT NULL GROUP BY 1, 2 ORDER BY n DESC, s.skill`), "item", "skill");
  const teaches = new Set(all(`SELECT item FROM spell_taught_item`).map((r) => r.item));
  const turnIn = new Set(all(`SELECT DISTINCT item FROM quest_item WHERE role = 'req'`).map((r) => r.item));
  const kinds = new Map();
  for (const it of all(`SELECT i.entry, i.name, i.class, i.subclass, i.quality, i.flags, i.material, i.bag_family, i.food_type,
      i.spellcategory_1, i.allowable_class, i.start_quest, i.page_text, i.is_mount, i.sources, s.name AS spell, s.effects, s.attr_ex3
      FROM items i LEFT JOIN spells s ON s.entry = i.spellid_1 WHERE i.class IN (0, 7, 15)`)) {
    const u = uses.get(it.entry) || NONE;
    const x = { spell: it.spell || "", effects: it.effects ? JSON.parse(it.effects) : [], attrEx3: it.attr_ex3 || 0,
      from: from.get(it.entry) || NONE, made: made.get(it.entry) || NONE, uses: u, main: [...u][0],
      native, teaches: teaches.has(it.entry), turnIn: turnIn.has(it.entry) };
    const rule = { 0: consumable, 7: tradeGood, 15: misc }[it.class];
    kinds.set(it.entry, it.is_mount ? "mount" : (native && NATIVE[it.class][it.subclass]) || rule(it, x));
  }
  return kinds;
}
