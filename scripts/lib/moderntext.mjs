// The spell text of the modern client -> plain text.
//
// 1.12 text only names values ("$s1", "$26635d"), and lib/spelltext.mjs + the page handle
// those. The client WoW: Forever runs on writes little programs: arithmetic
// ("${$m1*1.5}.1"), conditions ("$?s2060[Greater Heal][Heal]"), variables kept in another
// table ("$<damagepower>") and whole texts of other spells ("$@spelldesc6789"). Everything
// it can ask for is known at build time, so the text is worked out here and ships finished.
//
// What only a character knows is answered for a plain one of the level cap: no talents, no
// attack or spell power. Text is data from outside: the arithmetic is parsed, never eval'd.

import { num, seconds, valStr } from "../../src/render.js";

const FUNCS = {
  max: Math.max, min: Math.min, floor: Math.floor, ceil: Math.ceil, abs: Math.abs, round: Math.round,
  clamp: (v, lo, hi) => Math.min(Math.max(v, lo), hi),
  cond: (c, a, b) => (c ? a : b), gte: (a, b) => +(a >= b), gt: (a, b) => +(a > b),
  lte: (a, b) => +(a <= b), lt: (a, b) => +(a < b), eq: (a, b) => +(a === b),
};

// The index just past the bracket that closes the one at `i`.
function closing(s, i) {
  const open = s[i], shut = open === "[" ? "]" : open === "{" ? "}" : ")";
  for (let n = 0; i < s.length; i++) {
    if (s[i] === open) n++;
    else if (s[i] === shut && --n === 0) return i + 1;
  }
  return s.length;
}

/**
 * `spells`: Map id -> { name, desc, aura, vars: Map(name -> text), min[], max[], perLevel[], period[], radius[],
 * misc[], amp[], chainAmp[], chain[], combo[] (all by effect index), ms, proc, procCd, charges, stack, targets,
 * maxTargetLevel, rangeMax, ench: [points…], enchLevel }.
 */
export function modernText(spells, { level = 60 } = {}) {
  // A value named by a code, or undefined for a code that names none.
  const value = (sp, code, n) => {
    const k = (n || 1) - 1, at = (list) => list?.[k] || 0;
    // Worth nothing at first and growing from there: say what it reaches.
    const grow = !at(sp.min) && at(sp.perLevel) > 0 ? Math.floor(at(sp.perLevel) * level) : 0;
    switch (code) {
      case "s": case "S": case "m": case "w": case "W": return at(sp.min) + grow;
      case "M": return at(sp.max) + grow;
      case "o": case "O": return at(sp.min) * (at(sp.period) > 0 && sp.ms > 0 ? Math.round(sp.ms / at(sp.period)) : 1);
      case "t": case "T": return at(sp.period) / 1000;
      case "a": case "A": return at(sp.radius);
      case "q": case "Q": return at(sp.misc);
      case "e": case "E": return at(sp.amp);
      case "f": case "F": return at(sp.chainAmp);
      case "x": case "X": return at(sp.chain);
      case "b": case "B": return at(sp.combo);
      case "d": case "D": return (sp.ms || 0) / 1000;
      case "h": case "H": return sp.proc || 0;
      case "n": case "N": return sp.charges || 0;
      case "u": case "U": return sp.stack || 0;
      case "i": case "I": return sp.targets || 0;
      case "v": case "V": return sp.maxTargetLevel || 0;
      case "r": case "R": return sp.rangeMax || 0;
      case "ec": return sp.ench?.[k] || 0;
      case "ecim": return sp.enchLevel || 0;
      case "proccooldown": return (sp.procCd || 0) / 1000;
      case "pl": case "PL": return level;
      default: return undefined;
    }
  };
  const CODE = /^(\d*)(proccooldown|ecim|ec|pl|PL|[a-zA-Z])(\d?)(?![a-zA-Z])/;

  // ---- arithmetic: comparison > sum > product > sign > atom ----
  const calc = (source, id, depth) => {
    const text = source.replace(/\$(?=\s*[-*/+)])/g, ""); // "$m2$*$<x>": a $ that names nothing
    let i = 0;
    const ws = () => { while (/\s/.test(text[i] || "")) i++; };
    const eat = (t) => { ws(); if (!text.startsWith(t, i)) return false; i += t.length; return true; };
    const atom = () => {
      ws();
      const c = text[i];
      if (c === "(") { i++; const v = compare(); eat(")"); return v; }
      const m = /^(\d+\.?\d*|\.\d+)/.exec(text.slice(i));
      if (m) { i += m[0].length; return +m[0]; }
      if (c !== "$") throw new SyntaxError(`"${text}" at ${i}`);
      const [v, end] = variable(text, i, id, depth);
      i = end;
      return v;
    };
    const sign = () => { if (eat("-")) return -sign(); if (eat("+")) return sign(); return atom(); };
    const product = () => { let v = sign(); for (;;) { if (eat("*")) v *= sign(); else if (eat("/")) { const d = sign(); v = d ? v / d : 0; } else return v; } };
    const sum = () => { let v = product(); for (;;) { if (eat("+")) v += product(); else if (eat("-")) v -= product(); else return v; } };
    const compare = () => {
      const v = sum();
      for (const [op, f] of [[">=", (a, b) => a >= b], ["<=", (a, b) => a <= b], ["!=", (a, b) => a !== b], ["==", (a, b) => a === b], ["=", (a, b) => a === b], [">", (a, b) => a > b], ["<", (a, b) => a < b]])
        if (eat(op)) return +f(v, sum());
      return v;
    };
    const args = () => { const out = []; if (!eat("(")) return out; do out.push(compare()); while (eat(",")); eat(")"); return out; };
    const variable = (s, at, spell, d) => {
      if (s[at + 1] === "{") { const e = closing(s, at + 1); return [calc(s.slice(at + 2, e - 1), spell, d), e]; }
      if (s[at + 1] === "?") { const [t, e] = choose(s, at, spell); return [number(t, spell, d), e]; }
      if (s[at + 1] === "<") { const e = s.indexOf(">", at) + 1; return [number(varText(spell, s.slice(at + 2, e - 1)), spell, d), e]; }
      const f = /^\$([a-z]+)\(/.exec(s.slice(at));
      if (f && FUNCS[f[1]]) { i = at + f[1].length + 1; const v = FUNCS[f[1]](...args()); return [v, i]; }
      const c = CODE.exec(s.slice(at + 1));
      if (c) {
        const v = value(spells.get(c[1] ? +c[1] : spell) || {}, c[2], c[3]);
        if (v !== undefined) return [v, at + 1 + c[0].length];
      }
      // attack power, spell power, a stat, a rune's own variable: nothing on a plain character
      const w = /^\$[a-zA-Z]*\d*/.exec(s.slice(at));
      return [0, at + w[0].length];
    };
    const v = compare();
    ws();
    if (i < text.length) throw new SyntaxError(`"${text}" at ${i}`);
    return v;
  };
  // A variable or a branch used as a number: itself an expression, a plain number, or text.
  const number = (t, id, depth) => {
    const s = (t || "").trim();
    if (depth > 12 || !s) return 0;
    if (/^-?[\d.]+$/.test(s)) return +s;
    return calc(s, id, depth + 1);
  };
  const varText = (id, name) => spells.get(id)?.vars?.get(name) ?? "";

  // "$?cond[a]?cond[b][c]" at `i` -> [the branch taken, the index after it]
  const choose = (s, i, id) => {
    let taken = null;
    i += 1;
    while (s[i] === "?") {
      const b = s.indexOf("[", i);
      if (b < 0) return ["", s.length];
      const e = closing(s, b);
      if (taken === null && test(s.slice(i + 1, b), id)) taken = s.slice(b + 1, e - 1);
      i = e;
    }
    if (s[i] === "[") { const e = closing(s, i); taken ??= s.slice(i + 1, e - 1); i = e; }
    return [taken ?? "", i];
  };
  // "s123" knows a spell, "a123" has an aura, "pc123" a player condition: not on a plain character.
  const test = (cond, id) => {
    const c = cond.trim();
    if (/^[()!&|\s]*[a-z]{1,2}\d+([()!&|\s]+[a-z]{1,2}\d+)*[()\s]*$/i.test(c)) {
      const t = c.replace(/[a-z]{1,2}\d+/gi, "0").replace(/\s|[()]/g, "");
      return t.split("|").filter(Boolean).some((or) => or.split("&").filter(Boolean).every((v) => (v.match(/!/g) || []).length % 2 === 1));
    }
    try { return !!calc(c.replace(/(^|[^$\w])(pl|PL)\b/g, "$1$$$2"), id, 0); } catch { return false; }
  };

  const failed = new Set();
  const render = (s, id, depth) => {
    if (!s || depth > 6) return "";
    let out = "", last = 1; // the number printed last: what a plural goes by
    const say = (v, text) => { last = v; out += text; };
    for (let i = 0; i < s.length;) {
      if (s[i] === "|") { // the client's own markup: colours, icons, a line break
        const m = /^\|(c[0-9a-f]{8}|cn\w+:|r|n|T[^|]*\|t|A[^|]*\|a|H[^|]*\|h|h)/i.exec(s.slice(i));
        if (m) { if (m[1] === "n") out += "\n"; i += m[0].length; continue; }
        const p = /^\|4([^:;]*):([^:;]*);/.exec(s.slice(i));
        if (p) { out += last === 1 ? p[1] : p[2]; i += p[0].length; continue; }
      }
      if (s[i] !== "$") { out += s[i++]; continue; }
      const rest = s.slice(i);
      if (rest[1] === "?") { const [t, e] = choose(s, i, id); out += render(t, id, depth + 1); i = e; continue; }
      if (rest[1] === "{") {
        const e = closing(s, i + 1), p = /^\.(\d)/.exec(s.slice(e));
        let v = null;
        try { v = calc(s.slice(i + 2, e - 1), id, 0); } catch { failed.add(id); }
        if (v !== null) say(v, num(+v.toFixed(p ? +p[1] : 0)));
        i = e + (p ? p[0].length : 0);
        continue;
      }
      let m;
      if ((m = /^\$<(\w+)>/.exec(rest))) {
        const t = varText(id, m[1]);
        out += render(t, id, depth + 1); i += m[0].length; continue;
      }
      if ((m = /^\$@(\w+?)(\d*)(?![\w])/.exec(rest)) || (m = /^\$@([a-z]+)(\d*)/.exec(rest))) {
        const other = m[2] ? +m[2] : id, sp = spells.get(other);
        i += m[0].length;
        if (m[1] === "expandkey") { if (s[i] === "[") i = closing(s, i); continue; } // shown on a key press
        if (m[1] === "spellname") out += sp?.name || "";
        else if ((m[1] === "spelldesc" || m[1] === "spelltooltip") && other !== id) out += render(sp?.desc, other, depth + 1);
        else if (m[1] === "spellaura" && other !== id) out += render(sp?.aura, other, depth + 1);
        continue;
      }
      if ((m = /^\$[lL]([^:;$]*):([^:;$]*)(?::[^;]*)?;/.exec(rest))) { out += Math.abs(last) === 1 ? m[1] : m[2]; i += m[0].length; continue; }
      if ((m = /^\$[gG]([^:;$]*):([^:;$]*)(?::[^;]*)?;/.exec(rest))) { out += `${m[1]}/${m[2]}`; i += m[0].length; continue; }
      if ((m = /^\$sk\d+/.exec(rest))) { out += level * 5; i += m[0].length; continue; } // a weapon skill, trained
      if (/^\$z\b/i.test(rest)) { out += "your home"; i += 2; continue; }
      if ((m = /^\$(?:([*/])(-?[\d.]+);)?/.exec(rest))) {
        const c = CODE.exec(rest.slice(m[0].length));
        const sp = c && spells.get(c[1] ? +c[1] : id), v = sp && value(sp, c[2], c[3]);
        if (c) i += m[0].length + c[0].length; else i += 1;
        if (v === undefined || v === null || !sp) continue;
        if (m[1]) { const x = m[1] === "/" ? v / +m[2] : v * +m[2]; say(x, num(Math.abs(+x.toFixed(2)))); continue; }
        if (/^d$/i.test(c[2])) { say(v, sp.ms > 0 ? seconds(sp.ms) : "until cancelled"); continue; }
        const k = (c[3] || 1) - 1;
        if (/^s$/i.test(c[2]) && (sp.max?.[k] || 0) > (sp.min?.[k] || 0)) { say(sp.max[k], valStr(sp.min[k], sp.max[k] - sp.min[k] + 1)); continue; }
        say(v, num(Math.abs(+v.toFixed(2))));
      }
    }
    return out;
  };

  const finish = (t) => t.replace(/\r/g, "").replace(/[ \t]{2,}/g, " ").replace(/ +([.,])/g, "$1").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  return { text: (id, field = "desc") => finish(render(spells.get(id)?.[field], id, 0)), failed };
}
