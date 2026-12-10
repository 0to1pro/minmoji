// Secrets aren't in wrangler.jsonc, so `wrangler types` doesn't know about them.
interface Env {
  /** Turnstile secret. When unset, link creation doesn't require a Turnstile token. */
  TURNSTILE_SECRET_KEY?: string;
  /** Stripe API key (sk_live_… or a restricted rk_…). The shop is closed without it. */
  STRIPE_SECRET_KEY?: string;
  /** Signing secret (whsec_…) of the /api/stripe/webhook endpoint. The shop is closed without it. */
  STRIPE_WEBHOOK_SECRET?: string;
  /** Tests only: talk to a fake Stripe instead of api.stripe.com. */
  STRIPE_API_BASE?: string;
}
