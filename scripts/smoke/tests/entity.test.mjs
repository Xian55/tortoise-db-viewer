import { page, nav, T, smoke } from "../harness.mjs";
import { readFactCard } from "./_shared.mjs";

// Every entity page is drawn by entityPage() (src/entity.js): name and facts left, one thing
// beside them, tables below at full width. Items and NPCs have checks of their own.
//
// `labels` are the card's rows in order, `beside` the thing next to it (null: name and facts
// share the row). The first copy button must copy `id`, and every fact that links to a tab
// must open it. Then the same page at 320px: one column, nothing cut off, nothing wider.
async function testEntity(url, id, labels, actions, beside) {
  await nav(url);
  await page.waitForSelector(actions.includes("Open in") ? ".fact-actions .xt-wrap" : ".fact-actions .share-btn", { timeout: T });
  if (actions.includes("Chat")) await page.waitForSelector(".fact-actions .xt-chat", { timeout: T });
  const card = await readFactCard();
  const placed = await page.evaluate((sel) => {
    const box = (s) => document.querySelector(s)?.getBoundingClientRect();
    const [view, head, facts, next, below] = [box(".ent-view"), box(".ent-side > *"), box(".fact-card"), box(sel ? ".ent-beside" : ".fact-card"), box(".ent-below")];
    return next.left > head.right && Math.abs(next.top - head.top) < 2 && Math.abs(next.right - view.right) < 2
      && (!sel || !!document.querySelector(`.ent-beside ${sel}`))
      && (!below || (below.top > Math.max(facts.bottom, next.bottom) && below.left === view.left && below.right === view.right));
  }, beside);
  const copy = await page.$(".fact-copy");
  if (copy) await copy.click();
  const copied = copy ? await page.evaluate(() => window.__copied) : null;
  const deadTabs = await page.evaluate(() => [...document.querySelectorAll(".fact-card [data-opentab]")].filter((b) => {
    b.click();
    return !document.querySelector(`.tabpane[data-pane="${b.dataset.opentab}"]:not(.hidden) tbody tr`);
  }).map((b) => b.dataset.opentab));
  await page.setViewport({ width: 320, height: 800 });
  const phone = await readFactCard();
  const wider = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  console.log(`entity ${url}: ${JSON.stringify(card)} placed=${placed} copied=${copied} deadTabs=[${deadTabs}] phone: tidy=${phone.tidy} wider=${wider}`);
  return card.labels.join() === labels.join() && card.actions.join() === actions.join() && card.tidy && placed
    && copied === (id === null ? null : String(id)) && !deadTabs.length && phone.tidy && wider <= 0;
}

// The kinds with no preview page share their plain address...
async function testPlainShare(url) {
  await nav(url);
  await page.waitForSelector(".fact-actions .share-btn", { timeout: T });
  await page.click(".fact-actions .share-btn");
  const copied = await page.evaluate(() => window.__copied);
  console.log(`plain share ${url}: "${copied}"`);
  return copied === await page.evaluate(() => location.href);
}
// ...and a browse page filtered BY an entity is not that entity: it has nothing to share.
async function testNoShareOnBrowse(url) {
  await nav(url);
  await page.waitForSelector(".browse table tbody tr", { timeout: T });
  const found = await page.$$eval("#app .share-btn", (e) => e.length);
  console.log(`no share on ${url}: buttons=${found}`);
  return found === 0;
}

const FULL = ["Share", "Open in", "Chat", "JSON"], SITES = ["Share", "Open in"], PLAIN = ["Share"];
smoke("entity quest 783", () => testEntity("?quest=783", 783, ["Level", "Quest ID", "Requires", "Races", "Location", "Walkthrough"], FULL, ".quest-desc"));
smoke("entity spell 23161", () => testEntity("?spell=23161", 23161, ["Level", "Spell ID", "Source"], FULL, ".spell-details"));
smoke("entity object 1731", () => testEntity("?object=1731", 1731, ["Type", "Object ID", "Location", "Spawns"], SITES, "#zonemap"));
smoke("entity faction 529", () => testEntity("?faction=529", 529, ["Faction ID", "Items", "Quests", "Kills", "Members"], SITES, ".rep-calc"));
smoke("entity zone 1377", () => testEntity("?zone=1377", 1377,
  ["Mob levels", "Zone ID", "Location", "Quests", "Spawns", "Elites", "Rares", "Bosses", "Gathering", "Rank"], SITES, "#zonemap"));
smoke("entity zone 2557 instance", () => testEntity("?zone=2557", 2557, ["Type", "Zone ID", "Map ID", "Bosses", "Quests", "Spawns"], SITES, "#zonemap"));
smoke("entity dungeon 45 without a map", () => testEntity("?dungeon=45", 45, ["Type", "Map ID"], PLAIN, null));
smoke("entity subzone 9", () => testEntity("?subzone=9", 9, ["Subzone ID", "Location", "Quests", "Spawns"], PLAIN, "#zonemap"));
smoke("entity itemset 523", () => testEntity("?itemset=523", 523, ["Item level", "Set ID", "Pieces", "Requires", "Classes", "Preview"], SITES, ".set-preview"));
smoke("entity sound 6350", () => testEntity("?sound=6350", 6350, ["Length", "Sound ID", "Takes", "Used by"], PLAIN, ".sound-main"));
smoke("entity icon inv_misc_pelt_wolf_01", () => testEntity("?icon=inv_misc_pelt_wolf_01", "inv_misc_pelt_wolf_01", ["Icon name", "Used by"], PLAIN, null));
smoke("entity petfamily 1", () => testEntity("?petfamily=1", 1, ["Type", "Family ID", "Diet", "Tameable"], PLAIN, ".pet-panel"));
smoke("entity petability bite", () => testEntity("?petability=bite", null, ["Type", "Ranks", "Learned by"], PLAIN, null));
smoke("entity race 4", () => testEntity("?race=4", 4,
  ["Faction", "Race ID", "Reputation", "Starts in", "Languages", "Classes", "Vs. Human", "Preview"], SITES, ".rcl"));
smoke("entity class 3", () => testEntity("?class=3", 3,
  ["Resource", "Class ID", "Races", "At level 60", "Quests", "Trainers", "Pets", "Talents"], SITES, ".trees"));
smoke("plain share subzone 9", () => testPlainShare("?subzone=9"));
smoke("no share on a filtered browse page", () => testNoShareOnBrowse("?browse=quests&zone=12"));
