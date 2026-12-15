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
import { isLoggedIn, getRole, clearAuth, isStaffRole, mustChangePassword, setMustChangePassword, setAuth, getToken, getEmail } from "../lib/authStore";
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
type SubscriptionCheck = { expired: boolean; blocked: boolean; sessionInvalid: boolean; mustChange: boolean };
const emptyCheck: SubscriptionCheck = { expired: false, blocked: false, sessionInvalid: false, mustChange: false };
async function checkSubscriptionServer(): Promise<SubscriptionCheck> {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 8000);
      const res = await fetch("/api/auth/me", {
        headers: { Authorization: `Bearer ${localStorage.getItem("cb_auth_token")}`, "Content-Type": "application/json" },
        signal: ctrl.signal,
      }).finally(() => clearTimeout(timer));
      // Deploy/restart transitori possono dare un 401/502 isolato: riprova
      // prima di dichiarare la sessione morta (stessa regola di apiRequest).
      if ((res.status === 401 || res.status >= 502) && attempt < 3) {
        await new Promise((r) => setTimeout(r, 2000 * attempt));
        continue;
      }
      if (res.status === 401) return { ...emptyCheck, sessionInvalid: true };
      if (res.status === 403) return { ...emptyCheck, blocked: true };
      if (!res.ok) return emptyCheck; // errore di rete/server → non fare nulla
      const data = await res.json();
      const mustChange = data.mustChangePassword === true;
      setMustChangePassword(mustChange);
      // Sincronizza lo stato abbonamento locale (banner e profilo lo leggono da qui)
      const tok = getToken();
      if (tok) {
        setAuth(tok, data.role ?? getRole() ?? "coach", data.email ?? getEmail() ?? "", {
          subscriptionExpired: data.subscriptionExpired === true,
          subscriptionExpiry: data.subscriptionExpiry ?? null,
          subscriptionStatus: data.subscriptionStatus ?? "trial",
          mustChangePassword: mustChange,
          billingEnabled: data.billingEnabled === true,
          billingOffer: data.billingOffer ?? "standard",
        });
      }
      return { ...emptyCheck, expired: data.subscriptionExpired === true, mustChange };
    } catch {
      if (attempt < 3) {
        await new Promise((r) => setTimeout(r, 1500 * attempt));
        continue;
      }
      return emptyCheck; // rete assente → non bloccare e non sloggare
    }
  }
  return emptyCheck;
}

function AuthGate({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const segments = useSegments();
  const [checked, setChecked] = useState(false);
  const [expired, setExpired] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [expiredDismissed, setExpiredDismissed] = useState(false);
  const routerRef = useRef(router);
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
  const checkExpiry = useCallback(async () => {
    if (Platform.OS !== "web") return;
    if (!isLoggedIn()) return;
    const { expired, blocked, sessionInvalid, mustChange } = await checkSubscriptionServer();
    if (sessionInvalid) {
      // Sessione davvero non più valida: logout pulito verso il login,
      // mai la schermata "Licenza scaduta".
      clearAuth();
      setExpired(false);
      setBlocked(false);
      replaceWhenReady("/login");
      return;
    }
    setBlocked(blocked);
    // Abbonamento scaduto: niente logout. L'utente resta in sola lettura
    // (il server blocca le scritture) e vede la schermata di scadenza.
    if (!isStaffRole(getRole()) && expired) setExpired(true);
    else setExpired(false);
    if (mustChange) replaceWhenReady("/change-password");
  }, [replaceWhenReady]);

  // Timer: ogni 5 minuti controlla server-side
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const timer = setInterval(checkExpiry, 5 * 60_000);
    return () => clearInterval(timer);
  }, [checkExpiry]);

  useEffect(() => {
    if (Platform.OS !== "web") { setChecked(true); return; }
    const loggedIn = isLoggedIn();
    const inLoginPage = segments[0] === "login";
    const inChangePasswordPage = segments[0] === "change-password";
    // Pagine pubbliche di recupero password: accessibili senza login
    const inPublicResetPage = segments[0] === "forgot-password" || segments[0] === "reset-password";

    if (!loggedIn && !inLoginPage && !inPublicResetPage) {
      setChecked(true);
      return replaceWhenReady("/login");
    } else if (loggedIn && inLoginPage) {
      setChecked(true);
      return replaceWhenReady(mustChangePassword() ? "/change-password" : "/");
    }

    // Password temporanea (reset admin): finché non viene cambiata, si resta sulla schermata di cambio
    if (loggedIn && mustChangePassword() && !inChangePasswordPage) {
      setChecked(true);
      return replaceWhenReady("/change-password");
    }

    // Check server-side in background: NON bloccare il render in attesa della
    // rete (cold start = schermata bianca). L'app si vede subito, scadenza e
    // cambio password si applicano appena la risposta arriva.
    if (loggedIn) {
      setChecked(true);
      checkSubscriptionServer().then(({ expired, blocked, sessionInvalid, mustChange }) => {
        if (sessionInvalid) {
          clearAuth();
          setExpired(false);
          setBlocked(false);
          replaceWhenReady("/login");
          return;
        }
        setBlocked(blocked);
        if (!isStaffRole(getRole()) && expired) setExpired(true);
        else setExpired(false);
        if (mustChange && !inChangePasswordPage) replaceWhenReady("/change-password");
      });
      return;
    }

    setChecked(true);
  }, [segments, replaceWhenReady]);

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
      {(blocked || (expired && !expiredDismissed)) && isLoggedIn() && segments[0] !== "login" && (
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

  const blockedPage = segments[0] === "login" || segments[0] === "change-password" || segments[0] === "forgot-password" || segments[0] === "reset-password";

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
