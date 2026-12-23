// Battle.net: the app token and the Profile API.

const TOKEN_URL = "https://oauth.battle.net/token";
const RENEW_BEFORE_MS = 5 * 60 * 1000;

export class UpstreamError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

// The app's own token, the same for every visitor and region. The REQUEST is kept, not its
// result, so calls that run side by side share one.
let pending = null;

async function requestToken(env) {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: {
      Authorization: `Basic ${btoa(`${env.BLIZZARD_CLIENT_ID}:${env.BLIZZARD_CLIENT_SECRET}`)}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });
  if (!res.ok) throw new UpstreamError("Battle.net refused the app login", res.status);
  const { access_token, expires_in } = await res.json();
  return { value: access_token, until: Date.now() + expires_in * 1000 - RENEW_BEFORE_MS };
}

async function token(env) {
  const have = pending && await pending.catch(() => null);
  if (have && have.until > Date.now()) return have.value;
  const mine = requestToken(env);
  pending = mine;
  return (await mine).value;
}

/** One Profile API page, or null when Blizzard does not know the character. */
export async function profile(env, region, path) {
  const url = new URL(path, `https://${region}.api.blizzard.com`);
  url.searchParams.set("namespace", `${env.PROFILE_NAMESPACE}-${region}`);
  url.searchParams.set("locale", "en_US");
  const res = await fetch(url, { headers: { Authorization: `Bearer ${await token(env)}` } });
  if (res.status === 401) pending = null; // revoked early: the next lookup logs in again
  if (res.status === 404) return null;
  if (!res.ok) throw new UpstreamError("Blizzard's armory did not answer", res.status);
  return res.json();
}
