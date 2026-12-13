/**
 * Tutorial di primo accesso: tour guidato delle funzionalità di CoachBoard.
 *
 * Si mostra una sola volta al primo accesso (flag server tutorialSeenAt),
 * è saltabile in qualsiasi momento ("Salta" sempre visibile) e si può
 * rivedere dalle impostazioni. Convive con la guida "Inizia da qui,
 * Mister": il tour presenta le funzionalità, la checklist guida le prime
 * azioni (rosa, seduta, partita).
 */
import React, { useMemo, useState } from "react";
import { View, Text, TouchableOpacity, StyleSheet, Modal, ScrollView, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  Trophy, Users, BookOpen, CalendarCheck, ChalkboardTeacher, SoccerBall,
  Crosshair, ChartBar, FilePdf, Sparkle, Palette, Check, CaretLeft, CaretRight,
} from "phosphor-react-native";
import { useTheme } from "../lib/themeStore";
import type { ThemeColors } from "../lib/themeStore";
import { useI18n } from "../lib/i18n";

type Step = {
  key: string;
  icon: (c: ThemeColors) => React.ReactNode;
  titleIt: string; titleEn: string;
  bodyIt: string; bodyEn: string;
  bulletsIt: string[]; bulletsEn: string[];
  pitch?: boolean;
};

const STEPS: Step[] = [
  {
    key: "welcome",
    icon: (c) => <Trophy color={c.accent} size={54} weight="fill" />,
    titleIt: "Benvenuto in CoachBoard",
    titleEn: "Welcome to CoachBoard",
    bodyIt: "Allena i dilettanti come professionisti: rosa, allenamenti, partite e statistiche in un'unica app, sempre con te.",
    bodyEn: "Coach amateurs like professionals: roster, training, matches and stats in one app, always with you.",
    bulletsIt: ["Tutto il lavoro del mister in un posto solo", "Dati salvati sul server, su ogni dispositivo", "PDF pronti da stampare per il campo"],
    bulletsEn: ["All your coaching work in one place", "Data saved on the server, on every device", "Print-ready PDFs for the pitch"],
  },
  {
    key: "roster",
    icon: (c) => <Users color={c.primary} size={54} weight="fill" />,
    titleIt: "La rosa",
    titleEn: "Your roster",
    bodyIt: "Aggiungi i tuoi giocatori con numero di maglia e ruolo, oppure importali in blocco da un elenco: la rosa è la base di tutto il resto.",
    bodyEn: "Add your players with shirt number and role, or import them in bulk from a list: the roster is the base of everything else.",
    bulletsIt: ["Numeri di maglia e ruoli", "Importazione rapida da elenco", "Scheda giocatore con statistiche"],
    bulletsEn: ["Shirt numbers and roles", "Fast list import", "Player card with stats"],
  },
  {
    key: "library",
    icon: (c) => <BookOpen color={c.primary} size={54} weight="fill" />,
    titleIt: "Esercitazioni pronte",
    titleEn: "Ready-made drills",
    bodyIt: "130 esercitazioni in 7 categorie, già descritte e pronte da usare. Puoi anche crearne di tue e salvarle nella tua libreria.",
    bodyEn: "130 drills in 7 categories, already described and ready to use. You can also create your own and save them to your library.",
    bulletsIt: ["130 esercitazioni in 7 categorie", "Preferiti per ritrovarle subito", "Le tue esercitazioni personalizzate"],
    bulletsEn: ["130 drills in 7 categories", "Favorites for quick access", "Your own custom drills"],
  },
  {
    key: "sessions",
    icon: (c) => <CalendarCheck color={c.primary} size={54} weight="fill" />,
    titleIt: "Le sedute di allenamento",
    titleEn: "Training sessions",
    bodyIt: "Componi l'allenamento in pochi tocchi: esercitazioni ordinate, durate, presenze dei giocatori e PDF della seduta da portare in campo.",
    bodyEn: "Build training in a few taps: ordered drills, durations, player attendance and a session PDF to take to the pitch.",
    bulletsIt: ["Generatore rapido o costruzione libera", "Presenze segnate in un attimo", "PDF della seduta in un tocco"],
    bulletsEn: ["Quick generator or free build", "Attendance in seconds", "Session PDF in one tap"],
  },
  {
    key: "tactical",
    icon: (c) => <ChalkboardTeacher color={c.primary} size={54} weight="fill" />,
    titleIt: "Campo Tattico",
    titleEn: "Tactical Board",
    bodyIt: "Disegna schemi e situazioni di gioco con frecce di passaggio e movimento: salva le tue lavagne, stampale in PDF o raccoglile nel tuo Libro schemi.",
    bodyEn: "Draw schemes and game situations with passing and movement arrows: save your boards, print them as PDFs or collect them in your scheme book.",
    bulletsIt: ["Frecce per passaggi, movimenti e tiri", "Schemi salvati sul server, con note", "PDF singolo e Libro schemi stampabile"],
    bulletsEn: ["Arrows for passes, runs and shots", "Schemes saved on the server, with notes", "Single PDF and printable scheme book"],
    pitch: true,
  },
  {
    key: "matches",
    icon: (c) => <SoccerBall color={c.primary} size={54} weight="fill" />,
    titleIt: "Le partite",
    titleEn: "Matches",
    bodyIt: "Convocazioni, formazione sul campo con ruoli automatici dalla posizione, gol, cambi, cartellini e voti: tutta la gara in un'unica scheda.",
    bodyEn: "Call-ups, lineup on the pitch with automatic roles from position, goals, substitutions, cards and ratings: the whole match in one sheet.",
    bulletsIt: ["Formazione con ruoli automatici", "Gol, cambi e cartellini al volo", "Voti e note a fine gara"],
    bulletsEn: ["Lineup with automatic roles", "Goals, subs and cards on the fly", "Ratings and notes after the match"],
    pitch: true,
  },
  {
    key: "comandi",
    icon: (c) => <Crosshair color={c.primary} size={54} weight="fill" />,
    titleIt: "Comandi Partita",
    titleEn: "Set-piece plan",
    bodyIt: "Assegna i compiti sui calci piazzati — angoli, punizioni, rigoristi, barriera — personalizza i comandi come vuoi e copia tutto dalla scorsa partita.",
    bodyEn: "Assign set-piece duties — corners, free kicks, penalty takers, wall — customize the commands and copy everything from the last match.",
    bulletsIt: ["Compiti personalizzabili per ogni mister", "Copia dalla partita precedente", "Scheda A4 pronta da stampare"],
    bulletsEn: ["Commands customizable for every coach", "Copy from the previous match", "Print-ready A4 sheet"],
    pitch: true,
  },
  {
    key: "stats",
    icon: (c) => <ChartBar color={c.primary} size={54} weight="fill" />,
    titleIt: "Statistiche",
    titleEn: "Statistics",
    bodyIt: "Minuti giocati, gol, assist, presenze e voti per ogni giocatore: i numeri della tua squadra sempre aggiornati, senza fogli sparsi.",
    bodyEn: "Minutes played, goals, assists, attendance and ratings for every player: your squad numbers always up to date, no loose sheets.",
    bulletsIt: ["Minuti reali per giocatore", "Gol, assist e clean sheet", "Presenze agli allenamenti"],
    bulletsEn: ["Real minutes per player", "Goals, assists and clean sheets", "Training attendance"],
  },
  {
    key: "pdf",
    icon: (c) => <FilePdf color={c.primary} size={54} weight="fill" />,
    titleIt: "Foglio Partita e PDF",
    titleEn: "Match sheet and PDFs",
    bodyIt: "Foglio Partita, Comandi, sedute e il tuo Libro schemi si stampano in PDF A4 con un tocco: formazione, panchina, specialisti e spazio per le note in panchina.",
    bodyEn: "Match sheet, set-piece plan, sessions and your scheme book print as A4 PDFs in one tap: lineup, bench, specialists and space for bench notes.",
    bulletsIt: ["Una pagina A4, tutto leggibile", "Logo della tua squadra in testa", "Note ed eventi partita inclusi"],
    bulletsEn: ["One A4 page, all readable", "Your team logo on top", "Match notes and events included"],
  },
  {
    key: "personalize",
    icon: (c) => <Palette color={c.accent} size={54} weight="fill" />,
    titleIt: "Rendi CoachBoard tuo",
    titleEn: "Make CoachBoard yours",
    bodyIt: "Scegli il tema che preferisci — Chiaro, Verde MisterProLab o Scuro — e carica logo e colori della tua squadra: li trovi anche nei PDF che stampi.",
    bodyEn: "Pick your favorite theme — Light, MisterProLab Green or Dark — and add your team logo and colors: they also appear in the PDFs you print.",
    bulletsIt: ["Tema da Impostazioni → Tema", "Logo e colori della tua squadra", "Colori e logo anche nei PDF"],
    bulletsEn: ["Theme under Settings → Theme", "Your team logo and colors", "Colors and logo in PDFs too"],
  },
  {
    key: "trial",
    icon: (c) => <Sparkle color={c.accent} size={54} weight="fill" />,
    titleIt: "Prova gratuita di 15 giorni",
    titleEn: "15-day free trial",
    bodyIt: "Hai 15 giorni per provare tutto gratis; poi CoachBoard costa 19,99 € all'anno. Per aiuto o domande ci trovi su Instagram e Telegram @misterprolab.",
    bodyEn: "You have 15 days to try everything free; then CoachBoard is €19.99/year. For help or questions find us on Instagram and Telegram @misterprolab.",
    bulletsIt: ["15 giorni gratis, tutte le funzioni", "Poi 19,99 € all'anno", "Supporto su Instagram e Telegram"],
    bulletsEn: ["15 free days, all features", "Then €19.99/year", "Support on Instagram and Telegram"],
  },
];

function mkStyles(c: ThemeColors) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: c.bg },
    header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingTop: 14 },
    counter: { fontSize: 13, fontWeight: "800", color: c.textMuted },
    skipBtn: { minHeight: 44, justifyContent: "center", paddingHorizontal: 14, borderRadius: 12, backgroundColor: c.bgCard, borderWidth: 1, borderColor: c.border },
    skipTxt: { fontSize: 14, fontWeight: "800", color: c.textMuted },
    scroll: { flex: 1 },
    scrollContent: { paddingHorizontal: 24, paddingTop: 18, paddingBottom: 12, alignItems: "center" },
    hero: {
      width: 150, height: 150, borderRadius: 75, backgroundColor: c.bgCard,
      borderWidth: 2, borderColor: c.primary + "66", alignItems: "center", justifyContent: "center",
      overflow: "hidden",
    },
    heroPitch: { backgroundColor: "#14532d", borderColor: c.primary },
    pitchLine: { position: "absolute", borderColor: "#ffffff55", borderWidth: 1.5 },
    title: { fontSize: 27, fontWeight: "900", color: c.text, textAlign: "center", marginTop: 26 },
    body: { fontSize: 16, color: c.textMuted, textAlign: "center", lineHeight: 24, marginTop: 12, maxWidth: 520 },
    bullets: { marginTop: 22, gap: 10, width: "100%", maxWidth: 480 },
    bullet: { flexDirection: "row", alignItems: "center", gap: 11, backgroundColor: c.bgCard, borderWidth: 1, borderColor: c.border, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12 },
    bulletTxt: { flex: 1, fontSize: 14.5, fontWeight: "700", color: c.text },
    footer: { paddingHorizontal: 20, paddingBottom: 16, paddingTop: 8 },
    dots: { flexDirection: "row", justifyContent: "center", gap: 7, marginBottom: 16 },
    dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: c.border },
    dotActive: { backgroundColor: c.primary, width: 22 },
    navRow: { flexDirection: "row", gap: 12 },
    backBtn: { minHeight: 54, paddingHorizontal: 18, borderRadius: 14, borderWidth: 1, borderColor: c.border, backgroundColor: c.bgCard, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4 },
    backTxt: { fontSize: 15, fontWeight: "800", color: c.textMuted },
    nextBtn: { flex: 1, minHeight: 54, borderRadius: 14, backgroundColor: c.primary, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
    nextTxt: { fontSize: 16, fontWeight: "900", color: "#ffffff" },
  });
}

export default function TutorialTour({
  visible,
  onFinish,
}: {
  visible: boolean;
  /** mode: "completed" = arrivato in fondo; "skipped" = Salta/chiusura anticipata */
  onFinish: (mode: "completed" | "skipped") => void;
}) {
  const c = useTheme((s) => s.colors);
  const s = useMemo(() => mkStyles(c), [c]);
  const { t, lang } = useI18n();
  const { width } = useWindowDimensions();
  const [step, setStep] = useState(0);
  const total = STEPS.length;
  const cur = STEPS[step];
  const isLast = step === total - 1;

  // Ogni apertura riparte dal primo passo (anche in revisione)
  const [wasVisible, setWasVisible] = useState(false);
  if (visible && !wasVisible) { setWasVisible(true); setStep(0); }
  if (!visible && wasVisible) setWasVisible(false);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={() => onFinish("skipped")}>
      <SafeAreaView style={s.root}>
        <View style={s.header}>
          <Text style={s.counter}>{t(`Passo ${step + 1} di ${total}`, `Step ${step + 1} of ${total}`)}</Text>
          <TouchableOpacity style={s.skipBtn} onPress={() => onFinish("skipped")} accessibilityLabel={t("Salta il tutorial", "Skip tutorial")}>
            <Text style={s.skipTxt}>{t("Salta", "Skip")}</Text>
          </TouchableOpacity>
        </View>

        <ScrollView style={s.scroll} contentContainerStyle={s.scrollContent} showsVerticalScrollIndicator={false}>
          <View style={[s.hero, cur.pitch && s.heroPitch]}>
            {cur.pitch && (
              <>
                <View style={[s.pitchLine, { left: 0, right: 0, top: 74, height: 0 }]} />
                <View style={[s.pitchLine, { width: 56, height: 56, borderRadius: 28, left: 47, top: 47 }]} />
                <View style={[s.pitchLine, { width: 74, height: 26, left: 38, top: 0, borderTopWidth: 0 }]} />
                <View style={[s.pitchLine, { width: 74, height: 26, left: 38, bottom: 0, borderBottomWidth: 0 }]} />
              </>
            )}
            {cur.icon(c)}
          </View>

          <Text style={s.title}>{t(cur.titleIt, cur.titleEn)}</Text>
          <Text style={s.body}>{t(cur.bodyIt, cur.bodyEn)}</Text>

          <View style={s.bullets}>
            {(lang === "it" ? cur.bulletsIt : cur.bulletsEn).map((b) => (
              <View key={b} style={s.bullet}>
                <Check color={c.primary} size={20} weight="bold" />
                <Text style={s.bulletTxt}>{b}</Text>
              </View>
            ))}
          </View>
        </ScrollView>

        <View style={s.footer}>
          <View style={s.dots}>
            {STEPS.map((st, i) => (
              <View key={st.key} style={[s.dot, i === step && s.dotActive]} />
            ))}
          </View>
          <View style={s.navRow}>
            {step > 0 && (
              <TouchableOpacity style={s.backBtn} onPress={() => setStep(step - 1)} accessibilityLabel={t("Indietro", "Back")}>
                <CaretLeft color={c.textMuted} size={18} weight="bold" />
                <Text style={s.backTxt}>{t("Indietro", "Back")}</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={s.nextBtn}
              onPress={() => (isLast ? onFinish("completed") : setStep(step + 1))}
              accessibilityLabel={isLast ? t("Inizia a usare CoachBoard", "Start using CoachBoard") : t("Avanti", "Next")}
            >
              <Text style={s.nextTxt}>{isLast ? t("Inizia a usare CoachBoard", "Start using CoachBoard") : t("Avanti", "Next")}</Text>
              {!isLast && <CaretRight color="#ffffff" size={18} weight="bold" />}
            </TouchableOpacity>
          </View>
          {width > 700 && <View style={{ height: 4 }} />}
        </View>
      </SafeAreaView>
    </Modal>
  );
}
