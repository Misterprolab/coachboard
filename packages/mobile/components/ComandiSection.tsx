/**
 * Comandi Partita — scheda assegnazioni calci piazzati.
 * Stessa struttura della scheda cartacea: sezioni e righe fisse,
 * selezione multipla dai convocati (titolari + panchina, con numero),
 * "/" = tutti i nomi elencati svolgono quel compito. Salvataggio
 * automatico come le altre sezioni della partita. PDF A4 stampabile.
 */
import React, { useEffect, useMemo, useRef, useState } from "react";
import { View, Text, TouchableOpacity, TextInput, StyleSheet, ActivityIndicator } from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FilePdf, Copy, Check, PencilSimple, Users } from "phosphor-react-native";
import { useTheme } from "../lib/themeStore";
import type { ThemeColors } from "../lib/themeStore";
import { useI18n } from "../lib/i18n";
import { showToast } from "../lib/toastStore";
import { COMANDI_STRUCTURE, rowKey, comandiProgress, surnameOf } from "../lib/comandi";
import type { ComandiData } from "../lib/comandi";
import { getComandi, saveComandi, copyFromPreviousMatch, getPreviousMatchCandidate } from "../lib/db/queries";
import { exportComandiPdf } from "../lib/pdfExport";
import { formatDateIt } from "../lib/dateUtils";
import { useProfile } from "../lib/profile";

type ConvokedPlayer = { id: string; name: string; number: number | null; isStarter: boolean };

function mkStyles(c: ThemeColors) {
  return StyleSheet.create({
    wrap: { gap: 14 },
    headCard: { backgroundColor: c.bgCard, borderWidth: 1, borderColor: c.border, borderRadius: 14, padding: 14 },
    headTitle: { fontSize: 17, fontWeight: "900", color: c.text },
    headSub: { fontSize: 12.5, color: c.textMuted, marginTop: 4, lineHeight: 18 },
    progressBar: { height: 8, borderRadius: 4, backgroundColor: c.border, overflow: "hidden", marginTop: 10 },
    progressFill: { height: "100%", backgroundColor: c.primary, borderRadius: 4 },
    progressTxt: { fontSize: 12, fontWeight: "700", color: c.textMuted, marginTop: 6 },
    actions: { flexDirection: "row", gap: 8, marginTop: 12, flexWrap: "wrap" },
    pdfBtn: { flexDirection: "row", alignItems: "center", gap: 7, backgroundColor: c.primary, borderRadius: 10, paddingHorizontal: 16, minHeight: 46 },
    pdfTxt: { color: "#fff", fontWeight: "800", fontSize: 13.5 },
    copyBtn: { flexDirection: "row", alignItems: "center", gap: 7, borderWidth: 1, borderColor: c.primary, borderRadius: 10, paddingHorizontal: 14, minHeight: 46 },
    copyTxt: { color: c.primary, fontWeight: "800", fontSize: 13.5 },
    saveState: { fontSize: 12, color: c.textDim, marginTop: 8, fontWeight: "600" },
    section: { backgroundColor: c.bgCard, borderWidth: 1, borderColor: c.border, borderRadius: 14, overflow: "hidden" },
    sectionTitle: { backgroundColor: c.primary + "22", color: c.primary, fontSize: 13, fontWeight: "900", textTransform: "uppercase", letterSpacing: 0.5, paddingHorizontal: 14, paddingVertical: 10 },
    row: { paddingHorizontal: 14, paddingVertical: 11, borderTopWidth: 1, borderTopColor: c.border },
    rowHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
    rowLabel: { fontSize: 13.5, fontWeight: "800", color: c.text },
    rowValue: { fontSize: 13.5, fontWeight: "700", color: c.primary, marginTop: 3 },
    rowEmpty: { fontSize: 12.5, color: c.textDim, marginTop: 3, fontStyle: "italic" },
    noteBtn: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, minHeight: 32 },
    noteBtnTxt: { fontSize: 11.5, fontWeight: "700", color: c.textMuted },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 8 },
    chip: { flexDirection: "row", alignItems: "center", gap: 5, borderWidth: 1, borderColor: c.border, borderRadius: 999, paddingHorizontal: 10, minHeight: 36 },
    chipOn: { backgroundColor: c.primary, borderColor: c.primary },
    chipNum: { fontSize: 11, fontWeight: "900", color: c.accent },
    chipNumOn: { color: "#fff" },
    chipTxt: { fontSize: 12.5, fontWeight: "700", color: c.text },
    chipTxtOn: { color: "#fff" },
    starterDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: c.accent },
    noteInput: { borderWidth: 1, borderColor: c.border, borderRadius: 9, paddingHorizontal: 10, paddingVertical: 9, fontSize: 13, color: c.text, backgroundColor: c.bg, marginTop: 8 },
    notesArea: { borderWidth: 1, borderColor: c.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, color: c.text, backgroundColor: c.bg, minHeight: 90, textAlignVertical: "top", margin: 14 },
    emptyBox: { alignItems: "center", paddingVertical: 22, paddingHorizontal: 18, gap: 8 },
    emptyTxt: { fontSize: 13.5, color: c.textMuted, textAlign: "center", lineHeight: 19 },
  });
}

export default function ComandiSection({
  match, matchId, qc,
}: {
  match: any;
  matchId: string;
  qc: any;
}) {
  const c = useTheme((s) => s.colors);
  const s = useMemo(() => mkStyles(c), [c]);
  const { t } = useI18n();
  const profile = useProfile();
  const [data, setData] = useState<ComandiData>({ assignments: {}, rowNotes: {}, matchNotes: null });
  const [noteOpen, setNoteOpen] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [pdfBusy, setPdfBusy] = useState(false);
  const [confirmCopy, setConfirmCopy] = useState(false);
  const loadedRef = useRef(false);
  const timerRef = useRef<any>(null);
  const dataRef = useRef(data);
  dataRef.current = data;

  const comandiQ = useQuery<ComandiData>({
    queryKey: ["comandi", matchId],
    queryFn: () => getComandi(matchId) as Promise<ComandiData>,
    enabled: !!matchId,
  });
  const prevQ = useQuery({
    queryKey: ["previous-candidate", matchId],
    queryFn: () => getPreviousMatchCandidate(matchId),
    enabled: !!matchId,
  });

  useEffect(() => {
    if (comandiQ.data && !loadedRef.current) {
      loadedRef.current = true;
      setData({
        assignments: comandiQ.data.assignments ?? {},
        rowNotes: comandiQ.data.rowNotes ?? {},
        matchNotes: comandiQ.data.matchNotes ?? null,
      });
    }
  }, [comandiQ.data]);

  // Convocati: titolari + panchina, con numero di maglia della partita
  const convoked: ConvokedPlayer[] = useMemo(() => {
    const starterIds = new Set((match.lineup ?? []).map((l: any) => l.playerId));
    const list = (match.convocations ?? []).map((cv: any) => ({
      id: cv.playerId,
      name: cv.player?.name ?? "—",
      number: cv.jerseyNumber ?? cv.player?.number ?? null,
      isStarter: starterIds.has(cv.playerId),
    }));
    return list.sort((a: ConvokedPlayer, b: ConvokedPlayer) => {
      if (a.isStarter !== b.isStarter) return a.isStarter ? -1 : 1;
      const na = a.number ?? 999, nb = b.number ?? 999;
      return na !== nb ? na - nb : a.name.localeCompare(b.name);
    });
  }, [match]);

  const byId = useMemo(() => new Map(convoked.map((p) => [p.id, p])), [convoked]);
  const progress = comandiProgress(data);
  const isEmpty = progress.filled === 0 && !data.matchNotes;

  const scheduleSave = (next: ComandiData) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setSaveState("saving");
    timerRef.current = setTimeout(async () => {
      try {
        await saveComandi(matchId, next);
        setSaveState("saved");
        qc.invalidateQueries({ queryKey: ["match", matchId] });
      } catch (e: any) {
        setSaveState("error");
        showToast(e?.message ?? t("Salvataggio comandi non riuscito", "Could not save set pieces"));
      }
    }, 700);
  };

  useEffect(() => () => {
    // Salva subito eventuali modifiche in sospeso quando si cambia scheda
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      saveComandi(matchId, dataRef.current).catch(() => {});
    }
  }, [matchId]);

  const togglePlayer = (key: string, playerId: string) => {
    const cur = data.assignments[key] ?? [];
    const nextIds = cur.includes(playerId) ? cur.filter((x) => x !== playerId) : [...cur, playerId];
    const assignments = { ...data.assignments };
    if (nextIds.length > 0) assignments[key] = nextIds; else delete assignments[key];
    const next = { ...data, assignments };
    setData(next);
    scheduleSave(next);
  };

  const setRowNote = (key: string, note: string) => {
    const rowNotes = { ...data.rowNotes };
    if (note.trim()) rowNotes[key] = note; else delete rowNotes[key];
    const next = { ...data, rowNotes };
    setData(next);
    scheduleSave(next);
  };

  const setMatchNotes = (notes: string) => {
    const next = { ...data, matchNotes: notes || null };
    setData(next);
    scheduleSave(next);
  };

  const copyMutation = useMutation({
    mutationFn: () => copyFromPreviousMatch(matchId),
    onSuccess: (res: any) => {
      loadedRef.current = false;
      qc.invalidateQueries({ queryKey: ["comandi", matchId] });
      qc.invalidateQueries({ queryKey: ["match", matchId] });
      setConfirmCopy(false);
      showToast(t(
        `Copiati dalla partita vs ${res?.sourceOpponent ?? "precedente"}: ${res?.convocati ?? 0} convocati, ${res?.titolari ?? 0} titolari e i comandi`,
        "Copied from previous match"
      ));
    },
    onError: (e: any) => showToast(e?.message ?? t("Copia non riuscita", "Copy failed")),
  });

  const doPdf = () => {
    setPdfBusy(true);
    const team = profile.activeTeam();
    const sections = COMANDI_STRUCTURE.map((sec) => ({
      title: sec.title,
      rows: sec.rows.map((r) => {
        const key = rowKey(sec.key, r.key);
        const ids = data.assignments[key] ?? [];
        return {
          label: r.label,
          players: ids.map((pid) => surnameOf(byId.get(pid)?.name ?? "")).filter(Boolean).join("/"),
          note: data.rowNotes[key],
        };
      }),
    }));
    exportComandiPdf(
      { teamName: team?.name || "MisterProLab", logoUrl: team?.logoUri, title: "Comandi Partita", subtitle: `vs ${match.opponent}` },
      {
        opponent: match.opponent,
        date: formatDateIt(match.date),
        time: match.time ?? null,
        venue: match.venue ?? null,
        competition: match.competition ?? null,
        formation: match.formation ?? null,
        coachName: profile.displayName(),
        sections,
        matchNotes: data.matchNotes,
      }
    );
    setTimeout(() => setPdfBusy(false), 2500);
  };

  if (comandiQ.isLoading) {
    return <View style={{ padding: 30, alignItems: "center" }}><ActivityIndicator color={c.primary} /></View>;
  }

  const prev = (prevQ.data as any)?.previous;

  return (
    <View style={s.wrap}>
      <View style={s.headCard}>
        <Text style={s.headTitle}>{t("Comandi Partita", "Set-piece plan")}</Text>
        <Text style={s.headSub}>
          {t(
            "Tocca i nomi per assegnare ogni compito. Più nomi in una riga (uniti da /) svolgono tutti quel compito; un giocatore può avere due compiti nella stessa situazione.",
            "Tap names to assign each task. Multiple names in a row (joined by /) all perform that task."
          )}
        </Text>
        <View style={s.progressBar}>
          <View style={[s.progressFill, { width: `${progress.total > 0 ? Math.round((progress.filled / progress.total) * 100) : 0}%` }]} />
        </View>
        <Text style={s.progressTxt}>{progress.filled}/{progress.total} {t("righe compilate", "rows filled")}</Text>
        <View style={s.actions}>
          <TouchableOpacity style={s.pdfBtn} onPress={doPdf} disabled={pdfBusy}>
            {pdfBusy ? <ActivityIndicator size="small" color="#fff" /> : <FilePdf color="#fff" size={18} weight="fill" />}
            <Text style={s.pdfTxt}>{pdfBusy ? t("Genero il PDF…", "Generating PDF…") : t("PDF scheda A4", "A4 sheet PDF")}</Text>
          </TouchableOpacity>
          {prev && (
            confirmCopy ? (
              <>
                <TouchableOpacity style={[s.copyBtn, { borderColor: c.danger }]} onPress={() => copyMutation.mutate()} disabled={copyMutation.isPending}>
                  {copyMutation.isPending ? <ActivityIndicator size="small" color={c.danger} /> : <Check color={c.danger} size={16} weight="bold" />}
                  <Text style={[s.copyTxt, { color: c.danger }]}>{t("Confermi? Sostituisce convocati, formazione e comandi", "Confirm? Replaces squad, lineup and set pieces")}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={s.copyBtn} onPress={() => setConfirmCopy(false)}>
                  <Text style={s.copyTxt}>{t("Annulla", "Cancel")}</Text>
                </TouchableOpacity>
              </>
            ) : (
              <TouchableOpacity style={s.copyBtn} onPress={() => (isEmpty ? copyMutation.mutate() : setConfirmCopy(true))}>
                <Copy color={c.primary} size={16} weight="bold" />
                <Text style={s.copyTxt}>{t(`Copia dalla scorsa partita (vs ${prev.opponent})`, "Copy from previous match")}</Text>
              </TouchableOpacity>
            )
          )}
        </View>
        <Text style={s.saveState}>
          {saveState === "saving" ? t("Salvataggio in corso…", "Saving…")
            : saveState === "saved" ? t("Comandi salvati ✓", "Saved ✓")
            : saveState === "error" ? t("Salvataggio non riuscito: controlla la connessione", "Save failed")
            : t("Le modifiche si salvano da sole", "Changes save automatically")}
        </Text>
      </View>

      {convoked.length === 0 ? (
        <View style={[s.section, s.emptyBox]}>
          <Users color={c.textDim} size={34} weight="fill" />
          <Text style={s.emptyTxt}>
            {t("Prima convoca i giocatori nella scheda Convocati: i comandi si assegnano tra titolari e panchina.", "Call up players first: set pieces are assigned among starters and bench.")}
          </Text>
        </View>
      ) : (
        COMANDI_STRUCTURE.map((sec) => (
          <View key={sec.key} style={s.section}>
            <Text style={s.sectionTitle}>{sec.title}</Text>
            {sec.rows.map((r) => {
              const key = rowKey(sec.key, r.key);
              const ids = data.assignments[key] ?? [];
              const note = data.rowNotes[key] ?? "";
              return (
                <View key={key} style={s.row}>
                  <View style={s.rowHead}>
                    <Text style={s.rowLabel}>{r.label}</Text>
                    <TouchableOpacity style={s.noteBtn} onPress={() => setNoteOpen(noteOpen === key ? null : key)}>
                      <PencilSimple color={c.textMuted} size={13} />
                      <Text style={s.noteBtnTxt}>{note ? t("Nota ✓", "Note ✓") : t("Nota", "Note")}</Text>
                    </TouchableOpacity>
                  </View>
                  {ids.length > 0 ? (
                    <Text style={s.rowValue}>{ids.map((pid) => surnameOf(byId.get(pid)?.name ?? "")).join("/")}</Text>
                  ) : (
                    <Text style={s.rowEmpty}>{t("Nessuno assegnato", "Nobody assigned")}</Text>
                  )}
                  <View style={s.chips}>
                    {convoked.map((p) => {
                      const on = ids.includes(p.id);
                      return (
                        <TouchableOpacity key={p.id} style={[s.chip, on && s.chipOn]} onPress={() => togglePlayer(key, p.id)}>
                          {p.number != null && <Text style={[s.chipNum, on && s.chipNumOn]}>{p.number}</Text>}
                          <Text style={[s.chipTxt, on && s.chipTxtOn]}>{surnameOf(p.name)}</Text>
                          {p.isStarter && <View style={[s.starterDot, on && { backgroundColor: "#fff" }]} />}
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                  {noteOpen === key && (
                    <TextInput
                      style={s.noteInput}
                      value={note}
                      onChangeText={(v) => setRowNote(key, v)}
                      placeholder={t("Nota per questa riga (facoltativa)", "Optional note for this row")}
                      placeholderTextColor={c.textDim}
                    />
                  )}
                  {note && noteOpen !== key ? <Text style={[s.rowEmpty, { marginTop: 6 }]}>{note}</Text> : null}
                </View>
              );
            })}
          </View>
        ))
      )}

      <View style={s.section}>
        <Text style={s.sectionTitle}>{t("Note partita", "Match notes")}</Text>
        <TextInput
          style={s.notesArea}
          value={data.matchNotes ?? ""}
          onChangeText={setMatchNotes}
          multiline
          placeholder={t("Es. Pressione alta, uomo contro uomo sulla loro uscita…", "E.g. High press, man-to-man on their build-up…")}
          placeholderTextColor={c.textDim}
        />
      </View>
    </View>
  );
}
