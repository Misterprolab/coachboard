/**
 * Stato della guida "Inizia da qui, Mister".
 *
 * La verità sta sul server (record utente): completata o nascosta una volta,
 * la guida non ricompare mai più, su nessun dispositivo. In locale teniamo
 * solo una copia-cache (per non farla lampeggiare a ogni avvio e per
 * funzionare offline) e migriamo i vecchi flag localStorage delle versioni
 * precedenti verso il server al primo caricamento.
 */
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { apiGet, apiPatch, getEmail } from "./authStore";

export type OnboardingState = {
  steps: { roster: boolean; session: boolean; match: boolean; library: boolean };
  allDone: boolean;
  completedAt: number | null;
  dismissedAt: number | null;
  librarySeenAt: number | null;
  hidden: boolean;
  /** Tutorial di primo accesso: null = mai visto → il tour si mostra una volta. */
  tutorialSeenAt: number | null;
};

const CACHE_KEY = "cb_onboarding_state_v2";
const LEGACY_DISMISS_KEY = "cb_onboarding_dismissed";
const LEGACY_LIBRARY_KEY = "cb_onboarding_library_seen";

function legacyFlag(key: string): boolean {
  if (Platform.OS !== "web") return false;
  try { return localStorage.getItem(`${key}:${getEmail() ?? ""}`) === "1"; } catch { return false; }
}

export async function readCachedState(): Promise<OnboardingState | null> {
  try {
    const raw = Platform.OS === "web"
      ? localStorage.getItem(`${CACHE_KEY}:${getEmail() ?? ""}`)
      : await AsyncStorage.getItem(CACHE_KEY);
    return raw ? (JSON.parse(raw) as OnboardingState) : null;
  } catch { return null; }
}

async function writeCachedState(state: OnboardingState | null) {
  try {
    const raw = state ? JSON.stringify(state) : "";
    if (Platform.OS === "web") {
      if (raw) localStorage.setItem(`${CACHE_KEY}:${getEmail() ?? ""}`, raw);
      else localStorage.removeItem(`${CACHE_KEY}:${getEmail() ?? ""}`);
    } else if (raw) {
      await AsyncStorage.setItem(CACHE_KEY, raw);
    } else {
      await AsyncStorage.removeItem(CACHE_KEY);
    }
  } catch {}
}

/**
 * Carica lo stato dal server migrando i vecchi flag locali:
 * - vecchia "chiudi" (localStorage) → dismiss sul server
 * - vecchia "libreria vista" → library-seen sul server
 * Se il server non risponde, restituisce la cache locale (o null).
 */
export async function fetchOnboardingState(): Promise<OnboardingState | null> {
  if (Platform.OS !== "web") return readCachedState();
  try {
    let state = (await apiGet("/onboarding")) as OnboardingState;
    if (!state.hidden && legacyFlag(LEGACY_DISMISS_KEY)) {
      state = (await apiPatch("/onboarding", { action: "dismiss" })) as OnboardingState;
    } else if (!state.librarySeenAt && legacyFlag(LEGACY_LIBRARY_KEY)) {
      state = (await apiPatch("/onboarding", { action: "library-seen" })) as OnboardingState;
    }
    await writeCachedState(state);
    return state;
  } catch {
    return readCachedState();
  }
}

export async function patchOnboarding(action: "dismiss" | "undismiss" | "library-seen" | "complete" | "tutorial-seen"): Promise<OnboardingState | null> {
  if (Platform.OS !== "web") {
    // Nativo: nessuno server, persistiamo in AsyncStorage con la stessa semantica
    const cached = await readCachedState();
    const now = Date.now();
    const base: OnboardingState = cached ?? {
      steps: { roster: false, session: false, match: false, library: false },
      allDone: false, completedAt: null, dismissedAt: null, librarySeenAt: null, hidden: false,
      tutorialSeenAt: null,
    };
    if (action === "dismiss" && !base.completedAt) base.dismissedAt = now;
    if (action === "undismiss" && !base.completedAt) base.dismissedAt = null;
    if (action === "library-seen") { base.librarySeenAt = base.librarySeenAt ?? now; base.steps.library = true; }
    if (action === "complete") base.completedAt = base.completedAt ?? now;
    if (action === "tutorial-seen") base.tutorialSeenAt = base.tutorialSeenAt ?? now;
    base.hidden = !!base.completedAt || !!base.dismissedAt;
    await writeCachedState(base);
    return base;
  }
  try {
    const state = (await apiPatch("/onboarding", { action })) as OnboardingState;
    await writeCachedState(state);
    return state;
  } catch {
    return null;
  }
}
