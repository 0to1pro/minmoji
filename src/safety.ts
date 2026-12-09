/**
 * Everything that stands between a stranger's URL and our redirect.
 *
 *  1. Shape checks on the URL itself (normalizeTarget).
 *  2. Domain reputation via Cloudflare's malware + phishing filtering resolver
 *     (1.1.1.2 / security.cloudflare-dns.com). Checked at creation AND on every
 *     redirect, because phishing domains often go bad after the link was made.
 *  3. Turnstile, so link creation can't be fully automated (when configured).
 */

const MAX_URL_LENGTH = 2048;

/**
 * Other shorteners. Chaining them hides the real destination from both our checks
 * and the person clicking, which is a classic phishing move.
 */
const SHORTENERS = new Set([
  "bit.ly", "bitly.com", "j.mp", "tinyurl.com", "t.co", "goo.gl", "ow.ly", "is.gd", "v.gd",
  "buff.ly", "rebrand.ly", "cutt.ly", "shorturl.at", "tiny.cc", "rb.gy", "s.id", "t.ly",
  "bl.ink", "lnkd.in", "qrco.de", "bit.do", "x.co", "adf.ly", "shorte.st", "ouo.io",
  "tiny.one", "shrtco.de", "short.gy", "urlz.fr", "clck.ru", "u.to", "soo.gd", "trib.al",
  "dub.sh", "linktr.ee", "surl.li", "ln.run", "gg.gg", "kutt.it", "2u.pm", "y2u.be",
]);

export type Target = { url: URL } | { error: string };

export function normalizeTarget(input: unknown, ownHosts: Set<string>): Target {
  if (typeof input !== "string" || !input.trim()) return { error: "Paste a link first!" };
  let raw = input.trim();
  // People paste "example.com/thing" all the time; assume https...
  if (!raw.includes("://")) {
    // ...but "mailto:x" or "javascript:x" is a scheme, not a host (unlike "host:8080").
    if (/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(raw)) return { error: "Only http and https links, please." };
    raw = `https://${raw}`;
  }

  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return { error: "That doesn't look like a link." };
  }
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  if (u.protocol !== "http:" && u.protocol !== "https:") return { error: "Only http and https links, please." };
  if (isIpLiteral(host)) return { error: "Links to bare IP addresses aren't allowed. Use a domain name." };
  if (!host.includes(".")) return { error: "That doesn't look like a link." };
  if (ownHosts.has(host)) return { error: "That's already a minmoji!" };
  if (u.username || u.password) return { error: "Links with passwords in them can't be shortened." };
  if (isShortener(host)) return { error: "That's already a short link. Paste where it actually goes." };
  if (u.toString().length > MAX_URL_LENGTH) return { error: `Links can be at most ${MAX_URL_LENGTH} characters.` };
  return { url: u };
}

function isIpLiteral(host: string): boolean {
  // URL() already canonicalizes decimal/hex/octal IPv4 forms like http://3232235777 to dotted quads.
  return host.startsWith("[") || /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
}

function isShortener(host: string): boolean {
  const bare = host.replace(/^www\./, "");
  return SHORTENERS.has(bare);
}

// ---------- domain reputation ----------

export type Reputation = "ok" | "dangerous" | "nonexistent" | "unknown";

const DOH = "https://security.cloudflare-dns.com/dns-query";
const CACHE_TTL = 60 * 60; // seconds
const CACHE_PREFIX = "https://reputation.minmoji.internal/v1/";

/**
 * Ask Cloudflare's security resolver about a hostname. It answers 0.0.0.0 with an
 * "EDE(16): Censored" comment for domains it classifies as malware or phishing.
 * Fails open ("unknown") on timeouts so an outage there doesn't break every link.
 */
export async function checkReputation(hostname: string, opts: { fresh?: boolean } = {}): Promise<Reputation> {
  const cache = caches.default;
  const key = new Request(CACHE_PREFIX + encodeURIComponent(hostname));
  if (!opts.fresh) {
    const hit = await cache.match(key);
    if (hit) return (await hit.text()) as Reputation;
  }

  let verdict: Reputation = "unknown";
  try {
    const res = await fetch(`${DOH}?name=${encodeURIComponent(hostname)}&type=A`, {
      headers: { accept: "application/dns-json" },
      signal: AbortSignal.timeout(1500),
    });
    if (res.ok) verdict = classify(await res.json());
  } catch {
    // timeout or network error: fail open, don't cache
  }

  if (verdict !== "unknown") {
    await cache.put(key, new Response(verdict, { headers: { "Cache-Control": `max-age=${CACHE_TTL}` } }));
  }
  return verdict;
}

interface DnsJson {
  Status: number;
  Answer?: { type: number; data: string }[];
  Comment?: string[];
}

export function classify(dns: DnsJson): Reputation {
  const blocked =
    dns.Comment?.some((c) => /EDE\((15|16|17)\)/.test(c)) || // Blocked / Censored / Filtered
    dns.Answer?.some((a) => a.type === 1 && a.data === "0.0.0.0");
  if (blocked) return "dangerous";
  if (dns.Status === 3) return "nonexistent"; // NXDOMAIN
  if (dns.Status === 0) return "ok";
  return "unknown"; // SERVFAIL etc.
}

// ---------- Turnstile ----------

/** The action the homepage widget declares; siteverify echoes it back. */
export const TURNSTILE_ACTION = "create-link";

export interface TurnstileConfig {
  siteKey?: string;
  secret?: string;
  /** Hostnames the widget may be solved on, e.g. ["minmoji.com"]. */
  hostnames: string[];
}

export type TurnstileVerdict = { ok: true } | { ok: false; reason: string };

/**
 * Gate link creation on a Turnstile token. Browser → this worker → siteverify, never the
 * browser calling siteverify itself.
 *
 * - No site key configured: Turnstile is off, everything passes.
 * - Site key but no secret: misconfiguration, so fail closed rather than silently unprotected.
 */
export async function verifyTurnstile(cfg: TurnstileConfig, token: unknown, ip: string | null): Promise<TurnstileVerdict> {
  if (!cfg.siteKey) return { ok: true };
  if (!cfg.secret) return { ok: false, reason: "misconfigured: TURNSTILE_SITE_KEY set but TURNSTILE_SECRET_KEY missing" };
  if (typeof token !== "string" || !token || token.length > 2048) return { ok: false, reason: "missing token" };

  const body = new FormData();
  body.append("secret", cfg.secret);
  body.append("response", token);
  if (ip) body.append("remoteip", ip);
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body,
      signal: AbortSignal.timeout(5000),
    });
    return judgeSiteverify(await res.json(), cfg.hostnames);
  } catch {
    return { ok: false, reason: "siteverify unreachable" };
  }
}

export interface SiteverifyResponse {
  success?: boolean;
  action?: string;
  hostname?: string;
  "error-codes"?: string[];
  metadata?: { result_with_testing_key?: boolean };
}

export function judgeSiteverify(data: SiteverifyResponse, hostnames: string[]): TurnstileVerdict {
  if (data.success !== true) return { ok: false, reason: `rejected: ${(data["error-codes"] ?? []).join(",") || "unknown"}` };
  // Cloudflare's public test keys don't echo an action; real keys always do.
  const testing = data.metadata?.result_with_testing_key === true;
  if (!(data.action === TURNSTILE_ACTION || (testing && !data.action))) {
    return { ok: false, reason: `wrong action: ${data.action ?? "(none)"}` };
  }
  if (!data.hostname || !hostnames.includes(data.hostname)) {
    return { ok: false, reason: `wrong hostname: ${data.hostname ?? "(none)"}` };
  }
  return { ok: true };
}
