// Generic test helpers used across more than one topic module. NOT a *.test.mjs
// (no smoke() calls) so bun won't execute it standalone -- topic modules import it.
import { page, nav, T } from "../harness.mjs";

// Generic finder assertion: rows + filters + sortable headers + a sort click takes
// effect, optionally asserting a specific header is present.
export async function testBrowse(kind, query = "", expectHeader) {
  await nav(`?browse=${kind}${query}`);
  await page.waitForSelector(".browse table tbody tr", { timeout: T });
  const rows = await page.$$eval(".browse table tbody tr", (r) => r.length);
  const filters = await page.$$eval(".filters [data-f]", (e) => e.length);
  const sortable = await page.$$eval(".browse th.sortable", (e) => e.length);
  const headers = await page.$$eval(".browse th", (e) => e.map((h) => h.textContent.replace(/[▲▼]/g, "").trim()));
  await page.click(".browse th.sortable");
  await page.waitForSelector(".browse th.active", { timeout: 10000 }).catch(() => {});
  const active = await page.$$eval(".browse th.active", (e) => e.length);
  const count = await page.$eval(".browse-count", (e) => e.textContent).catch(() => "?");
  console.log(`browse ${kind}${query}: ${rows} rows, ${filters} filters, ${sortable} sortable, active=${active}, headers=[${headers.join(",")}], "${count}"`);
  return rows > 0 && filters > 0 && sortable > 0 && active > 0 && (!expectHeader || headers.includes(expectHeader));
}

// Let the page draw `n` frames. The unit of waiting when there is no state to wait ON:
// unlike a sleep it cannot expire before the page has had a chance to do anything.
export const frames = (n) => page.evaluate((n) => new Promise((done) => {
  const step = () => (n-- > 0 ? requestAnimationFrame(step) : done());
  step();
}), n);

// Leaflet runs a fitBounds animation on load, so a marker/dot keeps MOVING for a beat
// after it exists. The context-menu tests sample a position and then click it, and the
// hit-test radius is only 9px -- on a loaded runner (CI packs 8 test files into one
// shard) enough latency lands between the sample and the click that the target has
// already moved away. Retrying doesn't help: the animation is still running, so every
// attempt misses for the same reason, which is why this failed DETERMINISTICALLY in CI
// rather than looking like an ordinary flake. Wait for the position to repeat instead.
// Also used for async-rendered widgets that can re-render after they first appear (the
// search dropdown debounces 150ms and drops stale responses by sequence, so a second
// render can land after the rows exist -- resetting the keyboard selection and
// swallowing an Enter that was pressed in between).
//
// The gap between samples is FRAMES, not milliseconds: a fixed 100ms is six chances to move
// on this machine and maybe one on a starved runner, where two equal samples then mean only
// that nothing was drawn in between. Ten frames is ~167ms at 60Hz -- longer than the
// dropdown's debounce -- and stretches by itself on a machine that draws slower.
export async function waitStable(sample, { tries = 40, gap = 10 } = {}) {
  let prev = null;
  for (let i = 0; i < tries; i++) {
    // A sample that THROWS is "not settled yet", the same as one that returns null. It
    // reads live page state, so it can legitimately catch a hook mid-swap (`window.__mv`
    // is deleted by the old viewer's destroy() before the new mount installs its own);
    // letting that escape turns a transient into a hard failure of whatever called us.
    const cur = await sample().catch(() => null);
    const key = cur == null ? null : JSON.stringify(cur);
    if (key != null && key === prev) return cur;
    prev = key;
    await frames(gap);
  }
  return null;
}

export async function waitMapStill(sample, opts) {
  return waitStable(sample, opts);
}

// Run `act`, then wait for the model viewer to have REBUILT and settled.
//
// Every equip, every hover preview and every appearance change builds a NEW viewer (see
// "The camera survives a re-mount" in the root CLAUDE.md), so the hook object's identity
// flipping is the exact "the change has landed" signal -- and `running === false` is then
// the frame a snapshot() will read. That matters because almost every test here asserts by
// comparing two snapshots, and a snapshot taken mid-rebuild compares the wrong frames.
//
// This replaces the sleeps that used to stand in for it. Measured on the race swap it was
// written for: identity flips at 143ms and the loop is idle at 160ms, where the sleep
// guessed 2500ms. It is not only ~15x faster, it is the more correct wait: a fixed sleep
// expires whether or not the model finished loading, so on a slow machine it asserts on
// whatever happened to be on screen.
export async function afterRemount(act, { timeout = T } = {}) {
  await page.evaluate(() => { window.__mvPrev = window.__mv; });
  await act();
  await page.waitForFunction(
    () => window.__mv && window.__mv !== window.__mvPrev
      && window.__mv().triangles > 0 && window.__mv().running === false,
    { timeout },
  );
}

// The same settle without a rebuild: the viewer is the one already mounted, we just want
// the render loop to have gone quiet before reading a frame.
export async function viewerIdle({ timeout = T } = {}) {
  await page.waitForFunction(
    () => window.__mv && window.__mv().triangles > 0 && window.__mv().running === false,
    { timeout },
  );
}

// Drive the viewer's render loop with SYNTHETIC vsyncs instead of the machine's own.
//
// The loop reads time only from requestAnimationFrame's timestamp argument, so feeding it
// one makes spin angle and frame counts exact arithmetic: the same on a 144Hz dev box and
// on a 4-vCPU runner drawing through SwiftShader. Measuring them against the wall clock is
// what made the two turntable tests fail on a deploy and pass on its re-run -- the runner simply
// drew too few frames (19fps against a floor of 20), and past 250ms a frame the loop's own
// dt clamp drops time on purpose, so the model really had turned less.
//
// `phases` is [{ click, vsyncs, gap }]: click a button (optional), then deliver that many
// frames `gap` ms apart. Returns the state after each phase. The phases run synchronously
// inside ONE evaluate, so nothing else in the page can interleave, and the real rAF is
// always put back -- puppeteer's own waitForFunction polls on it.
//
// "Idle" is not enough to start from: the viewer's IntersectionObserver delivers its first
// callback a beat after the mount and wakes the loop for one more frame. With that real
// frame in flight the click finds the loop already running, schedules nothing, and every
// count comes back 0. So the clock is swapped FIRST, then anything the display still owes
// is allowed to land, and what it re-queued is drained before the first phase.
export async function withFrameClock(phases) {
  await viewerIdle();
  return page.evaluate(async (phases) => {
    const real = window.requestAnimationFrame;
    let queue = [], now = performance.now();
    window.requestAnimationFrame = (cb) => queue.push(cb);
    const vsync = (gap) => { now += gap; const due = queue; queue = []; for (const cb of due) cb(now); };
    try {
      await new Promise((done) => real(() => real(done)));
      now = performance.now();
      for (let i = 0; i < 20 && queue.length; i++) vsync(1000 / 60);
      return phases.map(({ click, vsyncs, gap }) => {
        if (click) document.querySelector(click).click();
        vsync(gap);                      // the frame that wakes the loop carries no dt
        const f = window.__mv().frames, a = window.__mv.view().spin;
        for (let i = 0; i < vsyncs; i++) vsync(gap);
        const s = window.__mv();
        return { drawn: s.frames - f, turned: window.__mv.view().spin - a, target: s.fpsTarget,
                 spinning: s.spinning, animating: s.animating };
      });
    } finally {
      window.requestAnimationFrame = real;
      for (const cb of queue) real(cb);  // hand a still-moving loop back to the display
    }
  }, phases);
}

// Detail pages carry a Share button copying the prerendered /<prefix>/<id> link.
export async function testShareButton(param, id, prefix) {
  await nav(`?${param}=${id}`);
  await page.waitForSelector(".share-btn", { timeout: T });
  await page.click(".share-btn");
  const copied = await page.evaluate(() => window.__copied);
  const ok = typeof copied === "string" && copied.endsWith(`/${prefix}/${id}`);
  console.log(`share-btn ${param}=${id}: copied="${copied}" ok=${ok}`);
  return ok;
}

// The Location cell names BOTH halves and both are reachable: the zone, and the
// sub-area when one dominates the NPC's spawns. The subzone half was plain text
// until the shared `subSuffix` helper started linking it -- and that one cell is
// rendered by every Location column on the site (quest givers, drop sources,
// vendors, faction members), so the topic modules each point it at their own.
// `tab` clicks a tab by label first, for pages where Location isn't the default pane.
export async function testLocationSubzoneLink(url, expectSub, tab = null) {
  await nav(url);
  await page.waitForSelector(".tabpane:not(.hidden) table tbody tr", { timeout: T });
  if (tab) {
    await page.evaluate((t) => { const b = [...document.querySelectorAll(".tab")].find((x) => x.textContent.includes(t)); if (b) b.click(); }, tab);
    await page.waitForSelector(".tabpane:not(.hidden) table tbody tr", { timeout: T });
  }
  const cell = await page.$$eval(".tabpane:not(.hidden) tbody tr td", (tds) => {
    const td = tds.find((t) => t.querySelector('a.ilink[href^="?subzone="]'));
    if (!td) return null;
    const a = td.querySelector('a.ilink[href^="?subzone="]');
    return { href: a.getAttribute("href"), name: a.textContent.trim(),
             zoneLink: !!td.querySelector('a.ilink[href^="?zone="]') };
  });
  console.log(`loc-subzone-link ${url}${tab ? ` [${tab}]` : ""}: ${JSON.stringify(cell)}`);
  return !!cell && cell.zoneLink && /^\?subzone=\d+$/.test(cell.href) && (!expectSub || cell.name === expectSub);
}

// A recipe's skill-up bracket (orange/yellow/green/grey) must render on EVERY page that
// names the craft, not just ?browse=crafting: the crafted item's "Created by", the
// recipe item's "Teaches" and the craft spell's "Creates". Asserts the actual numbers,
// because the orange end comes from craft_source.learn_req -- many Turtle recipes carry
// a bogus skill_req of 1, so a band missing that join silently starts at 1.
export async function testCraftBand(route, tabRe, expect) {
  await nav(route);
  await page.waitForSelector(".tab", { timeout: T });
  if (tabRe) {
    await page.evaluate((re) => {
      const t = [...document.querySelectorAll(".tab")].find((x) => new RegExp(re).test(x.textContent));
      if (t) t.click();
    }, tabRe.source);
  }
  await page.waitForSelector(".tabpane:not(.hidden) .craft-band", { timeout: T });
  const band = await page.$$eval(".tabpane:not(.hidden) .craft-band span", (e) => e.map((s) => s.textContent.trim()));
  const colors = await page.$$eval(".tabpane:not(.hidden) .craft-band span", (e) => e.map((s) => s.style.color));
  console.log(`craft band ${route}: [${band.join(" ")}] colors=[${colors.join(",")}]`);
  return band.join(" ") === expect.join(" ") && new Set(colors).size === expect.length;
}

// Open an item/object/NPC tab by its label and read the table under it: headers plus one
// {header: text} object per row.
export async function readTab(label) {
  await page.waitForSelector(".tabbar .tab", { timeout: T });
  await page.evaluate((l) => { [...document.querySelectorAll(".tab")].find((t) => t.textContent.trim().startsWith(l))?.click(); }, label);
  await page.waitForFunction((l) => document.querySelector(".tab.active")?.textContent.trim().startsWith(l)
    && document.querySelector(".tabpane:not(.hidden) tbody tr"), { timeout: T }, label);
  return page.evaluate(() => {
    const pane = document.querySelector(".tabpane:not(.hidden)");
    return {
      heads: [...pane.querySelectorAll("thead th")].map((h) => h.textContent.replace(/[▲▼]/g, "").trim()),
      grouped: !!pane.querySelector("tbody tr:not(:has(td[data-label]))"),
      rows: [...pane.querySelectorAll("tbody tr")].filter((tr) => tr.querySelector("td[data-label]"))
        .map((tr) => Object.fromEntries([...tr.querySelectorAll("td[data-label]")].map((td) => [td.dataset.label, td.textContent.trim()]))),
    };
  });
}

// Every table that says how many drop says it the same way: a sortable Qty column right
// before Chance, a number on every row, nothing glued to the item name. `expect` maps the
// row's first cell to its quantity. expect=null: every row is a single, so no column.
// (A grouped table sorts inside its groups, so there the order is not checked.)
export async function testQtyColumn(url, tab, expect) {
  await nav(url);
  const { heads, rows, grouped } = await readTab(tab);
  const at = heads.indexOf("Qty");
  const glued = rows.some((r) => Object.entries(r).some(([k, v]) => k !== "Qty" && /×\s*\d/.test(v)));
  if (!expect) {
    console.log(`qty ${url} "${tab}": heads=[${heads}] glued=${glued}`);
    return rows.length > 0 && at < 0 && !glued;
  }
  const first = heads[0];
  const wrong = Object.entries(expect).filter(([n, q]) => !rows.some((r) => r[first] === n && r.Qty === q));
  const blank = rows.filter((r) => !/^\d+(-\d+)?$/.test(r.Qty || "")).length;
  await page.evaluate(() => [...document.querySelectorAll(".tabpane:not(.hidden) thead th")].find((h) => h.textContent.trim().startsWith("Qty")).click());
  const top = (await readTab(tab)).rows.map((r) => Number(r.Qty.split("-").pop()));
  const sorted = grouped || top.every((v, i) => !i || top[i - 1] >= v);
  console.log(`qty ${url} "${tab}": heads=[${heads}] wrong=${JSON.stringify(wrong)} blank=${blank} glued=${glued} sorted=${sorted} grouped=${grouped} [${top.slice(0, 6)}]`);
  return at >= 0 && heads[at + 1] === "Chance" && !wrong.length && !blank && !glued && sorted;
}

// The fact card of an item or NPC page. `tidy`: every action is in its one bar, on one
// line, inside the card, and no label is cut off.
export function readFactCard() {
  return page.evaluate(() => {
    const bar = document.querySelector(".fact-actions"), B = bar.getBoundingClientRect();
    const items = [...bar.children].map((e) => e.querySelector(".xt-btn") || e);
    const boxes = items.map((e) => e.getBoundingClientRect());
    const oneLine = new Set(boxes.map((b) => `${Math.round(b.top)}/${Math.round(b.height)}`)).size === 1
      && new Set(items.map((e) => Math.round(e.querySelector("svg").getBoundingClientRect().top))).size === 1;
    const inside = boxes.every((b) => b.left >= B.left - 1 && b.right <= B.right + 1) && items.every((e) => e.scrollWidth <= e.clientWidth + 1);
    const stray = document.querySelectorAll("#app .share-btn, #app .cmp-add").length - bar.querySelectorAll(".share-btn, .cmp-add").length;
    return {
      labels: [...document.querySelectorAll(".fact-card dt")].map((e) => e.textContent),
      actions: items.map((e) => e.innerText.trim()),
      tidy: oneLine && inside && !stray,
    };
  });
}
