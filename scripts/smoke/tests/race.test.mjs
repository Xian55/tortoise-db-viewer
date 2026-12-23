import { page, nav, T, smoke } from "../harness.mjs";
import { readTab } from "./_shared.mjs";

// Race pages, class pages and the overview (src/races.js). Their fact cards are in entity.test.

// A racial is held against 1.12: unchanged, changed (with the old text), new, or removed.
async function testRacials(race, expect) {
  await nav(`?race=${race}`);
  await page.waitForSelector(".race-page .rcl", { timeout: T });
  const got = await page.$$eval(".race-page .rcl", (e) => Object.fromEntries(e.map((r) => [r.querySelector(".ilink").textContent.trim(),
    [r.querySelector(".st")?.textContent || "", r.querySelector(".rcl-t")?.textContent.trim() || "", r.querySelector(".rcl-o")?.textContent || ""]])));
  console.log(`racials ${race}: ${JSON.stringify(got)}`);
  const holes = Object.values(got).some(([, text]) => /\$|NaN|undefined|by 0\b|\bby (to|\.)|-\d/.test(text));
  return !holes && Object.entries(expect).every(([name, [state, text, old]]) => got[name]?.[0] === state && got[name][1].includes(text) && got[name][2].includes(old));
}
smoke("racials night elf: same and changed", () => testRacials(4, { "Nature Resistance": ["Same as 1.12", "increased by 10", ""], Quickness: ["Changed", "casting speed", "Dodge chance"] }));
smoke("racials undead: new and removed", () => testRacials(5, { Vengeance: ["New", "", ""], "Shadow Resistance": ["Removed", "", "increased by 10"] }));
smoke("racials troll: changed range", () => testRacials(8, { Berserking: ["Changed", "10% to 15%", "10% to 30%"] }));
smoke("racials orc: grows with level", () => testRacials(2, { "Blood Fury": ["Changed", "by 120", "25%"] }));
smoke("racials goblin: no 1.12 to compare with", () => testRacials(9, { Prospecting: ["", "", ""] }));

// Every table with sides uses the A / H / N badge, and a class only one side plays has one side.
async function testSides(cls, label, sides) {
  await nav(`?class=${cls}`);
  await page.waitForSelector(".class-page .tab", { timeout: T });
  const { heads, rows } = await readTab(label), got = [...new Set(rows.map((r) => r.Faction))].sort().join();
  console.log(`sides class=${cls} ${label}: heads=[${heads}] ${rows.length} rows: ${got}`);
  return heads.includes("Faction") && rows.length > 5 && got === sides;
}
smoke("class quests paladin alliance", () => testSides(2, "Quests", "A"));
smoke("class quests shaman horde", () => testSides(7, "Quests", "H"));
smoke("class trainers hunter both sides", () => testSides(3, "Trainers", "A,H"));

// The class's spells come grouped by tree, and can be grouped by the other headers instead.
async function testSpellGroups() {
  await nav("?class=3");
  await page.waitForSelector(".class-page .grouprow", { timeout: T });
  const heads = () => page.$$eval(".tabpane:not(.hidden) .grouprow", (e) => e.map((g) => g.textContent.replace(/^[▸▾]/, "").trim()));
  const options = await page.$$eval(".tabpane:not(.hidden) [data-groupby] option", (e) => e.map((o) => o.textContent.trim()));
  const by = {}, pick = (name) => page.evaluate((n) => { const s = document.querySelector("[data-groupby]"); s.value = [...s.options].find((o) => o.textContent.trim() === n).value; s.dispatchEvent(new Event("change", { bubbles: true })); }, name);
  // By name a spell opens up into its ranks, each with its own page, level and numbers.
  await pick("Spell");
  const ranks = await page.$$eval(".tabpane:not(.hidden) tr[data-group='Arcane Shot']:not(.grouprow)", (e) => e.map((r) => [...r.querySelectorAll("td")].map((c) => c.textContent.trim()).concat(r.querySelector("a").getAttribute("href"))));
  const title = (await heads()).find((h) => h.startsWith("Arcane Shot"));
  console.log(`arcane shot: ${title} ${JSON.stringify(ranks.map((r) => [r[2], r[3], r[5]]))}`);
  const distinct = (i) => new Set(ranks.map((r) => r[i])).size;
  const opened = title === "Arcane Shot 8 ranks" && ranks.length === 8 && [2, 3, 4, 5].every((i) => distinct(i) === 8) && ranks.every((r, i) => r[3] === `Rank ${i + 1}`);
  for (const name of ["Tree", "Learned from", "From level", "Ranks", "None"]) {
    await pick(name);
    by[name] = await heads();
  }
  const levels = await page.$$eval(".tabpane:not(.hidden) td[data-label='From level']", (e) => e.map((c) => +c.textContent));
  console.log(`spell groups: options=[${options}] ${JSON.stringify(by)}`);
  return opened && options.join() === "None,Spell,Tree,Learned from,From level,Ranks" && by.Tree.join() === "Beast Mastery,Marksmanship,Survival"
    && by["Learned from"].includes("Talent") && by["From level"][0] === "From level 1" && by["From level"][1] === "From level 4"
    && by.Ranks[0] === "Ranks 1" && by.None.length === 0 && levels.length > 40 && levels.every((l, i) => !i || l >= levels[i - 1]);
}
smoke("class spells grouped by header", testSpellGroups);

async function testUniqueSpells() {
  await nav("?race=4");
  await page.waitForSelector(".race-page .tab", { timeout: T });
  const got = (await readTab("Unique spells")).rows.map((r) => `${r.Spell}/${r.Class}`).sort().join();
  console.log(`unique spells night elf: ${got}`);
  return got === "Elune's Grace/Priest,Searing Shot/Priest,Starshards/Priest";
}
smoke("race unique spells", testUniqueSpells);

async function testOverview() {
  await nav("?races");
  await page.waitForSelector(".rgrid tbody tr", { timeout: T });
  const r = await page.evaluate(() => {
    const row = (name) => [...[...document.querySelectorAll(".rgrid tbody tr")].find((e) => e.textContent.trim().startsWith(name)).children].slice(1).map((c) => c.textContent).join(" ");
    return { races: document.querySelectorAll(".rgrid a[href^='?race=']").length, classes: document.querySelectorAll(".rgrid a[href^='?class=']").length,
      human: row("Human"), goblin: row("Goblin"), panels: document.querySelectorAll(".allr .panel").length };
  });
  await page.setViewport({ width: 320, height: 800 });
  const wider = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  console.log(`races overview: ${JSON.stringify(r)} wider=${wider}`);
  return r.races === 10 && r.classes === 9 && r.panels === 10 && r.human === "✓ ✓ New ✓ ✓ – ✓ ✓ –" && r.goblin === "New – New New – – New New –" && wider <= 0;
}
smoke("races overview", testOverview);

// The two halves of the race row are equally wide and each is filled by its own races.
async function testStrip() {
  await nav("?race=1");
  await page.waitForSelector(".strip .fac", { timeout: T });
  const r = await page.$$eval(".strip .fac", (e) => e.map((f) => { const b = f.getBoundingClientRect(), a = [...f.querySelectorAll("a")].map((x) => x.getBoundingClientRect()); return [Math.round(b.width), a.length, Math.round(a[0].left - b.left), Math.round(b.right - a.at(-1).right)]; }));
  console.log(`race strip: ${JSON.stringify(r)}`);
  return r.length === 2 && Math.abs(r[0][0] - r[1][0]) <= 1 && r.every(([, n, left, right]) => n === 5 && Math.abs(left - right) <= 1);
}
smoke("race strip is balanced", testStrip);

// Turtle's own races count in a quest's race gate, and the names lead to their pages.
async function testQuestGate(quest, label, href, text) {
  await nav(`?quest=${quest}`);
  await page.waitForSelector(".quest-page .fact", { timeout: T });
  const got = await page.$$eval(".fact", (e, l) => { const f = e.find((x) => x.querySelector("dt").textContent === l); return f && [f.querySelector("dd").textContent.trim(), f.querySelector("a")?.getAttribute("href") || ""]; }, label);
  console.log(`quest gate ${quest} ${label}: ${JSON.stringify(got)}`);
  return got?.[0] === text && got[1] === href;
}
smoke("quest gate high elf", () => testQuestGate(41177, "Races", "?race=10", "High Elf"));
smoke("quest gate class", () => testQuestGate(6063, "Classes", "?class=3", "Hunter"));
smoke("quest gate whole side", () => testQuestGate(783, "Races", "", "A Alliance"));

// Values the page cannot know are written into the text by the build (scripts/lib/spelltext.mjs).
async function testSpellText(spell, text) {
  await nav(`?spell=${spell}`);
  await page.waitForSelector(".fact-card", { timeout: T });
  const found = await page.evaluate((t) => document.getElementById("app").textContent.replace(/\s+/g, " ").includes(t), text);
  console.log(`spell text ${spell} "${text}": ${found}`);
  return found;
}
smoke("spell text radius", () => testSpellText(8075, "within 30 yards"));
smoke("spell text without a sign", () => testSpellText(71, "taken by 10%"));
