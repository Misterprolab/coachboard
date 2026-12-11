/**
 * Guida di avvio per i nuovi allenatori: 4 passi con avanzamento reale
 * (rosa, prima seduta, prima partita, libreria). Si può chiudere e
 * non ricompare; sparisce da sola quando tutti i passi sono fatti.
 */
import React, { useEffect, useMemo, useState } from "react";
import { View, Text, TouchableOpacity, StyleSheet, Platform } from "react-native";
import { CheckCircle, X, Users, ListBullets, CalendarBlank, BookOpen, CaretRight } from "phosphor-react-native";
import { useTheme } from "../lib/themeStore";
import type { ThemeColors } from "../lib/themeStore";
import { useI18n } from "../lib/i18n";
import { getEmail } from "../lib/authStore";

const DISMISS_KEY = "cb_onboarding_dismissed";
const LIBRARY_KEY = "cb_onboarding_library_seen";

function readFlag(key: string): boolean {
  if (Platform.OS !== "web") return false;
  try {
    const email = getEmail() ?? "";
    return localStorage.getItem(`${key}:${email}`) === "1";
  } catch { return false; }
}
function writeFlag(key: string) {
  if (Platform.OS !== "web") return;
  try {
    const email = getEmail() ?? "";
    localStorage.setItem(`${key}:${email}`, "1");
  } catch {}
}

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
    dismiss: { padding: 6 },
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
  const [dismissed, setDismissed] = useState(true);
  const [librarySeen, setLibrarySeen] = useState(false);

  useEffect(() => {
    setDismissed(readFlag(DISMISS_KEY));
    setLibrarySeen(readFlag(LIBRARY_KEY));
  }, []);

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
  if (dismissed || allDone) return null;

  const go = (step: typeof steps[number]) => {
    if (step.key === "library") { writeFlag(LIBRARY_KEY); setLibrarySeen(true); }
    onNavigate(step.route);
  };

  return (
    <View style={s.card}>
      <View style={s.head}>
        <View style={{ flex: 1 }}>
          <Text style={s.title}>{t("Inizia da qui, Mister", "Start here, Coach")}</Text>
          <Text style={s.sub}>{t("Quattro passi e CoachBoard è pronto per la tua settimana.", "Four steps and CoachBoard is ready for your week.")}</Text>
        </View>
        <TouchableOpacity style={s.dismiss} onPress={() => { writeFlag(DISMISS_KEY); setDismissed(true); }} accessibilityLabel={t("Chiudi la guida", "Dismiss guide")}>
          <X color={c.textDim} size={18} weight="bold" />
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
