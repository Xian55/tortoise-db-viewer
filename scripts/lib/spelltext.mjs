// The numbers behind the $-codes in spell text ("$s1", "$26635m1", "$/10;12536s1").
//
// The page resolves a spell's own common codes itself (render.js resolveSpellText), from the
// columns the DB ships. Everything it cannot know is written into the text here, at build
// time: values of ANOTHER spell ("$26635m1"), and codes whose column is not shipped (targets,
// charges, stacks...). A code nothing can resolve is dropped by the page, which leaves a hole
// in the sentence, so add its column here rather than let it go.

import { num, valStr, seconds } from "../../src/render.js";

// [* or /, by][spell id]code[effect 1-3]. "$lpoint:points;" and "$ghis:her;" are not values.
const CODE = /\$(?:([*/])(\d+);)?(\d*)([a-zA-Z])(?:([123])|(?![a-zA-Z0-9]))/g;

// `sp`: { s, d, ms, perLevel, period, radius, mult, dmgMult, combo, misc, chain (each [3]),
//         proc, charges, stack, targets, maxTargetLevel, rangeMax }, k = effect 0-2.
const VALUE = {
  s: (sp, k) => sp.s[k], m: (sp, k) => sp.s[k], M: (sp, k) => sp.s[k] + Math.max(sp.d[k], 1) - 1,
  o: (sp, k) => sp.s[k] * (sp.period[k] && sp.ms > 0 ? Math.round(sp.ms / sp.period[k]) : 1),
  t: (sp, k) => sp.period[k] / 1000, a: (sp, k) => sp.radius[k], x: (sp, k) => sp.chain[k],
  q: (sp, k) => sp.misc[k], e: (sp, k) => sp.mult[k], f: (sp, k) => sp.dmgMult[k], b: (sp, k) => sp.combo[k],
  h: (sp) => sp.proc, n: (sp) => sp.charges, u: (sp) => sp.stack, i: (sp) => sp.targets,
  v: (sp) => sp.maxTargetLevel, r: (sp) => sp.rangeMax,
};

export function bakeSpellText(text, id, spells, maxLevel = 60) {
  if (!text) return text;
  return text.replace(CODE, (raw, op, by, ref, letter, n) => {
    const sp = spells.get(ref ? +ref : id), code = letter === "M" ? "M" : letter.toLowerCase(), k = n ? n - 1 : 0;
    if (!sp) return ref ? "" : raw;
    // A racial that is worth nothing at level 0 and grows from there: say what it reaches.
    const grows = (code === "s" || code === "m") && !sp.s[k] && sp.perLevel[k] > 0;
    if (!ref && !grows) {
      if (code === "d" && !n && !op) return raw;                                 // the page's own
      if (n && "sota".includes(code) && (!op || code === "s")) return raw;
    }
    if (code === "d") return seconds(sp.ms);
    if (code === "s" && !op && !grows) return valStr(sp.s[k], sp.d[k]);
    let v = grows ? sp.s[k] + sp.perLevel[k] * maxLevel : VALUE[code]?.(sp, k);
    // No charges, targets, range...: the server means "no limit", not "0 targets".
    if (v == null || (!v && "hnuixvr".includes(code))) return ref ? "" : raw;
    if (op) v = op === "/" ? v / by : v * by;
    return num(v);
  });
}
