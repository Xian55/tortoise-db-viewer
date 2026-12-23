# armory.tortoiseclothing.org: Forever character lookup

Answers `GET /<us|eu|kr|tw>/<first>-<last>` with one WoW: Forever character in the shape the
character planner imports (`?characters`, `?armory=eu/first-last`).

Blizzard's Profile API needs a client id and secret and sends no CORS headers, so a static site
cannot ask it. This Worker keeps the secret, asks for the character and its equipment, and
returns name, race, class, level, ruleset and what is worn with its enchants. Nothing else is
read and nothing is stored beyond a five minute cache.

| answer | when |
|---|---|
| 200 | found |
| 400 | not a region and a two-part name |
| 404 | Blizzard does not know it: below level 10, never logged out, or hidden by its owner |
| 429 | more than 20 new lookups a minute from one address |
| 502 | Blizzard did not answer |

## Setting it up (once)

1. Create an API client at <https://develop.battle.net/access/clients>. No redirect address is
   needed: the Worker logs in as itself, never as a player.
2. In this folder:

   ```sh
   npx wrangler secret put BLIZZARD_CLIENT_ID
   npx wrangler secret put BLIZZARD_CLIENT_SECRET
   npx wrangler deploy
   ```

   The secret belongs there and nowhere else: not in `wrangler.jsonc`, not in the repository.
3. Set the repository variable `ARMORY_BASE_URL` to `https://armory.tortoiseclothing.org` and run
   the main deploy. The import box appears only when it is set.

To try it locally, put both values into `workers/armory/.dev.vars` (ignored by git), run
`npx wrangler dev`, and start the site with `VITE_ARMORY_BASE=http://localhost:8787 bun run dev`.

## Good to know

- Forever has no realms. A name can exist once per ruleset, but the API finds a character by
  region and name only, so the answer says which ruleset it is from.
- Blizzard publishes no documentation for Forever's namespace (`profile-forever-<region>`). The
  addresses are the ones [wowsims/forever](https://github.com/wowsims/forever) (MIT) found to work.
- Tests: `scripts/lib/armory.test.mjs`, part of `bun run test:unit`.
