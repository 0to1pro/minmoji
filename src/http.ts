import type { TurnstileConfig } from "./safety";

export async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body = await request.json();
    return body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function methodNotAllowed(allow = "POST"): Response {
  return json({ error: "Method not allowed" }, 405, { Allow: allow });
}

export function json(data: unknown, status: number, headers: Record<string, string> = {}): Response {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

export function clientIp(request: Request): string | null {
  return request.headers.get("CF-Connecting-IP");
}

export function turnstileConfig(env: Env): TurnstileConfig {
  return {
    siteKey: env.TURNSTILE_SITE_KEY,
    secret: env.TURNSTILE_SECRET_KEY,
    hostnames: env.TURNSTILE_HOSTNAMES.split(",").map((h) => h.trim()).filter(Boolean),
  };
}
