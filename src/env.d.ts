// Secrets aren't in wrangler.jsonc, so `wrangler types` doesn't know about them.
interface Env {
  /** Turnstile secret. When unset, link creation doesn't require a Turnstile token. */
  TURNSTILE_SECRET_KEY?: string;
}
