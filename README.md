# minmoji 🦊🍕🚀

A URL shortener whose short links are emojis: `minmoji.com/🦊🍕🚀`.

One Cloudflare Worker serves both the static site (`public/`) and the API, and stores links in D1.

| Path            | What it does                                                         |
| --------------- | -------------------------------------------------------------------- |
| `GET /`         | The site (static assets in `public/`)                                |
| `POST /api/links` | `{"url": "…"}` → `{"code": "🦊🍕🚀", "url": "…", "short": "…"}`. 201 when new, 200 if that URL already has a code |
| `GET /<emojis>` | 302 to the stored URL, or the 404 page                               |
| `GET /<emojis>+` | Peek page: shows where the link goes, with a Report button          |
| `POST /api/reports` | `{"code": "🦊🍕🚀", "reason": "phishing"\|"malware"\|"spam"\|"other", "details"?: "…"}` |

The worker runs in front of every request (`run_worker_first`). It 301s `www.minmoji.com` and `http://` to `https://minmoji.com`, sets security headers (CSP, HSTS, nosniff), and serves `public/` through the `ASSETS` binding.

## How codes work

- `src/emoji.ts` holds the alphabet: 348 hand-picked emojis, each a single code point (no ZWJ sequences, skin tones or flags), Unicode 12 or older, and with one obvious name each so codes can be read aloud.
- Codes are random, 3 emojis long (~42M combinations). Collisions are retried, and after a few misses we move up to 4 emojis, then 5, and so on.
- Incoming paths are normalized: percent-encoding, stray variation selectors (U+FE0F), whitespace and trailing slashes are all accepted.
- **Only append to the alphabet.** Removing an emoji makes existing codes that use it unparseable.

## Develop

```sh
npm install
npm run db:migrate:local   # create the local D1 table
npm run dev                # http://localhost:8787
npm test                   # codec unit tests
npm run typecheck
```

If you change `wrangler.jsonc`, rerun `npm run types`. To try Turnstile locally, `cp .dev.vars.example .dev.vars` (Cloudflare's public test keys).

## Deploy (first time)

```sh
npx wrangler d1 create minmoji      # paste the printed database_id into wrangler.jsonc
npm run deploy                      # applies migrations remotely, then deploys
```

`wrangler.jsonc` attaches the Worker to `minmoji.com` and `www.minmoji.com` as custom domains, so the zone must be on the same Cloudflare account.

Turnstile: the widget's site key is in `wrangler.jsonc` (`TURNSTILE_SITE_KEY`), along with the hostname allowlist (`TURNSTILE_HOSTNAMES`). Its secret goes in the `TURNSTILE_SECRET_KEY` Worker secret. **Until that secret is set, link creation fails closed** (403, with `turnstile: misconfigured` in the logs). Tokens must be minted for the `create-link` action on an allowlisted hostname.

## Abuse and phishing controls

**When a link is created**
- Per-IP rate limit: 20/min (Workers rate-limiting binding).
- Turnstile bot check, invisible unless Cloudflare wants a click. The worker checks `success`, `action` and `hostname` server-side, and tokens are single-use.
- Only `http(s)`, no embedded credentials (`https://paypal.com@evil.example`), no bare IPs (including disguised forms like `http://3232235777`), no links to minmoji itself.
- No links to other shorteners (`bit.ly`, `tinyurl.com`, …), because chaining them hides the real destination. See `SHORTENERS` in `src/safety.ts`.
- The domain is looked up on Cloudflare's malware and phishing filtering resolver (`security.cloudflare-dns.com`, the 1.1.1.2 service). Flagged domains are refused, and so are domains that don't exist.

**On every visit**
- The destination domain is checked again (cached for an hour per colo), because phishing domains often get flagged after the link was made. A flagged link is switched off permanently: `blocked_at` is set and visitors get a 410 warning page.
- Redirects are 302s, so a switched-off link stops working right away instead of living on in browser caches.
- Adding `+` to any minmoji shows its destination (as punycode, so lookalike Unicode domains show their real form) without visiting it.

**Moderation**

Reports land in the `reports` table, and each report triggers a fresh, uncached reputation check. Nobody gets notified, so check it regularly:

```sh
# open reports, most-reported first
npx wrangler d1 execute minmoji --remote --command \
  "SELECT r.code, l.url, COUNT(*) n, GROUP_CONCAT(DISTINCT r.reason) reasons FROM reports r JOIN links l USING (code) WHERE l.blocked_at IS NULL GROUP BY r.code ORDER BY n DESC"

# switch a link off
npx wrangler d1 execute minmoji --remote --command \
  "UPDATE links SET blocked_at = unixepoch(), blocked_reason = 'manual: phishing' WHERE code = '…'"
```
