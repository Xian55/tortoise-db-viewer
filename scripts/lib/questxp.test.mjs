// `bun run test:unit`: XP from the max-level gold, the rates of cmangos' Quest::XPValue.
import { test, expect } from "bun:test";
import { questXp } from "./questxp.mjs";

test("copper per XP climbs from level 60 to 65", () => {
  const rates = { 1: 0.6, 60: 0.6, 61: 1.2, 62: 2.4, 63: 3.6, 64: 4.8, 65: 6, 70: 6 };
  for (const [level, rate] of Object.entries(rates)) expect(questXp(+level, Math.round(10000 * rate))).toBe(10000);
});

test("no gold or no level of its own: no XP", () => {
  expect(questXp(60, 0)).toBe(null);
  expect(questXp(60, null)).toBe(null);
  expect(questXp(-1, 6000)).toBe(null);
  expect(questXp(0, 6000)).toBe(null);
});
