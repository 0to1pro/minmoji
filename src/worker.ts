import { canonicalRedirect } from "./canonical";
import { MAX_LENGTH, MIN_LENGTH, parseCode, randomCode } from "./emoji";
import { checkReputation, normalizeTarget, verifyTurnstile } from "./safety";

/** Collisions to tolerate at one length before we add another emoji. */
const TRIES_PER_LENGTH = 4;
const REPORT_REASONS = new Set(["phishing", "malware", "spam", "other"]);

type Link = { url: string; created_at: number; blocked_at: number | null };

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);
    const canonical = new URL(env.CANONICAL_ORIGIN);

    // www.minmoji.com/… and http://minmoji.com/… → https://minmoji.com/…
    const redirect = canonicalRedirect(url, canonical);
    if (redirect) return Response.redirect(redirect, 301);

    return withSecurityHeaders(await route(request, env, ctx, url, canonical), url);
  },
} satisfies ExportedHandler<Env>;

async function route(request: Request, env: Env, ctx: ExecutionContext, url: URL, canonical: URL): Promise<Response> {
  const { pathname } = url;

  if (pathname === "/api/links") {
    return request.method === "POST" ? createLink(request, env, url, canonical) : methodNotAllowed();
  }
  if (pathname === "/api/reports") {
    return request.method === "POST" ? createReport(request, env, ctx) : methodNotAllowed();
  }
  if (pathname.startsWith("/api/")) return json({ error: "Not found" }, 404);
  if (pathname.startsWith("/templates/")) return notFound(env, url);

  if (request.method === "GET" || request.method === "HEAD") {
    // A trailing "+" means "show me where this goes" instead of redirecting.
    const raw = pathname.slice(1);
    const peek = /(?:\+|%2B)\/?$/i.test(raw);
    const code = parseCode(peek ? raw.replace(/(?:\+|%2B)\/?$/i, "") : raw);
    if (code) return visit(code, peek, env, ctx, url);
  }

  const asset = await env.ASSETS.fetch(request);
  if (asset.status === 404) return notFound(env, url);
  if ((pathname === "/" || pathname === "/index.html") && env.TURNSTILE_SITE_KEY) {
    return injectTurnstileKey(asset, env.TURNSTILE_SITE_KEY);
  }
  return asset;
}

// ---------- visiting a minmoji ----------

async function visit(code: string, peek: boolean, env: Env, ctx: ExecutionContext, here: URL): Promise<Response> {
  const link = await env.DB.prepare("SELECT url, created_at, blocked_at FROM links WHERE code = ?")
    .bind(code)
    .first<Link>();
  if (!link) return notFound(env, here);
  if (link.blocked_at) return blockedPage(env, here);

  // Re-check on every visit (cached for an hour): a domain that was clean when the
  // link was made can be flagged later. If it is, switch the link off for good.
  const destination = new URL(link.url);
  if ((await checkReputation(destination.hostname)) === "dangerous") {
    ctx.waitUntil(block(env, code, "reputation: flagged as malware/phishing on visit"));
    return blockedPage(env, here);
  }

  if (peek) return peekPage(env, here, code, link);
  // 302 rather than 301: browsers cache 301s forever, so we couldn't take a bad link down.
  return new Response(null, { status: 302, headers: { Location: link.url, "Cache-Control": "no-store" } });
}

async function block(env: Env, code: string, reason: string): Promise<void> {
  await env.DB.prepare("UPDATE links SET blocked_at = unixepoch(), blocked_reason = ? WHERE code = ? AND blocked_at IS NULL")
    .bind(reason, code)
    .run();
}

// ---------- API: create a link ----------

async function createLink(request: Request, env: Env, here: URL, canonical: URL): Promise<Response> {
  const ip = request.headers.get("CF-Connecting-IP");
  const { success } = await env.CREATE_LIMITER.limit({ key: `create:${ip ?? "local"}` });
  if (!success) return json({ error: "Whoa, slow down! Try again in a minute." }, 429);

  const body = await readJson(request);
  if (!body) return json({ error: 'Send JSON like {"url": "https://…"}' }, 400);

  const human = await verifyTurnstile(
    {
      siteKey: env.TURNSTILE_SITE_KEY,
      secret: env.TURNSTILE_SECRET_KEY,
      hostnames: env.TURNSTILE_HOSTNAMES.split(",").map((h) => h.trim()).filter(Boolean),
    },
    body.turnstile,
    ip,
  );
  if (!human.ok) {
    console.warn(`turnstile: ${human.reason}`);
    return json({ error: "We couldn't tell you're human. Reload and try again?" }, 403);
  }

  const ownHosts = new Set([canonical.hostname, `www.${canonical.hostname}`, here.hostname]);
  const target = normalizeTarget(body.url, ownHosts);
  if ("error" in target) return json({ error: target.error }, 422);
  const url = target.url.toString();

  // Reputation first, even for URLs we've shortened before: a link made while its domain was
  // clean must not be handed out again once the domain is flagged. Switch the old one off too.
  const reputation = await checkReputation(target.url.hostname);
  if (reputation === "dangerous") {
    await env.DB.prepare(
      "UPDATE links SET blocked_at = unixepoch(), blocked_reason = ? WHERE url = ? AND blocked_at IS NULL",
    )
      .bind("reputation: flagged as malware/phishing on re-submit", url)
      .run();
    return json({ error: "That site is flagged for malware or phishing. No minmoji for it." }, 422);
  }

  const existing = await env.DB.prepare("SELECT code, blocked_at FROM links WHERE url = ?")
    .bind(url)
    .first<{ code: string; blocked_at: number | null }>();
  if (existing?.blocked_at) return json({ error: "That link has been blocked." }, 422);
  if (existing) return json(result(existing.code, url, canonical), 200);
  if (reputation === "nonexistent") return json({ error: "That website doesn't seem to exist. Typo?" }, 422);

  for (let length = MIN_LENGTH; length <= MAX_LENGTH; length++) {
    for (let i = 0; i < TRIES_PER_LENGTH; i++) {
      const code = randomCode(length);
      const inserted = await env.DB.prepare(
        "INSERT INTO links (code, url) VALUES (?, ?) ON CONFLICT DO NOTHING RETURNING code",
      )
        .bind(code, url)
        .first<{ code: string }>();
      if (inserted) return json(result(inserted.code, url, canonical), 201);

      // Nothing inserted: either the code was taken, or someone shortened the same URL
      // a moment ago. In the second case, hand back their code.
      const raced = await env.DB.prepare("SELECT code FROM links WHERE url = ?").bind(url).first<{ code: string }>();
      if (raced) return json(result(raced.code, url, canonical), 200);
    }
  }
  return json({ error: "Couldn't find a free code. Please try again." }, 503);
}

function result(code: string, url: string, canonical: URL) {
  return { code, url, short: `${canonical.origin}/${code}` };
}

// ---------- API: report a link ----------

async function createReport(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const ip = request.headers.get("CF-Connecting-IP") ?? "local";
  const { success } = await env.CREATE_LIMITER.limit({ key: `report:${ip}` });
  if (!success) return json({ error: "Too many reports. Try again in a minute." }, 429);

  const body = await readJson(request);
  const code = typeof body?.code === "string" ? parseCode(body.code) : null;
  const reason = typeof body?.reason === "string" && REPORT_REASONS.has(body.reason) ? body.reason : null;
  const details = typeof body?.details === "string" ? body.details.trim().slice(0, 1000) || null : null;
  if (!code || !reason) return json({ error: "Tell us which minmoji and what's wrong with it." }, 422);

  const link = await env.DB.prepare("SELECT url FROM links WHERE code = ?").bind(code).first<{ url: string }>();
  if (!link) return json({ error: "No such minmoji." }, 404);

  await env.DB.prepare("INSERT INTO reports (code, reason, details) VALUES (?, ?, ?)").bind(code, reason, details).run();

  // A report is a good moment to skip the cache and ask again.
  ctx.waitUntil(
    checkReputation(new URL(link.url).hostname, { fresh: true }).then((rep) =>
      rep === "dangerous" ? block(env, code, "reputation: flagged as malware/phishing after report") : undefined,
    ),
  );
  return json({ ok: true }, 201);
}

// ---------- pages ----------

async function notFound(env: Env, here: URL): Promise<Response> {
  if (here.pathname.startsWith("/api/")) return json({ error: "Not found" }, 404);
  const page = await env.ASSETS.fetch(new URL("/404", here));
  return new Response(page.body, { status: 404, headers: page.headers });
}

async function blockedPage(env: Env, here: URL): Promise<Response> {
  const page = await env.ASSETS.fetch(new URL("/templates/blocked", here));
  const res = new Response(page.body, { status: 410, headers: page.headers });
  res.headers.set("Cache-Control", "no-store");
  return res;
}

async function peekPage(env: Env, here: URL, code: string, link: Link): Promise<Response> {
  const page = await env.ASSETS.fetch(new URL("/templates/peek", here));
  const dest = new URL(link.url);
  const text = (value: string) => ({
    element(el: Element) {
      el.setInnerContent(value); // escaped as text
    },
  });
  const rewritten = new HTMLRewriter()
    .on('[data-slot="code"]', text(code))
    .on('[data-slot="short"]', text(`${here.host}/${code}`))
    // hostname is punycode (xn--…), which is what we want: lookalike Unicode domains show their true form.
    .on('[data-slot="host"]', text(dest.hostname))
    .on('[data-slot="url"]', text(link.url))
    .on('[data-slot="age"]', text(age(link.created_at)))
    .on('a[data-slot="go"]', { element: (el) => void el.setAttribute("href", link.url) })
    .on("[data-code]", { element: (el) => void el.setAttribute("data-code", code) })
    .transform(page);
  const res = new Response(rewritten.body, rewritten);
  res.headers.set("Cache-Control", "no-store");
  return res;
}

function injectTurnstileKey(page: Response, siteKey: string): Response {
  return new HTMLRewriter()
    .on("head", {
      element(el) {
        el.append(`<meta name="turnstile-sitekey" content="${siteKey.replace(/[^\w-]/g, "")}">`, { html: true });
      },
    })
    .transform(page);
}

function age(createdAt: number): string {
  const seconds = Math.max(0, Date.now() / 1000 - createdAt);
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["year", 31536000], ["month", 2592000], ["week", 604800], ["day", 86400], ["hour", 3600], ["minute", 60],
  ];
  for (const [unit, size] of units) if (seconds >= size) return rtf.format(-Math.floor(seconds / size), unit);
  return "just now";
}

// ---------- plumbing ----------

const CSP = [
  "default-src 'self'",
  // challenges.cloudflare.com: Turnstile. cloudflareinsights.com: Cloudflare Web Analytics,
  // which the zone injects into HTML responses.
  "script-src 'self' https://challenges.cloudflare.com https://static.cloudflareinsights.com",
  "frame-src https://challenges.cloudflare.com",
  "img-src 'self' data:",
  "connect-src 'self' https://cloudflareinsights.com",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join("; ");

function withSecurityHeaders(res: Response, url: URL): Response {
  const out = new Response(res.body, res); // asset/redirect responses have immutable headers
  const h = out.headers;
  h.set("X-Content-Type-Options", "nosniff");
  h.set("Referrer-Policy", "strict-origin-when-cross-origin");
  if (url.protocol === "https:") h.set("Strict-Transport-Security", "max-age=31536000");
  if (h.get("Content-Type")?.startsWith("text/html")) h.set("Content-Security-Policy", CSP);
  if (url.pathname.startsWith("/fonts/")) h.set("Cache-Control", "public, max-age=31536000, immutable");
  return out;
}

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body = await request.json();
    return body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function methodNotAllowed(): Response {
  return json({ error: "Method not allowed" }, 405, { Allow: "POST" });
}

function json(data: unknown, status: number, headers: Record<string, string> = {}): Response {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store", ...headers } });
}
