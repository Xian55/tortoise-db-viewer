// What an item of the modern client is worth, in numbers.
//
// The 1.12 client's items say "+13 Stamina". The modern client that WoW: Forever runs on
// says "this item spends 36% of its budget on Stamina" and leaves the arithmetic to
// tables keyed by item level: RandPropPoints (stat budget), ItemDamage* (weapon DPS) and
// ItemArmor* (armor). These are the client's own formulas.
//
// They are checked, not trusted: against the numbers on Blizzard's own armory pages, in
// forever-items.test.mjs and on every rebuild (scripts/check-forever.mjs). The weapon rules follow github.com/wowsims/forever, and the slot and armor tables
// github.com/wowlayerup-forever/opendata, both MIT.

const round = (x) => Math.sign(x) * Math.floor(Math.abs(x) + 0.5); // half away from zero

// Which of the five budget columns a slot draws on.
const BUDGET = {
  1: 0, 5: 0, 7: 0, 17: 0, 20: 0,          // head, chest, legs, two-hand, robe
  3: 1, 6: 1, 8: 1, 10: 1, 12: 1,          // shoulder, waist, feet, hands, trinket
  2: 2, 9: 2, 11: 2, 14: 2, 16: 2, 23: 2,  // neck, wrist, finger, shield, back, held
  13: 3, 21: 3, 22: 3,                      // one-hand, main hand, off hand
  15: 4, 25: 4, 26: 4, 28: 4,               // bow, thrown, gun and wand, relic
};
const budgetQuality = (q) => (q >= 4 ? "Epic" : q === 3 ? "Superior" : "Good");

/** What `it` has to spend on stats. `it` = the ItemSparse fields. */
export function itemBudget(it, tables) {
  const slot = BUDGET[it.inv];
  return slot === undefined ? 0 : tables.randProp.get(it.ilvl)?.[`${budgetQuality(it.quality)}_${slot}`] || 0;
}
/** [[ITEM_MOD id, value], …] of [[id, share per 10000], …]. */
export const shares = (stats, budget) => stats.map(([mod, share]) => [mod, round((share * budget) / 10000)]).filter(([, v]) => v);

const CASTER_POWER = 0x200, HEALER_POWER = 0x400; // ItemSparse.Flags_4
const HEALING = 41, SPELL_DAMAGE = 42, SPELL_POWER = 45;

/** [[ITEM_MOD id, value], …] in the client's own order. */
export function itemStats(it, tables) {
  const out = shares(it.stats, itemBudget(it, tables));
  // A caster weapon carries spell power, or healing and a third of it as damage, that no
  // stat slot states: a fixed share of the item level's largest budget.
  if (it.flags4 & (CASTER_POWER | HEALER_POWER)) {
    const add = (mod, v) => { const s = out.find((x) => x[0] === mod); if (s) s[1] += v; else out.push([mod, v]); };
    const top = tables.randProp.get(it.ilvl)?.[`${budgetQuality(it.quality)}_0`] || 0;
    if (it.flags4 & HEALER_POWER) { const h = Math.floor(3.76 * top); add(HEALING, h); add(SPELL_DAMAGE, Math.floor(h / 3)); }
    else add(SPELL_POWER, 2 * top);
  }
  return out;
}

const TWO_HAND = new Set([1, 5, 6, 8, 10, 20]); // axe, mace, polearm, sword, staff, fishing pole
const CASTER = 0x200;         // ItemSparse.Flags_1
const REDUCED_CASTER = 0x100; // ItemSparse.Flags_4

function damageTable(it) {
  if (it.cls !== 2) return null;
  const caster = it.flags1 & CASTER ? "Caster" : "";
  if (it.sub === 2 || it.sub === 3 || it.sub === 18) return "ItemDamageRanged";
  if (it.sub === 16) return "ItemDamageThrown";
  if (it.sub === 19) return "ItemDamageWand";
  return (TWO_HAND.has(it.sub) || it.inv === 17 ? "ItemDamageTwoHand" : "ItemDamageOneHand") + caster;
}

/** {min, max} of a weapon's own damage line, or null. */
export function itemDamage(it, tables) {
  const row = tables.damage[damageTable(it)]?.get(it.ilvl);
  if (!row || !(it.delay > 0)) return null;
  // A weapon with healing or spell power hits for a fixed share of what its table says. The
  // client's own caster tables do not hold it; the shares were measured in game by wowsims.
  const share = !(it.flags4 & REDUCED_CASTER) ? 1 : it.inv === 17 ? 29 / 39 : [13, 21, 22].includes(it.inv) ? 2 / 3 : 1;
  const speed = it.delay / 1000, avg = (row[`Quality_${it.quality}`] || 0) * share * speed;
  if (!avg) return null;
  const end = (side) => Math.max(1, avg * (1 + side * it.variance / 2) + (it.qualityMod || 0) * speed);
  return { min: Math.floor(end(-1)), max: round(end(1)) };
}

const MATERIAL = { 1: ["Cloth", "Clothmodifier"], 2: ["Leather", "Leathermodifier"], 3: ["Mail", "Chainmodifier"], 4: ["Plate", "Platemodifier"] };

/** Armor of an armor piece, or 0. */
export function itemArmor(it, tables) {
  if (it.cls !== 4) return 0;
  if (it.sub === 6) return round(tables.armorShield.get(it.ilvl)?.[`Quality_${it.quality}`] || 0);
  const mat = MATERIAL[it.sub];
  const loc = tables.armorLocation.get(it.inv === 20 ? 5 : it.inv);
  const total = tables.armorTotal.get(it.ilvl);
  const qual = tables.armorQuality.get(it.ilvl);
  if (!mat || !loc || !total || !qual) return 0;
  return round((qual[`Qualitymod_${it.quality}`] || 0) * total[mat[0]] * loc[mat[1]]);
}
