import { describe, expect, test } from "bun:test";
import {
  buildCheckoutParams,
  cancelStripeSubscription,
  encodeStripeParams,
  getStripeConfig,
  isBlockingStripeSubscription,
  isStripeResourceMissing,
  isTerminalStripeSubscriptionStatus,
  listCustomerStripeSubscriptions,
  pickBlockingStripeSubscription,
  stripeConfigDiagnostic,
  stripeDiagnostic,
  StripeApiError,
  subscriptionPatch,
  TELEGRAM_OFFER_END_MS,
  TELEGRAM_OFFER_END_SECONDS,
  validateAiacCoupon,
  verifyStripeSignature,
} from "../src/api/stripe";

const baseEnv = {
  STRIPE_BILLING_ENABLED: "true",
  STRIPE_MODE: "test",
  STRIPE_SECRET_KEY: "sk_test_example",
  STRIPE_PRICE_ID: "price_annual",
  STRIPE_AIAC_COUPON_ID: "coupon_aiac",
  STRIPE_WEBHOOK_SECRET: "whsec_example",
  APP_BASE_URL: "https://app.misterprolab.it",
};

describe("configurazione Stripe", () => {
  test("disattivata di default e con chiavi mancanti", () => {
    expect(getStripeConfig({}).enabled).toBe(false);
    expect(getStripeConfig({ STRIPE_BILLING_ENABLED: "true" }).enabled).toBe(false);
  });

  test("rifiuta mismatch test/live", () => {
    const config = getStripeConfig({ ...baseEnv, STRIPE_MODE: "live" });
    expect(config.enabled).toBe(false);
    expect(config.problems).toContain("mode_mismatch");
  });

  test("normalizza coupon URL/promo e rifiuta nome con spazi", () => {
    expect(getStripeConfig({ ...baseEnv, STRIPE_AIAC_COUPON_ID: "https://dashboard.stripe.com/test/coupons/abc123" }).aiacCouponId).toBe("abc123");
    const promo = getStripeConfig({ ...baseEnv, STRIPE_AIAC_COUPON_ID: "promo_123" });
    expect(promo.aiacCouponId).toBeNull(); expect(promo.aiacPromotionCodeId).toBe("promo_123");
    expect(getStripeConfig({ ...baseEnv, STRIPE_AIAC_COUPON_ID: "Sconto AIAC primo anno" }).problems).toContain("aiac_coupon_id");
  });

  test("valida coupon AIAC 10 EUR una tantum e diagnostica Stripe", () => {
    expect(validateAiacCoupon({ id: "c1", valid: true, amount_off: 1000, currency: "eur", duration: "once" })).toEqual([]);
    expect(validateAiacCoupon({ id: "c1", valid: true, amount_off: 500, currency: "usd", duration: "forever" })).toContain("coupon_amount_not_10_eur");
    const d = stripeDiagnostic(new StripeApiError("No such coupon", 404, "resource_missing", "discounts[0][coupon]", "invalid_request_error", "req_1"));
    expect(d.stripeCode).toBe("resource_missing"); expect(d.stripeParam).toContain("coupon");
  });

  test("diagnostica admin senza segreti e normalizza virgolette", () => {
    const d = stripeConfigDiagnostic({ ...baseEnv, STRIPE_BILLING_ENABLED: '"true"', STRIPE_SECRET_KEY: '"sk_test_super_secret_value"' });
    expect(d.enabled).toBe(true);
    expect(d.checks.secretKeyKind).toBe("sk_test_");
    expect(JSON.stringify(d)).not.toContain("super_secret");
    const bad = stripeConfigDiagnostic({ ...baseEnv, STRIPE_PRICE_ID: "prod_123", STRIPE_WEBHOOK_SECRET: "we_123" });
    expect(bad.problems).toContain("price_id");
    expect(bad.problems).toContain("webhook_secret");
    expect(bad.checks.priceIdKind).toBe("prod_");
    expect(bad.checks.webhookSecretKind).toBe("we_");
  });

  test("accetta configurazione test completa", () => {
    const config = getStripeConfig(baseEnv);
    expect(config.enabled).toBe(true);
    expect(config.mode).toBe("test");
  });
});

describe("checkout CoachBoard", () => {
  test("AIAC: promozione server-side e primo addebito a fine trial", () => {
    const config = getStripeConfig(baseEnv);
    const now = Date.UTC(2026, 11, 14);
    const expiry = now + 15 * 24 * 60 * 60 * 1000;
    const params: any = buildCheckoutParams(config, {
      id: "user-1",
      email: "coach@test.it",
      subscriptionStatus: "trial",
      subscriptionExpiry: expiry,
      billingOffer: "aiac",
      stripeCustomerId: "cus_1",
    }, "cus_1", now);
    expect(params.mode).toBe("subscription");
    expect(params.line_items[0].price).toBe("price_annual");
    expect(params.discounts[0].coupon).toBe("coupon_aiac");
    expect(params.adaptive_pricing).toEqual({ enabled: false });
    // Stripe rifiuta allow_promotion_codes insieme a discounts, anche se false.
    expect(params.allow_promotion_codes).toBeUndefined();
    expect(params.subscription_data.trial_end).toBe(Math.floor(expiry / 1000));
    expect(params.client_reference_id).toBe("user-1");
  });

  test("Telegram: coupon 10 EUR, metadata offerta, scadenza cappata 30/06/2027", () => {
    const config = getStripeConfig(baseEnv); // riusa coupon AIAC se dedicato assente
    expect(config.telegramCouponId).toBe("coupon_aiac");
    const now = Date.UTC(2026, 11, 18);
    const expiry = now + 15 * 24 * 60 * 60 * 1000;
    const params: any = buildCheckoutParams(config, {
      id: "user-tg", email: "tg@test.it", subscriptionStatus: "trial",
      subscriptionExpiry: expiry, billingOffer: "telegram", stripeCustomerId: "cus_tg",
    }, "cus_tg", now);
    expect(params.discounts[0].coupon).toBe("coupon_aiac");
    expect(params.metadata.billing_offer).toBe("telegram");
    expect(params.subscription_data.metadata.billing_offer).toBe("telegram");
    expect(params.subscription_data.trial_end).toBe(Math.floor(expiry / 1000));
    // 30/06/2027 23:59:59 Europe/Rome = 21:59:59 UTC
    expect(new Date(TELEGRAM_OFFER_END_MS).toISOString()).toBe("2027-06-30T21:59:59.000Z");
    expect(TELEGRAM_OFFER_END_SECONDS).toBe(Math.floor(TELEGRAM_OFFER_END_MS / 1000));
    const patch = subscriptionPatch({
      status: "active", metadata: { billing_offer: "telegram" },
      items: { data: [{ current_period_end: Math.floor(Date.UTC(2028, 0, 1) / 1000) }] },
    }, now);
    expect(patch.subscriptionStatus).toBe("active");
    expect(patch.subscriptionExpiry).toBe(TELEGRAM_OFFER_END_MS);
    const after = subscriptionPatch({
      status: "active", metadata: { billing_offer: "telegram" },
      items: { data: [{ current_period_end: Math.floor(Date.UTC(2028, 0, 1) / 1000) }] },
    }, TELEGRAM_OFFER_END_MS + 1000);
    expect(after.subscriptionStatus).toBe("expired");
  });

  test("standard scaduto: nessuna promozione e nessun trial", () => {
    const config = getStripeConfig(baseEnv);
    const params: any = buildCheckoutParams(config, {
      id: "user-2",
      email: "coach2@test.it",
      subscriptionStatus: "expired",
      subscriptionExpiry: Date.now() - 1000,
      billingOffer: "standard",
      stripeCustomerId: "cus_2",
    }, "cus_2");
    expect(params.discounts).toBeUndefined();
    expect(params.adaptive_pricing).toEqual({ enabled: false });
    expect(params.allow_promotion_codes).toBe(false);
    expect(params.subscription_data.trial_end).toBeUndefined();
  });

  test("codifica form annidata Stripe", () => {
    const encoded = encodeStripeParams({
      line_items: [{ price: "price_1", quantity: 1 }],
      adaptive_pricing: { enabled: false },
    }).toString();
    expect(decodeURIComponent(encoded)).toContain("line_items[0][price]=price_1");
    expect(decodeURIComponent(encoded)).toContain("adaptive_pricing[enabled]=false");
  });
});

describe("stati abbonamento", () => {
  test("active usa current_period_end anche negli item", () => {
    const patch = subscriptionPatch({
      status: "active",
      cancel_at_period_end: true,
      items: { data: [{ current_period_end: 2_000_000_000 }] },
    });
    expect(patch.subscriptionStatus).toBe("active");
    expect(patch.subscriptionExpiry).toBe(2_000_000_000_000);
    expect(patch.billingCancelAtPeriodEnd).toBe(true);
  });

  test("flexible billing: cancel_at futuro = disdetta a fine periodo", () => {
    const now = 1_700_000_000_000;
    const patch = subscriptionPatch({ status: "trialing", cancel_at_period_end: false, cancel_at: 1_800_000_000, trial_end: 1_800_000_000 }, now);
    expect(patch.billingCancelAtPeriodEnd).toBe(true);
  });

  test("past_due mantiene accesso fino a fine periodo pagato", () => {
    const now = 1_700_000_000_000;
    const patch = subscriptionPatch({ status: "past_due", current_period_end: 1_800_000_000 }, now);
    expect(patch.subscriptionStatus).toBe("active");
    expect(patch.stripeSubscriptionStatus).toBe("past_due");
  });

  test("canceled e incomplete non concedono accesso", () => {
    expect(subscriptionPatch({ status: "canceled", ended_at: 1_700_000_000 }).subscriptionStatus).toBe("expired");
    expect(subscriptionPatch({ status: "incomplete" }).subscriptionStatus).toBe("expired");
  });
});

describe("firma webhook", () => {
  test("accetta firma valida e rifiuta payload alterato", async () => {
    const payload = JSON.stringify({ id: "evt_1", type: "invoice.paid" });
    const timestamp = 1_800_000_000;
    const secret = "whsec_test";
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${timestamp}.${payload}`));
    const signature = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
    const header = `t=${timestamp},v1=${signature}`;
    expect(await verifyStripeSignature(payload, header, secret, timestamp)).toBe(true);
    expect(await verifyStripeSignature(`${payload} `, header, secret, timestamp)).toBe(false);
    expect(await verifyStripeSignature(payload, header, secret, timestamp + 301)).toBe(false);
  });
});

describe("guard anti doppio checkout / cancellazione coach", () => {
  test("terminali solo canceled e incomplete_expired; gli altri bloccano", () => {
    expect(isTerminalStripeSubscriptionStatus("canceled")).toBe(true);
    // incomplete_expired è terminale per Stripe: nessuna fattura futura,
    // quindi non deve bloccare un nuovo checkout.
    expect(isTerminalStripeSubscriptionStatus("incomplete_expired")).toBe(true);
    for (const status of ["active", "trialing", "past_due", "unpaid", "paused", "incomplete"]) {
      expect(isTerminalStripeSubscriptionStatus(status)).toBe(false);
      expect(isBlockingStripeSubscription({ id: "sub_1", status })).toBe(true);
    }
    expect(isBlockingStripeSubscription({ id: "sub_1", status: "canceled" })).toBe(false);
    expect(isBlockingStripeSubscription({ id: "sub_1", status: "incomplete_expired" })).toBe(false);
    // Stato sconosciuto/futuro: bloccante per prudenza.
    expect(isBlockingStripeSubscription({ id: "sub_1", status: "stato_futuro" })).toBe(true);
    expect(isBlockingStripeSubscription({ status: "active" })).toBe(false);
    expect(isBlockingStripeSubscription(null)).toBe(false);
  });

  test("pickBlocking: active vince su incomplete recente, terminali ignorati", () => {
    const picked = pickBlockingStripeSubscription([
      { id: "sub_new_incomplete", status: "incomplete" },
      { id: "sub_old_canceled", status: "canceled" },
      { id: "sub_active", status: "active" },
    ]);
    expect(picked.id).toBe("sub_active");
    expect(pickBlockingStripeSubscription([
      { id: "sub_1", status: "canceled" },
      { id: "sub_2", status: "incomplete_expired" },
    ])).toBeNull();
    expect(pickBlockingStripeSubscription([])).toBeNull();
  });

  test("resource_missing riconosciuto da 404 o code, non da altri errori", () => {
    expect(isStripeResourceMissing(new StripeApiError("No such subscription", 404, "resource_missing"))).toBe(true);
    expect(isStripeResourceMissing(new StripeApiError("gone", 400, "resource_missing"))).toBe(true);
    expect(isStripeResourceMissing(new StripeApiError("boom", 500, "api_error"))).toBe(false);
    expect(isStripeResourceMissing(new Error("rete"))).toBe(false);
  });

  test("lista abbonamenti cliente: status=all e paginazione completa", async () => {
    const config = getStripeConfig(baseEnv);
    const urls: string[] = [];
    const fakeFetch = (async (url: string) => {
      urls.push(String(url));
      const page2 = String(url).includes("starting_after=sub_100");
      return new Response(JSON.stringify(page2
        ? { data: [{ id: "sub_101", status: "active" }], has_more: false }
        : { data: [{ id: "sub_100", status: "canceled" }], has_more: true }),
        { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    const subs = await listCustomerStripeSubscriptions(config, "cus_1", fakeFetch);
    expect(subs.map((s: any) => s.id)).toEqual(["sub_100", "sub_101"]);
    expect(urls[0]).toContain("/subscriptions?");
    expect(urls[0]).toContain("customer=cus_1");
    expect(urls[0]).toContain("status=all");
    expect(urls[1]).toContain("starting_after=sub_100");
  });

  test("lista abbonamenti: errore Stripe propagato, niente lista parziale", async () => {
    const config = getStripeConfig(baseEnv);
    const fakeFetch = (async () => new Response(
      JSON.stringify({ error: { message: "boom", code: "api_error" } }),
      { status: 500, headers: { "content-type": "application/json" } },
    )) as typeof fetch;
    await expect(listCustomerStripeSubscriptions(config, "cus_1", fakeFetch)).rejects.toThrow("boom");
  });

  test("cancellazione: DELETE /subscriptions/:id con idempotenza stabile", async () => {
    const config = getStripeConfig(baseEnv);
    const calls: any[] = [];
    const fakeFetch = (async (url: string, init: any) => {
      calls.push({ url: String(url), init });
      return new Response(JSON.stringify({ id: "sub_1", status: "canceled" }),
        { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    const result = await cancelStripeSubscription(config, "sub_1", fakeFetch);
    expect(result.status).toBe("canceled");
    expect(calls[0].init.method).toBe("DELETE");
    expect(calls[0].url).toBe("https://api.stripe.com/v1/subscriptions/sub_1");
    expect(calls[0].init.headers["Idempotency-Key"]).toBe("coachboard-cancel-sub_1");
  });

  test("cancellazione: risposta ancora non terminale = errore", async () => {
    const config = getStripeConfig(baseEnv);
    const fakeFetch = (async () => new Response(
      JSON.stringify({ id: "sub_1", status: "active" }),
      { status: 200, headers: { "content-type": "application/json" } },
    )) as typeof fetch;
    await expect(cancelStripeSubscription(config, "sub_1", fakeFetch)).rejects.toThrow("non cancellato");
  });
});
