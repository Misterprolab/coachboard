import { Slot, useRouter, useSegments } from "expo-router";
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

// Verifica server-side: subscription scaduta e/o cambio password obbligatorio
async function checkSubscriptionServer(): Promise<{ expired: boolean; mustChange: boolean }> {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    const res = await fetch("/api/auth/me", {
      headers: { Authorization: `Bearer ${localStorage.getItem("cb_auth_token")}`, "Content-Type": "application/json" },
      signal: ctrl.signal,
    }).finally(() => clearTimeout(timer));
    if (res.status === 401 || res.status === 403) return { expired: true, mustChange: false }; // token non valido → tratta come expired
    if (!res.ok) return { expired: false, mustChange: false }; // errore di rete → non fare nulla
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
    return { expired: data.subscriptionExpired === true, mustChange };
  } catch {
    return { expired: false, mustChange: false }; // errore di rete → non bloccare
  }
}

function AuthGate({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const segments = useSegments();
  const [checked, setChecked] = useState(false);
  const [expired, setExpired] = useState(false);
  const [expiredDismissed, setExpiredDismissed] = useState(false);
  const routerRef = useRef(router);
  useEffect(() => { routerRef.current = router; }, [router]);

  // Check server-side: chiama /api/auth/me e verifica scadenza e cambio password obbligatorio
  const checkExpiry = useCallback(async () => {
    if (Platform.OS !== "web") return;
    if (!isLoggedIn()) return;
    const { expired, mustChange } = await checkSubscriptionServer();
    // Abbonamento scaduto: niente logout. L'utente resta in sola lettura
    // (il server blocca le scritture) e vede la schermata di scadenza.
    if (!isStaffRole(getRole()) && expired) setExpired(true);
    else setExpired(false);
    if (mustChange) routerRef.current.replace("/change-password" as any);
  }, []);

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
    // Pagina pubblica "Password dimenticata?": accessibile senza login
    const inPublicResetPage = segments[0] === "forgot-password";

    if (!loggedIn && !inLoginPage && !inPublicResetPage) {
      router.replace("/login");
      setChecked(true);
      return;
    } else if (loggedIn && inLoginPage) {
      router.replace(mustChangePassword() ? ("/change-password" as any) : "/");
      setChecked(true);
      return;
    }

    // Password temporanea (reset admin): finché non viene cambiata, si resta sulla schermata di cambio
    if (loggedIn && mustChangePassword() && !inChangePasswordPage) {
      router.replace("/change-password" as any);
      setChecked(true);
      return;
    }

    // Check server-side in background: NON bloccare il render in attesa della
    // rete (cold start = schermata bianca). L'app si vede subito, scadenza e
    // cambio password si applicano appena la risposta arriva.
    if (loggedIn) {
      setChecked(true);
      checkSubscriptionServer().then(({ expired, mustChange }) => {
        if (!isStaffRole(getRole()) && expired) setExpired(true);
        else setExpired(false);
        if (mustChange && !inChangePasswordPage) router.replace("/change-password" as any);
      });
      return;
    }

    setChecked(true);
  }, [segments]);

  if (!checked) return (
    <View style={{ flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: "#f4f6f8" }}>
      <ActivityIndicator color="#1a8a4a" size="large" />
    </View>
  );
  if (expired && !expiredDismissed && isLoggedIn() && segments[0] !== "login") {
    return <SubscriptionExpiredScreen onContinue={() => setExpiredDismissed(true)} />;
  }
  return (
    <>
      {children}
      <TutorialHost segments={segments} />
    </>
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

  const blockedPage = segments[0] === "login" || segments[0] === "change-password" || segments[0] === "forgot-password";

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

  if (!dbReady) {
    return (
      <View style={{ flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: "#0d1f13" }}>
        <ActivityIndicator color="#2ecc71" size="large" />
      </View>
    );
  }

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
