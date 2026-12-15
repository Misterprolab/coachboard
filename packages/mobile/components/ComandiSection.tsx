/**
 * Comandi Partita — scheda assegnazioni calci piazzati.
 * La struttura (sezioni e compiti) è personalizzabile dal coach: si carica
 * da GET /comandi-structure (fallback: struttura standard) e si modifica in
 * modalità "Modifica compiti" (rinomina, riordina, aggiungi, elimina).
 * Le assegnazioni restano ancorate alle chiavi stabili dei compiti, quindi
 * rinomine e riordini non le toccano. Selezione multipla dai convocati
 * (titolari + panchina, con numero), "/" = tutti i nomi elencati svolgono
 * quel compito. Salvataggio automatico. PDF A4 stampabile.
 */
import React, { useEffect, useMemo, useRef, useState } from "react";
import { View, Text, TouchableOpacity, TextInput, StyleSheet, ActivityIndicator } from "react-native";
import { useMutation, useQuery } from "@tanstack/react-query";
import { FilePdf, Copy, Check, PencilSimple, Users, ArrowUp, ArrowDown, Trash, Plus, X, ArrowCounterClockwise } from "phosphor-react-native";
import { useTheme } from "../lib/themeStore";
import type { ThemeColors } from "../lib/themeStore";
import { useI18n } from "../lib/i18n";
import { showToast } from "../lib/toastStore";
import {
  DEFAULT_COMANDI_STRUCTURE, rowKey, comandiProgress, surnameOf,
  cloneStructure, newSectionKey, newRowKey, validateStructureClient,
} from "../lib/comandi";
import type { ComandiData, ComandiSection as ComandiSectionType } from "../lib/comandi";
import {
  getComandi, saveComandi, copyFromPreviousMatch, getPreviousMatchCandidate,
  getComandiStructure, saveComandiStructure, resetComandiStructure,
} from "../lib/db/queries";
import { exportComandiPdf } from "../lib/pdfExport";
import { formatDateIt } from "../lib/dateUtils";
import { useProfile } from "../lib/profile";

type ConvokedPlayer = {
  id: string; name: string; number: number | null; isStarter: boolean;
  // Campi strutturati: il cognome nei Comandi viene da lastName, non
  // dall'ultima parola della scritta (con "Rossi Mario" usciva "Mario").
  firstName?: string | null; lastName?: string | null; nameOrder?: string | null; surname?: string | null;
};
type ConfirmDelete = { kind: "row" | "section"; sectionKey: string; rowKey?: string; label: string } | null;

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
    // ── Modalità modifica struttura ──
    editBar: { backgroundColor: c.accent + "1A", borderWidth: 1, borderColor: c.accent, borderRadius: 14, padding: 14 },
    editBarTitle: { fontSize: 14.5, fontWeight: "900", color: c.text },
    editBarSub: { fontSize: 12.5, color: c.textMuted, marginTop: 4, lineHeight: 18 },
    editError: { fontSize: 12.5, fontWeight: "700", color: c.danger, marginTop: 8, lineHeight: 17 },
    doneBtn: { flexDirection: "row", alignItems: "center", gap: 7, backgroundColor: c.primary, borderRadius: 10, paddingHorizontal: 18, minHeight: 46 },
    doneTxt: { color: "#fff", fontWeight: "800", fontSize: 13.5 },
    cancelBtn: { flexDirection: "row", alignItems: "center", gap: 7, borderWidth: 1, borderColor: c.border, borderRadius: 10, paddingHorizontal: 16, minHeight: 46, backgroundColor: c.bgCard },
    cancelTxt: { color: c.text, fontWeight: "800", fontSize: 13.5 },
    resetBtn: { flexDirection: "row", alignItems: "center", gap: 7, borderWidth: 1, borderColor: c.danger, borderRadius: 10, paddingHorizontal: 14, minHeight: 46 },
    resetTxt: { color: c.danger, fontWeight: "800", fontSize: 13 },
    sectionHeadEdit: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: c.primary + "22", paddingHorizontal: 10, paddingVertical: 8 },
    sectionTitleInput: { flex: 1, minWidth: 0, minHeight: 44, borderWidth: 1, borderColor: c.border, borderRadius: 9, paddingHorizontal: 10, fontSize: 13.5, fontWeight: "800", color: c.text, backgroundColor: c.bg },
    rowEdit: { flexDirection: "row", alignItems: "center", gap: 6 },
    rowLabelInput: { flex: 1, minWidth: 0, minHeight: 44, borderWidth: 1, borderColor: c.border, borderRadius: 9, paddingHorizontal: 10, fontSize: 13.5, fontWeight: "700", color: c.text, backgroundColor: c.bg },
    iconBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: c.border, borderRadius: 9, backgroundColor: c.bgCard },
    iconBtnOff: { opacity: 0.3 },
    iconBtnDanger: { borderColor: c.danger },
    assignedHint: { fontSize: 12, fontWeight: "700", color: c.primary, marginTop: 6 },
    addBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, borderWidth: 1, borderStyle: "dashed", borderColor: c.primary, borderRadius: 10, minHeight: 46, margin: 12 },
    addTxt: { color: c.primary, fontWeight: "800", fontSize: 13.5 },
    addSectionBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, borderWidth: 1, borderStyle: "dashed", borderColor: c.primary, borderRadius: 14, minHeight: 52, backgroundColor: c.bgCard },
    confirmBox: { backgroundColor: c.danger + "14", borderWidth: 1, borderColor: c.danger, borderRadius: 10, padding: 12, marginTop: 10, gap: 10 },
    confirmTxt: { fontSize: 12.5, fontWeight: "700", color: c.text, lineHeight: 18 },
    confirmRow: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
    dangerBtn: { flexDirection: "row", alignItems: "center", gap: 7, backgroundColor: c.danger, borderRadius: 10, paddingHorizontal: 16, minHeight: 44 },
    dangerTxt: { color: "#fff", fontWeight: "800", fontSize: 13 },
    emptySectionHint: { fontSize: 12.5, color: c.textDim, fontStyle: "italic", paddingHorizontal: 14, paddingVertical: 12 },
  });
}

function moveItem<T>(arr: T[], idx: number, dir: -1 | 1): T[] {
  const j = idx + dir;
  if (j < 0 || j >= arr.length) return arr;
  const next = [...arr];
  [next[idx], next[j]] = [next[j], next[idx]];
  return next;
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
  const [editMode, setEditMode] = useState(false);
  const [draft, setDraft] = useState<ComandiSectionType[] | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<ConfirmDelete>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const loadedRef = useRef(false);
  const timerRef = useRef<any>(null);
  const dataRef = useRef(data);
  dataRef.current = data;
  const dataSnapshotRef = useRef<ComandiData | null>(null);
  const purgedRef = useRef(false);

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
  const structureQ = useQuery({
    queryKey: ["comandi-structure"],
    queryFn: () => getComandiStructure(),
  });

  const structure: ComandiSectionType[] =
    (structureQ.data as any)?.structure ?? DEFAULT_COMANDI_STRUCTURE;
  const customized: boolean = !!(structureQ.data as any)?.customized;
  const displayStructure: ComandiSectionType[] = editMode && draft ? draft : structure;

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
      firstName: cv.player?.firstName ?? null,
      lastName: cv.player?.lastName ?? null,
      nameOrder: cv.player?.nameOrder ?? null,
      surname: cv.player?.surname ?? null,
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
  const progress = comandiProgress(displayStructure, data);
  const isEmpty = progress.filled === 0 && !data.matchNotes;
  // La copia sostituisce anche convocati e formazione: conferma obbligatoria
  // se esiste già qualcosa da perdere, anche con comandi ancora vuoti.
  const hasMatchDataToReplace =
    (match.convocations?.length ?? 0) > 0 || (match.lineup?.length ?? 0) > 0;
  const copyNeedsConfirm = !isEmpty || hasMatchDataToReplace;
  const comandiLoadFailed = comandiQ.isError && !loadedRef.current;

  const scheduleSave = (next: ComandiData) => {
    // Mai salvare sopra dati non caricati: se GET fallisce, la scheda locale
    // vuota cancellerebbe assegnazioni esistenti sul server.
    if (!loadedRef.current) {
      setSaveState("error");
      showToast(t("Comandi non caricati: riprova prima di modificare", "Set pieces not loaded: retry before editing"));
      return;
    }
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
      if (loadedRef.current) saveComandi(matchId, dataRef.current).catch(() => {});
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

  // ─── Modifica struttura ────────────────────────────────────────────────────
  const rowHasData = (key: string) =>
    (dataRef.current.assignments[key] ?? []).length > 0 || !!(dataRef.current.rowNotes[key] ?? "").trim();

  const sectionHasData = (sec: ComandiSectionType) =>
    sec.rows.some((r) => rowHasData(rowKey(sec.key, r.key)));

  const purgeKeys = (keys: string[]) => {
    if (keys.length === 0) return;
    const assignments = { ...dataRef.current.assignments };
    const rowNotes = { ...dataRef.current.rowNotes };
    let changed = false;
    for (const k of keys) {
      if (k in assignments) { delete assignments[k]; changed = true; }
      if (k in rowNotes) { delete rowNotes[k]; changed = true; }
    }
    if (!changed) return;
    purgedRef.current = true;
    const next = { ...dataRef.current, assignments, rowNotes };
    setData(next);
    scheduleSave(next);
  };

  const startEdit = () => {
    dataSnapshotRef.current = {
      assignments: Object.fromEntries(Object.entries(data.assignments).map(([k, v]) => [k, [...v]])),
      rowNotes: { ...data.rowNotes },
      matchNotes: data.matchNotes,
    };
    purgedRef.current = false;
    setDraft(cloneStructure(structure));
    setEditError(null);
    setConfirmDelete(null);
    setConfirmReset(false);
    setFocusKey(null);
    setEditMode(true);
  };

  const cancelEdit = () => {
    // Annulla: scarta la bozza e ripristina le assegnazioni eventualmente
    // rimosse dalle eliminazioni fatte durante la modifica.
    if (purgedRef.current && dataSnapshotRef.current) {
      setData(dataSnapshotRef.current);
      scheduleSave(dataSnapshotRef.current);
    }
    dataSnapshotRef.current = null;
    purgedRef.current = false;
    setDraft(null);
    setEditMode(false);
    setEditError(null);
    setConfirmDelete(null);
    setConfirmReset(false);
    setFocusKey(null);
  };

  const saveStructureMutation = useMutation({
    mutationFn: (st: ComandiSectionType[]) => saveComandiStructure(st),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["comandi-structure"] });
      dataSnapshotRef.current = null;
      purgedRef.current = false;
      setDraft(null);
      setEditMode(false);
      setEditError(null);
      setConfirmDelete(null);
      showToast(t("Struttura comandi aggiornata ✓", "Set-piece structure updated ✓"));
    },
    onError: (e: any) => {
      const msg = e?.message ?? t("Salvataggio struttura non riuscito", "Could not save structure");
      setEditError(msg);
      showToast(msg);
    },
  });

  const resetStructureMutation = useMutation({
    mutationFn: () => resetComandiStructure(),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["comandi-structure"] });
      // Rimuove da questa partita assegnazioni/note dei compiti personalizzati
      const valid = new Set<string>();
      for (const sec of DEFAULT_COMANDI_STRUCTURE) for (const r of sec.rows) valid.add(rowKey(sec.key, r.key));
      const orphans = [
        ...Object.keys(dataRef.current.assignments),
        ...Object.keys(dataRef.current.rowNotes),
      ].filter((k) => !valid.has(k));
      purgeKeys([...new Set(orphans)]);
      dataSnapshotRef.current = null;
      purgedRef.current = false;
      setDraft(null);
      setEditMode(false);
      setConfirmReset(false);
      setEditError(null);
      showToast(t("Struttura standard ripristinata ✓", "Standard structure restored ✓"));
    },
    onError: (e: any) => showToast(e?.message ?? t("Ripristino non riuscito", "Restore failed")),
  });

  const finishEdit = () => {
    if (!draft) return;
    const trimmed = draft.map((sec) => ({
      key: sec.key,
      title: sec.title.trim(),
      rows: sec.rows.map((r) => ({ key: r.key, label: r.label.trim() })),
    }));
    const err = validateStructureClient(trimmed);
    if (err) {
      setEditError(err);
      showToast(err);
      return;
    }
    setEditError(null);
    saveStructureMutation.mutate(trimmed);
  };

  const updateDraft = (fn: (d: ComandiSectionType[]) => ComandiSectionType[]) => {
    setDraft((d) => (d ? fn(cloneStructure(d)) : d));
    setEditError(null);
  };

  const doDeleteRow = (sectionKey: string, rKey: string) => {
    updateDraft((d) => d.map((sec) =>
      sec.key === sectionKey ? { ...sec, rows: sec.rows.filter((r) => r.key !== rKey) } : sec
    ));
    purgeKeys([rowKey(sectionKey, rKey)]);
    setConfirmDelete(null);
  };

  const doDeleteSection = (sectionKey: string) => {
    const sec = draft?.find((x) => x.key === sectionKey);
    updateDraft((d) => d.filter((x) => x.key !== sectionKey));
    if (sec) purgeKeys(sec.rows.map((r) => rowKey(sec.key, r.key)));
    setConfirmDelete(null);
  };

  const addRow = (sectionKey: string) => {
    const rk = newRowKey();
    updateDraft((d) => d.map((sec) =>
      sec.key === sectionKey ? { ...sec, rows: [...sec.rows, { key: rk, label: "" }] } : sec
    ));
    setFocusKey(rowKey(sectionKey, rk));
  };

  const addSection = () => {
    const sk = newSectionKey();
    updateDraft((d) => [...d, { key: sk, title: "", rows: [{ key: newRowKey(), label: "" }] }]);
    setFocusKey(sk);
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
    const sections = structure.map((sec) => ({
      title: sec.title,
      rows: sec.rows.map((r) => {
        const key = rowKey(sec.key, r.key);
        const ids = data.assignments[key] ?? [];
        return {
          label: r.label,
          players: ids.map((pid) => surnameOf(byId.get(pid))).filter(Boolean).join("/"),
          note: data.rowNotes[key],
        };
      }),
    }));
    exportComandiPdf(
      { teamName: team?.name || "MisterProLab", logoUrl: team?.logoUri, accentColor: team?.color ?? null, title: "Comandi Partita", subtitle: `vs ${match.opponent}` },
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

  if (comandiLoadFailed) {
    return (
      <View style={[s.section, s.emptyBox]}>
        <Text style={s.headTitle}>{t("Comandi non caricati", "Set pieces not loaded")}</Text>
        <Text style={s.emptyTxt}>
          {t(
            "Non riesco a leggere i comandi salvati. Non ho toccato nulla: riprova, così evitiamo di sovrascrivere la scheda esistente.",
            "I could not read the saved set pieces. Nothing was changed: retry to avoid overwriting the existing sheet."
          )}
        </Text>
        <TouchableOpacity
          style={s.pdfBtn}
          onPress={() => comandiQ.refetch()}
          disabled={comandiQ.isFetching}
        >
          {comandiQ.isFetching
            ? <ActivityIndicator size="small" color="#fff" />
            : <ArrowCounterClockwise color="#fff" size={16} weight="bold" />}
          <Text style={s.pdfTxt}>{t("Riprova", "Retry")}</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const prev = (prevQ.data as any)?.previous;
  const structureSaving = saveStructureMutation.isPending || resetStructureMutation.isPending;

  const editToolbar = (
    <View style={s.editBar}>
      <Text style={s.editBarTitle}>{t("Modifica compiti", "Edit tasks")}</Text>
      <Text style={s.editBarSub}>
        {t(
          "Rinomina sezioni e compiti, riordinali con le frecce, aggiungine di nuovi o elimina quelli che non usi. Rinominare o spostare un compito non tocca le assegnazioni; eliminarne uno con giocatori assegnati rimuove anche le sue assegnazioni in questa partita.",
          "Rename, reorder, add or delete sections and tasks. Renaming or moving a task keeps its assignments; deleting one with assigned players removes those assignments in this match."
        )}
      </Text>
      {editError ? <Text style={s.editError}>{editError}</Text> : null}
      <View style={s.actions}>
        <TouchableOpacity style={s.doneBtn} onPress={finishEdit} disabled={structureSaving}>
          {saveStructureMutation.isPending ? <ActivityIndicator size="small" color="#fff" /> : <Check color="#fff" size={17} weight="bold" />}
          <Text style={s.doneTxt}>{t("Fatto", "Done")}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={s.cancelBtn} onPress={cancelEdit} disabled={structureSaving}>
          <X color={c.text} size={16} weight="bold" />
          <Text style={s.cancelTxt}>{t("Annulla", "Cancel")}</Text>
        </TouchableOpacity>
        {confirmReset ? (
          <>
            <TouchableOpacity style={s.dangerBtn} onPress={() => resetStructureMutation.mutate()} disabled={structureSaving}>
              {resetStructureMutation.isPending ? <ActivityIndicator size="small" color="#fff" /> : <ArrowCounterClockwise color="#fff" size={16} weight="bold" />}
              <Text style={s.dangerTxt}>{t("Confermi il ripristino?", "Confirm restore?")}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={s.cancelBtn} onPress={() => setConfirmReset(false)} disabled={structureSaving}>
              <Text style={s.cancelTxt}>{t("Annulla", "Cancel")}</Text>
            </TouchableOpacity>
          </>
        ) : (
          <TouchableOpacity style={s.resetBtn} onPress={() => setConfirmReset(true)} disabled={structureSaving}>
            <ArrowCounterClockwise color={c.danger} size={16} weight="bold" />
            <Text style={s.resetTxt}>{t("Ripristina struttura standard", "Restore standard structure")}</Text>
          </TouchableOpacity>
        )}
      </View>
      {confirmReset ? (
        <Text style={s.editError}>
          {t(
            "La scheda torna a sezioni e compiti standard: i compiti personalizzati spariscono e le loro assegnazioni in questa partita vengono rimosse. Le assegnazioni dei compiti standard restano.",
            "The sheet returns to the standard sections and tasks: custom tasks disappear and their assignments in this match are removed. Standard task assignments are kept."
          )}
        </Text>
      ) : null}
    </View>
  );

  return (
    <View style={s.wrap}>
      <View style={s.headCard}>
        <Text style={s.headTitle}>{t("Comandi Partita", "Set-piece plan")}</Text>
        <Text style={s.headSub}>
          {editMode
            ? t("Stai modificando sezioni e compiti della scheda: le assegnazioni si fanno a modifiche finite, con «Fatto».", "You are editing the sheet structure: assignments resume after tapping Done.")
            : t(
                "Tocca i nomi per assegnare ogni compito. Più nomi in una riga (uniti da /) svolgono tutti quel compito; un giocatore può avere due compiti nella stessa situazione.",
                "Tap names to assign each task. Multiple names in a row (joined by /) all perform that task."
              )}
        </Text>
        <View style={s.progressBar}>
          <View style={[s.progressFill, { width: `${progress.total > 0 ? Math.round((progress.filled / progress.total) * 100) : 0}%` }]} />
        </View>
        <Text style={s.progressTxt}>{progress.filled}/{progress.total} {t("righe compilate", "rows filled")}{customized && !editMode ? ` · ${t("struttura personalizzata", "custom structure")}` : ""}</Text>
        {!editMode && (
          <View style={s.actions}>
            <TouchableOpacity style={s.pdfBtn} onPress={doPdf} disabled={pdfBusy}>
              {pdfBusy ? <ActivityIndicator size="small" color="#fff" /> : <FilePdf color="#fff" size={18} weight="fill" />}
              <Text style={s.pdfTxt}>{pdfBusy ? t("Genero il PDF…", "Generating PDF…") : t("PDF scheda A4", "A4 sheet PDF")}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={s.copyBtn} onPress={startEdit}>
              <PencilSimple color={c.primary} size={16} weight="bold" />
              <Text style={s.copyTxt}>{t("Modifica compiti", "Edit tasks")}</Text>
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
                <TouchableOpacity style={s.copyBtn} onPress={() => (copyNeedsConfirm ? setConfirmCopy(true) : copyMutation.mutate())}>
                  <Copy color={c.primary} size={16} weight="bold" />
                  <Text style={s.copyTxt}>{t(`Copia dalla scorsa partita (vs ${prev.opponent})`, "Copy from previous match")}</Text>
                </TouchableOpacity>
              )
            )}
          </View>
        )}
        <Text style={s.saveState}>
          {saveState === "saving" ? t("Salvataggio in corso…", "Saving…")
            : saveState === "saved" ? t("Comandi salvati ✓", "Saved ✓")
            : saveState === "error" ? t("Salvataggio non riuscito: controlla la connessione", "Save failed")
            : t("Le modifiche si salvano da sole", "Changes save automatically")}
        </Text>
      </View>

      {editMode && editToolbar}

      {convoked.length === 0 && !editMode ? (
        <View style={[s.section, s.emptyBox]}>
          <Users color={c.textDim} size={34} weight="fill" />
          <Text style={s.emptyTxt}>
            {t("Prima convoca i giocatori nella scheda Convocati: i comandi si assegnano tra titolari e panchina.", "Call up players first: set pieces are assigned among starters and bench.")}
          </Text>
        </View>
      ) : editMode && draft ? (
        <>
          {draft.map((sec, secIdx) => (
            <View key={sec.key} style={s.section}>
              <View style={s.sectionHeadEdit}>
                <TextInput
                  style={s.sectionTitleInput}
                  value={sec.title}
                  onChangeText={(v) => updateDraft((d) => d.map((x) => x.key === sec.key ? { ...x, title: v } : x))}
                  placeholder={t("Nome sezione (es. Rimesse laterali)", "Section name")}
                  placeholderTextColor={c.textDim}
                  maxLength={80}
                  autoFocus={focusKey === sec.key}
                />
                <TouchableOpacity
                  style={[s.iconBtn, secIdx === 0 && s.iconBtnOff]}
                  disabled={secIdx === 0}
                  onPress={() => updateDraft((d) => moveItem(d, secIdx, -1))}
                >
                  <ArrowUp color={c.text} size={18} weight="bold" />
                </TouchableOpacity>
                <TouchableOpacity
                  style={[s.iconBtn, secIdx === draft.length - 1 && s.iconBtnOff]}
                  disabled={secIdx === draft.length - 1}
                  onPress={() => updateDraft((d) => moveItem(d, secIdx, 1))}
                >
                  <ArrowDown color={c.text} size={18} weight="bold" />
                </TouchableOpacity>
                <TouchableOpacity
                  style={[s.iconBtn, s.iconBtnDanger]}
                  onPress={() => {
                    if (sectionHasData(sec)) setConfirmDelete({ kind: "section", sectionKey: sec.key, label: sec.title.trim() || t("questa sezione", "this section") });
                    else doDeleteSection(sec.key);
                  }}
                >
                  <Trash color={c.danger} size={18} weight="bold" />
                </TouchableOpacity>
              </View>
              {confirmDelete?.kind === "section" && confirmDelete.sectionKey === sec.key && (
                <View style={{ paddingHorizontal: 12 }}>
                  <View style={s.confirmBox}>
                    <Text style={s.confirmTxt}>
                      {t(
                        `Eliminare la sezione «${confirmDelete.label}»? In questa partita ha giocatori assegnati: le sue assegnazioni e note verranno rimosse.`,
                        `Delete section "${confirmDelete.label}"? It has assigned players in this match: its assignments and notes will be removed.`
                      )}
                    </Text>
                    <View style={s.confirmRow}>
                      <TouchableOpacity style={s.dangerBtn} onPress={() => doDeleteSection(sec.key)}>
                        <Trash color="#fff" size={15} weight="bold" />
                        <Text style={s.dangerTxt}>{t("Elimina sezione", "Delete section")}</Text>
                      </TouchableOpacity>
                      <TouchableOpacity style={s.cancelBtn} onPress={() => setConfirmDelete(null)}>
                        <Text style={s.cancelTxt}>{t("Annulla", "Cancel")}</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>
              )}
              {sec.rows.map((r, rowIdx) => {
                const key = rowKey(sec.key, r.key);
                const ids = data.assignments[key] ?? [];
                const confirming = confirmDelete?.kind === "row" && confirmDelete.sectionKey === sec.key && confirmDelete.rowKey === r.key;
                return (
                  <View key={key} style={s.row}>
                    <View style={s.rowEdit}>
                      <TextInput
                        style={s.rowLabelInput}
                        value={r.label}
                        onChangeText={(v) => updateDraft((d) => d.map((x) =>
                          x.key === sec.key ? { ...x, rows: x.rows.map((y) => y.key === r.key ? { ...y, label: v } : y) } : x
                        ))}
                        placeholder={t("Nome compito (es. Secondo palo)", "Task name")}
                        placeholderTextColor={c.textDim}
                        maxLength={80}
                        autoFocus={focusKey === key}
                      />
                      <TouchableOpacity
                        style={[s.iconBtn, rowIdx === 0 && s.iconBtnOff]}
                        disabled={rowIdx === 0}
                        onPress={() => updateDraft((d) => d.map((x) => x.key === sec.key ? { ...x, rows: moveItem(x.rows, rowIdx, -1) } : x))}
                      >
                        <ArrowUp color={c.text} size={18} weight="bold" />
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[s.iconBtn, rowIdx === sec.rows.length - 1 && s.iconBtnOff]}
                        disabled={rowIdx === sec.rows.length - 1}
                        onPress={() => updateDraft((d) => d.map((x) => x.key === sec.key ? { ...x, rows: moveItem(x.rows, rowIdx, 1) } : x))}
                      >
                        <ArrowDown color={c.text} size={18} weight="bold" />
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[s.iconBtn, s.iconBtnDanger]}
                        onPress={() => {
                          if (rowHasData(key)) setConfirmDelete({ kind: "row", sectionKey: sec.key, rowKey: r.key, label: r.label.trim() || t("questo compito", "this task") });
                          else doDeleteRow(sec.key, r.key);
                        }}
                      >
                        <Trash color={c.danger} size={18} weight="bold" />
                      </TouchableOpacity>
                    </View>
                    {ids.length > 0 && (
                      <Text style={s.assignedHint}>
                        {t("Assegnati in questa partita:", "Assigned in this match:")} {ids.map((pid) => surnameOf(byId.get(pid))).filter(Boolean).join("/")}
                      </Text>
                    )}
                    {confirming && (
                      <View style={s.confirmBox}>
                        <Text style={s.confirmTxt}>
                          {t(
                            `Eliminare il compito «${confirmDelete.label}»? In questa partita ha giocatori assegnati: le sue assegnazioni e la sua nota verranno rimosse.`,
                            `Delete task "${confirmDelete.label}"? It has assigned players in this match: its assignments and note will be removed.`
                          )}
                        </Text>
                        <View style={s.confirmRow}>
                          <TouchableOpacity style={s.dangerBtn} onPress={() => doDeleteRow(sec.key, r.key)}>
                            <Trash color="#fff" size={15} weight="bold" />
                            <Text style={s.dangerTxt}>{t("Elimina compito", "Delete task")}</Text>
                          </TouchableOpacity>
                          <TouchableOpacity style={s.cancelBtn} onPress={() => setConfirmDelete(null)}>
                            <Text style={s.cancelTxt}>{t("Annulla", "Cancel")}</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    )}
                  </View>
                );
              })}
              <TouchableOpacity style={s.addBtn} onPress={() => addRow(sec.key)}>
                <Plus color={c.primary} size={17} weight="bold" />
                <Text style={s.addTxt}>{t("Aggiungi compito", "Add task")}</Text>
              </TouchableOpacity>
            </View>
          ))}
          <TouchableOpacity style={s.addSectionBtn} onPress={addSection}>
            <Plus color={c.primary} size={18} weight="bold" />
            <Text style={s.addTxt}>{t("Aggiungi sezione", "Add section")}</Text>
          </TouchableOpacity>
          {editToolbar}
        </>
      ) : (
        structure.map((sec) => (
          <View key={sec.key} style={s.section}>
            <Text style={s.sectionTitle}>{sec.title}</Text>
            {sec.rows.length === 0 && (
              <Text style={s.emptySectionHint}>{t("Nessun compito in questa sezione: aggiungine con «Modifica compiti».", "No tasks in this section: add some with Edit tasks.")}</Text>
            )}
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
                    <Text style={s.rowValue}>{ids.map((pid) => surnameOf(byId.get(pid))).join("/")}</Text>
                  ) : (
                    <Text style={s.rowEmpty}>{t("Nessuno assegnato", "Nobody assigned")}</Text>
                  )}
                  <View style={s.chips}>
                    {convoked.map((p) => {
                      const on = ids.includes(p.id);
                      return (
                        <TouchableOpacity key={p.id} style={[s.chip, on && s.chipOn]} onPress={() => togglePlayer(key, p.id)}>
                          {p.number != null && <Text style={[s.chipNum, on && s.chipNumOn]}>{p.number}</Text>}
                          <Text style={[s.chipTxt, on && s.chipTxtOn]}>{surnameOf(p)}</Text>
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

      {!editMode && (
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
      )}
    </View>
  );
}
