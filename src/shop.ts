/**
 * The minmoji shop: vanity codes sold through Stripe Checkout.
 *
 *   GET  /api/vanity                 → is the shop open, prices, the emoji picker's groups
 *   GET  /api/vanity/check?kind&code → is this code free?
 *   POST /api/vanity/checkout        → hold the code, open a Checkout Session, return its URL
 *   POST /api/vanity/release         → the buyer backed out: let the code go
 *   GET  /api/vanity/session?id=cs_… → after Checkout: is the minmoji live yet?
 *   POST /api/stripe/webhook         → Stripe tells us what happened
 *
 * The shop is closed (503, and no "Rig the reels" button) unless both STRIPE_SECRET_KEY and
 * STRIPE_WEBHOOK_SECRET are set. Paid links get exactly the same safety checks as free ones,
 * at purchase and on every visit.
 *
 * Fulfillment is idempotent and runs from two places, per Stripe's advice: the webhook, and the
 * buyer's browser landing back on the site (which asks Stripe directly), whichever comes first.
 */
import { GROUPS } from "./emoji";
import { clientIp, json, methodNotAllowed, readJson, turnstileConfig } from "./http";
import { checkReputation, normalizeTarget, verifyTurnstile } from "./safety";
import { type CheckoutSession, type StripeConfig, type StripeEvent, stripe, StripeError, verifyWebhook } from "./stripe";
import {
  CHECKOUT_SECONDS,
  HOLD_SECONDS,
  isVanityKind,
  parseVanity,
  prices,
  productName,
  QUARANTINE_SECONDS,
  RESELLABLE,
  TIERS,
  type VanityKind,
} from "./vanity";

const SESSION_ID = /^cs_(?:test|live)_[A-Za-z0-9]{10,200}$/;

export function shopOpen(env: Env): boolean {
  return Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET);
}

function stripeConfig(env: Env): StripeConfig {
  return { secretKey: env.STRIPE_SECRET_KEY ?? "", apiBase: env.STRIPE_API_BASE };
}

/** Handles the shop's routes; null for anything else. */
export async function shop(request: Request, env: Env, here: URL, canonical: URL): Promise<Response | null> {
  const { pathname } = here;
  const method = request.method;

  if (pathname === "/api/vanity") return method === "GET" ? config(env) : methodNotAllowed("GET");
  if (pathname === "/api/stripe/webhook") return method === "POST" ? webhook(request, env) : methodNotAllowed();
  if (!pathname.startsWith("/api/vanity/")) return null;

  if (!shopOpen(env)) return json({ error: "The minmoji shop isn't open yet. Soon!" }, 503);

  switch (pathname) {
    case "/api/vanity/check":
      return method === "GET" ? check(request, env, here) : methodNotAllowed("GET");
    case "/api/vanity/checkout":
      return method === "POST" ? checkout(request, env, here, canonical) : methodNotAllowed();
    case "/api/vanity/release":
      return method === "POST" ? release(request, env) : methodNotAllowed();
    case "/api/vanity/session":
      return method === "GET" ? sessionStatus(request, env, here, canonical) : methodNotAllowed("GET");
  }
  return json({ error: "Not found" }, 404);
}

// ---------- browsing ----------

function config(env: Env): Response {
  const p = prices(env);
  return json(
    {
      open: shopOpen(env),
      currency: p.currency,
      tiers: {
        rigged: { length: TIERS.rigged.length, price: p.rigged },
        rare: { length: TIERS.rare.length, price: p.rare, interval: TIERS.rare.interval },
      },
      groups: GROUPS,
      portal: env.STRIPE_PORTAL_URL || null,
    },
    200,
    { "Cache-Control": "public, max-age=300" },
  );
}

type Availability = "free" | "taken" | "held";

async function availability(env: Env, code: string): Promise<Availability> {
  const row = await env.DB.prepare(
    `SELECT
       EXISTS (SELECT 1 FROM links l WHERE l.code = ?1 AND NOT ${RESELLABLE}) AS taken,
       EXISTS (SELECT 1 FROM reservations r WHERE r.code = ?1 AND r.expires_at > unixepoch()) AS held`,
  )
    .bind(code)
    .first<{ taken: number; held: number }>();
  return row?.taken ? "taken" : row?.held ? "held" : "free";
}

async function check(request: Request, env: Env, here: URL): Promise<Response> {
  const { success } = await env.LOOKUP_LIMITER.limit({ key: `check:${clientIp(request) ?? "local"}` });
  if (!success) return json({ error: "Easy there! Try again in a minute." }, 429);

  const kind = here.searchParams.get("kind");
  if (!isVanityKind(kind)) return json({ error: "Unknown kind." }, 400);
  const parsed = parseVanity(kind, here.searchParams.get("code"));
  if ("error" in parsed) return json({ error: parsed.error }, 422);

  return json({ code: parsed.code, kind, availability: await availability(env, parsed.code) }, 200);
}

// ---------- buying ----------

async function checkout(request: Request, env: Env, here: URL, canonical: URL): Promise<Response> {
  const ip = clientIp(request);
  const { success } = await env.CREATE_LIMITER.limit({ key: `checkout:${ip ?? "local"}` });
  if (!success) return json({ error: "Whoa, slow down! Try again in a minute." }, 429);

  const body = await readJson(request);
  if (!body || !isVanityKind(body.kind)) return json({ error: 'Send JSON like {"kind": "rigged", "code": "…", "url": "…"}' }, 400);
  const kind: VanityKind = body.kind;
  const parsed = parseVanity(kind, body.code);
  if ("error" in parsed) return json({ error: parsed.error }, 422);
  const { code } = parsed;

  const human = await verifyTurnstile(turnstileConfig(env), body.turnstile, ip);
  if (!human.ok) {
    console.warn(`turnstile: ${human.reason}`);
    return json({ error: "We couldn't tell you're human. Reload and try again?" }, 403);
  }

  // The same gate as a free link. Paying doesn't buy a pass.
  const ownHosts = new Set([canonical.hostname, `www.${canonical.hostname}`, here.hostname]);
  const target = normalizeTarget(body.url, ownHosts);
  if ("error" in target) return json({ error: target.error }, 422);
  const url = target.url.toString();
  const reputation = await checkReputation(target.url.hostname);
  if (reputation === "dangerous") return json({ error: "That site is flagged for malware or phishing. No minmoji for it." }, 422);
  if (reputation === "nonexistent") return json({ error: "That website doesn't seem to exist. Typo?" }, 422);
  const blocked = await env.DB.prepare("SELECT 1 FROM links WHERE url = ? AND blocked_at IS NOT NULL LIMIT 1").bind(url).first();
  if (blocked) return json({ error: "That link has been blocked." }, 422);

  // Hold the code, in one statement so two buyers (or a random code) can't both get it.
  // A stale hold (past its backstop) is taken over.
  const releaseToken = crypto.randomUUID();
  const held = await env.DB.prepare(
    `INSERT INTO reservations (code, url, kind, release_token, expires_at)
       SELECT ?1, ?2, ?3, ?4, unixepoch() + ${HOLD_SECONDS}
       WHERE NOT EXISTS (SELECT 1 FROM links l WHERE l.code = ?1 AND NOT ${RESELLABLE})
     ON CONFLICT (code) DO UPDATE SET
       url = excluded.url, kind = excluded.kind, release_token = excluded.release_token,
       expires_at = excluded.expires_at, stripe_session_id = NULL, created_at = unixepoch()
       WHERE reservations.expires_at <= unixepoch()
     RETURNING code`,
  )
    .bind(code, url, kind, releaseToken)
    .first();
  if (!held) {
    const state = await availability(env, code);
    return json(
      {
        error: state === "held" ? `Someone's checking out with ${code} right now. Try another?` : `${code} is taken. Try another?`,
        availability: state,
      },
      409,
    );
  }

  const tier = TIERS[kind];
  const p = prices(env);
  const meta = { app: "minmoji", code, kind };
  const params: Record<string, string | number> = {
    mode: tier.mode,
    "line_items[0][quantity]": 1,
    "line_items[0][price_data][currency]": p.currency,
    "line_items[0][price_data][unit_amount]": kind === "rare" ? p.rare : p.rigged,
    "line_items[0][price_data][product_data][name]": productName(kind, code, p),
    "line_items[0][price_data][product_data][description]": `${canonical.host}/${code} → ${target.url.hostname}`,
    success_url: `${here.origin}/?bought={CHECKOUT_SESSION_ID}`,
    cancel_url: `${here.origin}/?cancelled=${encodeURIComponent(code)}`,
    expires_at: Math.floor(Date.now() / 1000) + CHECKOUT_SECONDS + 60,
    allow_promotion_codes: "true",
    "custom_text[submit][message]":
      kind === "rare"
        ? `Renews yearly. If you cancel, ${canonical.host}/${code} keeps working until the paid year ends.`
        : `One payment, no renewals. ${canonical.host}/${code} goes live as soon as it clears.`,
  };
  const metaPrefix = tier.mode === "subscription" ? "subscription_data[metadata]" : "payment_intent_data[metadata]";
  for (const [k, v] of Object.entries(meta)) {
    params[`metadata[${k}]`] = v;
    params[`${metaPrefix}[${k}]`] = v;
  }
  if (tier.interval) params["line_items[0][price_data][recurring][interval]"] = tier.interval;

  let session: CheckoutSession;
  try {
    session = await stripe<CheckoutSession>(stripeConfig(env), "POST", "/v1/checkout/sessions", params, releaseToken);
  } catch (err) {
    await env.DB.prepare("DELETE FROM reservations WHERE code = ? AND release_token = ?").bind(code, releaseToken).run();
    console.error(`stripe: create session failed: ${err instanceof Error ? err.message : err}`);
    return json({ error: "The till is jammed. Try again in a moment?" }, 502);
  }
  await env.DB.prepare("UPDATE reservations SET stripe_session_id = ? WHERE code = ? AND release_token = ?")
    .bind(session.id, code, releaseToken)
    .run();

  return json({ checkout: session.url, session: session.id, code, release: releaseToken }, 201);
}

/** The buyer came back via cancel_url: expire their session and free the code. */
async function release(request: Request, env: Env): Promise<Response> {
  const body = await readJson(request);
  const token = typeof body?.token === "string" ? body.token : "";
  const code = typeof body?.code === "string" ? body.code : "";
  const hold = await env.DB.prepare("SELECT stripe_session_id FROM reservations WHERE code = ? AND release_token = ?")
    .bind(code, token)
    .first<{ stripe_session_id: string | null }>();
  if (!hold) return json({ ok: true }, 200); // nothing (left) to release

  if (hold.stripe_session_id) {
    const cfg = stripeConfig(env);
    const session = await stripe<CheckoutSession>(cfg, "GET", `/v1/checkout/sessions/${hold.stripe_session_id}`);
    if (session.status === "complete") {
      // Paid after all (e.g. in another tab). Don't let go of a code someone owns.
      await fulfill(env, session);
      return json({ ok: true }, 200);
    }
    if (session.status === "open") {
      await stripe(cfg, "POST", `/v1/checkout/sessions/${session.id}/expire`);
    }
  }
  await env.DB.prepare("DELETE FROM reservations WHERE code = ? AND release_token = ?").bind(code, token).run();
  return json({ ok: true, released: true }, 200);
}

/** The buyer's browser landing back from Checkout asks whether their minmoji is live. */
async function sessionStatus(request: Request, env: Env, here: URL, canonical: URL): Promise<Response> {
  const { success } = await env.LOOKUP_LIMITER.limit({ key: `session:${clientIp(request) ?? "local"}` });
  if (!success) return json({ error: "Easy there! Try again in a minute." }, 429);

  const id = here.searchParams.get("id") ?? "";
  if (!SESSION_ID.test(id)) return json({ error: "That doesn't look like a checkout." }, 400);

  const done = await linkForSession(env, id);
  if (done) return json(ready(done, canonical), 200);

  let session: CheckoutSession;
  try {
    session = await stripe<CheckoutSession>(stripeConfig(env), "GET", `/v1/checkout/sessions/${id}`);
  } catch (err) {
    if (err instanceof StripeError && err.status === 404) return json({ error: "No such checkout." }, 404);
    throw err;
  }
  if (session.metadata?.app !== "minmoji") return json({ error: "No such checkout." }, 404);
  if (session.status === "expired") return json({ status: "expired" }, 200);
  if (session.status !== "complete" || session.payment_status !== "paid") return json({ status: "pending" }, 200);

  const outcome = await fulfill(env, session);
  if (outcome === "conflict") return json({ status: "refunded" }, 200);
  const link = await linkForSession(env, id);
  return link ? json(ready(link, canonical), 200) : json({ status: "pending" }, 200);
}

type Sold = { code: string; url: string; kind: VanityKind };

async function linkForSession(env: Env, sessionId: string): Promise<Sold | null> {
  return env.DB.prepare("SELECT code, url, kind FROM links WHERE stripe_session_id = ?").bind(sessionId).first<Sold>();
}

function ready(link: Sold, canonical: URL) {
  return { status: "ready", code: link.code, url: link.url, kind: link.kind, short: `${canonical.origin}/${link.code}` };
}

// ---------- fulfillment ----------

type Fulfillment = "done" | "conflict" | "ignored";

/**
 * Turn a paid Checkout Session into a live link. Safe to call any number of times, from the
 * webhook and from the landing page at once. If the code was somehow sold out from under the
 * hold (only possible if webhooks were down for longer than HOLD_SECONDS), refund instead.
 */
async function fulfill(env: Env, session: CheckoutSession): Promise<Fulfillment> {
  if (session.metadata?.app !== "minmoji") return "ignored";
  if (session.payment_status !== "paid") return "ignored";
  if (await linkForSession(env, session.id)) return "done";

  const kind = session.metadata.kind;
  const parsed = isVanityKind(kind) ? parseVanity(kind, session.metadata.code) : null;
  const hold = await env.DB.prepare("SELECT url FROM reservations WHERE stripe_session_id = ?")
    .bind(session.id)
    .first<{ url: string }>();
  if (!hold && (await linkForSession(env, session.id))) return "done"; // lost a race to ourselves
  if (!parsed || "error" in parsed || !hold || !isVanityKind(kind)) {
    console.error(`stripe: can't fulfill ${session.id}: metadata or hold missing. MANUAL CHECK NEEDED`);
    return "ignored";
  }

  // Insert, or take over a rare code whose quarantine is over. If the same session got here a
  // moment earlier (webhook and landing page racing), the update is a harmless repeat.
  const sold = await env.DB.prepare(
    `INSERT INTO links (code, url, kind, stripe_session_id, stripe_subscription_id)
       VALUES (?1, ?2, ?3, ?4, ?5)
     ON CONFLICT (code) DO UPDATE SET
       url = excluded.url, kind = excluded.kind, created_at = unixepoch(),
       blocked_at = NULL, blocked_reason = NULL, expired_at = NULL,
       stripe_session_id = excluded.stripe_session_id,
       stripe_subscription_id = excluded.stripe_subscription_id
       WHERE links.stripe_session_id = excluded.stripe_session_id
          OR (links.kind = 'rare' AND links.blocked_at IS NULL AND links.expired_at IS NOT NULL
              AND links.expired_at <= unixepoch() - ${QUARANTINE_SECONDS})
     RETURNING code`,
  )
    .bind(parsed.code, hold.url, kind, session.id, session.subscription)
    .first();
  await env.DB.prepare("DELETE FROM reservations WHERE stripe_session_id = ?").bind(session.id).run();
  if (sold) return "done";

  console.error(`stripe: ${parsed.code} was taken before ${session.id} could be fulfilled; refunding`);
  const cfg = stripeConfig(env);
  if (session.payment_intent) {
    await stripe(cfg, "POST", "/v1/refunds", { payment_intent: session.payment_intent, "metadata[reason]": "code taken" }, `refund-${session.id}`);
  }
  if (session.subscription) {
    await stripe(cfg, "DELETE", `/v1/subscriptions/${session.subscription}`);
    console.error(`stripe: subscription ${session.subscription} cancelled; first invoice needs a MANUAL REFUND`);
  }
  return "conflict";
}

// ---------- webhook ----------

async function webhook(request: Request, env: Env): Promise<Response> {
  if (!env.STRIPE_WEBHOOK_SECRET) return json({ error: "Not configured" }, 503);
  const raw = await request.text();
  if (!(await verifyWebhook(raw, request.headers.get("Stripe-Signature"), env.STRIPE_WEBHOOK_SECRET))) {
    return json({ error: "Bad signature" }, 400);
  }
  const event = JSON.parse(raw) as StripeEvent;
  const object = event.data.object;

  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
      await fulfill(env, object as unknown as CheckoutSession);
      break;
    case "checkout.session.expired":
    case "checkout.session.async_payment_failed":
      await env.DB.prepare("DELETE FROM reservations WHERE stripe_session_id = ?").bind(object.id).run();
      break;
    case "customer.subscription.deleted":
      // A rare code's rental is over. The link stops working; the code rests in quarantine.
      await env.DB.prepare("UPDATE links SET expired_at = unixepoch() WHERE stripe_subscription_id = ? AND expired_at IS NULL")
        .bind(object.id)
        .run();
      break;
  }
  return json({ received: true }, 200);
}
