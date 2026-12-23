# Smoke tests (scripts/smoke/tests)

Browser end-to-end suite for the site, split into per-topic **bun test** modules.
One `<topic>.test.mjs` per area (item, quest, npc, zone, browse, …). See the parent
`scripts/smoke/` for the machinery.

## How it fits together

```
../harness.mjs   one shared browser+page per PROCESS, nav()/load(), error scoping, warm()
../setup.mjs     bun --preload: beforeAll(launch+warm) / beforeEach(resetState) / afterEach(assertNoErrors)
../run.mjs       parallel runner: shards these files across K `bun test` procs, each its own Chrome profile
tests/_shared.mjs   generic helpers used by >1 topic (testBrowse, testShareButton) — NOT a *.test.mjs
tests/*.test.mjs    the topic modules (this dir)
```

Every test in a shard **reuses one page**. The DB (sqlite-wasm/OPFS) opens **once** in
`warm()`; each `nav()` is an in-app `history.pushState` route, skipping the app + WASM +
DB-worker re-init a full reload would cost. Parallelism is by **process**: each shard has
its own `SMOKE_USER_DATA_DIR` → own OPFS → no shared lock, and the DB persists across runs
(downloaded once per profile, not every run).

**`bun test --parallel` is not a replacement**, though it looks like one, and 1.5's
`--isolate=modules` does not change that (re-measured on 1.5.0: `beforeAll`/`afterAll` still
fire once per file in every mode). It implies `--isolate`, which gives every test FILE a fresh global — so the `beforeAll`/`afterAll`
this dir's `setup.mjs` registers fire once per file instead of once per process, launching
and closing Chrome 18 times instead of K. `--no-isolate` shares the module registry back
but the root hooks still run per file, and a parallel worker exits without running
`beforeExit`/`exit`/`SIGTERM`, leaving nowhere to close the browser.

What run.mjs *does* take from 1.4 is **`--timings`**: each shard records its measured
per-file durations, run.mjs merges them into `.smoke-cache/timings.json` (an even EMA, so
one run under CPU contention can't poison the balance), and the next run packs the shards
longest-first by measured time instead of by file size — file size was a poor proxy, e.g.
`browse.test.mjs` ranks 6th by size and 2nd by time. `SMOKE_NO_TIMINGS=1` forces the size
fallback.

### Where the wall time goes (measured, not guessed)

**2026-12, on a 24-thread box: 19.1s → 8.3s.** The default was one shard per file (19), and
19 Chromes contending cost 121s of total work where 8 cost 58s, so `run.mjs` now caps the
default at 8. The motion tests moved out of `model3d-worn` (12.2s, the wall floor) into
`model3d-motion`, and the last fixed sleeps went. The rest of this section is the older
8-core box.

The suite went **62s → 28s** through three changes, in order of what each was worth:
splitting `model3d.test.mjs` (46 tests / ~47s, it was longer than an ideal shard and so
capped the suite by itself), timing-based packing, and replacing fixed sleeps with waits
on a condition (32s of sleeps across the suite → 4.9s).

It is now close to its floor, so know what the levers are before reaching for one:

- **Shard count was optimal at `cpus - 2`** there (the default is now capped at 8, above).
  Measured on an 8-core box: K=4 43.2s,
  K=5 29.4s, **K=6 28.4s**, K=7 37.3s, K=8 41.0s. Past 6, contention inflates *total* work
  (140s → 157s → 170s), so extra shards cost more than they parallelize.
- **Shards are balanced to within ~3s of each other** and ~2s of the theoretical bound.
  Packing has almost nothing left to give.
- **Per-shard overhead is ~1.1s** (Chrome launch; `warm()` is ~370ms off a persisted OPFS).
- **Per-test harness overhead is ~2ms** — `resetState` is not a cost worth optimizing.
- **Whether Chrome has a GPU decides what the 3D files cost.** An earlier note here said it
  does not; that was while they were mostly fixed sleeps. Measured 2026-12:

  | | dev box, GPU | runner, file alone | runner, `-j 4` |
  |---|---|---|---|
  | `model3d` | 5.2s | 27.4s | 47s |
  | `model3d-worn` | 3.8s | 19.9s | 41s |

  The runner draws WebGL on the CPU (SwiftShader), and 4 shards then share its 4 cores.
  Every equip builds a new viewer, so the cost follows the number of re-mounts in a test.
  Resolution is not the lever: a quarter of the pixels and no antialiasing saved ~15%.
  `--disable-gpu-compositing` is: software-drawing the page around the canvas through
  SwiftShader was 17-25% of the whole suite there (62-68s -> 47-53s at `-j 4`), and the
  harness now passes it. `--disable-gpu-rasterization` alone gave 6-14%, nothing on top.
- Contention roughly **doubles** every file's time vs running it alone; that is the plateau.

So the only remaining lever is *less work*, and the biggest single file
(`browse.test.mjs`, ~25s under contention, no sleeps left in it) is now the wall floor.

### ...and where it goes in CI, which is a different machine

Everything above was measured on an 8-core dev box. The deploy gate runs on a hosted
`ubuntu-latest` (**4 vCPU**), where the same suite costs ~2.5x more per test and the
conclusions change. `.github/workflows/smoke-bench.yml` is a manual, dispatch-only sweep
that re-measures all of this in ~8 minutes without shipping a deploy; use it rather than
pushing to main to learn one number.

The deploy's smoke step went **91s → 74s**, and only two things did it:

- **Cache `.smoke-cache/timings.json`** (86s → 74s). Every CI run before this logged
  "balanced by file size (first run -- no timings yet)", so the timing-based packing above
  had never once run there. With it, each 3D file gets a shard to itself (57.5s / 52.6s)
  and the other 17 files fill two more (68.4s / 63.2s) -- which means **the 3D files are no
  longer the floor, the "everything else" shards are**, and splitting a 3D file further
  would now buy nothing.
- **Delete the `fetch-assets` step** (~38s, off the job rather than the step). It fetched
  into `public/` after `vite build` had copied it, and the suite is served out of `dist/`,
  so nothing ever read it.

Three things measured and rejected, so nobody re-runs them:

- **Shard count is nearly flat here, unlike on the dev box.** With warm timings, K=4 medians
  69.0s and K=5 67.8s -- 1.2s apart at 22% more total work (234s vs 285s). Over a wider
  sweep K=2..6 lands in a 95-106s band while total work goes 199s → 467s. The runner is
  CPU-saturated, so an added shard is paid for in contention: the slowest shard sits at
  ~90s at K=3, K=4 *and* K=6. `-j 4` is set in deploy.yml on that evidence, and the
  `cpus - 2` default (2 here) is the one thing clearly worse, at 106s.
- **R2 latency is not the problem.** Building locally with CI's remote asset bases cost the
  two 3D files 31.0s against 26.6s with local assets -- **14%**. So CI's ~3x per-test cost
  is runner CPU, not the network, and serving assets from the preview server would be a lot
  of machinery for a handful of seconds.
- **Warm-up is not the problem either.** `warm()` is ~4.1s a shard cold, ~16s of a 235s
  total at K=4. Caching the browser PROFILES would fix that and keep Chrome's HTTP cache,
  but a shard profile measures 343-486 MB; moving ~1.5 GB of cache to save ~16s loses.

Which leaves the same answer as the dev box, for a different reason: *less work*. The 3D
files are ~110s of the ~235s total.

**To reproduce a CI-only failure locally**, take away what CI does not have: `SMOKE_SOFTGL=1`
gives Chrome the runner's software renderer, and on Windows
`cmd /c "start /affinity F /b /wait bun run smoke -- -j 4"` pins the whole tree to 4 CPUs.
Drop to `/affinity 3` (2 CPUs) to be harsher than the runner is.

## Running

```sh
bun run smoke                 # parallel: boots a preview server, shards across ~cpu procs
bun run smoke -- -j 6         # 6 shards
bun run smoke -- item quest   # only modules whose filename matches
bun run smoke:test            # single shard, all files (good for -t filtering / debugging)
bun test --preload ./scripts/smoke/setup.mjs scripts/smoke/tests/item.test.mjs   # one module
bun test --preload ./scripts/smoke/setup.mjs scripts/smoke/tests -t "item 7909"  # one test by name
SMOKE_ISOLATE=1 bun run smoke:test   # force full-goto per test (gold-standard isolation, slow)
bun run smoke -- -r 3        # FLAKE CHECK: run the whole suite 3x, classify each test stable/flaky
bun run smoke:flake          # same (alias)
bun test --rerun-each 8 --preload ./scripts/smoke/setup.mjs scripts/smoke/tests/npc.test.mjs -t "map-menu"  # hammer one test
```
Tests hit a static server (default `http://localhost:4317/tortoise-db-viewer/`). `run.mjs`
boots `bunx vite preview` if nothing is there; needs a `bunx vite build` first. Point at a
running server with `SMOKE_BASE`.

## Harness API (import from `../harness.mjs`)

- `page` — puppeteer `Page` (live binding). Use it exactly like a normal puppeteer page.
- `nav("?item=5")` — **default navigation**; SPA `pushState` (fast). Use for every `?…` app route.
- `nav("?x", { full: true })` — force a full `page.goto` (only where a full document is needed).
- `load("embed/demo.html")` — full navigation to a **non-app document**.
- `T` — per-selector timeout (ms). `BASE` — the site root (rarely needed directly).
- `smoke(name, fn)` — register a **bool-returning** async test fn as a bun test (from `../harness.mjs`).
- `testBrowse`, `testShareButton` — generic helpers from `./_shared.mjs`.

## Adding / editing a test

1. Write an `async` function that drives the page and **returns `true` on pass**. Keep a
   single `console.log(...)` diagnostic line — on failure bun prints it, so it's your error message.
2. Navigate with `nav("?…")`, **not** `page.goto`. Assert readiness with `waitForSelector`.
3. Register it at the bottom: `smoke("descriptive name with ids/args", () => myTest(5, "Foo"));`
   Names carry the args so `bun test -t "<substr>"` can select them.
4. Put it in the matching topic module, or create a new `<topic>.test.mjs`. A generic helper
   used by more than one topic goes in `_shared.mjs` (export it; no `smoke()` there).
5. Keep it green. A new view/behavior should get a check here (repo convention).
6. **No `setTimeout` / `Bun.sleep` anywhere in this dir** -- `run.mjs` refuses to start if it
   finds one. See below.

### Waiting: on a condition, never on a clock

A fixed sleep is wrong in both directions at once — it wastes the difference on a fast
machine and *passes for the wrong reason* on a slow one, since it expires whether or not
the thing happened. An audit found **32s of the suite's ~140s of work was fixed sleeps**,
25.6s of it in one file that was also the wall floor; converting them left **4.9s** and cut
those three files from 30.1s/27.2s/23.3s to 12.9s/9.6s/10.2s standalone. Individual tests:
`dressing room opens still, rotates on demand` 3.94s → 0.19s, `dice skips a locked slot`
4.38s → 1.18s, `hovering a result tries it on` 3.55s → 0.71s — with assertions that got
*stricter*, not weaker. The suite stayed green over a 3× flake check.

Five patterns, in order of preference:

0. **Reach for the helpers in `_shared.mjs` first.** `afterRemount(act)` runs `act` and
   waits for the model viewer to have been rebuilt and settled (every equip, hover preview
   and appearance change builds a NEW viewer, so the hook object's identity flipping is the
   exact signal); `viewerIdle()` is the same settle without a rebuild; `waitStable(sample)`
   polls until a sample repeats, which is how you wait out OrbitControls' damping or a
   progressive tile load without naming a duration.

1. **Wait for the state you are about to assert.** The app already reports it —
   `window.__mv()` exposes `running`, `spinning`, `animating`, `frames`, `frameGap`;
   `__zoneDots` and the URL do the same elsewhere. So:
   ```js
   await page.waitForFunction(() => window.__mv && window.__mv().running === false, { timeout: T });
   ```
   not `setTimeout(r, 2500)` followed by reading `running`.

2. **When you need change over time, wait on a COUNTER, not on milliseconds.** Two
   snapshots only differ once frames have actually been drawn, and how long that takes is a
   property of the machine:
   ```js
   const f0 = await page.evaluate(() => window.__mv().frames);
   await page.click("#dress-anim");
   await page.waitForFunction((f) => window.__mv().animating && window.__mv().frames > f + 10, { timeout: T }, f0);
   ```

3. **When the assertion IS about time, supply the time.** How far the turntable turns in two
   seconds, or how many frames each mover draws, are properties of the code, but measured
   against the wall clock they are properties of the runner. Two such tests failed the
   2026-12-19 deploy and passed on its re-run: the runner drew 19fps against a floor of 20.
   (The smoke step had also failed 5 of 16 deploys of one commit, `91e7e8c`, in September;
   those logs are gone, so which tests is not known.) The viewer reads time only from `requestAnimationFrame`'s argument,
   so `withFrameClock()` in `_shared.mjs` hands it synthetic vsyncs and the answers become
   exact -- 0.739 rad, 60 draws, 120 draws -- on any machine, in ~100ms instead of 5.6s.
4. **When there is no state to wait on, wait `frames(n)`.** For "nothing happened" (a hidden
   viewer draws no frames) or as the gap in `waitStable`. Frames stretch on a slow machine;
   milliseconds do not.

**The same goes for chance: a test must not depend on a random draw.** "Dice skips a locked
slot" rolled six random real items, and 41 of 11,006 name a model or texture that is not on
R2, so ~2% of runs met a 404 and failed. Narrow the draw until every outcome is equally
valid (there: everything locked but one slot), which also makes the assertion stronger.

If a test needs a state the app doesn't expose, **add it to the debug hook** rather than
sleeping around its absence — that is what `__mv()`'s counters are for.

**A `.catch(() => {})` on a wait is a loaded gun.** It turns "this never happened" into a
silent full-timeout pause. That is not hypothetical: replacing a 400ms sleep with a wait for
the hover preview badge to re-appear took one test from 3.5s to **15.7s**, because the
preceding `mouseleave` was *dispatched* rather than moving the real pointer — so re-hovering
the same row fired nothing and the wait burned its whole timeout before being swallowed.
Use the swallow only where the condition is genuinely optional, and when a converted test
gets *slower*, suspect a wait that is never satisfied.

## Isolation & gotchas

- `beforeEach` runs `resetState()`: clears localStorage/sessionStorage, resets the viewport
  to 1280×900, and re-loads the app shell if a prior test left a foreign document. `afterEach`
  fails the test if it produced a `pageerror` / `requestfailed` / `http ≥ 400` (minus `BENIGN`
  in harness.mjs — favicon, icon CDN, sparse minimap tiles, main-dataset `changelog.json`, …).
- **SPA `nav()` needs the app shell document.** After `load("embed/…")` the next `nav()` auto-
  heals with a full goto. Use `load()` for foreign docs, `nav(x, {full:true})` for **mobile
  viewport** tests (they `setViewport` small), and keep `page.reload()` for persistence tests.
- The DB warms **once per shard**; the first run per profile downloads it into
  `.smoke-cache/shard-N/` (gitignored), later runs reuse it. A schema/DB change auto-refreshes
  (OPFS file is keyed by the build version hash).
- **The harness pins the data origin to R2** (`assetOrigin:main` seeded on every document,
  harness.mjs `launch()`). The app races `version.json` across R2 / the raw.githubusercontent
  mirror / Pages and takes the first answer; the mirror is a branch HEAD behind a ~5 minute
  Fastly cache, and deploy.yml runs the suite ~40s after force-pushing it. When the mirror
  won, that shard ran on the PREVIOUS deploy's DB, so the first tests to assert on data new
  in their own build (the reported-spawn ones) failed in CI and passed locally. The tell is
  the footer test's log line: `updated="Updated <an old date>"` on a fresh build means the
  shard is not on the DB this job made — check that before suspecting the test.
- Don't add `beforeAll`/browser setup inside a test module — the preload owns the lifecycle.
- **Interacting with a map marker/dot?** The Leaflet map runs a `fitBounds` animation on
  load that shifts marker positions — a single click can miss. Either **retry** the
  click until the menu/result appears (see `testNpcMapMenu`), or read positions from the
  `window.__zoneDots` hook (Pixi dots) instead of clicking by pixel. Run `bun run smoke -- -r 3`
  after adding a map test to make sure it isn't flaky.
