// WoW: Forever characters from Blizzard's public armory, through our own small Worker
// (workers/armory): the Profile API wants a secret and sends no CORS headers.

export const ARMORY_REGIONS = ["eu", "us", "kr", "tw"];

/** What a visitor typed or pasted -> "eu/mandarin-blackbeard", or null. Takes an armory
 *  link (which names its region), "First Last" and "First-Last"; the game's logs put the
 *  ruleset after the name, and no name has a third part, so that part is dropped. */
export function armoryRef(text, region = ARMORY_REGIONS[0]) {
  let name = String(text || "").trim();
  const page = name.match(/\/forever\/([a-z]{2})\/armory\/character\/([^/?#\s]+)/i);
  const ours = page ? null : name.match(/^([a-z]{2})\/([^/?#\s]+)$/i);
  if (page || ours) {
    region = (page || ours)[1];
    try { name = decodeURIComponent((page || ours)[2]); } catch { return null; }
  }
  region = String(region).toLowerCase();
  const parts = name.toLowerCase().split(/[\s-]+/).filter(Boolean);
  if (!ARMORY_REGIONS.includes(region) || parts.length < 2 || parts.length > 3) return null;
  if (!parts.slice(0, 2).every((p) => /^[\p{L}\p{M}']{2,24}$/u.test(p))) return null;
  return `${region}/${parts[0]}-${parts[1]}`;
}

export const armoryUrl = (ref) => {
  const [region, name] = ref.split("/");
  return `https://worldofwarcraft.blizzard.com/en-us/forever/${region}/armory/character/${encodeURIComponent(name)}`;
};

/** The character as a GearExport loadout. Throws an Error whose message a visitor can read. */
export async function fetchArmory(base, ref, get = fetch) {
  const [region, name] = ref.split("/");
  let res;
  try { res = await get(`${base}/${region}/${encodeURIComponent(name)}`); }
  catch { throw new Error("The armory lookup cannot be reached right now."); }
  if (res.ok) return res.json();
  if (res.status === 404) throw new Error("Blizzard's armory does not know this character. It needs to be level 10 or higher, and to have logged out once. Its owner may also have to allow it under Battle.net → Privacy.");
  const said = await res.json().then((b) => b.error, () => "");
  throw new Error(said || "The armory lookup failed.");
}
