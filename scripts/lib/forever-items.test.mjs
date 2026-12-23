// `bun run test:unit`: the modern client's item arithmetic. Every expected number is what
// Blizzard's own armory showed for the item (2026-12); the inputs are its rows in the
// client tables of build 1.60.1.71619.
import { test, expect } from "bun:test";
import { itemArmor, itemBudget, itemDamage, itemStats } from "./forever-items.mjs";

const at = (rows) => new Map(rows.map(([id, r]) => [id, r]));
const same = (v) => ({ Clothmodifier: v, Leathermodifier: v, Chainmodifier: v, Platemodifier: v });
const tables = {
  randProp: at([
    [60, { Superior_0: 34, Superior_1: 26, Superior_2: 19 }], [61, { Superior_0: 35, Superior_1: 26, Superior_2: 20 }],
    [63, { Superior_0: 36, Superior_1: 27, Superior_2: 20 }], [75, { Epic_0: 52, Epic_1: 40, Epic_2: 30, Epic_3: 22 }],
  ]),
  armorQuality: at([60, 61, 63, 75].map((n) => [n, { Qualitymod_3: 1.10000002384, Qualitymod_4: 1.20000004768 }])),
  armorTotal: at([
    [60, { Cloth: 483.7799987793 }], [61, { Leather: 974.80999755859, Plate: 3619.3100585938 }],
    [63, { Mail: 2104.4499511719 }], [75, { Mail: 2479.4099121094 }],
  ]),
  armorLocation: at([[3, same(0.11999999732)], [5, same(0.15999999642)], [7, same(0.1400000006)], [9, same(0.0700000003)], [16, same(0.07999999821)]]),
  armorShield: at([]),
  damage: { ItemDamageTwoHand: at([[63, { Quality_3: 53.9451675415 }]]), ItemDamageOneHand: at([[60, { Quality_3: 30 }]]) },
};
const item = (o) => ({ cls: 4, flags1: 0, flags4: 0, delay: 0, variance: 0, qualityMod: 0, quality: 3, stats: [], ...o });

test("stats are shares of the item level's budget", () => {
  // Cloak of the Fleshborer: 6 of each
  const cloak = item({ sub: 1, inv: 16, ilvl: 60, stats: [[3, 3157], [4, 3157], [5, 3157], [7, 3157], [6, 3157]] });
  expect(itemBudget(cloak, tables)).toBe(19);
  expect(itemStats(cloak, tables)).toEqual([[3, 6], [4, 6], [5, 6], [7, 6], [6, 6]]);
  // Truestrike Shoulders: 15 hit, 24 attack power, 10 stamina
  expect(itemStats(item({ sub: 2, inv: 3, ilvl: 61, stats: [[31, 5769], [38, 9231], [7, 3846]] }), tables)).toEqual([[31, 15], [38, 24], [7, 10]]);
  // Vambraces of Echoing Stone, epic: 8 stamina, 7 intellect, 23 spell power, 14 crit
  expect(itemStats(item({ sub: 3, inv: 9, quality: 4, ilvl: 75, stats: [[7, 2666], [5, 2333], [45, 7666], [32, 4666]] }), tables)).toEqual([[7, 8], [5, 7], [45, 23], [32, 14]]);
});

test("armor by material, slot and quality", () => {
  expect(itemArmor(item({ sub: 1, inv: 16, ilvl: 60 }), tables)).toBe(43);                 // Cloak of the Fleshborer
  expect(itemArmor(item({ sub: 2, inv: 3, ilvl: 61 }), tables)).toBe(129);                 // Truestrike Shoulders
  expect(itemArmor(item({ sub: 3, inv: 5, ilvl: 63 }), tables)).toBe(370);                 // Vest of Elements
  expect(itemArmor(item({ sub: 4, inv: 7, ilvl: 61 }), tables)).toBe(557);                 // Lightforge Legplates
  expect(itemArmor(item({ sub: 3, inv: 9, quality: 4, ilvl: 75 }), tables)).toBe(208);     // Vambraces of Echoing Stone
  expect(itemArmor(item({ sub: 0, inv: 11, ilvl: 60 }), tables)).toBe(0);                  // a ring has none
});

test("a weapon's damage line", () => {
  const saw = item({ cls: 2, sub: 6, inv: 17, ilvl: 63, delay: 3500, variance: 0.4 });    // Blackhand Doomsaw
  expect(itemDamage(saw, tables)).toEqual({ min: 151, max: 227 });
  expect(itemDamage(item({ sub: 1, inv: 16, ilvl: 60 }), tables)).toBeNull();
});

test("a caster weapon hits for less and carries spell power no stat slot states", () => {
  const plain = item({ cls: 2, sub: 7, inv: 21, ilvl: 60, delay: 2000, variance: 0 });
  expect(itemDamage(plain, tables)).toEqual({ min: 60, max: 60 });
  expect(itemDamage({ ...plain, flags4: 0x100 }, tables)).toEqual({ min: 40, max: 40 });
  expect(itemStats({ ...plain, flags4: 0x200 }, tables)).toEqual([[45, 68]]);
  expect(itemStats({ ...plain, flags4: 0x400 }, tables)).toEqual([[41, 127], [42, 42]]);
  // on top of what a stat slot gives, not beside it
  expect(itemStats({ ...plain, flags4: 0x200, stats: [[45, 10000]] }, { ...tables, randProp: at([[60, { Superior_0: 34, Superior_3: 15 }]]) })).toEqual([[45, 83]]);
});
