/**
 * The little bit of Stripe minmoji needs, over plain fetch (no SDK, no Node shims).
 *
 * Secrets: STRIPE_SECRET_KEY (API calls) and STRIPE_WEBHOOK_SECRET (the endpoint's `whsec_…`
 * signing secret). STRIPE_API_BASE exists only so local tests can point at a fake Stripe.
 */

/** Pinned so a dashboard upgrade can't change the shapes below under us. */
export const STRIPE_API_VERSION = "2025-03-31.basil";

export interface StripeConfig {
  secretKey: string;
  apiBase?: string;
}

/** The fields of a Checkout Session minmoji reads. */
export interface CheckoutSession {
  id: string;
  object: "checkout.session";
  url: string | null;
  mode: "payment" | "subscription" | "setup";
  status: "open" | "complete" | "expired" | null;
  payment_status: "paid" | "unpaid" | "no_payment_required";
  metadata: Record<string, string> | null;
  payment_intent: string | null;
  subscription: string | null;
}

export interface StripeEvent {
  id: string;
  type: string;
  data: { object: { id: string; object: string; [key: string]: unknown } };
}

export class StripeError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
  }
}

/**
 * Call the Stripe API. `params` are sent form-encoded with Stripe's bracket syntax already in the
 * keys (`line_items[0][quantity]`), which keeps this tiny and the call sites greppable against
 * Stripe's docs.
 */
export async function stripe<T>(
  cfg: StripeConfig,
  method: "GET" | "POST" | "DELETE",
  path: string,
  params: Record<string, string | number | boolean | undefined> = {},
  idempotencyKey?: string,
): Promise<T> {
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined) body.append(k, String(v));

  const headers: Record<string, string> = {
    Authorization: `Bearer ${cfg.secretKey}`,
    "Stripe-Version": STRIPE_API_VERSION,
  };
  if (method === "POST") headers["Content-Type"] = "application/x-www-form-urlencoded";
  if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;

  const base = (cfg.apiBase || "https://api.stripe.com").replace(/\/$/, "");
  const qs = body.toString();
  const query = method === "POST" || !qs ? "" : `?${qs}`;
  const res = await fetch(`${base}${path}${query}`, {
    method,
    headers,
    body: method === "POST" ? body : undefined,
    signal: AbortSignal.timeout(10_000),
  });
  const data = (await res.json().catch(() => null)) as { error?: { message?: string; code?: string } } | null;
  if (!res.ok) {
    throw new StripeError(data?.error?.message ?? `Stripe answered ${res.status}`, res.status, data?.error?.code);
  }
  return data as T;
}

// ---------- webhooks ----------

/** How old a signed webhook may be. Stripe's own libraries default to 5 minutes. */
export const WEBHOOK_TOLERANCE_SECONDS = 300;

/**
 * Check a `Stripe-Signature` header (`t=…,v1=…[,v1=…]`): HMAC-SHA256 of `${t}.${rawBody}` with the
 * endpoint secret, compared in constant time, and `t` within the tolerance so a captured request
 * can't be replayed later. Several `v1` entries appear while a secret is being rolled.
 */
export async function verifyWebhook(
  rawBody: string,
  header: string | null,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<boolean> {
  if (!header || !secret) return false;
  let timestamp: number | null = null;
  const signatures: string[] = [];
  for (const part of header.split(",")) {
    const [k, v] = part.split("=", 2).map((s) => s.trim());
    if (k === "t" && /^\d+$/.test(v ?? "")) timestamp = Number(v);
    if (k === "v1" && /^[0-9a-f]{64}$/.test(v ?? "")) signatures.push(v);
  }
  if (timestamp === null || signatures.length === 0) return false;
  if (Math.abs(nowSeconds - timestamp) > WEBHOOK_TOLERANCE_SECONDS) return false;

  const expected = await signWebhook(rawBody, timestamp, secret);
  return signatures.some((sig) => timingSafeEqual(sig, expected));
}

/** Hex HMAC-SHA256 of `${timestamp}.${payload}`, as Stripe signs. Exported for tests and local dev. */
export async function signWebhook(payload: string, timestamp: number, secret: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  const mac = await crypto.subtle.sign("HMAC", key, enc.encode(`${timestamp}.${payload}`));
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
