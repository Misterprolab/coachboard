/**
 * Auth store — JWT token management for web platform.
 * Uses localStorage on web, no-op on native (native uses local SQLite, no auth needed).
 */
import { Platform } from "react-native";
import { showToast } from "./toastStore";
import { useI18n } from "./i18n";

const TOKEN_KEY = "cb_auth_token";
const ROLE_KEY = "cb_auth_role";
const EMAIL_KEY = "cb_auth_email";
const SUB_EXPIRED_KEY = "cb_sub_expired";
const SUB_EXPIRY_KEY = "cb_sub_expiry";
const SUB_STATUS_KEY = "cb_sub_status";
const SUB_EXPIRED_KIND_KEY = "cb_sub_expired_kind";
const MUST_CHANGE_KEY = "cb_must_change_password";
const BILLING_ENABLED_KEY = "cb_billing_enabled";
const BILLING_OFFER_KEY = "cb_billing_offer";

export function getToken(): string | null {
  if (Platform.OS !== "web") return null;
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
}

export function getRole(): string | null {
  if (Platform.OS !== "web") return null;
  try { return localStorage.getItem(ROLE_KEY); } catch { return null; }
}

export function isStaffRole(role: string | null | undefined): boolean {
  return role === "admin" || role === "superadmin";
}

export function isSuperAdminRole(role: string | null | undefined): boolean {
  return role === "superadmin";
}

export function getEmail(): string | null {
  if (Platform.OS !== "web") return null;
  try { return localStorage.getItem(EMAIL_KEY); } catch { return null; }
}

export function setAuth(
  token: string,
  role: string,
  email: string,
  opts?: { subscriptionExpired?: boolean; subscriptionExpiredKind?: string | null; subscriptionExpiry?: number | null; subscriptionStatus?: string; mustChangePassword?: boolean; billingEnabled?: boolean; billingOffer?: string }
) {
  if (Platform.OS !== "web") return;
  try {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(ROLE_KEY, role);
    localStorage.setItem(EMAIL_KEY, email);
    localStorage.setItem(MUST_CHANGE_KEY, opts?.mustChangePassword ? "1" : "0");
    localStorage.setItem(SUB_EXPIRED_KEY, opts?.subscriptionExpired ? "1" : "0");
    localStorage.setItem(SUB_STATUS_KEY, opts?.subscriptionStatus ?? "trial");
    if (opts?.subscriptionExpiredKind) localStorage.setItem(SUB_EXPIRED_KIND_KEY, opts.subscriptionExpiredKind); else localStorage.removeItem(SUB_EXPIRED_KIND_KEY);
    localStorage.setItem(BILLING_ENABLED_KEY, opts?.billingEnabled ? "1" : "0");
    localStorage.setItem(BILLING_OFFER_KEY, opts?.billingOffer === "aiac" || opts?.billingOffer === "telegram" ? opts.billingOffer : "standard");
    if (opts?.subscriptionExpiry != null) {
      localStorage.setItem(SUB_EXPIRY_KEY, String(opts.subscriptionExpiry));
    } else {
      localStorage.removeItem(SUB_EXPIRY_KEY);
    }
  } catch {}
}

export function isSubscriptionExpired(): boolean {
  if (Platform.OS !== "web") return false;
  try { return localStorage.getItem(SUB_EXPIRED_KEY) === "1"; } catch { return false; }
}

export function getSubscriptionExpiry(): number | null {
  if (Platform.OS !== "web") return null;
  try {
    const v = localStorage.getItem(SUB_EXPIRY_KEY);
    return v ? Number(v) : null;
  } catch { return null; }
}

export function getSubscriptionExpiredKind(): string | null {
  if (Platform.OS !== "web") return null;
  try { return localStorage.getItem(SUB_EXPIRED_KIND_KEY); } catch { return null; }
}

export function getSubscriptionStatus(): string {
  if (Platform.OS !== "web") return "active";
  try { return localStorage.getItem(SUB_STATUS_KEY) ?? "trial"; } catch { return "trial"; }
}

export function isBillingEnabled(): boolean {
  if (Platform.OS !== "web") return false;
  try { return localStorage.getItem(BILLING_ENABLED_KEY) === "1"; } catch { return false; }
}

export function getBillingOffer(): string {
  if (Platform.OS !== "web") return "standard";
  try { return localStorage.getItem(BILLING_OFFER_KEY) ?? "standard"; } catch { return "standard"; }
}

export function mustChangePassword(): boolean {
  if (Platform.OS !== "web") return false;
  try { return localStorage.getItem(MUST_CHANGE_KEY) === "1"; } catch { return false; }
}

export function setMustChangePassword(v: boolean) {
  if (Platform.OS !== "web") return;
  try { localStorage.setItem(MUST_CHANGE_KEY, v ? "1" : "0"); } catch {}
}

export function clearAuthIfToken(token: string | null | undefined): boolean {
  // Una richiesta partita con la vecchia sessione non deve cancellare un
  // login più recente completato mentre era in retry durante un deploy.
  if (!token || getToken() !== token) return false;
  clearAuth();
  return true;
}

export function clearAuth() {
  if (Platform.OS !== "web") return;
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(ROLE_KEY);
    localStorage.removeItem(EMAIL_KEY);
    localStorage.removeItem(SUB_EXPIRED_KEY);
    localStorage.removeItem(SUB_EXPIRY_KEY);
    localStorage.removeItem(SUB_STATUS_KEY);
    localStorage.removeItem(SUB_EXPIRED_KIND_KEY);
    localStorage.removeItem(MUST_CHANGE_KEY);
    localStorage.removeItem(BILLING_ENABLED_KEY);
    localStorage.removeItem(BILLING_OFFER_KEY);
  } catch {}
}

export function isLoggedIn(): boolean {
  return !!getToken();
}

export function authHeaders(): Record<string, string> {
  const token = getToken();
  return token ? { Authorization: `Bearer ${token}`, "Content-Type": "application/json" } : { "Content-Type": "application/json" };
}

// Base URL for API calls — on web, use relative path
export const API_BASE = "";

// ─── Chiamate API resilienti ──────────────────────────────────────────────────
// Timeout per tentativo: il server può impiegare qualche secondo a "svegliarsi"
// dopo un periodo di inattività (cold start). In quel caso riproviamo da soli
// invece di lasciare l'app bloccata su uno spinner infinito o su un errore.
const REQUEST_TIMEOUT_MS = 20_000;
const RETRYABLE_STATUSES = new Set([502, 503, 504]);

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = REQUEST_TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function parseJsonSafe(res: Response): Promise<any> {
  const text = await res.text().catch(() => "");
  if (!text) return {};
  try { return JSON.parse(text); } catch { return {}; }
}

let unauthorizedRedirectStarted = false;
let lastExpiredToastAt = 0;
function handleUnauthorized(tokenSnapshot: string | null) {
  // Sessione non più valida: pulizia solo se è ancora la stessa sessione.
  if (!clearAuthIfToken(tokenSnapshot)) return;
  if (Platform.OS === "web" && typeof window !== "undefined" && !unauthorizedRedirectStarted) {
    unauthorizedRedirectStarted = true;
    if (!window.location.pathname.startsWith("/login")) {
      window.location.href = "/login";
    }
  }
}

type ApiRequestOptions = { timeoutMs?: number; maxAttempts?: number; confirmSession?: boolean };
async function apiRequest(method: string, path: string, body?: any, opts?: ApiRequestOptions): Promise<any> {
  const url = `${API_BASE}/api${path}`;
  const tokenSnapshot = getToken();
  const init: RequestInit = {
    method,
    headers: tokenSnapshot
      ? { Authorization: `Bearer ${tokenSnapshot}`, "Content-Type": "application/json" }
      : { "Content-Type": "application/json" },
    cache: "no-store",
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  };
  // GET/PUT/PATCH/DELETE sono idempotenti in CoachBoard. POST: niente retry
  // cieco su rete/5xx (potrebbe duplicare), solo sul 401 di sessione, che il
  // server rifiuta prima di eseguire l'operazione.
  // 401 di sessione: conferma lunga (~30s) prima del logout. Un deploy con
  // riavvio può rispondere 401/502 per diversi secondi mentre le istanze si
  // scambiano: sloggare dopo ~6s buttava fuori utenti con sessione valida.
  const maxAttempts = opts?.maxAttempts ?? 5;
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetchWithTimeout(url, init, opts?.timeoutMs);
      const data = await parseJsonSafe(res);
      const code = typeof (data as any)?.code === "string" ? (data as any).code : undefined;
      if (res.status === 401 && (code === "SESSION_INVALID" || !code)) {
        // Un 401 con altro codice (es. password attuale errata) non slogga.
        if (attempt < maxAttempts) { await sleep(Math.min(2000 * 2 ** (attempt - 1), 16000)); continue; }
        // Salvataggi leggeri (convocati): un 401 singolo non slogga, l'utente riprova.
        if (opts?.confirmSession !== false) handleUnauthorized(tokenSnapshot);
        throw new ApiError("Sessione scaduta. Accedi di nuovo.", 401, code ?? "SESSION_INVALID");
      }
      if (RETRYABLE_STATUSES.has(res.status) && method !== "POST" && attempt < Math.min(3, maxAttempts)) {
        await sleep(1500 * attempt);
        continue;
      }
      if (!res.ok) {
        if (code === "SUBSCRIPTION_EXPIRED") {
          // Anche gli autosalvataggi silenziosi devono dirlo: non salvato.
          try { localStorage.setItem(SUB_EXPIRED_KEY, "1"); } catch {}
          const nowMs = Date.now();
          if (nowMs - lastExpiredToastAt > 10_000) {
            lastExpiredToastAt = nowMs;
            showToast(useI18n.getState().t("Non salvato: prova/abbonamento scaduto. Rinnova per salvare.", "Not saved: trial/subscription expired. Renew to save."));
          }
        }
        throw new ApiError(
          (data as any)?.error ?? `Errore del server (${res.status}). Riprova tra qualche secondo.`,
          res.status,
          code
        );
      }
      return data;
    } catch (e: any) {
      if (e instanceof ApiError) throw e;
      // Timeout o rete assente: riprova con attesa crescente
      lastError = e;
      if (method !== "POST" && attempt < Math.min(3, maxAttempts)) {
        await sleep(1500 * attempt);
        continue;
      }
    }
  }
  throw new ApiError(
    "Connessione lenta o assente. Controlla la rete e riprova.",
    0
  );
}

export async function apiGet(path: string) {
  return apiRequest("GET", path);
}

export async function apiPost(path: string, body: any) {
  return apiRequest("POST", path, body);
}

export async function apiPut(path: string, body: any, opts?: ApiRequestOptions) {
  return apiRequest("PUT", path, body, opts);
}

export async function apiPatch(path: string, body: any) {
  return apiRequest("PATCH", path, body);
}

export async function apiDelete(path: string) {
  return apiRequest("DELETE", path);
}
