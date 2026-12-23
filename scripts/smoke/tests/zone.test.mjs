// Zone pages + world map: parchment maps, category toggles, farming routes,
// gather granularity, floor switchers, quests, flights, and the seamless world map.
import { page, nav, T, smoke } from "../harness.mjs";
import { readTab, testBrowse, waitMapStill, waitStable } from "./_shared.mjs";

// zone page: Leaflet renders the parchment image + per-category marker toggles.
// (markers use a canvas renderer, so assert the image layer + layer control.)
async function testZone(id, expectName) {
  await nav(`?zone=${id}`);
  await page.waitForSelector(".zone-page .npc-head h1", { timeout: T });
  const name = await page.$eval(".zone-page .npc-head h1", (e) => e.textContent);
  await page.waitForSelector("#zonemap .leaflet-image-layer", { timeout: T });
  const cats = await page.$$eval("#zonemap .wm-panel .wm-row", (e) => e.length);
  const tabList = await page.$$eval(".zone-page .tabbar .tab", (e) => e.map((t) => t.textContent.replace(/\s+/g, " ").trim()));
  const rows = await page.$$eval(".zone-page .tabpane:not(.hidden) table tbody tr", (r) => r.length);
  console.log(`zone ${id}: name="${name}" mapImg=yes categories=${cats} tabs=[${tabList.join(", ")}] firstPaneRows=${rows}`);
  return name.includes(expectName) && cats > 0 && tabList.length >= 3 && rows > 0;
}

// Zone Objects tab: gameobject names link to ?object= (not plain text).
async function testZoneObjectLink(id) {
  await nav(`?zone=${id}`);
  await page.waitForSelector(".zone-page .tabbar .tab", { timeout: T });
  await page.evaluate(() => { const t = [...document.querySelectorAll(".zone-page .tabbar .tab")].find((x) => /Objects/.test(x.textContent)); if (t) t.click(); });
  await page.waitForSelector(".zone-page .tabpane:not(.hidden) table tbody tr", { timeout: T }).catch(() => {});
  const objLink = (await page.$(".zone-page .tabpane:not(.hidden) a.ilink.object[href*='object=']")) !== null;
  console.log(`zone-object-link ${id}: objLink=${objLink}`);
  return objLink;
}

// The same copy menu works on the zone-page Pixi category dots (GPU sprites, no
// DOM): enable the dense Quest Givers layer, sweep the cursor until the hover
// tooltip reveals a dot, right-click it -> Copy > Coordinates copies "X.X, Y.Y".
async function testZoneDotMenu(id) {
  await page.setViewport({ width: 1280, height: 900 });
  await nav(`?zone=${id}`);
  await page.waitForSelector("#zonemap .leaflet-image-layer", { timeout: T });
  // The layer panel is what the next line clicks into, so wait for its rows to exist.
  await page.waitForFunction(() => document.querySelectorAll("#zonemap .wm-panel .wm-row").length > 0, { timeout: T });
  // the docked layer panel is open by default; tick the densest category row
  await page.evaluate(() => {
    const rows = [...document.querySelectorAll("#zonemap .wm-panel .wm-row")];
    const txt = (r) => r.querySelector(".wm-row-main")?.textContent || "";
    const num = (r) => +(r.querySelector(".wm-row-n")?.textContent || 0);
    const target = rows.find((r) => /Quest Givers/i.test(txt(r)))
      || rows.slice().sort((a, b) => num(b) - num(a))[0] || rows[0];
    if (target) target.querySelector("input").click();
  });
  // Ask the app for a visible dot's on-screen position (the window.__zoneDots test
  // hook in zonemap.js) instead of blind-scanning the GPU overlay pixel by pixel --
  // the old nested mouse-move sweep took ~40s (HIT=9 forces a fine grid).
  let found = await page.waitForFunction(() => {
    const d = window.__zoneDots && window.__zoneDots();
    return d && d.length ? d[0] : null;
  }, { timeout: T }).then((h) => h.jsonValue()).catch(() => null);
  if (!found) { console.log(`zone-dot-menu ${id}: no dot found`); return false; }
  // WAIT FOR THE MAP TO STOP MOVING, then retry re-reading the dot each time. The
  // fitBounds animation shifts dots continuously, and the hit radius is 9px, so a
  // position sampled before the click is stale by the time it lands -- and retrying
  // alone can't win, because the next sample is just as stale. waitMapStill blocks
  // until a sampled position repeats. See _shared.mjs.
  const dotAt = () => page.evaluate(() => {
    const d = window.__zoneDots && window.__zoneDots();
    return d && d.length ? d[0] : null;
  });
  let opened = false;
  for (let attempt = 0; attempt < 5 && !opened; attempt++) {
    const at = await waitMapStill(dotAt);
    if (!at) break;
    found = at;
    await page.mouse.move(at.x, at.y);       // drive the hover hit-test at the dot
    await page.mouse.click(at.x, at.y, { button: "right" });
    opened = await page.waitForSelector(".map-ctx", { visible: true, timeout: 2000 })
      .then(() => true).catch(() => false);
  }
  if (!opened) {
    // `attached:false` means the .map-ctx singleton was removed from the document and
    // zonemap is filling a detached node -- not a missed click. Worth distinguishing.
    const diag = await page.evaluate(() => {
      const m = document.querySelector(".map-ctx");
      const d = window.__zoneDots && window.__zoneDots();
      return { attached: !!m, dots: d ? d.length : null };
    });
    console.log(`zone-dot-menu ${id}: context menu never opened (last dot ${JSON.stringify(found)}) diag=${JSON.stringify(diag)}`);
    return false;
  }
  const headers = await page.$$eval(".map-ctx .map-ctx-h", (e) => e.map((h) => h.textContent.trim()));
  const items = await page.$$eval(".map-ctx .map-ctx-i", (e) => e.map((b) => b.textContent.trim()));
  await page.click(".map-ctx .map-ctx-i");   // Copy > Coordinates
  const copied = await page.evaluate(() => window.__copied);
  const coordOk = /^-?\d+\.\d -?\d+\.\d$/.test(copied || "");
  console.log(`zone-dot-menu ${id}: at=${JSON.stringify(found)} headers=[${headers.join(",")}] items=[${items.join(",")}] copied="${copied}" coordOk=${coordOk}`);
  return headers.includes("Copy") && items.includes("Coordinates") && items.some((t) => /TomTom/.test(t)) && coordOk;
}

// Farming route: a gather focus (?zone&gather=item) with enough spawns draws a
// numbered waypoint circuit (cluster -> nearest-neighbour), default-on + toggleable.
async function testFarmRoute(areaid, item) {
  await nav(`?zone=${areaid}&gather=${item}`);
  await page.waitForSelector("#zonemap .leaflet-image-layer", { timeout: T });
  // Both numbers below are read off the DOM, so wait for the DOM, not for 700ms.
  await page.waitForFunction(() => document.querySelectorAll("#zonemap .wm-panel .wm-row .wm-row-main").length > 0, { timeout: T });
  const overlays = await page.$$eval("#zonemap .wm-panel .wm-row .wm-row-main", (e) => e.map((x) => x.textContent.trim()));
  const stops = await page.$$eval(".route-stop", (e) => e.length);
  const hasRoute = overlays.some((o) => /route/i.test(o));
  console.log(`farm-route ${areaid}/${item}: overlays=[${overlays.join(", ")}] stops=${stops} route=${hasRoute}`);
  return hasRoute && stops >= 3;
}

// Zone Farming tab: best gold targets ranked by total drop value, + a "Gold route"
// map overlay (value-weighted waypoint circuit).
async function testZoneFarm(areaid) {
  await nav(`?zone=${areaid}`);
  await page.waitForSelector(".zone-page .tabbar .tab", { timeout: T });
  await page.evaluate(() => { const t = [...document.querySelectorAll(".zone-page .tabbar .tab")].find((x) => /Farming/.test(x.textContent)); if (t) t.click(); });
  await page.waitForSelector(".zone-page .tabpane:not(.hidden) table tbody tr", { timeout: T }).catch(() => {});
  const headers = await page.$$eval(".zone-page .tabpane:not(.hidden) th", (e) => e.map((h) => h.textContent.replace(/[▲▼]/g, "").trim()));
  const rows = await page.$$eval(".zone-page .tabpane:not(.hidden) table tbody tr", (r) => r.length);
  const goldRoute = (await page.$$eval("#zonemap .wm-panel .wm-row .wm-row-main", (e) => e.map((x) => x.textContent))).some((o) => /Gold route/.test(o));
  console.log(`zone-farm ${areaid}: rows=${rows} headers=[${headers.join(",")}] goldRoute=${goldRoute}`);
  return rows > 5 && headers.includes("Total value") && goldRoute;
}

// Zone map gather nodes get GRANULAR per-node toggles (like the world map): a
// "Mining Veins" / "Herbs" group with one row per ore/herb, not a single coarse
// "Mining"/"Herbalism" bucket. Barrens (17) has Copper/Tin veins + several herbs.
async function testZoneGatherGranular(areaid) {
  await nav(`?zone=${areaid}`);
  await page.waitForSelector("#zonemap .wm-panel .wm-row", { timeout: T });
  const groups = await page.$$eval("#zonemap .wm-panel .wm-group", (gs) => gs.map((g) => ({
    title: g.querySelector(".wm-group-title")?.textContent || "",
    rows: [...g.querySelectorAll(".wm-row .wm-row-main")].map((r) => r.textContent.trim()),
  })));
  const mining = groups.find((g) => /Mining Veins/.test(g.title));
  const herbs = groups.find((g) => /Herbs/.test(g.title));
  const mN = mining ? mining.rows.length : 0, hN = herbs ? herbs.rows.length : 0;
  console.log(`zone-gather ${areaid}: mining=${mN}[${(mining?.rows || []).slice(0, 3).join(", ")}] herbs=${hN}[${(herbs?.rows || []).slice(0, 3).join(", ")}]`);
  return mN > 0 || hN > 0;
}

// "Show on map" (a tab mapchk checkbox) plots the spawns AND injects a toggle row
// into the panel's "Selected" group; unchecking that panel row removes the markers
// and re-unticks the tab checkbox (two-way sync). Elwynn (12) has NPC rows.
async function testZoneSelectedLayer(areaid) {
  await nav(`?zone=${areaid}`);
  await page.waitForSelector('.zone-page [data-pane="npcs"] input[data-mapnpc]', { timeout: T });
  await page.click('.zone-page [data-pane="npcs"] input[data-mapnpc]');
  const selGroup = () => page.$$eval("#zonemap .wm-panel .wm-group", (gs) => {
    const g = gs.find((x) => /Selected/.test(x.querySelector(".wm-group-title")?.textContent || ""));
    return g ? g.querySelectorAll(".wm-row").length : 0;
  });
  await page.waitForFunction(() => [...document.querySelectorAll("#zonemap .wm-panel .wm-group-title")].some((t) => /Selected/.test(t.textContent)), { timeout: 5000 }).catch(() => {});
  const selRows = await selGroup();
  // uncheck via the panel row -> markers + row gone, and the tab checkbox unticks
  await page.evaluate(() => {
    const g = [...document.querySelectorAll("#zonemap .wm-panel .wm-group")].find((x) => /Selected/.test(x.querySelector(".wm-group-title")?.textContent || ""));
    g?.querySelector(".wm-row input[type=checkbox]")?.click();
  });
  const afterRows = await selGroup();
  const tabChecked = await page.$eval('.zone-page [data-pane="npcs"] input[data-mapnpc]', (e) => e.checked).catch(() => true);
  console.log(`zone-selected ${areaid}: selRows=${selRows} afterRows=${afterRows} tabChecked=${tabChecked}`);
  return selRows > 0 && afterRows === 0 && tabChecked === false;
}

// A multi-floor instance shows a floor switcher; the active floor renders a map,
// and switching floors re-renders. Black Morass (?zone=5204) has 2 floors.
async function testZoneFloors(areaid, minFloors) {
  await nav(`?zone=${areaid}`);
  await page.waitForSelector("#zonemap .leaflet-image-layer", { timeout: T });
  const floors = await page.$$eval("#floorswitch button", (b) => b.length).catch(() => 0);
  const active = await page.$$eval("#floorswitch button.active", (b) => b.length).catch(() => 0);
  const src1 = await page.$eval("#zonemap .leaflet-image-layer", (e) => e.getAttribute("src")).catch(() => "");
  // switch to a non-active floor; map image should change
  await page.evaluate(() => { const b = [...document.querySelectorAll("#floorswitch button")].find((x) => !x.classList.contains("active")); if (b) b.click(); });
  // The assertion IS that the src changed -- so wait for exactly that.
  await page.waitForFunction((s) => document.querySelector("#zonemap .leaflet-image-layer")?.getAttribute("src") !== s, { timeout: T }, src1).catch(() => {});
  const src2 = await page.$eval("#zonemap .leaflet-image-layer", (e) => e.getAttribute("src")).catch(() => "");
  console.log(`zone-floors ${areaid}: floors=${floors} active=${active} src1=${src1} src2=${src2} switched=${src1 !== src2}`);
  return floors >= minFloors && active === 1 && src1 !== src2;
}

// Where two maps of an instance overlap, each boss is on the one it is drawn on: the caves
// and the swamp above them, the temple grounds and the hive below. Its Location names the
// map and opens it, and so does ticking an NPC that is only on the other map.
async function testZoneBossFloors(areaid, want) {
  await nav(`?zone=${areaid}`);
  await page.waitForSelector("#zonemap .leaflet-image-layer", { timeout: T });
  await readTab("NPCs");
  const got = await page.$$eval('[data-pane="npcs"] tbody tr', (trs) => Object.fromEntries(trs.map((tr) =>
    [tr.querySelector("a")?.textContent.trim(), [...tr.querySelectorAll("button[data-floor]")].map((b) => b.dataset.floor).join()])));
  const wrong = Object.entries(want).filter(([name, floor]) => got[name] !== String(floor)).map(([name]) => `${name}=${got[name]}`);
  const names = await page.$$eval("#floorswitch button", (b) => b.map((x) => x.textContent.trim()));
  const shown = () => page.$eval("#floorswitch button.active", (b) => Number(b.dataset.floor));
  const other = Object.entries(want).find(([, floor]) => floor !== areaid);
  const row = (what) => page.evaluate((name, sel) => {
    [...document.querySelectorAll('[data-pane="npcs"] tbody tr')].find((tr) => tr.querySelector("a")?.textContent.trim() === name).querySelector(sel).click();
  }, other[0], what);
  const before = await shown();
  await row("input[data-mapnpc]");
  const ticked = await shown();
  const sel = await page.waitForFunction((name) => [...document.querySelectorAll("#zonemap .wm-panel .wm-group")]
    .find((g) => /Selected/.test(g.querySelector(".wm-group-title")?.textContent))?.textContent.includes(name), { timeout: T }, other[0]).then(() => 1, () => 0);
  await page.click(`#floorswitch button[data-floor="${areaid}"]`);
  const cleared = await page.$$eval("[data-mapnpc]:checked", (e) => e.length);
  await row("button[data-floor]");
  const clicked = await shown();
  console.log(`boss floors ${areaid}: wrong=[${wrong}] names=${JSON.stringify(names)} before=${before} ticked=${ticked} sel=${sel} cleared=${cleared} clicked=${clicked}`);
  return !wrong.length && new Set(names.map((n) => n.replace(/ \(.*/, ""))).size === names.length
    && before === areaid && ticked === other[1] && sel === 1 && cleared === 0 && clicked === other[1];
}

// A zone lists the quests bound to it (directly or in a sub-zone) as a tab.
async function testZoneQuests(id, minQuests) {
  await nav(`?zone=${id}`);
  await page.waitForSelector(".zone-page .tab", { timeout: T });
  await page.evaluate(() => { const b = [...document.querySelectorAll(".zone-page .tab")].find((t) => t.textContent.trim().startsWith("Quests")); if (b) b.click(); });
  await page.waitForSelector(".zone-page .tabpane:not(.hidden) table tbody tr", { timeout: T });
  const rows = await page.$$eval(".zone-page .tabpane:not(.hidden) tbody tr", (r) => r.length);
  const headers = await page.$$eval(".zone-page .tabpane:not(.hidden) th", (e) => e.map((h) => h.textContent.replace(/[▲▼]/g, "").trim()));
  const hasQuestLink = (await page.$(".zone-page .tabpane:not(.hidden) a.ilink[href*='quest=']")) !== null;
  const hasGiverLink = (await page.$(".zone-page .tabpane:not(.hidden) a.ilink[href*='npc=']")) !== null;
  console.log(`zone-quests ${id}: rows=${rows} headers=[${headers.join(",")}] questLink=${hasQuestLink} giverLink=${hasGiverLink}`);
  return rows >= minQuests && hasQuestLink && headers.includes("Quest Giver") && hasGiverLink;
}

// client-only zones (map texture, no spawns in the public SQL export) render the
// parchment map + an explanatory note instead of three blank tabs.
async function testEmptyZone(id, expectName) {
  await nav(`?zone=${id}`);
  await page.waitForSelector(".zone-page .npc-head h1", { timeout: T });
  const name = await page.$eval(".zone-page .npc-head h1", (e) => e.textContent);
  await page.waitForSelector("#zonemap .leaflet-image-layer", { timeout: T });
  const hasNote = (await page.$(".zone-page .zone-empty")) !== null;
  const hasTabs = (await page.$(".zone-page .tabbar")) !== null;
  console.log(`empty zone ${id}: name="${name}" mapImg=yes note=${hasNote} tabs=${hasTabs}`);
  return name.includes(expectName) && hasNote && !hasTabs;
}

// Flight-path world map: faction-coloured nodes on a continent parchment, with a
// continent switcher that swaps the map.
async function testFlights() {
  await nav(`?flights`);
  await page.waitForSelector("#zonemap .leaflet-image-layer", { timeout: T });
  await page.waitForFunction(() => document.querySelectorAll(".flight-node").length > 0, { timeout: T }).catch(() => {});
  const nodes = await page.$$eval(".flight-node", (e) => e.length);
  const conts = await page.$$eval("#contswitch button", (b) => b.length).catch(() => 0);
  const src1 = await page.$eval("#zonemap .leaflet-image-layer", (e) => e.getAttribute("src"));
  await page.evaluate(() => { const b = [...document.querySelectorAll("#contswitch button")].find((x) => !x.classList.contains("active")); if (b) b.click(); });
  await page.waitForSelector("#zonemap .leaflet-image-layer", { timeout: T });
  await page.waitForFunction((s) => document.querySelector("#zonemap .leaflet-image-layer")?.getAttribute("src") !== s, { timeout: T }, src1).catch(() => {});
  const src2 = await page.$eval("#zonemap .leaflet-image-layer", (e) => e.getAttribute("src"));
  console.log(`flights: nodes=${nodes} continents=${conts} src1=${src1} src2=${src2} switched=${src1 !== src2}`);
  return nodes > 20 && conts === 2 && src1 !== src2;
}

// Seamless world map: a Leaflet tile pyramid (not a single parchment) over the
// continent, with spawn-category layers in the layer control and a continent
// switcher that swaps the tile source (…/minimap/0/… -> …/minimap/1/…).
async function testWorldMap() {
  await page.setViewport({ width: 1280, height: 900 });
  await nav(`?worldmap`);
  await page.waitForSelector("#zonemap img.leaflet-tile-loaded", { timeout: T });
  // Tiles arrive progressively, so "loaded" is the count settling, not a fixed delay.
  await waitStable(() => page.$$eval("#zonemap img.leaflet-tile-loaded", (e) => e.length));
  const tiles = await page.$$eval("#zonemap img.leaflet-tile-loaded", (e) => e.length);
  const src1 = await page.$eval("#zonemap img.leaflet-tile", (e) => e.getAttribute("src")).catch(() => "");
  const conts = await page.$$eval("#contswitch button", (b) => b.length).catch(() => 0);
  // docked layer panel (open by default) lists spawn categories, each with a count
  const cats = await page.$$eval("#zonemap .wm-panel .wm-row .wm-row-n", (ns) => ns.filter((n) => /\d/.test(n.textContent)).length).catch(() => 0);
  // global search filters the category rows (and hides emptied groups)
  const search = await page.evaluate(() => {
    const i = document.querySelector("#zonemap .wm-search");
    const vis = () => [...document.querySelectorAll("#zonemap .wm-panel .wm-row")].filter((r) => r.style.display !== "none").length;
    i.value = "ven"; i.dispatchEvent(new Event("input", { bubbles: true }));
    const filtered = vis();
    i.value = ""; i.dispatchEvent(new Event("input", { bubbles: true }));
    return { filtered, all: vis() };
  }).catch(() => ({ filtered: 0, all: 0 }));
  const searchOk = search.filtered >= 1 && search.filtered < search.all;
  // clicking a group header collapses/expands it (real DOM click, exercises the handler)
  const collapseOk = await (async () => {
    const head = await page.$("#zonemap .wm-panel .wm-group-head");
    if (!head) return false;
    const before = await page.$eval("#zonemap .wm-panel .wm-group", (g) => g.classList.contains("collapsed"));
    await head.click();
    const after = await page.$eval("#zonemap .wm-panel .wm-group", (g) => g.classList.contains("collapsed"));
    return before !== after;
  })().catch(() => false);
  // switch continents -> tiles re-request from the other map's pyramid path
  await page.evaluate(() => { const b = [...document.querySelectorAll("#contswitch button")].find((x) => !x.classList.contains("active")); if (b) b.click(); });
  await page.waitForSelector("#zonemap img.leaflet-tile-loaded", { timeout: T });
  await page.waitForFunction((s) => document.querySelector("#zonemap img.leaflet-tile")?.getAttribute("src") !== s, { timeout: T }, src1).catch(() => {});
  const src2 = await page.$eval("#zonemap img.leaflet-tile", (e) => e.getAttribute("src")).catch(() => "");
  const m1 = /minimap\/(\d+)\//.exec(src1)?.[1], m2 = /minimap\/(\d+)\//.exec(src2)?.[1];
  console.log(`worldmap: tiles=${tiles} conts=${conts} cats=${cats} search=${search.filtered}/${search.all} collapse=${collapseOk} map1=${m1} map2=${m2} switched=${m1 !== m2}`);
  return tiles > 0 && conts === 2 && cats > 0 && searchOk && collapseOk && m1 != null && m2 != null && m1 !== m2;
}

// World-map usability: layer/zone/name state round-trips through the URL (so Back
// restores it), the zone-focus dropdown + npc name filter exist, and ?cats=mob
// restores that layer checked.
async function testWorldMapState() {
  await page.setViewport({ width: 1280, height: 900 });
  const qp = async (k) => new URLSearchParams(new URL(await page.url()).search).get(k);
  await nav(`?worldmap=0&cats=mob`);
  await page.waitForSelector("#zonemap img.leaflet-tile-loaded", { timeout: T });
  await page.waitForSelector("#zonemap .wm-filter .wm-zone", { timeout: 20000 });
  const zoneOpts = await page.$$eval("#zonemap .wm-filter .wm-zone option", (o) => o.length);
  const hasNameInput = (await page.$("#zonemap .wm-filter .wm-name")) !== null;
  const rowByText = (re) => `[...document.querySelectorAll("#zonemap .wm-panel .wm-row")].find((x) => ${re}.test(x.querySelector(".wm-row-main").textContent))`;
  const mobChecked = await page.evaluate(`!!(${rowByText("/Enemy Mobs/")})?.querySelector("input")?.checked`);
  // toggle Vendors on -> cats in URL gains it
  await page.evaluate(`(${rowByText("/Vendors/")})?.querySelector("input")?.click()`);
  // Wait for the value asserted below, not merely for the param to exist: mob is checked
  // by default, so `cats` is usually in the URL already and "has cats" would pass before
  // the click had landed.
  await page.waitForFunction(() => /vendor/.test(new URLSearchParams(location.search).get("cats") || ""), { timeout: T }).catch(() => {});
  const catsUrl = (await qp("cats")) || "";
  // focus a zone -> URL gains focus=<areaid>
  await page.evaluate(() => { const s = document.querySelector("#zonemap .wm-zone"); s.value = [...s.options].find((o) => o.value)?.value; s.dispatchEvent(new Event("change", { bubbles: true })); });
  await page.waitForFunction(() => new URLSearchParams(location.search).has("focus"), { timeout: T }).catch(() => {});
  const focusUrl = await qp("focus");
  // name filter -> URL gains q=
  await page.evaluate(() => { const i = document.querySelector("#zonemap .wm-name"); i.value = "wolf"; i.dispatchEvent(new Event("input", { bubbles: true })); });
  await page.waitForFunction(() => new URLSearchParams(location.search).has("q"), { timeout: T }).catch(() => {});
  const qUrl = await qp("q");
  console.log(`worldmap-state: zoneOpts=${zoneOpts} nameInput=${hasNameInput} mobChecked=${mobChecked} cats="${catsUrl}" focus=${focusUrl} q=${qUrl}`);
  return zoneOpts > 1 && hasNameInput && mobChecked && /(^|,)mob(,|$)/.test(catsUrl) && /vendor/.test(catsUrl) && focusUrl != null && qUrl === "wolf";
}

smoke("zone 12 Elwynn", () => testZone(12, "Elwynn"));
smoke("zone 5561 Balor", () => testZone(5561, "Balor"));
smoke("zone object-link 400", () => testZoneObjectLink(400));
smoke("zone dot-menu 12", () => testZoneDotMenu(12));
// Zone profile (zoneProfile <- build-db zone_stats): counts, level spread and continent rank
// as rows of the fact card. Silithus (1377) is a top-quest Kalimdor zone, so it also gets the
// outlier headline.
const PROFILE_ROWS = ["Mob levels", "Elites", "Rares", "Gathering", "Rank"];
const zoneFacts = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll(".zone-page .fact")]
  .map((f) => [f.querySelector("dt").textContent, f.querySelector("dd").textContent.replace(/\s+/g, " ").trim()])));
async function testZoneStats(id, wantLabels, wantHeadline) {
  await nav(`?zone=${id}`);
  await page.waitForSelector(".zone-page .fact-card", { timeout: T });
  const facts = await zoneFacts();
  const trivia = await page.$eval(".ent-side .trivia", (e) => e.textContent.replace(/\s+/g, " ").trim()).catch(() => "");
  const missing = wantLabels.filter((l) => !facts[l]);
  console.log(`zone-stats ${id}: ${JSON.stringify(facts)} trivia="${trivia}" missing=[${missing.join(",")}]`);
  return !missing.length && / of \d+ zones$/.test(facts.Rank) && /^\d+(-\d+)? \(median \d+\)$/.test(facts["Mob levels"])
    && (!wantHeadline || /% of .+ zones — ×[\d.]+ the median\.$/.test(trivia));
}

// An instance page is NOT ranked against open-world zones (a dungeon having fewer
// quests than Stranglethorn is not a fact about the dungeon).
async function testZoneStatsInstance(id) {
  await nav(`?zone=${id}`);
  await page.waitForSelector(".zone-page .fact-card", { timeout: T });
  const facts = await zoneFacts();
  console.log(`zone-stats-instance ${id}: ${JSON.stringify(facts)}`);
  return facts["Zone ID"] === String(id) && !PROFILE_ROWS.some((l) => facts[l]) && !(await page.$(".ent-side .trivia"));
}

// The map beside the card is shorter than the page: the whole parchment must fit in it, and
// the layer panel with every group open must scroll inside it instead of running out of it.
async function testZoneMapFits(id) {
  await nav(`?zone=${id}`);
  await page.waitForSelector("#zonemap .leaflet-image-layer", { timeout: T });
  await page.evaluate(() => document.querySelectorAll("#zonemap .wm-group.collapsed .wm-group-head").forEach((h) => h.click()));
  const r = await page.evaluate(() => {
    const box = (s) => document.querySelector(s).getBoundingClientRect();
    const [map, art, panel] = [box("#zonemap"), box("#zonemap .leaflet-image-layer"), box("#zonemap .wm-panel")];
    const list = document.querySelector("#zonemap .wm-panel-body");
    return {
      art: art.left >= map.left - 1 && art.right <= map.right + 1 && art.top >= map.top - 1 && art.bottom <= map.bottom + 1,
      panel: panel.bottom <= map.bottom, scrolls: list.scrollHeight > list.clientHeight,
    };
  });
  console.log(`zone-map-fits ${id}: ${JSON.stringify(r)}`);
  return r.art && r.panel && r.scrolls;
}

// The two size buttons. Whatever the pane's size, the whole parchment is the furthest out and
// fits exactly; going back gives the page back as it was.
const mapBox = () => page.evaluate(() => {
  const r = (s) => { const b = document.querySelector(s).getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; };
  const map = r("#zonemap"), art = r("#zonemap .leaflet-image-layer");
  const middle = (b) => [b.x + b.w / 2, b.y + b.h / 2];
  return { map, art, view: r(".ent-view"), button: r(".wm-wide"),
    fits: Math.abs(Math.min((map.w - 2) / art.w, (map.h - 2) / art.h) - 1) < 0.01 && middle(map).every((m, i) => Math.abs(m - middle(art)[i]) < 3) };
});
const same = (a, b) => ["x", "w", "h"].every((k) => Math.abs(a[k] - b[k]) < 1);
async function testMapWide(id) {
  await nav(`?zone=${id}`);
  await page.waitForSelector("#zonemap .leaflet-image-layer", { timeout: T });
  const before = await waitStable(mapBox);
  await page.click("#zonemap .wm-wide");
  const wide = await waitStable(mapBox);
  await nav("?object=1731");   // the choice holds on the next page
  await page.waitForSelector("#zonemap .leaflet-image-layer", { timeout: T });
  const next = await waitStable(mapBox);
  await nav(`?zone=${id}`);
  await page.waitForSelector("#zonemap .leaflet-image-layer", { timeout: T });
  await waitStable(mapBox);
  await page.click("#zonemap .wm-wide");
  const after = await waitStable(mapBox);
  console.log(`map-wide ${id}: ${JSON.stringify({ before, wide, next, after })}`);
  return before.fits && before.map.w < before.view.w - 300 && Math.abs(wide.button.y - before.button.y) < 2
    && [wide, next].every((s) => Math.abs(s.map.w - s.view.w) < 1) && wide.fits && wide.art.w > before.art.w * 1.3
    && after.fits && same(after.map, before.map) && same(after.art, before.art);
}
// A map zoomed in on something keeps it in its place; the copy menu works in full screen too.
async function testMapFullscreen(npc) {
  await nav(`?npc=${npc}`);
  await page.waitForSelector("#zonemap .leaflet-marker-icon", { timeout: T });
  const sample = () => page.evaluate(() => {
    const m = document.querySelector("#zonemap").getBoundingClientRect(), k = document.querySelector("#zonemap .leaflet-marker-icon").getBoundingClientRect();
    return { w: m.width, h: m.height, full: !!document.fullscreenElement, px: k.left + k.width / 2, py: k.top + k.height / 2,
      at: [(k.left + k.width / 2 - m.left) / m.width, (k.top + k.height / 2 - m.top) / m.height] };
  });
  const before = await waitStable(sample);
  await page.click("#zonemap .wm-full");
  await page.waitForFunction(() => document.querySelector(".wm-full").getAttribute("aria-pressed") === "true", { timeout: T });
  const full = await waitStable(sample);
  const screen = await page.evaluate(() => [innerWidth, innerHeight]);
  await page.mouse.click(full.px, full.py, { button: "right" });
  const menu = await page.evaluate(() => !!document.querySelector("#zonemap .map-ctx")?.checkVisibility());
  await page.click(".map-ctx .map-ctx-i");
  const copied = await page.evaluate(() => window.__copied);
  await page.click("#zonemap .wm-full");
  await page.waitForFunction(() => !document.fullscreenElement, { timeout: T });
  const after = await waitStable(sample);
  console.log(`map-full ${npc}: ${JSON.stringify({ before, full, screen, menu, copied, after })}`);
  return full.w === screen[0] && full.h === screen[1] && full.w > before.w && full.at.every((v, i) => Math.abs(v - before.at[i]) < 0.05)
    && menu && /^\d+\.\d \d+\.\d$/.test(copied || "")
    && ["w", "h", "px", "py"].every((k) => Math.abs(after[k] - before[k]) < 1.5) && page.url().includes(`npc=${npc}`);
}

// Subzone page: the PARENT's parchment, breadcrumbed back to it, tabs over the
// sub-area's own rows only.
async function testSubzone(id, expectName, parentZone) {
  await nav(`?subzone=${id}`);
  await page.waitForSelector(".zone-page .npc-head h1", { timeout: T });
  const name = await page.$eval(".zone-page .npc-head h1", (e) => e.textContent);
  await page.waitForSelector("#zonemap .leaflet-image-layer", { timeout: T });
  const crumb = (await page.$(`.zone-page .fact-card a.ilink.zone[href*="zone=${parentZone}"]`)) !== null;
  const tabList = await page.$$eval(".zone-page .tabbar .tab", (e) => e.map((t) => t.textContent.replace(/\s+/g, " ").trim()));
  const rows = await page.$$eval(".zone-page .tabpane:not(.hidden) table tbody tr", (r) => r.length);
  console.log(`subzone ${id}: name="${name}" parentCrumb=${crumb} tabs=[${tabList.join(", ")}] firstPaneRows=${rows}`);
  return name.includes(expectName) && crumb && tabList.length >= 3 && rows > 0;
}

// The zone page lists its sub-areas, each linking to ?subzone=.
async function testZoneSubzonesTab(id, minRows) {
  await nav(`?zone=${id}`);
  await page.waitForSelector(".zone-page .tabbar .tab", { timeout: T });
  await page.evaluate(() => { const t = [...document.querySelectorAll(".zone-page .tabbar .tab")].find((x) => /Subzones/.test(x.textContent)); if (t) t.click(); });
  await page.waitForSelector(".zone-page .tabpane:not(.hidden) table tbody tr", { timeout: T }).catch(() => {});
  const rows = await page.$$eval(".zone-page .tabpane:not(.hidden) table tbody tr", (r) => r.length).catch(() => 0);
  const link = (await page.$(".zone-page .tabpane:not(.hidden) a.ilink[href*='subzone=']")) !== null;
  console.log(`zone-subzones ${id}: rows=${rows} subzoneLink=${link}`);
  return rows >= minRows && link;
}

// The zone map's subzone dropdown filters the GPU dots IN PLACE (no re-init), keeps
// the category toggle on, and records the pick in the URL.
async function testZoneSubzoneFocus(id, sub) {
  await page.setViewport({ width: 1280, height: 900 });
  await nav(`?zone=${id}`);
  await page.waitForSelector("#zonemap .leaflet-image-layer", { timeout: T });
  await page.waitForSelector("#zonemap .wm-panel select.wm-zone", { timeout: T });
  // turn on the densest category so there is something to filter
  await page.evaluate(() => {
    const rows = [...document.querySelectorAll("#zonemap .wm-panel .wm-row")];
    const num = (r) => +(r.querySelector(".wm-row-n")?.textContent || 0);
    const target = rows.slice().sort((a, b) => num(b) - num(a))[0];
    if (target) target.querySelector("input").click();
  });
  const before = await page.waitForFunction(() => {
    const d = window.__zoneDots && window.__zoneDots();
    return d && d.length ? d.length : null;
  }, { timeout: T }).then((h) => h.jsonValue()).catch(() => 0);
  await page.select("#zonemap .wm-panel select.wm-zone", String(sub));
  // fitBounds animates, so the on-screen dot count settles late -- poll rather than
  // sample once (see this dir's CLAUDE.md).
  const after = await page.waitForFunction((n) => {
    const d = window.__zoneDots && window.__zoneDots();
    return d && d.length > 0 && d.length < n ? d.length : null;
  }, { timeout: T }, before).then((h) => h.jsonValue()).catch(() => 0);
  const url = await page.evaluate(() => location.search);
  // The dropdown NAMES the sub-area, so it must also be able to reach its page --
  // the "Open >" link beside it (hidden while no sub-area is focused).
  const open = await page.$eval("#zonemap .wm-filter .wm-sub-open",
    (a) => ({ href: a.getAttribute("href"), shown: a.style.display !== "none" })).catch(() => null);
  console.log(`zone-subzone-focus ${id}->${sub}: dots ${before} -> ${after} url="${url}" open=${JSON.stringify(open)}`);
  return before > 0 && after > 0 && after < before && url.includes(`sub=${sub}`)
    && !!open && open.shown && open.href === `?subzone=${sub}`;
}

smoke("farm-route 17 copper", () => testFarmRoute(17, 2770));
smoke("zone farm 17", () => testZoneFarm(17));
smoke("zone gather-granular 17", () => testZoneGatherGranular(17));
smoke("zone selected-layer 12", () => testZoneSelectedLayer(12));
smoke("zone quests 331", () => testZoneQuests(331, 20));
smoke("zone floors 5204", () => testZoneFloors(5204, 2));
smoke("boss floors 5204", () => testZoneBossFloors(5204, { Medivh: 2366, Antnormi: 2366, Mossheart: 2366, Rotmaw: 2366, Chronar: 5204, Epidamu: 5204, "Injured Bronze Defender": 5204 }));
smoke("boss floors 5147", () => testZoneBossFloors(5147, { "The Prophet Skeram": 3428, "C'Thun": 5147, "Battleguard Sartura": 5147, "Princess Huhuran": 5147 }));
smoke("empty-zone 5722 Thorn Gorge", () => testEmptyZone(5722, "Thorn Gorge"));
smoke("flights", () => testFlights());
smoke("worldmap", () => testWorldMap());
smoke("worldmap state", () => testWorldMapState());
smoke("browse zones", () => testBrowse("zones", "", "Continent"));
smoke("browse zones cont=0", () => testBrowse("zones", "&cont=0", "Zone"));
smoke("zone stats 1377 Silithus", () => testZoneStats(1377, ["Spawns", "Quests", "Gathering", "Bosses"], true));
smoke("zone stats 46 Burning Steppes", () => testZoneStats(46, ["Spawns", "Elites", "Rares"], false));
smoke("zone stats none 1581 instance", () => testZoneStatsInstance(1581));
smoke("zone map fits 12", () => testZoneMapFits(12));
smoke("zone map full width 12", () => testMapWide(12));
smoke("npc map full screen 2376", () => testMapFullscreen(2376));
smoke("subzone 9 Northshire Valley", () => testSubzone(9, "Northshire Valley", 12));
smoke("zone subzones tab 12", () => testZoneSubzonesTab(12, 5));
smoke("zone subzone focus 12->9", () => testZoneSubzoneFocus(12, 9));
smoke("browse subzones", () => testBrowse("subzones", "", "Zone"));
smoke("browse subzones cont=0", () => testBrowse("subzones", "&cont=0", "Subzone"));
