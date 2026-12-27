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
| `/terms`, `/privacy`, `/refunds` | Policy pages (`public/*.html`). Keep them true when the shop, logging or data handling changes |
| `/api/vanity/*`, `POST /api/stripe/webhook` | The shop: see [The shop](#the-shop) |

The worker runs in front of every request (`run_worker_first`). It 301s `www.minmoji.com` and `http://` to `https://minmoji.com`, sets security headers (CSP, HSTS, nosniff), and serves `public/` through the `ASSETS` binding.

## How codes work

- `src/emoji.ts` holds the alphabet: 348 hand-picked emojis, each a single code point (no ZWJ sequences, skin tones or flags), Unicode 12 or older, and with one obvious name each so codes can be read aloud.
- Free codes are random, 3 emojis long (~42M combinations). Collisions are retried, and after a few misses we move up to 4 emojis, then 5, and so on.
- Shorter codes are never random: 2 emojis are **Rare** (rented yearly) and 1 emoji is **Legendary** (reserved, not on sale yet). 3-emoji codes can also be chosen and bought (**Rigged**). See [The shop](#the-shop).
- The same URL always gets the same random code. Paid codes don't count toward that, so a URL can have one random code plus any number of paid ones.
- Incoming paths are normalized: percent-encoding, stray variation selectors (U+FE0F), whitespace and trailing slashes are all accepted.
- **Only append to the alphabet.** Removing an emoji makes existing codes that use it unparseable. The alphabet is split into named `GROUPS` for the shop's picker; the order is fixed.

## Develop

```sh
npm install
npm run db:migrate:local   # create the local D1 table
npm run dev                # http://localhost:8787
npm test                   # unit tests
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


## The shop

People can pay to choose their own emojis. Visitors never pay or see anything different.

| Kind | Code | Price (vars) | Stripe |
| --- | --- | --- | --- |
| **Rigged** | your pick of 3 emojis | `VANITY_RIGGED_CENTS` (300), once | Checkout, `mode=payment` |
| **Rare** | your pick of 2 emojis | `VANITY_RARE_CENTS` (1500) per year | Checkout, `mode=subscription` |
| Legendary | 1 emoji | not for sale yet | |

How a purchase works (`src/shop.ts`):

1. The picker (`Rig the reels` on the homepage) checks availability as you choose (`GET /api/vanity/check`).
2. `POST /api/vanity/checkout` runs the **same checks as a free link** (Turnstile, URL rules, reputation), then *holds* the code in the `reservations` table and creates a Checkout Session with inline `price_data`, so no Products or Prices need setting up in Stripe. A hold and a random code can't both claim a code: each claim is a single conditional SQL statement.
3. The link goes live when Stripe says it's paid, from **either** the `checkout.session.completed` webhook **or** the buyer landing back on `/?bought={CHECKOUT_SESSION_ID}` (which asks Stripe directly). Whichever comes first wins; fulfillment is idempotent.
4. Backing out of Checkout lands on `/?cancelled=…`, which expires the session and frees the code at once. Otherwise holds clear on `checkout.session.expired`, with a 24 h backstop.
5. When a Rare subscription ends (`customer.subscription.deleted`), the link stops working (404) and the code is **quarantined for 180 days** before it can be sold again, so old shares don't start pointing somewhere new. Codes switched off for abuse are never resold.

Paid links are re-checked on every visit like any other and get switched off the same way. Payment doesn't buy an exemption.

### Which Stripe account

minmoji has its **own Stripe account**, so Checkout, receipts, the customer portal and card statements (`MINMOJI.COM`) all say minmoji. It shares a Stripe login with the operator's other businesses, but no account and no keys. Local testing uses that account's **`minmoji dev`** sandbox, not the account's old test mode. There is no staging sandbox, because the shop never runs on test keys anywhere but your machine.

### Testing with Stripe (locally only)

**Never put test keys on production.** Any pair of keys opens the shop to everyone, and in test mode anyone can claim real codes for free with Stripe's public test card.

1. Install the [Stripe CLI](https://docs.stripe.com/stripe-cli) and log in to the `minmoji dev` sandbox under its own profile (`stripe login --project-name minmoji-dev`). Then leave this running (it prints a `whsec_…` secret):
   ```sh
   stripe listen --project-name minmoji-dev --forward-to localhost:8787/api/stripe/webhook
   ```
2. In `.dev.vars` (gitignored), set `STRIPE_SECRET_KEY` to the `minmoji dev` sandbox's `sk_test_…` key and `STRIPE_WEBHOOK_SECRET` to that `whsec_…` secret.
3. Run `npx wrangler d1 migrations apply minmoji --local`, then `npm run dev`, and buy a Rigged and a Rare code with card `4242 4242 4242 4242`.

### Turning it on

The shop stays closed (`503`, and no button on the homepage) until **both** secrets exist, so deploy first (`npm run deploy`, which also applies the migrations), then:

1. In the Stripe Dashboard, switch to the **minmoji** account in **live mode**. If it doesn't exist yet, create it from the account picker (**Create new account**), then set its statement descriptor (`MINMOJI.COM`), public details and branding. Add a webhook endpoint `https://minmoji.com/api/stripe/webhook` with the events
   `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired` and `customer.subscription.deleted`.
2. Before selling Rare codes, turn on Stripe's no-code customer portal in the minmoji account, with cancellation **at the end of the billing period**, put its login link in `STRIPE_PORTAL_URL` (`wrangler.jsonc`) and redeploy. Buyers see it after paying.
3. Store that endpoint's signing secret and the **live** API key as Worker secrets (each command prompts for the value, so it never lands in your shell history). The shop opens as soon as both are set:
   ```sh
   npx wrangler secret put STRIPE_WEBHOOK_SECRET  # whsec_… from step 1
   npx wrangler secret put STRIPE_SECRET_KEY      # sk_live_…
   ```
   A restricted key (`rk_live_…`, named `minmoji-prod`) works if it can write Checkout Sessions, Refunds and Subscriptions. Prefer it: it's the minmoji account's own key, and organization-wide keys never go into the Worker.

Migration `0003_vanity.sql` rebuilds `links` to relax `url UNIQUE`; every link and report is kept.

API calls are pinned to Stripe API version `2025-03-31.basil` (`src/stripe.ts`). Webhook signatures are verified with WebCrypto, with a 5-minute replay window.

If a webhook outage outlasts a 24 h hold and the code sells twice, the second buyer is refunded automatically (one-time) or their subscription is cancelled, with `MANUAL REFUND` in the logs (Rare).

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

---

Made by [0 to 1 Pro](https://0to1.pro/).
