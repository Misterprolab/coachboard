/**
 * Guida di avvio per i nuovi allenatori: 4 passi con avanzamento reale
 * (rosa, prima seduta, prima partita, libreria).
 *
 * Comportamento "tutorial": appena tutti i passi sono completati la guida
 * mostra un breve stato di congratulazioni e poi sparisce PER SEMPRE.
 * Lo stato (completata/nascosta) è persistito sul server per utente:
 * non ricompare cambiando dispositivo o reinstallando. Il pulsante
 * "Nascondi" la chiude per sempre in qualsiasi momento, con "Annulla"
 * nel toast subito dopo.
 */
import React, { useEffect, useMemo, useRef, useState } from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { CheckCircle, Users, ListBullets, CalendarBlank, BookOpen, CaretRight, Confetti } from "phosphor-react-native";
import { useTheme } from "../lib/themeStore";
import type { ThemeColors } from "../lib/themeStore";
import { useI18n } from "../lib/i18n";
import { showToast } from "../lib/toastStore";
import { fetchOnboardingState, patchOnboarding, readCachedState, type OnboardingState } from "../lib/onboarding";

function mkStyles(c: ThemeColors) {
  return StyleSheet.create({
    card: { backgroundColor: c.bgCard, borderWidth: 1, borderColor: c.primary + "55", borderRadius: 16, padding: 16, marginBottom: 20 },
    head: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 8 },
    title: { fontSize: 16, fontWeight: "900", color: c.text },
    sub: { fontSize: 12.5, color: c.textMuted, marginTop: 3, lineHeight: 17 },
    progressBar: { height: 8, borderRadius: 4, backgroundColor: c.border, overflow: "hidden", marginTop: 12 },
    progressFill: { height: "100%", backgroundColor: c.primary },
    progressTxt: { fontSize: 12, fontWeight: "700", color: c.textMuted, marginTop: 6 },
    step: { flexDirection: "row", alignItems: "center", gap: 11, paddingVertical: 11, borderTopWidth: 1, borderTopColor: c.border, minHeight: 52 },
    stepIcon: { width: 38, height: 38, borderRadius: 11, backgroundColor: c.primary + "18", alignItems: "center", justifyContent: "center" },
    stepTitle: { fontSize: 14, fontWeight: "800", color: c.text },
    stepTitleDone: { color: c.textDim, textDecorationLine: "line-through" },
    stepSub: { fontSize: 12, color: c.textMuted, marginTop: 1 },
    hideBtn: { minHeight: 44, justifyContent: "center", paddingHorizontal: 10, borderRadius: 10 },
    hideTxt: { fontSize: 13, fontWeight: "800", color: c.textMuted },
    congrats: { alignItems: "center", paddingVertical: 10, gap: 8 },
    congratsTitle: { fontSize: 17, fontWeight: "900", color: c.text, textAlign: "center" },
    congratsSub: { fontSize: 13, color: c.textMuted, textAlign: "center", lineHeight: 18 },
  });
}

export default function OnboardingChecklist({
  playersCount, sessionsCount, matchesCount, exercisesCount, onNavigate,
}: {
  playersCount: number;
  sessionsCount: number;
  matchesCount: number;
  exercisesCount: number;
  onNavigate: (route: string) => void;
}) {
  const c = useTheme((s) => s.colors);
  const s = useMemo(() => mkStyles(c), [c]);
  const { t } = useI18n();
  // null = stato non ancora caricato: non mostrare nulla (niente lampeggi
  // per chi ha già completato/nascosto la guida in passato)
  const [serverState, setServerState] = useState<OnboardingState | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [celebrating, setCelebrating] = useState(false);
  const [gone, setGone] = useState(false);
  const initialAllDoneRef = useRef<boolean | null>(null);
  const completingRef = useRef(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      const cached = await readCachedState();
      if (alive && cached) setServerState(cached);
      const state = await fetchOnboardingState();
      if (!alive) return;
      if (state) setServerState(state);
      setLoaded(true);
    })();
    return () => { alive = false; };
  }, []);

  const librarySeen = !!serverState?.librarySeenAt;

  const steps = [
    {
      key: "roster",
      done: playersCount > 0,
      icon: <Users color={c.primary} size={20} weight="fill" />,
      title: t("Crea la rosa", "Create your roster"),
      sub: playersCount > 0
        ? t(`${playersCount} giocatori in rosa`, `${playersCount} players`)
        : t("Aggiungi i giocatori o importali da un elenco", "Add players or import a list"),
      route: "/(tabs)/roster",
    },
    {
      key: "session",
      done: sessionsCount > 0,
      icon: <ListBullets color={c.primary} size={20} weight="fill" />,
      title: t("Prima seduta di allenamento", "First training session"),
      sub: sessionsCount > 0
        ? t(`${sessionsCount} sedute create`, `${sessionsCount} sessions`)
        : t("Generala in un minuto o costruiscila tu", "Generate one in a minute"),
      route: "/(tabs)/generator",
    },
    {
      key: "match",
      done: matchesCount > 0,
      icon: <CalendarBlank color={c.primary} size={20} weight="fill" />,
      title: t("Prima partita", "First match"),
      sub: matchesCount > 0
        ? t(`${matchesCount} partite in calendario`, `${matchesCount} matches`)
        : t("Convocati, formazione e comandi partita", "Squad, lineup and set-piece plan"),
      route: "/(tabs)/calendar",
    },
    {
      key: "library",
      done: librarySeen,
      icon: <BookOpen color={c.primary} size={20} weight="fill" />,
      title: t("Esplora la libreria esercizi", "Explore the exercise library"),
      sub: exercisesCount > 0
        ? t(`${exercisesCount} esercitazioni pronte da usare`, `${exercisesCount} drills ready`)
        : t("Esercitazioni pronte per ogni obiettivo", "Ready-made drills"),
      route: "/(tabs)/library",
    },
  ];

  const doneCount = steps.filter((x) => x.done).length;
  const allDone = doneCount === steps.length;
  const hiddenForever = !!serverState?.hidden;

  // Registra il completamento appena tutti i passi risultano fatti.
  // - Se lo erano già al primo caricamento (utente esistente): sparisce in
  //   silenzio, per sempre (il server persiste il completamento).
  // - Se l'ultimo passo si completa durante la sessione: breve stato di
  //   congratulazioni, poi sparisce per sempre.
  useEffect(() => {
    if (!loaded || hiddenForever || gone) return;
    // Il completamento "di partenza" si legge dallo stato server (passi
    // ricavati dai dati reali): così chi aveva già finito non vede
    // congratulazioni né guida, anche se le liste locali stanno caricando.
    if (initialAllDoneRef.current === null) {
      initialAllDoneRef.current = serverState ? serverState.allDone : allDone;
      if (allDone && !completingRef.current) {
        completingRef.current = true;
        // library-seen prima di complete: il server verifica i passi reali
        patchOnboarding("library-seen")
          .then(() => patchOnboarding("complete"))
          .then((st) => { if (st) setServerState(st); });
      }
      return;
    }
    if (allDone && !initialAllDoneRef.current && !completingRef.current) {
      completingRef.current = true;
      setCelebrating(true);
      patchOnboarding("library-seen")
        .then(() => patchOnboarding("complete"))
        .then((st) => { if (st) setServerState(st); });
      showToast(t("Guida completata ✓", "Guide completed ✓"));
      const timer = setTimeout(() => { setCelebrating(false); setGone(true); }, 3500);
      return () => clearTimeout(timer);
    }
  }, [loaded, allDone, hiddenForever, gone, serverState, t]);

  if (!loaded || gone) return null;
  if (hiddenForever && !celebrating) return null;
  // Passi già tutti fatti secondo il server: mai mostrare la guida, anche se
  // le liste locali (rosa/sedute/partite) non sono ancora arrivate e i
  // conteggi locali risultano temporaneamente a zero (lampeggio in home).
  if (serverState?.allDone && !celebrating) return null;
  if (allDone && initialAllDoneRef.current && !celebrating) return null;

  const go = async (step: typeof steps[number]) => {
    if (step.key === "library" && !librarySeen) {
      // Ottimistico: il passo si segna subito, il server conferma
      setServerState((prev) => prev ? { ...prev, librarySeenAt: Date.now(), steps: { ...prev.steps, library: true } } : prev);
      patchOnboarding("library-seen").then((st) => { if (st) setServerState(st); });
    }
    onNavigate(step.route);
  };

  const hideForever = () => {
    setGone(true);
    patchOnboarding("dismiss").then((st) => { if (st) setServerState(st); });
    showToast(t("Guida nascosta", "Guide hidden"), {
      label: t("Annulla", "Undo"),
      onPress: () => {
        setGone(false);
        patchOnboarding("undismiss").then((st) => { if (st) setServerState(st); });
      },
    });
  };

  if (celebrating) {
    return (
      <View style={s.card}>
        <View style={s.congrats}>
          <Confetti color={c.primary} size={40} weight="fill" />
          <Text style={s.congratsTitle}>{t("Tutto pronto, Mister!", "All set, Coach!")}</Text>
          <Text style={s.congratsSub}>
            {t("Hai completato i quattro passi: CoachBoard è pronto per la tua settimana. Buon allenamento!",
              "You completed all four steps: CoachBoard is ready for your week. Happy coaching!")}
          </Text>
        </View>
      </View>
    );
  }

  return (
    <View style={s.card}>
      <View style={s.head}>
        <View style={{ flex: 1 }}>
          <Text style={s.title}>{t("Inizia da qui, Mister", "Start here, Coach")}</Text>
          <Text style={s.sub}>{t("Quattro passi e CoachBoard è pronto per la tua settimana.", "Four steps and CoachBoard is ready for your week.")}</Text>
        </View>
        <TouchableOpacity style={s.hideBtn} onPress={hideForever} accessibilityLabel={t("Nascondi la guida", "Hide guide")}>
          <Text style={s.hideTxt}>{t("Nascondi", "Hide")}</Text>
        </TouchableOpacity>
      </View>
      <View style={s.progressBar}>
        <View style={[s.progressFill, { width: `${Math.round((doneCount / steps.length) * 100)}%` }]} />
      </View>
      <Text style={s.progressTxt}>{doneCount}/{steps.length} {t("passi completati", "steps done")}</Text>
      {steps.map((step) => (
        <TouchableOpacity key={step.key} style={s.step} onPress={() => go(step)} activeOpacity={0.75}>
          {step.done
            ? <CheckCircle color={c.primary} size={26} weight="fill" />
            : <View style={{ width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: c.textDim }} />}
          <View style={s.stepIcon}>{step.icon}</View>
          <View style={{ flex: 1 }}>
            <Text style={[s.stepTitle, step.done && s.stepTitleDone]}>{step.title}</Text>
            <Text style={s.stepSub}>{step.sub}</Text>
          </View>
          {!step.done && <CaretRight color={c.textDim} size={16} />}
        </TouchableOpacity>
      ))}
    </View>
  );
}
