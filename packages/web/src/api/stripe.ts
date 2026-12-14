/**
 * Integrazione Stripe CoachBoard (Checkout + Customer Portal + webhook).
 *
 * Sicurezza operativa:
 * - disattivata di default: serve STRIPE_BILLING_ENABLED=true;
 * - nessuna chiave nel codice o nel frontend: solo variabili ambiente server;
 * - STRIPE_MODE (test|live), se impostata, deve coincidere con la chiave;
 * - il prezzo e la promozione AIAC sono decisi dal server tramite ID Stripe,
 *   mai dal browser;
 * - il webhook accetta solo eventi firmati e viene reso idempotente in index.ts.
 */

export type BillingOffer = "standard" | "aiac";

export interface StripeConfig {
  enabled: boolean;
  secretKey: string;
  priceId: string;
  aiacPromotionCodeId: string | null;
  aiacCouponId: string | null;
  webhookSecret: string;
  appBaseUrl: string;
  portalConfigurationId: string | null;
  mode: "test" | "live" | null;
  problems: string[];
}

function clean(value: string | undefined): string {
  // Render/iPhone possono incollare valori tra virgolette: normalizzali.
  let out = (value ?? "").replace(/^\uFEFF/, "").trim();
  while (out.length >= 2 && ((out.startsWith('"') && out.endsWith('"')) || (out.startsWith("'") && out.endsWith("'")))) {
    out = out.slice(1, -1).trim();
  }
  return out;
}

export function getStripeConfig(env: Record<string, string | undefined> = process.env): StripeConfig {
  const secretKey = clean(env.STRIPE_SECRET_KEY);
  const priceId = clean(env.STRIPE_PRICE_ID);
  const webhookSecret = clean(env.STRIPE_WEBHOOK_SECRET);
  const appBaseUrl = (clean(env.APP_BASE_URL) || "https://app.misterprolab.it").replace(/\/+$/, "");
  const requestedMode = clean(env.STRIPE_MODE).toLowerCase();
  const mode = /^(sk|rk)_test_/.test(secretKey)
    ? "test"
    : /^(sk|rk)_live_/.test(secretKey)
      ? "live"
      : null;

  const problems: string[] = [];
  if (clean(env.STRIPE_BILLING_ENABLED).toLowerCase() !== "true") problems.push("disabled");
  if (!secretKey || !mode) problems.push("secret_key");
  if (!priceId.startsWith("price_")) problems.push("price_id");
  if (!webhookSecret.startsWith("whsec_")) problems.push("webhook_secret");
  if (!/^https:\/\//i.test(appBaseUrl) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(appBaseUrl)) {
    problems.push("app_base_url");
  }
  if (requestedMode && requestedMode !== "test" && requestedMode !== "live") problems.push("mode");
  if (requestedMode && mode && requestedMode !== mode) problems.push("mode_mismatch");

  const rawCoupon = clean(env.STRIPE_AIAC_COUPON_ID).replace(/^['"]|['"]$/g, "");
  const couponFromUrl = rawCoupon.match(/\/coupons\/([^/?#\s]+)/)?.[1] ?? rawCoupon;
  const aiacCouponId = couponFromUrl && !couponFromUrl.startsWith("promo_") ? decodeURIComponent(couponFromUrl) : null;
  const aiacPromotionCodeId = clean(env.STRIPE_AIAC_PROMOTION_CODE_ID) || (couponFromUrl.startsWith("promo_") ? couponFromUrl : null);
  if (aiacCouponId && /\s/.test(aiacCouponId)) problems.push("aiac_coupon_id");
  return {
    enabled: problems.length === 0,
    secretKey,
    priceId,
    aiacPromotionCodeId,
    aiacCouponId,
    webhookSecret,
    appBaseUrl,
    portalConfigurationId: clean(env.STRIPE_PORTAL_CONFIGURATION_ID) || null,
    mode,
    problems,
  };
}

/**
 * Diagnostica sicura per admin: solo esiti e categorie di prefisso,
 * mai valori o frammenti di chiavi/segreti.
 */
export function stripeConfigDiagnostic(env: Record<string, string | undefined> = process.env) {
  const config = getStripeConfig(env);
  const secretKey = clean(env.STRIPE_SECRET_KEY);
  const priceId = clean(env.STRIPE_PRICE_ID);
  const webhookSecret = clean(env.STRIPE_WEBHOOK_SECRET);
  const kind = (value: string, prefixes: string[]) =>
    !value ? "missing" : prefixes.find((prefix) => value.startsWith(prefix)) ?? "invalid";
  return {
    enabled: config.enabled,
    mode: config.mode,
    requestedMode: clean(env.STRIPE_MODE).toLowerCase() || null,
    problems: config.problems,
    checks: {
      billingEnabledFlag: clean(env.STRIPE_BILLING_ENABLED).toLowerCase() === "true",
      secretKeyKind: kind(secretKey, ["rk_live_", "sk_live_", "rk_test_", "sk_test_"]),
      priceIdKind: kind(priceId, ["price_", "prod_"]),
      webhookSecretKind: kind(webhookSecret, ["whsec_", "we_"]),
      aiacCouponConfigured: !!(config.aiacCouponId || config.aiacPromotionCodeId),
      portalConfigured: !!config.portalConfigurationId,
      appBaseUrlValid: !config.problems.includes("app_base_url"),
    },
  };
}

/** Codifica i parametri nel formato form annidato richiesto da Stripe. */
export function encodeStripeParams(value: unknown, prefix = "", out = new URLSearchParams()): URLSearchParams {
  if (value === undefined || value === null || value === "") return out;
  if (Array.isArray(value)) {
    value.forEach((item, index) => encodeStripeParams(item, `${prefix}[${index}]`, out));
    return out;
  }
  if (typeof value === "object") {
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      encodeStripeParams(item, prefix ? `${prefix}[${key}]` : key, out);
    }
    return out;
  }
  out.append(prefix, String(value));
  return out;
}

export class StripeApiError extends Error {
  status: number;
  code: string | null;
  param: string | null;
  type: string | null;
  requestId: string | null;
  constructor(message: string, status: number, code: string | null = null, param: string | null = null, type: string | null = null, requestId: string | null = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.param = param;
    this.type = type;
    this.requestId = requestId;
  }
  diagnostic() {
    return { stripeStatus: this.status, stripeCode: this.code, stripeParam: this.param, stripeType: this.type, stripeMessage: this.message, stripeRequestId: this.requestId };
  }
}

export function stripeDiagnostic(err: unknown) {
  return err instanceof StripeApiError ? err.diagnostic() : { stripeMessage: err instanceof Error ? err.message : String(err) };
}

export function validateAiacCoupon(coupon: any): string[] {
  const problems: string[] = [];
  if (!coupon?.id) problems.push("coupon_not_found");
  if (coupon?.valid === false) problems.push("coupon_not_valid");
  if (coupon?.amount_off !== 1000) problems.push("coupon_amount_not_10_eur");
  if (String(coupon?.currency ?? "").toLowerCase() !== "eur") problems.push("coupon_currency_not_eur");
  if (coupon?.duration !== "once") problems.push("coupon_duration_not_once");
  return problems;
}

export async function stripeRequest(
  config: StripeConfig,
  method: "GET" | "POST",
  path: string,
  params?: Record<string, unknown>,
  idempotencyKey?: string,
  fetchImpl: typeof fetch = fetch,
): Promise<any> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${config.secretKey}`,
    "Stripe-Version": "2025-06-30.basil",
  };
  let body: string | undefined;
  if (method === "POST") {
    headers["Content-Type"] = "application/x-www-form-urlencoded";
    body = encodeStripeParams(params ?? {}).toString();
  }
  if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;

  const res = await fetchImpl(`https://api.stripe.com/v1${path}`, { method, headers, body });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = data?.error?.message ?? "Stripe non ha completato la richiesta";
    throw new StripeApiError(message, res.status, data?.error?.code ?? null, data?.error?.param ?? null, data?.error?.type ?? null, res.headers.get("request-id"));
  }
  return data;
}

export interface CheckoutUser {
  id: string;
  email: string;
  name?: string | null;
  subscriptionStatus: string;
  subscriptionExpiry: number | null;
  billingOffer: string | null;
  stripeCustomerId: string | null;
}

export function buildCheckoutParams(config: StripeConfig, user: CheckoutUser, customerId: string, now = Date.now()) {
  const offer: BillingOffer = user.billingOffer === "aiac" ? "aiac" : "standard";
  const trialEnd =
    user.subscriptionStatus === "trial" && user.subscriptionExpiry && user.subscriptionExpiry > now + 5 * 60_000
      ? Math.floor(user.subscriptionExpiry / 1000)
      : undefined;

  const discounts = offer === "aiac" && config.aiacCouponId
    ? [{ coupon: config.aiacCouponId }]
    : offer === "aiac" && config.aiacPromotionCodeId
      ? [{ promotion_code: config.aiacPromotionCodeId }]
      : undefined;

  return {
    mode: "subscription",
    customer: customerId,
    client_reference_id: user.id,
    locale: "it",
    // Prezzo sempre in EUR: niente conversione/adaptive pricing in USD.
    adaptive_pricing: { enabled: false },
    payment_method_collection: "always",
    // Stripe rifiuta allow_promotion_codes insieme a discounts, anche se false.
    ...(discounts ? { discounts } : { allow_promotion_codes: false }),
    line_items: [{ price: config.priceId, quantity: 1 }],
    metadata: { coachboard_user_id: user.id, billing_offer: offer },
    subscription_data: {
      metadata: { coachboard_user_id: user.id, billing_offer: offer },
      ...(trialEnd ? { trial_end: trialEnd } : {}),
    },
    success_url: `${config.appBaseUrl}/?billing=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${config.appBaseUrl}/?billing=cancelled`,
  };
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Verifica la firma Stripe-Signature sul corpo grezzo, senza dipendenze esterne. */
export async function verifyStripeSignature(
  payload: string,
  signatureHeader: string | null,
  webhookSecret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
  toleranceSeconds = 300,
): Promise<boolean> {
  if (!signatureHeader || !webhookSecret) return false;
  const parts = Object.fromEntries(
    signatureHeader.split(",").map((part) => {
      const [key, ...rest] = part.trim().split("=");
      return [key, rest.join("=")];
    }),
  );
  const timestamp = Number(parts.t);
  const signatures = signatureHeader
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.startsWith("v1="))
    .map((part) => part.slice(3));
  if (!Number.isFinite(timestamp) || signatures.length === 0) return false;
  if (Math.abs(nowSeconds - timestamp) > toleranceSeconds) return false;

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(webhookSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${timestamp}.${payload}`));
  const expected = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return signatures.some((signature) => timingSafeEqual(signature, expected));
}

export interface SubscriptionPatch {
  subscriptionStatus: "trial" | "active" | "expired";
  subscriptionExpiry: number | null;
  stripeSubscriptionStatus: string;
  billingCancelAtPeriodEnd: boolean;
}

function secondsToMs(value: unknown): number | null {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) && n > 0 ? n * 1000 : null;
}

/**
 * Traduce lo stato Stripe nello stato CoachBoard.
 * past_due/unpaid mantengono l'accesso fino a fine periodo già pagato;
 * la scadenza CoachBoard resta quindi la data che governa la sola lettura.
 */
export function subscriptionPatch(subscription: any, now = Date.now()): SubscriptionPatch {
  const rawStatus = String(subscription?.status ?? "unknown");
  const itemPeriodEnd = subscription?.items?.data?.[0]?.current_period_end;
  const periodEnd = secondsToMs(subscription?.current_period_end ?? itemPeriodEnd);
  const trialEnd = secondsToMs(subscription?.trial_end);
  const endedAt = secondsToMs(subscription?.ended_at ?? subscription?.canceled_at);
  const cancelAt = secondsToMs(subscription?.cancel_at);
  // Flexible billing (nuove API): disdetta = cancel_at valorizzato,
  // cancel_at_period_end può restare false.
  const cancelAtPeriodEnd = subscription?.cancel_at_period_end === true || (!!cancelAt && cancelAt > now);

  if (rawStatus === "trialing") {
    return {
      subscriptionStatus: "trial",
      subscriptionExpiry: trialEnd ?? periodEnd,
      stripeSubscriptionStatus: rawStatus,
      billingCancelAtPeriodEnd: cancelAtPeriodEnd,
    };
  }
  if (rawStatus === "active") {
    return {
      subscriptionStatus: "active",
      subscriptionExpiry: periodEnd,
      stripeSubscriptionStatus: rawStatus,
      billingCancelAtPeriodEnd: cancelAtPeriodEnd,
    };
  }
  if (rawStatus === "past_due" || rawStatus === "unpaid") {
    const stillCovered = !!periodEnd && periodEnd > now;
    return {
      subscriptionStatus: stillCovered ? "active" : "expired",
      subscriptionExpiry: periodEnd ?? now,
      stripeSubscriptionStatus: rawStatus,
      billingCancelAtPeriodEnd: cancelAtPeriodEnd,
    };
  }
  if (rawStatus === "canceled" || rawStatus === "incomplete_expired") {
    return {
      subscriptionStatus: "expired",
      subscriptionExpiry: endedAt ?? periodEnd ?? now,
      stripeSubscriptionStatus: rawStatus,
      billingCancelAtPeriodEnd: false,
    };
  }
  // incomplete e stati futuri: non concedere accesso nuovo sulla sola creazione.
  return {
    subscriptionStatus: "expired",
    subscriptionExpiry: periodEnd ?? now,
    stripeSubscriptionStatus: rawStatus,
    billingCancelAtPeriodEnd: cancelAtPeriodEnd,
  };
}
