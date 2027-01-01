import { Slot, useRouter, useSegments, useNavigationContainerRef } from "expo-router";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { ToastHost } from "../components/Toast";
import { OneDollarStatsProvider } from "../lib/analytics";
import { useEffect, useState, useRef, useCallback } from "react";
import { initLang } from "../lib/i18n";
import { useTheme } from "../lib/themeStore";
import { useDbInit } from "../lib/useDbInit";
import { View, Text, ActivityIndicator, Platform } from "react-native";
import { isDbStub } from "../lib/db/client";
import { isLoggedIn, getRole, clearAuthIfToken, isStaffRole, mustChangePassword, setMustChangePassword, setAuth, getToken, getEmail } from "../lib/authStore";
import SubscriptionExpiredScreen from "../components/SubscriptionExpiredScreen";
import TutorialTour from "../components/TutorialTour";
import { fetchOnboardingState, patchOnboarding } from "../lib/onboarding";
import { useTutorialStore } from "../lib/tutorialStore";
import appJson from "../app.json";

// Hide web splash screen once React mounts
if (Platform.OS === "web" && typeof window !== "undefined") {
  (window as any).__splashHide?.();
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Riprova con attesa crescente (server lento/cold start), poi mostra l'errore
      retry: 2,
      retryDelay: (attempt) => Math.min(1500 * 2 ** attempt, 8000),
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    },
    mutations: {
      retry: 0,
    },
  },
});
const applicationId = appJson.expo.extra.applicationId ?? "";
const hostname = applicationId ? `${applicationId}-mobile` : "localhost";

// Verifica server-side: scadenza, blocco e cambio password obbligatorio.
// IMPORTANTE: 401 (sessione non valida) e 403 (account bloccato) NON sono
// una licenza scaduta. Confonderli mostrava "Licenza scaduta" a utenti attivi
// sloggati da un deploy, o bloccati dall'admin.
type SubscriptionCheck = { expired: boolean; blocked: boolean; sessionInvalid: boolean; mustChange: boolean; token: string | null };
const emptyCheck: SubscriptionCheck = { expired: false, blocked: false, sessionInvalid: false, mustChange: false, token: null };
let subscriptionCheckInFlight: { token: string; promise: Promise<SubscriptionCheck> } | null = null;

async function checkSubscriptionServerOnce(tokenSnapshot: string): Promise<SubscriptionCheck> {
  const base = { ...emptyCheck, token: tokenSnapshot };
  // Ritorno da Stripe Checkout/Portal: sincronizza subito lo stato, senza
  // aspettare il webhook (chi ha pagato non deve restare "scaduto").
  if (Platform.OS === "web" && typeof window !== "undefined") {
    const params = new URLSearchParams(window.location.search);
    if (params.has("billing")) {
      try {
        await fetch("/api/billing/sync", {
          method: "POST",
          headers: { Authorization: `Bearer ${tokenSnapshot}`, "Content-Type": "application/json" },
          body: JSON.stringify({}),
          cache: "no-store",
        });
      } catch { /* il webhook resta la rete di sicurezza */ }
      params.delete("billing");
      const clean = window.location.pathname + (params.toString() ? `?${params}` : "") + window.location.hash;
      window.history.replaceState(null, "", clean);
    }
  }
  // Conferma lunga (~30s) prima di dichiarare la sessione morta: durante un
  // deploy/riavvio 401 e 502 transitori non devono sloggare chi è dentro.
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 8000);
      const res = await fetch("/api/auth/me", {
        headers: { Authorization: `Bearer ${tokenSnapshot}`, "Content-Type": "application/json" },
        cache: "no-store",
        signal: ctrl.signal,
      }).finally(() => clearTimeout(timer));
      const data = await res.json().catch(() => ({}));
      // Deploy/restart transitori possono dare un 401/502 isolato: riprova
      // prima di dichiarare la sessione morta (stessa regola di apiRequest).
      if (((res.status === 401 && (!data.code || data.code === "SESSION_INVALID")) || res.status >= 502) && attempt < 5) {
        await new Promise((r) => setTimeout(r, Math.min(2000 * 2 ** (attempt - 1), 16000)));
        continue;
      }
      if (res.status === 401 && (!data.code || data.code === "SESSION_INVALID")) return { ...base, sessionInvalid: true };
      // Solo il codice esplicito del server significa account bloccato:
      // un 403 generico non deve diventare una schermata di blocco/scadenza.
      if (res.status === 403 && data.code === "ACCOUNT_BLOCKED") return { ...base, blocked: true };
      if (!res.ok) return base; // errore di rete/server → non fare nulla
      // Se nel frattempo c'è stato un nuovo login, questa risposta vecchia
      // non deve sovrascrivere sessione/stato licenza del nuovo account.
      if (getToken() !== tokenSnapshot) return base;
      const mustChange = data.mustChangePassword === true;
      setMustChangePassword(mustChange);
      setAuth(data.token ?? tokenSnapshot, data.role ?? getRole() ?? "coach", data.email ?? getEmail() ?? "", {
        subscriptionExpired: data.subscriptionExpired === true,
        subscriptionExpiry: data.subscriptionExpiry ?? null,
        subscriptionStatus: data.subscriptionStatus ?? "trial",
        subscriptionExpiredKind: data.subscriptionExpiredKind ?? null,
        mustChangePassword: mustChange,
        billingEnabled: data.billingEnabled === true,
        billingOffer: data.billingOffer ?? "standard",
      });
      return { ...base, expired: data.subscriptionExpired === true, mustChange };
    } catch {
      if (attempt < 3) {
        await new Promise((r) => setTimeout(r, 1500 * attempt));
        continue;
      }
      return base; // rete assente → non bloccare e non sloggare
    }
  }
  return base;
}

function checkSubscriptionServer(): Promise<SubscriptionCheck> {
  const token = getToken();
  if (!token) return Promise.resolve(emptyCheck);
  if (subscriptionCheckInFlight?.token === token) return subscriptionCheckInFlight.promise;
  const promise = checkSubscriptionServerOnce(token).finally(() => {
    if (subscriptionCheckInFlight?.promise === promise) subscriptionCheckInFlight = null;
  });
  subscriptionCheckInFlight = { token, promise };
  return promise;
}

// Una PWA ripresa dalla home può restare sul bundle vecchio anche con
// index.html no-cache. Al rientro confrontiamo l'entry servita ora con
// quella caricata e ricarichiamo una sola volta per versione: localStorage
// (sessione inclusa) sopravvive al reload.
let bundleCheckInFlight = false;
async function checkForNewBundle() {
  if (Platform.OS !== "web" || typeof window === "undefined" || bundleCheckInFlight) return;
  const loaded = Array.from(document.querySelectorAll("script[src]"))
    .map((el) => (el as HTMLScriptElement).src)
    .find((src) => /\/entry-[0-9a-f]+\.js(?:\?|$)/.test(src));
  if (!loaded) return;
  bundleCheckInFlight = true;
  try {
    const res = await fetch("/", { cache: "no-store", headers: { Accept: "text/html" } });
    if (!res.ok) return;
    const html = await res.text();
    const match = html.match(/entry-[0-9a-f]+\.js/);
    if (!match || loaded.includes(match[0])) return;
    if (sessionStorage.getItem("cb_bundle_reload") === match[0]) return;
    sessionStorage.setItem("cb_bundle_reload", match[0]);
    window.location.reload();
  } catch { /* offline: si riprova al prossimo rientro */ }
  finally { bundleCheckInFlight = false; }
}

function AuthGate({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const segments = useSegments();
  const [checked, setChecked] = useState(false);
  const [expired, setExpired] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [expiredDismissed, setExpiredDismissed] = useState(false);
  const routerRef = useRef(router);
  const lastCheckedTokenRef = useRef<string | null>(null);
  useEffect(() => { routerRef.current = router; }, [router]);
  const navigationContainerRef = useNavigationContainerRef();

  // Al primo avvio (root da sloggati, es. "Apri CoachBoard" dalla landing)
  // il NavigationContainer può non essere ancora "ready" quando questo
  // effect gira: router.replace in quel momento lancia "Attempted to
  // navigate before mounting the Root Layout component" e l'ErrorBoundary
  // mostra "Qualcosa è andato storto" finché non si ricarica. Aspettiamo
  // la readiness (di solito pochi frame) invece di navigare alla cieca.
  const replaceWhenReady = useCallback((href: string) => {
    let cancelled = false;
    let attempts = 0;
    const attempt = () => {
      if (cancelled) return;
      if (navigationContainerRef.isReady()) {
        routerRef.current.replace(href as any);
        return;
      }
      attempts += 1;
      if (attempts < 200) setTimeout(attempt, 50);
    };
    attempt();
    return () => { cancelled = true; };
  }, [navigationContainerRef]);

  // Check server-side: chiama /api/auth/me e verifica scadenza e cambio password obbligatorio
  const applySubscriptionCheck = useCallback(({ expired, blocked, sessionInvalid, mustChange, token }: SubscriptionCheck) => {
    // Risposta di una sessione precedente: ignorala del tutto.
    if (!token || getToken() !== token) return;
    if (sessionInvalid) {
      // Sessione davvero non più valida: logout pulito verso il login,
      // mai la schermata "Licenza scaduta".
      if (!clearAuthIfToken(token)) return;
      lastCheckedTokenRef.current = null;
      setExpired(false);
      setBlocked(false);
      setExpiredDismissed(false);
      replaceWhenReady("/login");
      return;
    }
    setBlocked(blocked);
    // Abbonamento scaduto: niente logout. L'utente resta in sola lettura
    // (il server blocca le scritture) e vede la schermata di scadenza.
    if (!isStaffRole(getRole()) && expired) setExpired(true);
    else { setExpired(false); setExpiredDismissed(false); }
    if (mustChange) replaceWhenReady("/change-password");
  }, [replaceWhenReady]);

  const checkExpiry = useCallback(async () => {
    if (Platform.OS !== "web" || !isLoggedIn()) return;
    applySubscriptionCheck(await checkSubscriptionServer());
  }, [applySubscriptionCheck]);

  // Timer + rientro in app: licenza/sessione fresche e bundle aggiornato.
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const refresh = () => { checkForNewBundle(); checkExpiry(); };
    const timer = setInterval(refresh, 5 * 60_000);
    const onVisible = () => { if (document.visibilityState === "visible") refresh(); };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [checkExpiry]);

  useEffect(() => {
    if (Platform.OS !== "web") { setChecked(true); return; }
    const loggedIn = isLoggedIn();
    const inLoginPage = segments[0] === "login";
    const inChangePasswordPage = segments[0] === "change-password";
    // Pagine pubbliche di recupero password: accessibili senza login
    const inPublicResetPage = segments[0] === "forgot-password" || segments[0] === "reset-password" || segments[0] === "verify-email";

    if (!loggedIn && !inLoginPage && !inPublicResetPage) {
      setChecked(true);
      return replaceWhenReady("/login");
    } else if (loggedIn && inLoginPage) {
      setChecked(true);
      return replaceWhenReady(mustChangePassword() ? "/change-password" : "/");
    }

    // Password temporanea (reset admin): finché non viene cambiata, si resta sulla schermata di cambio
    if (loggedIn && mustChangePassword() && !inChangePasswordPage && segments[0] !== "verify-email") {
      setChecked(true);
      return replaceWhenReady("/change-password");
    }

    // Check server-side in background: NON bloccare il render in attesa della
    // rete (cold start = schermata bianca). L'app si vede subito, scadenza e
    // cambio password si applicano appena la risposta arriva.
    if (loggedIn) {
      setChecked(true);
      const token = getToken();
      // Non richiamare /auth/me a ogni cambio schermata: una volta per
      // sessione all'avvio, poi timer/rientro in app.
      if (token && lastCheckedTokenRef.current !== token) {
        lastCheckedTokenRef.current = token;
        checkForNewBundle();
        checkSubscriptionServer().then((result) => {
          if (result.mustChange && inChangePasswordPage) {
            applySubscriptionCheck({ ...result, mustChange: false });
          } else {
            applySubscriptionCheck(result);
          }
        });
      }
      return;
    }

    setChecked(true);
  }, [segments, replaceWhenReady, applySubscriptionCheck]);

  // Lo Slot (children) deve restare SEMPRE montato, anche durante il check
  // auth e con abbonamento scaduto: Expo Router vieta router.replace prima
  // che il Root Layout abbia montato il navigatore ("Attempted to navigate
  // before mounting the Root Layout component"). Prima, aprendo la root da
  // sloggati (es. "Apri CoachBoard" dalla landing), l'effect qui sopra
  // chiamava replace("/login") mentre al posto dello Slot c'era solo lo
  // spinner: ErrorBoundary "Qualcosa è andato storto" finché non si
  // ricaricava. Ora spinner e schermata di scadenza sono overlay opachi
  // sopra le schermate, che restano montate ma invisibili e non toccabili.
  return (
    <View style={{ flex: 1 }}>
      {children}
      <TutorialHost segments={segments} />
      {(blocked || (expired && !expiredDismissed)) && isLoggedIn() && segments[0] !== "login" && segments[0] !== "verify-email" && (
        <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 10, elevation: 10 }}>
          <SubscriptionExpiredScreen blocked={blocked} onContinue={() => setExpiredDismissed(true)} />
        </View>
      )}
      {!checked && (
        <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 20, elevation: 20, justifyContent: "center", alignItems: "center", backgroundColor: "#f4f6f8" }}>
          <ActivityIndicator color="#1a8a4a" size="large" />
        </View>
      )}
    </View>
  );
}

/**
 * Tutorial di primo accesso: si mostra una sola volta (flag server
 * tutorialSeenAt) agli utenti loggati che non l'hanno mai visto — nuovi
 * registrati ed esistenti — mai su login/cambio password. Chiuso (in fondo
 * o con "Salta") non ricompare; si rivede dalle impostazioni.
 */
function TutorialHost({ segments }: { segments: string[] }) {
  const [autoOpen, setAutoOpen] = useState(false);
  const decidedRef = useRef(false);
  const replayOpen = useTutorialStore((s) => s.replayOpen);
  const closeReplay = useTutorialStore((s) => s.closeReplay);

  const blockedPage = segments[0] === "login" || segments[0] === "change-password" || segments[0] === "forgot-password" || segments[0] === "reset-password" || segments[0] === "verify-email";

  useEffect(() => {
    if (decidedRef.current || blockedPage || !isLoggedIn() || mustChangePassword()) return;
    decidedRef.current = true;
    let alive = true;
    fetchOnboardingState().then((state) => {
      if (!alive) return;
      // Server irraggiungibile (state null): non bloccare l'app col tour;
      // si riproverà al prossimo avvio.
      if (state && !state.tutorialSeenAt) setAutoOpen(true);
    });
    return () => { alive = false; };
  }, [blockedPage]);

  const visible = (autoOpen || replayOpen) && !blockedPage && isLoggedIn() && !mustChangePassword();

  const finish = () => {
    setAutoOpen(false);
    closeReplay();
    // Idempotente lato server: segna solo la prima chiusura; la revisione
    // manuale non sposta la data e non riapre il tour in automatico.
    patchOnboarding("tutorial-seen");
  };

  return <TutorialTour visible={visible} onFinish={finish} />;
}

function OfflineBanner() {
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined") return;
    const update = () => setOffline(!navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  if (!offline) return null;
  return (
    <View style={{ backgroundColor: "#c0392b", paddingVertical: 8, paddingHorizontal: 16, alignItems: "center" }}>
      <Text style={{ color: "#fff", fontSize: 13, fontWeight: "700", textAlign: "center" }}>
        Sei offline: i dati si aggiorneranno appena torna la connessione.
      </Text>
    </View>
  );
}

function AppWithDb() {
  const dbReady = useDbInit();
  const loadTheme = useTheme((s) => s.load);

  useEffect(() => {
    initLang();
    loadTheme();
  }, []);

  // Niente early-return con spinner: lo Slot deve esistere dal primo render
  // del Root Layout, altrimenti il NavigationContainer non diventa "ready"
  // e il primo redirect (login da sloggati) esplode nell'ErrorBoundary.
  // L'attesa DB è un overlay opaco sopra le schermate già montate.
  return (
    <AuthGate>
      <View style={{ flex: 1 }}>
        {isDbStub() && Platform.OS !== "web" && (
          <View style={{
            backgroundColor: "#e67e22",
            paddingVertical: 8,
            paddingHorizontal: 16,
            alignItems: "center",
          }}>
            <Text style={{ color: "#fff", fontSize: 12, fontWeight: "700", textAlign: "center" }}>
              ⚠️ Expo Go non supporta SQLite — usa un Development Build per il DB locale
            </Text>
          </View>
        )}
        <OfflineBanner />
        <Slot />
        <ToastHost />
        {!dbReady && (
          <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 30, elevation: 30, justifyContent: "center", alignItems: "center", backgroundColor: "#0d1f13" }}>
            <ActivityIndicator color="#2ecc71" size="large" />
          </View>
        )}
      </View>
    </AuthGate>
  );
}

export default function RootLayout() {
  return (
    <ErrorBoundary>
      <OneDollarStatsProvider
        config={{
          hostname,
          collectorUrl: "https://r.lilstts.com/events",
          devmode: true,
        }}
      >
        <SafeAreaProvider>
          <QueryClientProvider client={queryClient}>
            <AppWithDb />
          </QueryClientProvider>
        </SafeAreaProvider>
      </OneDollarStatsProvider>
    </ErrorBoundary>
  );
}
