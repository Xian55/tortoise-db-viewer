import { page, nav, T, smoke } from "../harness.mjs";
import { viewerIdle, withFrameClock } from "./_shared.mjs";

// How a dressed character MOVES: the idle animation, the turntable, the frame budget, the
// meshes the client keeps hidden and the pose a still model rests in.
//
// Anything about RATE (how far the turntable turned, how many frames were drawn) goes
// through withFrameClock(): against the wall clock these were the suite's flakiest tests.

// The idle animation. A character is a RIGGED model (v4): bind-pose vertices plus a
// skeleton, weights and Stand's keys, posed per frame. Three things are pinned here --
// that a character is rigged at all, that the model HOLDS STILL until asked (the viewer's
// whole idle discipline), and that asking actually moves the mesh.
async function testIdleAnimation() {
  await nav("?dressing&race=1&sex=m&hair=3&chest=60180");
  await page.waitForFunction(() => window.__mv && window.__mv().triangles > 0, { timeout: T });
  // "Holds still" is a state the viewer reports, so wait for it rather than sleeping and
  // hoping. Restarting the clip is the one place a wait needs a QUANTITY: `animating`
  // flips on the click, but the two snapshots only differ once frames have actually been
  // drawn -- so wait for the frame COUNTER to advance instead of guessing how long that
  // takes. Faster on this machine and, unlike a fixed sleep, still correct on a slow one.
  await page.waitForFunction(() => window.__mv && window.__mv().running === false, { timeout: T });
  const still = await page.evaluate(() => window.__mv());
  const before = await page.evaluate(() => window.__mv.snapshot({ background: false }));
  const f0 = await page.evaluate(() => window.__mv().frames);
  await page.click("#dress-anim");
  await page.waitForFunction((f) => window.__mv().animating && window.__mv().frames > f + 10, { timeout: T }, f0);
  const moving = await page.evaluate(() => window.__mv());
  const after = await page.evaluate(() => window.__mv.snapshot({ background: false }));
  await page.click("#dress-anim");                       // and back to the still pose
  await page.waitForFunction(() => window.__mv().animating === false, { timeout: T });
  const stopped = await page.evaluate(() => window.__mv().animating);
  console.log(`anim: rigged=${still.rigged} loop=${still.animMs}ms idle(running=${still.running}) -> playing(running=${moving.running}) moved=${before !== after} stopped=${!stopped}`);
  return still.rigged && still.animMs > 500 && still.animating === false && still.running === false
    && moving.animating === true && before !== after && stopped === false;
}

smoke("a character stands still until asked to breathe", () => testIdleAnimation());

// The turntable and the animation are two movers on ONE clock. Each used to take the
// frame's elapsed time for itself, so with the animation running the spin's dt came out
// zero every frame: Rotate lit up and the model did not turn. Measured in radians, because
// the button's state was never the thing that was broken.
async function testSpinWhileAnimating() {
  await nav("?dressing&race=1&sex=m&hair=3");
  const gap = 1000 / 60;
  const [alone, together] = await withFrameClock([
    { click: "#dress-spin", vsyncs: 120, gap },
    { click: "#dress-anim", vsyncs: 120, gap },          // now both at once
  ]);
  const want = 2 * (Math.PI * 2) / 17;                   // two seconds at one turn per 17s
  console.log(`spin: alone=${alone.turned.toFixed(3)} rad, while animating=${together.turned.toFixed(3)} rad, want=${want.toFixed(3)}`);
  return together.animating && Math.abs(alone.turned - want) < 0.03 && Math.abs(together.turned - want) < 0.03;
}

smoke("the turntable still turns while the animation plays", () => testSpinWhileAnimating());

// Switching animations. The model file holds only its idle -- the other fifteen are a
// sidecar (.anm) fetched the first time someone opens the picker -- so this also proves
// the two halves agree on an encoding they no longer share a file with.
//
// It deliberately passes in BOTH states, because a model-format bump reaches R2 and the
// deployed code at different moments: against models that predate the sidecar the picker
// has nothing to offer and the room must simply keep working. It asserts the strong thing
// whenever the sidecar is actually there, and says in its log which half ran.
async function testAnimationPicker() {
  await nav("?dressing&race=1&sex=m&hair=3");
  await page.waitForFunction(() => window.__mv && window.__mv().triangles > 0, { timeout: T });
  await page.focus("#dress-clip");                       // what pulls the sidecar down
  await page.waitForFunction(
    () => document.querySelectorAll("#dress-clip option").length > 1, { timeout: 8000 },
  ).catch(() => {});
  const names = await page.$$eval("#dress-clip option", (o) => o.map((x) => x.value));
  if (names.length < 2) {
    const ok = await page.evaluate(() => window.__mv().triangles > 0);
    console.log(`clips: no sidecar on this origin (${names.join(",") || "none"}) - room still renders=${ok}`);
    return ok;
  }
  const idle = await page.evaluate(() => window.__mv());
  const drawn = (from, clip) => page.waitForFunction(    // N frames, however long they take
    (f, c) => window.__mv().frames > f + 5 && (!c || window.__mv().clip === c), { timeout: T }, from, clip);
  await page.click("#dress-anim");                       // play, so the pose is moving
  await drawn(idle.frames);
  const before = await page.evaluate(() => window.__mv.snapshot({ background: false }));
  const f1 = await page.evaluate(() => window.__mv().frames);
  await page.select("#dress-clip", "EmoteDance");
  await drawn(f1, "EmoteDance");
  const dancing = await page.evaluate(() => window.__mv());
  const after = await page.evaluate(() => window.__mv.snapshot({ background: false }));
  console.log(`clips: ${names.length} offered, ${idle.clip}/${idle.animMs}ms -> ${dancing.clip}/${dancing.animMs}ms moved=${before !== after}`);
  return names.length >= 8 && names.includes("EmoteDance") && idle.clip === "Stand"
    && dancing.clip === "EmoteDance" && dancing.animMs !== idle.animMs && before !== after;
}

smoke("a character can be asked for a different animation", () => testAnimationPicker());

// One step per frame, one frame per step. The loop used to render on every rAF while
// advancing the movers on a 33ms gate: half the frames redrew an identical pose, which is
// full GPU cost for the judder it produced. The turntable turns 0.37 degrees per 30fps
// frame and keeps that budget; the animation takes the display's rate -- unless the
// machine cannot hold it, in which case an honest 30 beats a random 45. All three are
// checked against synthetic vsyncs (withFrameClock), so the counts are exact.
async function testFramePacing() {
  await nav("?dressing&race=1&sex=m&hair=3");
  const gap = 1000 / 60;
  const [spin, , anim, slow] = await withFrameClock([
    { click: "#dress-spin", vsyncs: 120, gap },
    { click: "#dress-spin", vsyncs: 2, gap },            // off again, and let it stop
    { click: "#dress-anim", vsyncs: 120, gap },
    { vsyncs: 20, gap: 40 },                             // a machine missing the 60fps budget
  ]);
  console.log(`pacing over 120 vsyncs: turntable drew ${spin.drawn}, animation ${anim.drawn} (target ${anim.target}); at 40ms a frame the target falls to ${slow.target}`);
  return Math.abs(spin.drawn - 60) <= 1 && Math.abs(anim.drawn - 120) <= 1
    && anim.target === 60 && slow.target === 30;
}

smoke("the turntable draws half the frames the animation does", () => testFramePacing());

// A mesh the client hides is hidden by a SCALE OF EXACTLY ZERO, and zero is falsy: the
// old `v || 1` guard turned every hidden mesh back to full size. Characters carry two
// eyelids -- one animated, one for sleeping -- so a blood elf male wore a flat quad over
// his eyes, and only races whose spare lid is hidden this way showed it. Checked on the
// eye glow, which is unmistakable in pixels: bright blue where a covered eye is skin.
async function testHiddenMeshStaysHidden() {
  await nav("?dressing&race=10&sex=m&hair=0&face=0");
  await viewerIdle();
  const found = await page.evaluate(async () => {
    const url = window.__mv.snapshot({ background: false });
    const img = new Image();
    await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = url; });
    const c = document.createElement("canvas");
    c.width = img.width; c.height = img.height;
    const ctx = c.getContext("2d");
    ctx.drawImage(img, 0, 0);
    const { data } = ctx.getImageData(0, 0, c.width, c.height);
    // the head is the top of the figure; the glow is the only strongly blue thing on it
    let top = c.height, glow = 0;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] > 8) { top = Math.floor((i >> 2) / c.width); break; }
    }
    const until = top + Math.floor(c.height * 0.12);
    for (let y = top; y < until; y++) {
      for (let x = 0; x < c.width; x++) {
        const o = (y * c.width + x) * 4;
        if (data[o + 3] > 100 && data[o + 2] - data[o] > 30) glow++;
      }
    }
    return glow;
  });
  console.log(`hidden mesh: blood elf male glowing-eye pixels = ${found} (0 means a lid is covering them)`);
  return found > 20;
}

smoke("a mesh the client hides at scale zero stays hidden", () => testHiddenMeshStaysHidden());

// A still model sits at each global track's RESTING value, not at t=0. A tauren female's
// blink straddles the loop boundary -- her track starts at 1.0, lid shut -- so freezing
// the clock at zero left her with her eyes closed for good, while every other race
// happened to start open. The resting phase is the midpoint of the widest gap between
// keys: the state the cycle actually holds.
async function testRestPhase() {
  await nav("?dressing&race=6&sex=f&hair=0");
  await viewerIdle();
  // Global tracks live in .m2b v6; a model that predates it carries none, and on such an
  // origin there is no resting phase to be wrong about. Like the animation picker, this
  // asserts the strong thing only where the data for it exists.
  const globals = await page.evaluate(() => window.__mv().globals);
  const resting = await page.evaluate(() => window.__mv.snapshot({ background: false }));
  const atZero = await page.evaluate(() => {
    window.__mv.globalClock(0);                        // the phase the old code froze at
    return window.__mv.snapshot({ background: false });
  });
  console.log(`rest phase: ${globals} global tracks; tauren female differs from her t=0 pose = ${resting !== atZero}`);
  return globals ? resting !== atZero : true;
}

smoke("a still character rests where its blink cycle rests", () => testRestPhase());

