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

export type BillingOffer = "standard" | "aiac" | "telegram";

/** Fine stagione sconto gruppo Telegram: 30/06/2027 23:59:59 Europe/Rome (CEST, UTC+2). */
export const TELEGRAM_OFFER_END_MS = Date.UTC(2027, 5, 30, 21, 59, 59);
export const TELEGRAM_OFFER_END_SECONDS = Math.floor(TELEGRAM_OFFER_END_MS / 1000);
export function normalizeBillingOffer(value: unknown): BillingOffer {
  return value === "aiac" || value === "telegram" ? value : "standard";
}

export interface StripeConfig {
  enabled: boolean;
  secretKey: string;
  priceId: string;
  aiacPromotionCodeId: string | null;
  aiacCouponId: string | null;
  telegramPromotionCodeId: string | null;
  telegramCouponId: string | null;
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
  // Sconto Telegram: coupon dedicato se configurato, altrimenti riusa lo
  // stesso coupon 10 EUR una tantum (9,99 sul prezzo 19,99). Nessuna
  // nuova variabile Render obbligatoria.
  const rawTelegramCoupon = clean(env.STRIPE_TELEGRAM_COUPON_ID).replace(/^['"]|['"]$/g, "");
  const telegramFromUrl = rawTelegramCoupon.match(/\/coupons\/([^/?#\s]+)/)?.[1] ?? rawTelegramCoupon;
  const telegramCouponId = (telegramFromUrl && !telegramFromUrl.startsWith("promo_") ? decodeURIComponent(telegramFromUrl) : null) ?? aiacCouponId;
  const telegramPromotionCodeId = clean(env.STRIPE_TELEGRAM_PROMOTION_CODE_ID) || (telegramFromUrl.startsWith("promo_") ? telegramFromUrl : null) || (!rawTelegramCoupon ? aiacPromotionCodeId : null);
  if (telegramCouponId && /\s/.test(telegramCouponId)) problems.push("telegram_coupon_id");
  return {
    enabled: problems.length === 0,
    secretKey,
    priceId,
    aiacPromotionCodeId,
    aiacCouponId,
    telegramPromotionCodeId,
    telegramCouponId,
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
      telegramCouponConfigured: !!(config.telegramCouponId || config.telegramPromotionCodeId),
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

export function validateDiscountCoupon(coupon: any): string[] {
  const problems: string[] = [];
  if (!coupon?.id) problems.push("coupon_not_found");
  if (coupon?.valid === false) problems.push("coupon_not_valid");
  if (coupon?.amount_off !== 1000) problems.push("coupon_amount_not_10_eur");
  if (String(coupon?.currency ?? "").toLowerCase() !== "eur") problems.push("coupon_currency_not_eur");
  if (coupon?.duration !== "once") problems.push("coupon_duration_not_once");
  return problems;
}

export const validateAiacCoupon = validateDiscountCoupon;

export async function stripeRequest(
  config: StripeConfig,
  method: "GET" | "POST" | "DELETE",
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

/**
 * Stati abbonamento Stripe. Terminali: `canceled` e `incomplete_expired`
 * (primo pagamento mai riuscito entro 23h: Stripe lo dichiara terminale,
 * nessuna fattura futura). Tutti gli altri — inclusi `incomplete` (può
 * ancora attivarsi col pagamento), `paused` (riattivabile), `past_due` e
 * `unpaid` (Stripe può ancora incassare/riprovare) — sono "bloccanti":
 * aprirci sopra un secondo checkout, o cancellare l'utente lasciandoli
 * vivi, rischia un doppio addebito. Uno stato sconosciuto/futuro è trattato
 * come bloccante per prudenza: meglio un 409/502 in più che un doppio pago.
 */
export const TERMINAL_STRIPE_SUBSCRIPTION_STATUSES = ["canceled", "incomplete_expired"] as const;
export const NON_TERMINAL_STRIPE_SUBSCRIPTION_STATUSES = [
  "active", "trialing", "past_due", "unpaid", "paused", "incomplete",
] as const;

export function isTerminalStripeSubscriptionStatus(status: string | null | undefined): boolean {
  return (TERMINAL_STRIPE_SUBSCRIPTION_STATUSES as readonly string[]).includes(status ?? "");
}

export function isBlockingStripeSubscription(subscription: any): boolean {
  return !!subscription?.id && !isTerminalStripeSubscriptionStatus(subscription?.status);
}

/**
 * Tra gli abbonamenti bloccanti di un cliente sceglie quello da
 * sincronizzare in locale: prima chi dà davvero accesso/incassa
 * (active/trialing), poi past_due/unpaid/paused, per ultimo incomplete
 * (mai attivato). Sincronizzare un incomplete recente sopra un active più
 * vecchio farebbe risultare scaduto un coach che sta pagando.
 */
export function pickBlockingStripeSubscription(subscriptions: any[]): any | null {
  const priority = NON_TERMINAL_STRIPE_SUBSCRIPTION_STATUSES as readonly string[];
  const blocking = (subscriptions ?? []).filter(isBlockingStripeSubscription);
  if (!blocking.length) return null;
  const rank = (s: any) => {
    const i = priority.indexOf(s?.status ?? "");
    return i === -1 ? priority.length : i;
  };
  return [...blocking].sort((a, b) => rank(a) - rank(b))[0];
}

/** Risorsa Stripe inesistente/già rimossa: 404 o code `resource_missing`. */
export function isStripeResourceMissing(err: unknown): boolean {
  return err instanceof StripeApiError && (err.status === 404 || err.code === "resource_missing");
}

/**
 * Tutti gli abbonamenti di un cliente (status=all: anche i cancellati,
 * così si distingue "mai abbonato" da "abbonamento finito"), paginando.
 * Se la lista non si può leggere per intero lancia: chi chiama non deve
 * decidere alla cieca (checkout o cancellazione utente).
 */
export async function listCustomerStripeSubscriptions(
  config: StripeConfig,
  customerId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<any[]> {
  const all: any[] = [];
  let startingAfter: string | null = null;
  // Tetto di sicurezza: 20 pagine × 100. Oltre, errore esplicito invece
  // di una lista parziale scambiata per completa.
  for (let page = 0; page < 20; page++) {
    const query = new URLSearchParams({ customer: customerId, status: "all", limit: "100" });
    if (startingAfter) query.set("starting_after", startingAfter);
    const result = await stripeRequest(config, "GET", `/subscriptions?${query.toString()}`, undefined, undefined, fetchImpl);
    const data = Array.isArray(result?.data) ? result.data : [];
    all.push(...data);
    if (!result?.has_more) return all;
    startingAfter = data[data.length - 1]?.id ?? null;
    if (!startingAfter) throw new Error("Lista abbonamenti Stripe incompleta");
  }
  throw new Error("Lista abbonamenti Stripe troppo lunga");
}

/**
 * Cancella subito un abbonamento (DELETE /subscriptions/:id).
 * Chiave di idempotenza stabile per abbonamento: un retry dopo una
 * risposta persa ripete la stessa cancellazione, non ne crea un'altra.
 * Se Stripe risponde con uno stato ancora non terminale è un errore:
 * chi chiama non deve dare la cancellazione per riuscita.
 */
export async function cancelStripeSubscription(
  config: StripeConfig,
  subscriptionId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<any> {
  const subscription = await stripeRequest(
    config,
    "DELETE",
    `/subscriptions/${encodeURIComponent(subscriptionId)}`,
    undefined,
    `coachboard-cancel-${subscriptionId}`,
    fetchImpl,
  );
  if (subscription?.status && !isTerminalStripeSubscriptionStatus(subscription.status)) {
    throw new Error(`Abbonamento Stripe non cancellato (stato ${subscription.status})`);
  }
  return subscription;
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
  const offer: BillingOffer = normalizeBillingOffer(user.billingOffer);
  const trialEnd =
    user.subscriptionStatus === "trial" && user.subscriptionExpiry && user.subscriptionExpiry > now + 5 * 60_000
      ? Math.floor(user.subscriptionExpiry / 1000)
      : undefined;

  const couponId = offer === "aiac" ? config.aiacCouponId : offer === "telegram" ? config.telegramCouponId : null;
  const promotionCodeId = offer === "aiac" ? config.aiacPromotionCodeId : offer === "telegram" ? config.telegramPromotionCodeId : null;
  const discounts = couponId
    ? [{ coupon: couponId }]
    : promotionCodeId
      ? [{ promotion_code: promotionCodeId }]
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
  const patch = subscriptionPatchInner(subscription, now);
  // Sconto Telegram: licenza mai oltre fine stagione, anche se il periodo
  // Stripe annuale finirebbe dopo. Il cancel_at Stripe viene imposto in sync.
  if (subscription?.metadata?.billing_offer === "telegram" && patch.subscriptionExpiry) {
    patch.subscriptionExpiry = Math.min(patch.subscriptionExpiry, TELEGRAM_OFFER_END_MS);
    if (now > TELEGRAM_OFFER_END_MS && patch.subscriptionStatus !== "expired") {
      patch.subscriptionStatus = "expired";
    }
  }
  return patch;
}

function subscriptionPatchInner(subscription: any, now = Date.now()): SubscriptionPatch {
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
