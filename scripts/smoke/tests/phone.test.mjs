import { page, nav, T, smoke } from "../harness.mjs";

// The phone layout (style.css "phones", src/phone.js, 640px). What a desktop shows at once must
// still be reachable here, so these tap through it with a finger rather than read the styles.
//
// The phone is switched on over CDP: puppeteer's own isMobile / hasTouch reload the page and
// reopen the DB each time, on the way in and again on the way out.
let touch = null;
const phone = async (url, ready) => {
  if (!touch) {
    touch = await page.createCDPSession();
    await touch.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 800, deviceScaleFactor: 1, mobile: true });
    await touch.send("Emulation.setTouchEmulationEnabled", { enabled: true });
  }
  await nav(url);
  await page.waitForSelector(ready, { timeout: T });
};
const onPhone = (name, fn) => smoke(`phone: ${name}`, async () => {
  try { return await fn(); } finally { await touch?.detach(); touch = null; }
});
const wider = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
const names = () => page.$$eval(".dtable tbody .t-title", (c) => c.map((x) => x.textContent.trim()));
// A tap beside the links of a row: at the end of its last line.
const tapRow = async (n) => {
  const [x, y] = await page.$eval(`.dtable tbody tr:nth-child(${n})`, (tr) => {
    tr.scrollIntoView({ block: "center" });
    const b = tr.getBoundingClientRect();
    return [b.right - 12, b.bottom - 8];
  });
  await page.touchscreen.tap(x, y);
};

async function testTopBar() {
  await phone("?item=2770", ".tabbar .tab");
  const bar = await page.$eval(".topbar", (e) => e.offsetHeight);
  await page.tap(".ds-cur");
  const listed = await page.$$eval(".ds-list .ds-btn", (b) => b.filter((x) => x.offsetHeight >= 40).length);
  await page.touchscreen.tap(200, 700);            // beside the list: closes it, touches nothing below
  const closed = await page.evaluate(() => !document.querySelector(".ds-toggle.open") && !document.querySelector(".peek"));
  await page.tap("#navToggle");
  await page.tap(".topnav .nav-exp");
  // opened up, the menu is taller than the screen: it has to scroll on its own
  const menu = await page.$eval(".topnav", (e) => ({ fits: e.getBoundingClientRect().bottom <= innerHeight, scrolls: getComputedStyle(e).overflowY }));
  await page.tap("#navToggle");
  const shut = await page.$eval(".topnav", (e) => !e.offsetHeight);
  console.log(`phone top bar: height=${bar} datasets=${listed} closed=${closed} menu=${JSON.stringify(menu)} shut=${shut}`);
  return bar <= 60 && listed >= 3 && closed && menu.fits && menu.scrolls === "auto" && shut;
}

async function testSort() {
  await phone("?browse=npcs", ".sortctl [data-sortby]");
  const level = await page.$$eval("[data-sortby] option", (o) => o.find((x) => x.textContent === "Level").value);
  const before = await names();
  await page.select("[data-sortby]", level);
  const down = await names(), url = await page.evaluate(() => location.search);
  await page.tap("[data-sortdir]");
  const up = await names(), url2 = await page.evaluate(() => location.search);
  console.log(`phone sort: "${before[0]}" -> "${down[0]}" (${url}) -> "${up[0]}" (${url2})`);
  return down[0] !== up[0] && /sort=level&dir=d/.test(url) && /sort=level&dir=a/.test(url2);
}

// Picking rows for Compare: Select, a tap anywhere on two rows, Compare.
async function testSelect() {
  await phone("?browse=items&class=2&quality=4", "[data-selmode]");
  const idle = await page.$eval("[data-selbar]", (e) => e.offsetHeight);
  await page.tap("[data-selmode]");
  await tapRow(1);
  await tapRow(2);
  const picked = await page.evaluate(() => ({
    rows: document.querySelectorAll("[data-selrow]:checked").length,
    bar: Math.round(document.querySelector("[data-selbar]").getBoundingClientRect().bottom) === innerHeight,
    url: location.search,
  }));
  await page.tap('[data-op="compare"]');
  await page.waitForSelector(".cmp-table", { timeout: T });
  const [url, over] = [await page.evaluate(() => location.search), await wider()];
  console.log(`phone select: idleBar=${idle} ${JSON.stringify(picked)} -> ${url} wider=${over}`);
  return idle === 0 && picked.rows === 2 && picked.bar && /browse=items/.test(picked.url) && /compare=\d+:\d+$/.test(url) && over <= 0;
}

// The hover card has no hover here: a tap beside the links of a row brings it up as a sheet.
async function testPeek() {
  await phone("?browse=items&class=2&quality=4", ".dtable tbody tr");
  const list = await page.evaluate(() => location.search), name = (await names())[2];
  await tapRow(3);
  await page.waitForSelector(".peek .tt-name", { timeout: T });
  const card = await page.$eval(".peek .tt-name", (e) => e.textContent.trim());
  await page.touchscreen.tap(200, 100);
  const closed = await page.evaluate((u) => !document.querySelector(".peek") && location.search === u, list);
  await tapRow(3);
  await page.waitForSelector(".peek a.nav", { timeout: T });
  await page.tap(".peek a.nav");
  await page.waitForSelector(".fact-card", { timeout: T });
  const opened = await page.evaluate(() => !document.querySelector(".peek") && /item=\d+/.test(location.search));
  await nav(list);                                  // a tap on the name itself still opens the page
  await page.waitForSelector(".dtable tbody tr", { timeout: T });
  await page.tap(".dtable tbody tr:nth-child(3) .t-title a");
  await page.waitForSelector(".fact-card", { timeout: T });
  const direct = await page.evaluate(() => !document.querySelector(".peek")
    && ![...document.querySelectorAll(".hovercard")].some((h) => h.offsetHeight));
  console.log(`phone peek: row="${name}" card="${card}" closed=${closed} opened=${opened} direct=${direct}`);
  return name.startsWith(card) && closed && opened && direct;
}

async function testFilters() {
  await phone("?browse=npcs", "[data-fold]");
  const shown = () => page.$$eval(".filters-fold .fld", (f) => f.filter((x) => x.offsetHeight).length);
  const folded = await shown();
  await page.tap("[data-fold]");
  const open = await shown();
  await nav("?browse=items");
  await page.waitForSelector(".filters-toggle", { timeout: T });
  const panel = await page.$eval("[data-fpanel]", (e) => e.open);
  await page.tap(".filters-toggle");
  await page.evaluate(() => document.querySelectorAll("details.sec").forEach((d) => { d.open = true; }));
  const over = await wider();
  await page.$eval(".multi-btn", (b) => b.scrollIntoView({ block: "center" }));
  await page.tap(".multi-btn");
  const sheet = await page.$eval(".multi-panel.open", (e) => { const b = e.getBoundingClientRect(); return b.left >= 0 && b.right <= innerWidth && b.bottom <= innerHeight; });
  await page.touchscreen.tap(200, 100);             // the shade around the choices closes them
  const shut = !(await page.$(".multi-panel.open"));
  console.log(`phone filters: folded=${folded} open=${open} itemPanel=${panel} wider=${over} sheet=${sheet} shut=${shut}`);
  return folded === 1 && open > 3 && !panel && over <= 0 && sheet && shut;
}

// Tabs are one strip that stays under the top bar; a tab picked far down starts at its top.
async function testTabs() {
  await phone("?item=7909", ".tabbar .tab:nth-child(4)");
  await page.evaluate(() => scrollTo(0, 3000));
  await page.waitForFunction(() => scrollY > 2000, { timeout: T });
  const strip = await page.$eval(".tabbar", (e) => ({ h: e.offsetHeight, top: e.getBoundingClientRect().top - document.querySelector(".topbar").offsetHeight }));
  await page.tap(".tabbar .tab:nth-child(4)");
  await page.waitForFunction(() => document.querySelector(".tabbar .tab:nth-child(4).active"), { timeout: T });
  const first = await page.$eval(".tabpane:not(.hidden) tbody tr", (e) => e.getBoundingClientRect().top);
  console.log(`phone tabs: ${JSON.stringify(strip)} firstRow=${first}`);
  return strip.h < 60 && Math.abs(strip.top) <= 2 && first > 0 && first < 800;
}

async function testMap() {
  await phone("?zone=12", "#zonemap .wm-panel-show");
  const covered = await page.$eval("#zonemap .wm-panel-show", (b) => !b.offsetHeight);
  await page.tap("#zonemap .wm-panel-show");
  await page.waitForFunction(() => document.querySelector("#zonemap .wm-search")?.offsetHeight, { timeout: T });
  const over = await wider();
  console.log(`phone map: covered=${covered} wider=${over}`);
  return !covered && over <= 0;
}

// Nothing may be wider than the screen, and no field so small that iOS zooms into it.
async function testWidth() {
  const bad = [];
  for (const [url, ready] of [["?", ".home-card"], ["?item=7909", ".dtable"], ["?npc=448", ".dtable"], ["?quest=7784", ".fact-card"],
    ["?dungeon=409", ".dtable"], ["?class=8", ".dtable"], ["?search=thunder", ".dtable"], ["?sounds", ".dtable"], ["?voicelines", ".dtable"], ["?itemset=216", ".fact-card"]]) {
    await phone(url, ready);
    const r = await page.evaluate(() => ({
      over: document.documentElement.scrollWidth - innerWidth,
      small: [...document.querySelectorAll("input:not([type=checkbox]):not([type=radio]), select, textarea")].filter((e) => e.offsetHeight && parseFloat(getComputedStyle(e).fontSize) < 16).length,
    }));
    if (r.over > 0 || r.small) bad.push(`${url} ${JSON.stringify(r)}`);
  }
  console.log(`phone width: bad=[${bad}]`);
  return !bad.length;
}

onPhone("one-line top bar, data sources and menu open", () => testTopBar());
onPhone("a list sorts without its header row", () => testSort());
onPhone("rows can be picked and compared", () => testSelect());
onPhone("a tap on a row shows its card", () => testPeek());
onPhone("filters fold away and open", () => testFilters());
onPhone("tabs are one strip under the top bar", () => testTabs());
onPhone("the map is not covered by its layers", () => testMap());
onPhone("no page is wider than the screen", () => testWidth());
