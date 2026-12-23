// `bun run test:unit`: the values written into spell text, no DB and no browser.
import { test, expect } from "bun:test";
import { bakeSpellText } from "./spelltext.mjs";

const spell = (o) => ({ s: [0, 0, 0], d: [0, 0, 0], ms: 0, perLevel: [0, 0, 0], period: [0, 0, 0], radius: [], mult: [], dmgMult: [], combo: [], misc: [], chain: [], ...o });
const spells = new Map([
  [1, spell({ s: [10, -50, 1], radius: [30], chain: [3], stack: 5, proc: 20, charges: 4 })],
  [2, spell({ s: [10, 0, 0], d: [21, 0, 0], ms: 15000, period: [3000] })],
  [3, spell({ s: [0, 0, 0], perLevel: [2, 0, 0], ms: -1 })],
]);
const bake = (text, id = 1) => bakeSpellText(text, id, spells);

test("codes the page has no column for", () => {
  expect(bake("$h% chance, $n charges, $u stacks, $x1 targets")).toBe("20% chance, 4 charges, 5 stacks, 3 targets");
});
test("a count of zero means no limit, so it is not printed", () => {
  expect(bake("next $n swings hit $i enemies, $1u stacks, $2u more", 2)).toBe("next $n swings hit $i enemies, 5 stacks,  more");
});
test("another spell's values", () => {
  expect(bake("$2s1 every $2t1 sec for $2d, $2m1 to $2M1, $2o1 in all")).toBe("10 to 30 every 3 sec for 15 sec, 10 to 30, 50 in all");
});
test("scaled, and never with a sign", () => {
  expect(bake("$/20;2s1 and $*3;2m1", 1)).toBe("0.5 and 30");
  expect(bake("slows by $1s2%", 2)).toBe("slows by 50%");
});
test("a value that starts at nothing says what it reaches at the level cap", () => {
  expect(bake("by $s1 for $d", 3)).toBe("by 120 for $d");
});
test("the page's own codes and plural forms are left alone, unknown spells dropped", () => {
  expect(bake("$s1, $a1 yd, $d, $lpoint:points; $ghis:her; $999s1x")).toBe("$s1, $a1 yd, $d, $lpoint:points; $ghis:her; x");
});
