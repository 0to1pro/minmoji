/**
 * Vanity minmojis: codes people choose (and pay for) instead of getting random ones.
 *
 *  - "rigged": pick your own 3 emojis. One-time payment, yours for good.
 *  - "rare":   2 emojis. Rented yearly (a Stripe subscription). When the subscription ends the
 *              link stops working, and the code sits out a quarantine before anyone else can
 *              buy it, so old shares don't silently start pointing somewhere new.
 *
 * 1-emoji "legendary" codes are reserved: they parse, but nothing sells them yet.
 * Random codes are always 3+ emojis, so the 1- and 2-emoji space stays clean.
 */
import { parseCode } from "./emoji";

export type VanityKind = "rigged" | "rare";

export interface Tier {
  kind: VanityKind;
  length: number;
  mode: "payment" | "subscription";
  interval?: "year";
  name: string;
}

export const TIERS: Record<VanityKind, Tier> = {
  rigged: { kind: "rigged", length: 3, mode: "payment", name: "Rigged minmoji" },
  rare: { kind: "rare", length: 2, mode: "subscription", interval: "year", name: "Rare minmoji" },
};

/** How long a lapsed rare code rests before it can be sold again. */
export const QUARANTINE_SECONDS = 180 * 86400;

/**
 * How long a code is held for someone in Checkout. Stripe sessions last 30 minutes and are
 * released early on cancel or on the `checkout.session.expired` webhook; this longer hold is only
 * a backstop so a late webhook can never find its code sold to someone else.
 */
export const HOLD_SECONDS = 86400;
/** Stripe's minimum Checkout Session lifetime. */
export const CHECKOUT_SECONDS = 30 * 60;

export function isVanityKind(v: unknown): v is VanityKind {
  return v === "rigged" || v === "rare";
}

/** The canonical code if `raw` is a valid code of exactly this tier's length, else an error. */
export function parseVanity(kind: VanityKind, raw: unknown): { code: string } | { error: string } {
  const code = typeof raw === "string" ? parseCode(raw) : null;
  const want = TIERS[kind].length;
  if (!code || Array.from(code).length !== want) {
    return { error: `Pick exactly ${want} emojis from the minmoji set.` };
  }
  return { code };
}

/**
 * SQL condition, over a `links` row aliased `l`, for "this row does NOT stop the code being sold":
 * a rare code whose rental ended more than the quarantine ago, and that was never switched off
 * for abuse. Bind: none (uses the constant inline).
 */
export const RESELLABLE = `(l.kind = 'rare' AND l.blocked_at IS NULL AND l.expired_at IS NOT NULL
  AND l.expired_at <= unixepoch() - ${QUARANTINE_SECONDS})`;

export interface Prices {
  currency: string;
  rigged: number; // minor units (cents)
  rare: number; // per year
}

export function prices(env: { VANITY_CURRENCY: string; VANITY_RIGGED_CENTS: string; VANITY_RARE_CENTS: string }): Prices {
  return {
    currency: env.VANITY_CURRENCY.toLowerCase(),
    rigged: Number.parseInt(env.VANITY_RIGGED_CENTS, 10),
    rare: Number.parseInt(env.VANITY_RARE_CENTS, 10),
  };
}

/**
 * What Stripe calls the purchase, at checkout and in its emails. A rare code's name carries its
 * price: Stripe's renewal reminder shows the name but no amount, and the reminder has to say what
 * will be charged and how often (/terms promises it, California requires it).
 */
export function productName(kind: VanityKind, code: string, p: Prices): string {
  const { name, interval } = TIERS[kind];
  if (!interval) return `${name} ${code}`;
  const cents = p[kind];
  const price = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: p.currency,
    minimumFractionDigits: cents % 100 ? 2 : 0,
  }).format(cents / 100);
  return `${name} ${code} (${price} per ${interval})`;
}
