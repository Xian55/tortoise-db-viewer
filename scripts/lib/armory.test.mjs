import { afterEach, expect, test } from "bun:test";
import { armoryRef, fetchArmory } from "../../src/armory.js";
import { BadRequest, parsePath, toLoadout } from "../../workers/armory/src/character.js";
import worker from "../../workers/armory/src/index.js";

test("armoryRef reads links and names", () => {
  const LINK = "https://worldofwarcraft.blizzard.com/en-us/forever/us/armory/character/mandarin-blackbeard";
  expect(armoryRef(LINK)).toBe("us/mandarin-blackbeard");
  expect(armoryRef(`${LINK}/achievements?x=1`, "eu")).toBe("us/mandarin-blackbeard");
  expect(armoryRef("Mandarin Blackbeard", "kr")).toBe("kr/mandarin-blackbeard");
  expect(armoryRef(" mandarin-Blackbeard-Normal ")).toBe("eu/mandarin-blackbeard");
  expect(armoryRef("tw/mandarin-blackbeard")).toBe("tw/mandarin-blackbeard");
  expect(armoryRef("https://worldofwarcraft.blizzard.com/fr-fr/forever/eu/armory/character/%C3%A9lo%C3%AFse-dupont")).toBe("eu/éloïse-dupont");
  for (const bad of ["", "Mandarin", "a b c d", "xx/mandarin-blackbeard", "eu/../token", "eu/%E0%A4%A-x", "Man<b> Black"]) expect(armoryRef(bad)).toBeNull();
});

test("the Worker takes the same addresses and nothing else", () => {
  expect(parsePath("/eu/Mandarin-Blackbeard")).toEqual({ region: "eu", name: "mandarin-blackbeard" });
  expect(parsePath(`/us/${encodeURIComponent("éloïse-dupont")}`).name).toBe("éloïse-dupont");
  for (const bad of ["/", "/eu", "/xx/a-b", "/eu/mandarin", "/eu/a/b", "/eu/..%2Ftoken-x", "/eu/%E0%A4%A", "/eu/man-black/equipment"]) expect(() => parsePath(bad)).toThrow(BadRequest);
});

const SUMMARY = { name: "Mandarin", surname: "Blackbeard", level: 60, race: { id: 3, name: "Dwarf" }, character_class: { id: 2, name: "Paladin" }, ruleset: { id: 2, name: "Normal" } };
const EQUIPMENT = { equipped_items: [
  { item: { id: 280062 }, slot: { type: "BACK" }, enchantments: [{ enchantment_id: 1666, enchantment_slot: { id: 8 } }, { enchantment_id: 7667, enchantment_slot: { id: 0 } }] },
  { item: { id: 272406 }, slot: { type: "FINGER_1" } },
  { item: { id: 6117 }, slot: { type: "SHIRT" } },
] };
const WANTED = { name: "Mandarin Blackbeard", race: "Dwarf", raceId: 3, class: "Paladin", level: 60, ruleset: "Normal",
  slots: { Back: { itemId: 280062, obtained: true, enchantId: 7667 }, Finger1: { itemId: 272406, obtained: true } } };

test("toLoadout keeps worn slots and the lasting enchant", () => {
  expect(toLoadout(SUMMARY, EQUIPMENT)).toEqual(WANTED);
});

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; delete globalThis.caches; });

test("a lookup: one login, cached answer, plain errors, CORS for our page only", async () => {
  const asked = [], store = new Map(), later = [];
  let status = 200, free = true;
  globalThis.caches = { default: { match: async (r) => store.get(r.url)?.clone(), put: async (r, res) => { store.set(r.url, res); } } };
  globalThis.fetch = async (url, init) => {
    asked.push(String(url));
    if (String(url).includes("oauth")) return Response.json({ access_token: "T", expires_in: 86400 });
    expect(init.headers.Authorization).toBe("Bearer T");
    if (status !== 200) return new Response("no", { status });
    return Response.json(String(url).includes("/equipment") ? EQUIPMENT : SUMMARY);
  };
  const env = { BLIZZARD_CLIENT_ID: "id", BLIZZARD_CLIENT_SECRET: "secret", PROFILE_NAMESPACE: "profile-forever", LOOKUPS: { limit: async () => ({ success: free }) } };
  const ask = async (path, origin = "https://xian55.github.io") => {
    const res = await worker.fetch(new Request(`https://armory.example${path}`, { headers: { Origin: origin } }), env, { waitUntil: (p) => later.push(p) });
    await Promise.all(later);
    return res;
  };

  const first = await ask("/eu/Mandarin-Blackbeard");
  expect(await first.json()).toEqual(WANTED);
  expect(first.headers.get("Access-Control-Allow-Origin")).toBe("https://xian55.github.io");
  expect(asked.filter((u) => u.includes("oauth")).length).toBe(1);
  expect(asked).toContain("https://eu.api.blizzard.com/profile/wow/character/mandarin-blackbeard/equipment?namespace=profile-forever-eu&locale=en_US");

  const before = asked.length;
  const again = await ask("/eu/mandarin-blackbeard", "https://elsewhere.example");
  expect(await again.json()).toEqual(WANTED);
  expect(again.headers.get("Access-Control-Allow-Origin")).toBeNull();
  expect(asked.length).toBe(before);

  status = 404;
  expect((await ask("/eu/nobody-here")).status).toBe(404);
  status = 503;
  expect((await ask("/eu/nobody-here")).status).toBe(502);
  expect((await ask("/eu/nobody")).status).toBe(400);
  free = false;
  expect((await ask("/eu/nobody-here")).status).toBe(429);
  expect(store.size).toBe(1);
});

test("fetchArmory says what went wrong", async () => {
  const answer = (status, body) => async () => Response.json(body, { status });
  expect(await fetchArmory("https://a", "eu/x-y", answer(200, WANTED))).toEqual(WANTED);
  await expect(fetchArmory("https://a", "eu/x-y", answer(404, {}))).rejects.toThrow("does not know this character");
  await expect(fetchArmory("https://a", "eu/x-y", answer(429, { error: "Too many lookups" }))).rejects.toThrow("Too many lookups");
  await expect(fetchArmory("https://a", "eu/x-y", async () => { throw new TypeError("net"); })).rejects.toThrow("cannot be reached");
});
