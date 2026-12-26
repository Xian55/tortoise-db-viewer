import { expect, test } from "bun:test";
import { applyHotfixes, sameValue } from "./forever-client.mjs";

const client = () => ({ cols: new Map([["Name_lang", 0], ["ID", 1], ["Slots", 2]]), rows: [["Soul Bag", "7", "30"], ["Quiver", "8", "16"]] });

test("a hotfix replaces what the client says", () => {
  const t = client();
  applyHotfixes(t, { changed: { 7: { Slots: [30, 36] }, 8: { Name_lang: ["Quiver", "Swift Quiver"] } } });
  expect(t.rows).toEqual([["Soul Bag", "7", "36"], ["Swift Quiver", "8", "16"]]);
});

test("a client that moved on since wins over the hotfix", () => {
  const t = client();
  applyHotfixes(t, { changed: { 7: { Slots: [28, 36] } } });
  expect(t.rows[0]).toEqual(["Soul Bag", "7", "30"]);
});

test("a record only the server has is added, and once the client has it, the client's counts", () => {
  const t = client();
  applyHotfixes(t, { added: { 8: { Name_lang: "Old Quiver", Slots: 12 }, 9: { Name_lang: "Pouch", Slots: 6 } } });
  expect(t.rows).toEqual([["Soul Bag", "7", "30"], ["Quiver", "8", "16"], ["Pouch", "9", "6"]]);
});

test("rounding and line ends are no difference", () => {
  expect(sameValue(0.1000001, "0.1")).toBe(true);
  expect(sameValue("a\nb", "a\r\nb")).toBe(true);
  expect(sameValue(919, "735")).toBe(false);
});
