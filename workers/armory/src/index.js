/**
 * armory.tortoiseclothing.org -- looks up a WoW: Forever character for the character planner.
 *
 *   GET /<us|eu|kr|tw>/<first>-<last>  ->  a loadout in the GearExport shape
 *
 * Blizzard's Profile API needs a client secret and sends no CORS headers, so a static site
 * cannot ask it directly. This Worker holds the secret and answers with the few fields the
 * planner reads. See README.md.
 */
import { BadRequest, parsePath, toLoadout } from "./character.js";
import { UpstreamError, profile } from "./blizzard.js";

const ORIGINS = /^(https:\/\/xian55\.github\.io|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)$/;
// Blizzard updates a character when it logs out, so a few minutes old is as good as new.
const MAX_AGE = 300;

const cors = (request) => {
  const origin = request.headers.get("Origin");
  return { Vary: "Origin", ...(origin && ORIGINS.test(origin) ? { "Access-Control-Allow-Origin": origin } : {}) };
};
const json = (status, body, headers) => Response.json(body, { status, headers });

async function lookup(request, env, ctx) {
  if (request.method !== "GET") return json(405, { error: "Only GET is answered" });
  const { region, name } = parsePath(new URL(request.url).pathname);

  // One cache entry per character, however the address was written. CORS headers are left
  // out of it: they belong to the visitor who asks.
  const key = new Request(new URL(`/${region}/${encodeURIComponent(name)}`, request.url));
  const hit = await caches.default.match(key);
  if (hit) return hit;

  const { success } = await env.LOOKUPS.limit({ key: request.headers.get("CF-Connecting-IP") || "unknown" });
  if (!success) return json(429, { error: "Too many lookups, try again in a minute" });

  const base = `/profile/wow/character/${encodeURIComponent(name)}`;
  const [summary, equipment] = await Promise.all([
    profile(env, region, base), profile(env, region, `${base}/equipment`),
  ]);
  if (!summary) return json(404, { error: "Character not found" });
  if (!equipment) return json(502, { error: "Blizzard sent no equipment for this character" });

  const res = json(200, toLoadout(summary, equipment), { "Cache-Control": `public, max-age=${MAX_AGE}` });
  ctx.waitUntil(caches.default.put(key, res.clone()));
  return res;
}

export default {
  async fetch(request, env, ctx) {
    let res;
    try {
      res = await lookup(request, env, ctx);
    } catch (e) {
      if (e instanceof BadRequest) res = json(400, { error: e.message });
      else {
        console.error(JSON.stringify({ message: String(e?.message || e), status: e?.status ?? null }));
        res = e instanceof UpstreamError ? json(502, { error: e.message }) : json(500, { error: "Lookup failed" });
      }
    }
    // A cached response's headers are read-only.
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(cors(request))) out.headers.set(k, v);
    return out;
  },
};
