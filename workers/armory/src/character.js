// The request path, and Blizzard's answer turned into the loadout our character sheet
// imports (the GearExport shape, see src/character.js). Pure, so the tests need no Worker.

export const REGIONS = ["us", "eu", "kr", "tw"];

export class BadRequest extends Error {}

/** `/<region>/<first>-<last>` -> { region, name }. Forever has no realms: a character is
 *  its region and its two-part name, and Blizzard finds it by the lowercase form only. */
export function parsePath(pathname) {
  let parts;
  try { parts = decodeURIComponent(pathname).split("/").filter(Boolean); }
  catch { throw new BadRequest("The address cannot be read"); }
  const [region = "", name = ""] = parts.map((p) => p.trim().toLowerCase());
  if (parts.length !== 2 || !REGIONS.includes(region)) throw new BadRequest("Expected /<us|eu|kr|tw>/<first>-<last>");
  if (!/^[\p{L}\p{M}']{2,24}-[\p{L}\p{M}']{2,24}$/u.test(name)) throw new BadRequest("Expected a first and a last name");
  return { region, name };
}

// Blizzard's slot types -> the slot keys of the character sheet.
const SLOT = {
  HEAD: "Head", NECK: "Neck", SHOULDER: "Shoulder", BACK: "Back", CHEST: "Chest", WRIST: "Wrist",
  HANDS: "Hands", WAIST: "Waist", LEGS: "Legs", FEET: "Feet", FINGER_1: "Finger1", FINGER_2: "Finger2",
  TRINKET_1: "Trinket1", TRINKET_2: "Trinket2", MAIN_HAND: "MainHand", OFF_HAND: "OffHand", RANGED: "Ranged",
};

/** Summary + equipment of the Profile API -> one loadout. */
export function toLoadout(summary, equipment) {
  const slots = {};
  for (const it of equipment?.equipped_items || []) {
    const key = SLOT[it.slot?.type];
    if (!key || !it.item?.id) continue;
    // Slot 0 holds the permanent enchant; the others are temporary ones (oils, poisons).
    const enchant = (it.enchantments || []).find((e) => (e.enchantment_slot?.id ?? 0) === 0)?.enchantment_id;
    slots[key] = { itemId: it.item.id, obtained: true, ...(enchant ? { enchantId: enchant } : {}) };
  }
  return {
    name: [summary.name, summary.surname].filter(Boolean).join(" "),
    race: summary.race?.name || null,
    raceId: summary.race?.id || null,
    class: summary.character_class?.name || null,
    level: summary.level || null,
    ruleset: summary.ruleset?.name || null,
    slots,
  };
}
