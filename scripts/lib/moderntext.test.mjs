// `bun run test:unit`: the modern client's spell text and its CSV, no DB and no browser.
import { test, expect } from "bun:test";
import { readCsv } from "./csv.mjs";
import { modernText } from "./moderntext.mjs";

const say = (desc, more = {}, others = []) => modernText(new Map([
  [1, { min: [10, 4], max: [10, 8], period: [3000], ms: 15000, desc, ...more }], ...others,
])).text(1);

test("values, arithmetic and plural forms", () => {
  expect(say("Heals $o1 over $d.")).toBe("Heals 50 over 15 sec.");
  expect(say("Deals $s2 damage.")).toBe("Deals 4 to 8 damage.");
  expect(say("Deals ${$m1*1.5+1} damage.")).toBe("Deals 16 damage.");
  expect(say("Lasts for $s1 $lsecond:seconds;.")).toBe("Lasts for 10 seconds.");
});
test("a condition on a talent is answered for a character without it", () => {
  expect(say("$?s2060[Greater Heal][Heal]")).toBe("Heal");
  expect(say("$?!s2060[Heal][Greater Heal]")).toBe("Heal");
});
test("the text of another spell", () => {
  expect(say("First: $@spelldesc2", {}, [[2, { min: [7], max: [7], desc: "hits for $s1" }]])).toBe("First: hits for 7");
});
test("arithmetic is parsed, never run", () => {
  expect(say("x${globalThis.hacked=1}y").startsWith("x")).toBe(true);
  expect(globalThis.hacked).toBeUndefined();
});

test("csv: quotes, doubled quotes, commas and line breaks inside a field", () => {
  const { cols, rows } = readCsv('ID,Name\r\n1,"a ""b"", c\nd"\r\n2,\r\n');
  expect([...cols.keys()]).toEqual(["ID", "Name"]);
  expect(rows).toEqual([["1", 'a "b", c\nd'], ["2", ""]]);
});
