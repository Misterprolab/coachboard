import { Platform } from "react-native";
import { showAlert } from "./alert";
import { authHeaders, getBillingOffer } from "./authStore";

async function requestBillingUrl(path: "/billing/checkout" | "/billing/portal"): Promise<{ url?: string; code?: string; error?: string }> {
  const res = await fetch(`/api${path}`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) return { code: data.code, error: data.error ?? "Pagamento non disponibile" };
  return { url: data.url };
}

/**
 * Apre Stripe Checkout. Se esiste già un abbonamento Stripe, passa al
 * Customer Portal (carta, fatture, disdetta) invece di crearne un secondo.
 */
export async function openStripeBilling(): Promise<void> {
  if (Platform.OS !== "web" || typeof window === "undefined") return;
  try {
    let result = await requestBillingUrl("/billing/checkout");
    if (result.code === "use_portal") result = await requestBillingUrl("/billing/portal");
    if (!result.url) throw new Error(result.error ?? "Pagamento non disponibile");
    window.location.href = result.url;
  } catch (err) {
    showAlert(
      "Pagamenti CoachBoard",
      err instanceof Error ? err.message : "Non riesco ad aprire Stripe. Riprova tra qualche minuto.",
    );
  }
}

export function billingPriceLabel(): string {
  // Spazi unificatori: cifra e simbolo € non devono mai separarsi a capo.
  const offer = getBillingOffer();
  if (offer === "aiac") return "Primo anno AIAC 9,99\u00a0€ · poi 19,99\u00a0€/anno";
  if (offer === "telegram") return "9,99\u00a0€ fino al 30 giugno 2027 · poi 19,99\u00a0€/anno";
  return "19,99\u00a0€/anno";
}
