import { View, Text, ScrollView, StyleSheet, TouchableOpacity, ActivityIndicator, TextInput, Modal } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { categoryColors, categoryLabels } from "../../lib/theme";
import { useI18n } from "../../lib/i18n";
import { QueryError } from "../../components/QueryError";
import { ArrowLeft, Timer, CalendarBlank, Note, Trash, X, Check, FilePdf, PencilSimple, Copy, Plus, Minus, CaretUp, CaretDown } from "phosphor-react-native";
import { useState, useMemo, useEffect } from "react";
import { useTheme } from "../../lib/themeStore";
import type { ThemeColors } from "../../lib/themeStore";
import { getSessionWithExercises, deleteSession as dbDeleteSession, updateSession, setSessionExercises, duplicateSession, getExercises } from "../../lib/db/queries";
import { exportSessionPdf } from "../../lib/pdfExport";
import { useProfile } from "../../lib/profile";
import { SkeletonList } from "../../components/Skeleton";
import { showToast } from "../../lib/toastStore";
import { DateField } from "../../components/DateTimeFields";
import { formatDateIt } from "../../lib/dateUtils";
import AttendanceSection from "../../components/AttendanceSection";

type EditItem = { exerciseId: string; name: string; category: string; baseDuration: number; customDuration: number; notes: string };

function fmtDate(d: string) {
  return formatDateIt(d);
}

export default function SessionDetailScreen() {
  const { id, from } = useLocalSearchParams<{ id: string; from?: string }>();
  const { t, lang } = useI18n();
  const router = useRouter();
  const goBack = () => {
    if (from === 'sessions') router.replace('/(tabs)/sessions' as any);
    else if (from === 'home') router.replace('/(tabs)' as any);
    else router.replace('/(tabs)/sessions' as any);
  };
  const qc = useQueryClient();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const c = useTheme((s) => s.colors);
  const s = useMemo(() => mkStyles(c), [c]);
  const profile = useProfile();

  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editDate, setEditDate] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [editItems, setEditItems] = useState<EditItem[]>([]);
  const [addOpen, setAddOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [editError, setEditError] = useState("");
  const [saving, setSaving] = useState(false);
  const [dupOpen, setDupOpen] = useState(false);
  const [dupDate, setDupDate] = useState(new Date().toISOString().slice(0, 10));

  const session = useQuery({
    queryKey: ["session", id],
    queryFn: () => getSessionWithExercises(id!) as Promise<any>,
    enabled: !!id,
  });
  const libraryQ = useQuery({
    queryKey: ["exercises"],
    queryFn: () => getExercises() as Promise<any[]>,
    enabled: addOpen,
  });

  const deleteSession = useMutation({
    mutationFn: () => dbDeleteSession(id!),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["sessions"] });
      goBack();
    },
  });

  const data = session.data as any;
  const exercises: any[] = useMemo(
    () => [...(data?.exercises ?? [])].sort((a: any, b: any) => (a.order ?? 0) - (b.order ?? 0)),
    [data]
  );
  const computedDuration = exercises.reduce((sum: number, e: any) => sum + ((e.customDuration ?? e.exercise?.duration) || 0), 0);
  const editTotal = editItems.reduce((sum, e) => sum + e.customDuration, 0);

  useEffect(() => {
    if (editing && data) {
      setEditTitle(data.title ?? "");
      setEditDate(data.date ?? "");
      setEditNotes(data.notes ?? "");
      setEditItems(exercises.map((e: any) => ({
        exerciseId: e.exerciseId,
        name: lang === "it" ? e.exercise?.name : (e.exercise?.nameEn || e.exercise?.name),
        category: e.exercise?.category ?? "",
        baseDuration: e.exercise?.duration ?? 0,
        customDuration: e.customDuration ?? e.exercise?.duration ?? 0,
        notes: e.notes ?? "",
      })));
      setEditError("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  if (session.isLoading) {
    return (
      <SafeAreaView style={s.safe} edges={["top", "left", "right"]}>
        <SkeletonList count={4} />
      </SafeAreaView>
    );
  }
  if (session.isError) {
    return (
      <SafeAreaView style={s.safe} edges={["top", "left", "right"]}>
        <QueryError c={c} message={t('Non riesco a caricare la seduta. Controlla la connessione e riprova.', 'Could not load the session. Check your connection and retry.')} onRetry={() => session.refetch()} retryLabel={t('Riprova', 'Retry')} />
      </SafeAreaView>
    );
  }
  if (!data) {
    return (
      <SafeAreaView style={s.safe} edges={["top", "left", "right"]}>
        <Text style={s.error}>{t('Seduta non trovata', 'Session not found')}</Text>
      </SafeAreaView>
    );
  }

  const handleExportPdf = () => {
    setPdfBusy(true);
    setTimeout(() => setPdfBusy(false), 2500);
    const team = profile.activeTeam?.();
    exportSessionPdf(
      { teamName: team?.name || "MisterProLab", logoUrl: team?.logoUri, accentColor: team?.color ?? null, title: "Seduta di Allenamento", subtitle: data.title },
      {
        title: data.title, date: formatDateIt(data.date), duration: computedDuration, notes: data.notes,
        exercises: exercises.map((e: any) => ({
          order: e.order,
          name: lang === "it" ? e.exercise.name : (e.exercise.nameEn || e.exercise.name),
          category: e.exercise.category,
          categoryLabel: (categoryLabels[e.exercise.category]?.it || e.exercise.category),
          categoryColor: (categoryColors[e.exercise.category] || "#0E5A3C"),
          duration: e.customDuration || e.exercise.duration,
          notes: e.notes,
          description: e.exercise.description,
          diagramImage: e.exercise.diagramImage ?? null,
          players: e.exercise.players ?? null,
          intensity: e.exercise.intensity,
          materials: e.exercise.materials ?? null,
        })),
      }
    );
  };

  const moveItem = (idx: number, dir: -1 | 1) => {
    setEditItems(prev => {
      const next = [...prev];
      const j = idx + dir;
      if (j < 0 || j >= next.length) return prev;
      [next[idx], next[j]] = [next[j], next[idx]];
      return next;
    });
  };

  const handleSaveEdit = async () => {
    if (!editTitle.trim()) { setEditError(t("Il titolo è obbligatorio", "Title is required")); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(editDate)) { setEditError(t("Data non valida (AAAA-MM-GG)", "Invalid date (YYYY-MM-DD)")); return; }
    setEditError("");
    setSaving(true);
    try {
      await updateSession(id!, { title: editTitle.trim(), date: editDate, notes: editNotes || null });
      await setSessionExercises(id!, editItems.map(e => ({
        exerciseId: e.exerciseId,
        customDuration: e.customDuration !== e.baseDuration ? e.customDuration : e.customDuration,
        notes: e.notes || null,
      })));
      qc.invalidateQueries({ queryKey: ["session", id] });
      qc.invalidateQueries({ queryKey: ["sessions"] });
      setEditing(false);
      showToast(t("Seduta salvata ✓", "Session saved ✓"));
    } catch (e: any) {
      setEditError(e?.message ?? t("Salvataggio non riuscito. Riprova.", "Save failed. Try again."));
    } finally { setSaving(false); }
  };

  const handleDuplicate = async () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dupDate)) { setEditError(t("Data non valida (AAAA-MM-GG)", "Invalid date (YYYY-MM-DD)")); return; }
    try {
      const dup: any = await duplicateSession(id!, { date: dupDate });
      qc.invalidateQueries({ queryKey: ["sessions"] });
      setDupOpen(false);
      showToast(t("Seduta duplicata ✓", "Session duplicated ✓"));
      if (dup?.id) router.push({ pathname: `/session/${dup.id}`, params: { from: "sessions" } } as any);
    } catch (e: any) {
      setEditError(e?.message ?? t("Duplicazione non riuscita. Riprova.", "Duplication failed. Try again."));
    }
  };

  const editIds = new Set(editItems.map(e => e.exerciseId));
  const library = (libraryQ.data ?? []).filter((ex: any) =>
    !editIds.has(ex.id) && (!search.trim() || `${ex.name} ${ex.nameEn ?? ""}`.toLowerCase().includes(search.trim().toLowerCase()))
  );

  return (
    <SafeAreaView style={s.safe} edges={["top", "left", "right"]}>
      <View style={s.topBar}>
        <TouchableOpacity onPress={goBack} style={s.back}><ArrowLeft color={c.text} size={24} /></TouchableOpacity>
        <Text numberOfLines={1} style={s.pageTitle}>{editing ? t("Modifica seduta", "Edit session") : t('Dettaglio Seduta', 'Session Detail')}</Text>
        {!confirmDelete && !editing && (
          <>
            <TouchableOpacity onPress={() => setEditing(true)} style={s.iconBtn} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityLabel={t("Modifica seduta", "Edit session")}>
              <PencilSimple color={c.primary} size={21} />
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setDupOpen(true)} style={s.iconBtn} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityLabel={t("Duplica seduta", "Duplicate session")}>
              <Copy color={c.primary} size={20} />
            </TouchableOpacity>
            <TouchableOpacity onPress={handleExportPdf} style={s.iconBtn} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityLabel="PDF" disabled={pdfBusy}>
              {pdfBusy ? <ActivityIndicator size="small" color="#D4AF37" /> : <FilePdf color="#D4AF37" size={22} weight="fill" />}
            </TouchableOpacity>
          </>
        )}
        {confirmDelete ? (
          <View style={s.confirmRow}>
            <TouchableOpacity onPress={() => setConfirmDelete(false)} style={[s.actionBtn, s.cancelBtn]}><X color={c.textMuted} size={15} weight="bold" /></TouchableOpacity>
            <TouchableOpacity onPress={() => deleteSession.mutate()} style={[s.actionBtn, s.confirmBtn]} disabled={deleteSession.isPending}>
              {deleteSession.isPending ? <ActivityIndicator size={12} color="#fff" /> : <Check color="#fff" size={15} weight="bold" />}
            </TouchableOpacity>
          </View>
        ) : !editing ? (
          <TouchableOpacity onPress={() => setConfirmDelete(true)} style={s.iconBtn} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityLabel={t("Elimina seduta", "Delete session")}>
            <Trash color={c.danger} size={22} weight="fill" />
          </TouchableOpacity>
        ) : null}
      </View>

      {confirmDelete && (
        <View style={s.confirmBanner}><Text style={s.confirmBannerText}>{t('Eliminare questa seduta?', 'Delete this session?')}</Text></View>
      )}

      <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        {!editing ? (
          <>
            <Text style={s.title}>{data.title}</Text>
            <View style={s.metaRow}>
              <View style={s.metaItem}><CalendarBlank color={c.textDim} size={15} /><Text style={s.metaText}>{fmtDate(data.date)}</Text></View>
              <View style={s.metaItem}><Timer color={c.primary} size={15} /><Text style={s.metaText}>{computedDuration} min</Text></View>
              <View style={s.metaItem}><Text style={s.metaText}>{exercises.length} {t('esercizi', 'exercises')}</Text></View>
            </View>
            <Text style={s.durationNote}>{t("Durata calcolata dalla somma degli esercizi.", "Duration computed from the exercises sum.")}</Text>
            {data.notes ? (
              <View style={s.notesCard}><Note color={c.accent} size={16} /><Text style={s.notesText}>{data.notes}</Text></View>
            ) : null}
            <Text style={s.sectionTitle}>{t('Programma', 'Programme')}</Text>
            {exercises.length === 0 ? (
              <Text style={s.empty}>{t('Nessun esercizio in questa seduta', 'No exercises in this session')}</Text>
            ) : exercises.map((item: any, idx: number) => {
              const ex = item.exercise;
              if (!ex) return null;
              const catColor = categoryColors[ex.category] || c.primary;
              return (
                <TouchableOpacity key={item.id} style={s.exCard} onPress={() => router.push({ pathname: `/exercise/${ex.id}`, params: { from: 'session', sessionId: id } } as any)} activeOpacity={0.8}>
                  <View style={s.exNum}><Text style={s.exNumText}>{idx + 1}</Text></View>
                  <View style={s.exBody}>
                    <Text style={s.exName}>{lang === 'it' ? ex.name : (ex.nameEn || ex.name)}</Text>
                    <View style={[s.catBadge, { borderColor: catColor }]}><Text style={[s.catText, { color: catColor }]}>{lang === 'it' ? categoryLabels[ex.category]?.it : categoryLabels[ex.category]?.en}</Text></View>
                    <View style={s.exMeta}>
                      <Text style={s.exMetaText}>{item.customDuration ?? ex.duration} min</Text>
                      {item.notes ? <Text style={s.exNotes} numberOfLines={1}>{item.notes}</Text> : null}
                    </View>
                  </View>
                </TouchableOpacity>
              );
            })}
            {exercises.length > 0 && (
              <View style={s.totalCard}>
                <Timer color={c.primary} size={20} weight="fill" />
                <Text style={s.totalText}>{t('Durata totale (somma esercizi): ', 'Total duration (exercises sum): ')}<Text style={s.totalBold}>{computedDuration} min</Text></Text>
              </View>
            )}
            <TouchableOpacity style={s.primaryBtn} onPress={() => setEditing(true)}>
              <PencilSimple color="#fff" size={16} weight="bold" />
              <Text style={s.primaryBtnTxt}>{t("Modifica seduta", "Edit session")}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={s.secondaryBtn} onPress={() => setDupOpen(true)}>
              <Copy color={c.primary} size={16} />
              <Text style={s.secondaryBtnTxt}>{t("Duplica seduta", "Duplicate session")}</Text>
            </TouchableOpacity>
            <AttendanceSection sessionId={id!} />
          </>
        ) : (
          <>
            <Text style={s.label}>{t("Titolo", "Title")}</Text>
            <TextInput style={s.input} value={editTitle} onChangeText={setEditTitle} placeholderTextColor={c.textDim} />
            <Text style={s.label}>{t("Data", "Date")}</Text>
            <DateField value={editDate} onChange={setEditDate} />
            <Text style={s.label}>{t("Note", "Notes")}</Text>
            <TextInput style={[s.input, { height: 70, textAlignVertical: "top" }]} value={editNotes} onChangeText={setEditNotes} multiline placeholderTextColor={c.textDim} />

            <Text style={s.sectionTitle}>{t("Esercizi (riordina con ↑ ↓)", "Exercises (reorder with ↑ ↓)")} · {editTotal} min</Text>
            {editItems.map((e, idx) => (
              <View key={e.exerciseId} style={s.editRow}>
                <Text style={s.exNumText}>{idx + 1}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={s.exName} numberOfLines={1}>{e.name}</Text>
                  <Text style={[s.catText, { color: categoryColors[e.category] ?? c.textDim }]}>{lang === "it" ? categoryLabels[e.category]?.it : categoryLabels[e.category]?.en}</Text>
                </View>
                <View style={s.stepper}>
                  <TouchableOpacity style={s.stepBtn} onPress={() => setEditItems(prev => prev.map((x, i) => i === idx ? { ...x, customDuration: Math.max(1, x.customDuration - 1) } : x))}><Minus color={c.text} size={12} weight="bold" /></TouchableOpacity>
                  <Text style={s.stepVal}>{e.customDuration}'</Text>
                  <TouchableOpacity style={s.stepBtn} onPress={() => setEditItems(prev => prev.map((x, i) => i === idx ? { ...x, customDuration: Math.min(120, x.customDuration + 1) } : x))}><Plus color={c.text} size={12} weight="bold" /></TouchableOpacity>
                </View>
                <TouchableOpacity style={s.miniBtn} onPress={() => moveItem(idx, -1)} disabled={idx === 0}><CaretUp color={idx === 0 ? c.textDim : c.textMuted} size={16} weight="bold" /></TouchableOpacity>
                <TouchableOpacity style={s.miniBtn} onPress={() => moveItem(idx, 1)} disabled={idx === editItems.length - 1}><CaretDown color={idx === editItems.length - 1 ? c.textDim : c.textMuted} size={16} weight="bold" /></TouchableOpacity>
                <TouchableOpacity style={s.miniBtn} onPress={() => setEditItems(prev => prev.filter((_, i) => i !== idx))}><Trash color={c.danger} size={16} /></TouchableOpacity>
              </View>
            ))}
            <TouchableOpacity style={s.secondaryBtn} onPress={() => setAddOpen(true)}>
              <Plus color={c.primary} size={16} weight="bold" />
              <Text style={s.secondaryBtnTxt}>{t("Aggiungi esercizio", "Add exercise")}</Text>
            </TouchableOpacity>
            <View style={s.totalCard}>
              <Timer color={c.primary} size={20} weight="fill" />
              <Text style={s.totalText}>{t("Durata calcolata: ", "Computed duration: ")}<Text style={s.totalBold}>{editTotal} min</Text></Text>
            </View>
            {!!editError && <Text style={s.errorTxt}>{editError}</Text>}
            <View style={{ flexDirection: "row", gap: 10 }}>
              <TouchableOpacity style={s.cancelBtnFull} onPress={() => setEditing(false)}><Text style={s.cancelBtnTxt}>{t("Annulla", "Cancel")}</Text></TouchableOpacity>
              <TouchableOpacity style={[s.primaryBtn, { flex: 1, marginTop: 0 }, saving && { opacity: 0.6 }]} onPress={handleSaveEdit} disabled={saving}>
                {saving ? <ActivityIndicator color="#fff" /> : <Text style={s.primaryBtnTxt}>{t("Salva modifiche", "Save changes")}</Text>}
              </TouchableOpacity>
            </View>
          </>
        )}
      </ScrollView>

      {/* Modal aggiungi esercizio */}
      <Modal visible={addOpen} transparent animationType="slide" onRequestClose={() => setAddOpen(false)}>
        <View style={s.modalOverlay}>
          <View style={s.modalBox}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>{t("Aggiungi esercizio", "Add exercise")}</Text>
              <TouchableOpacity onPress={() => setAddOpen(false)}><X color={c.textMuted} size={24} /></TouchableOpacity>
            </View>
            <TextInput style={s.input} placeholder={t("Cerca...", "Search...")} placeholderTextColor={c.textDim} value={search} onChangeText={setSearch} />
            <ScrollView showsVerticalScrollIndicator={false}>
              {libraryQ.isLoading ? <ActivityIndicator color={c.primary} style={{ marginVertical: 20 }} /> : library.slice(0, 50).map((ex: any) => (
                <TouchableOpacity key={ex.id} style={s.libRow} onPress={() => {
                  setEditItems(prev => [...prev, { exerciseId: ex.id, name: lang === "it" ? ex.name : (ex.nameEn || ex.name), category: ex.category, baseDuration: ex.duration, customDuration: ex.duration, notes: "" }]);
                  setAddOpen(false);
                }}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.exName} numberOfLines={1}>{lang === "it" ? ex.name : (ex.nameEn || ex.name)}</Text>
                    <Text style={s.exMetaText}>{ex.duration} min</Text>
                  </View>
                  <Plus color={c.primary} size={20} weight="bold" />
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Modal duplica */}
      <Modal visible={dupOpen} transparent animationType="fade" onRequestClose={() => setDupOpen(false)}>
        <View style={[s.modalOverlay, { justifyContent: "center", padding: 24 }]}>
          <View style={[s.modalBox, { borderRadius: 20 }]}>
            <Text style={s.modalTitle}>{t("Duplica seduta", "Duplicate session")}</Text>
            <Text style={s.exMetaText}>{t("Stessi esercizi e durate, nuova data.", "Same exercises and durations, new date.")}</Text>
            <View style={{ marginTop: 12 }}><DateField value={dupDate} onChange={setDupDate} /></View>
            {!!editError && <Text style={s.errorTxt}>{editError}</Text>}
            <View style={{ flexDirection: "row", gap: 10 }}>
              <TouchableOpacity style={s.cancelBtnFull} onPress={() => setDupOpen(false)}><Text style={s.cancelBtnTxt}>{t("Annulla", "Cancel")}</Text></TouchableOpacity>
              <TouchableOpacity style={[s.primaryBtn, { flex: 1, marginTop: 0 }]} onPress={handleDuplicate}><Text style={s.primaryBtnTxt}>{t("Duplica", "Duplicate")}</Text></TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function mkStyles(c: ThemeColors) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: c.bg },
    topBar: { flexDirection: 'row', alignItems: 'center', padding: 20, paddingBottom: 10, gap: 10 },
    back: { padding: 4 },
    pageTitle: { flex: 1, fontSize: 16, fontWeight: '700', color: c.textMuted },
    iconBtn: { padding: 6, minWidth: 34, minHeight: 34, alignItems: "center", justifyContent: "center" },
    confirmRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    actionBtn: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
    cancelBtn: { backgroundColor: c.border },
    confirmBtn: { backgroundColor: c.danger },
    confirmBanner: { marginHorizontal: 20, marginBottom: 4, backgroundColor: c.danger + '15', borderRadius: 10, paddingVertical: 8, paddingHorizontal: 14, borderWidth: 1, borderColor: c.danger + '40' },
    confirmBannerText: { fontSize: 13, fontWeight: '700', color: c.danger, textAlign: 'center' },
    content: { padding: 20, paddingBottom: 60, maxWidth: 1100, width: "100%", alignSelf: "center" },
    title: { fontSize: 24, fontWeight: '800', color: c.text, marginBottom: 12 },
    metaRow: { flexDirection: 'row', gap: 16, marginBottom: 4, flexWrap: 'wrap' },
    metaItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    metaText: { fontSize: 13, color: c.textMuted },
    durationNote: { fontSize: 11, color: c.textDim, fontStyle: "italic", marginBottom: 14 },
    notesCard: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, backgroundColor: c.bgCard, borderRadius: 12, padding: 14, marginBottom: 20, borderWidth: 1, borderColor: c.accent + '30' },
    notesText: { flex: 1, fontSize: 13, color: c.textMuted, lineHeight: 18 },
    sectionTitle: { fontSize: 13, fontWeight: '700', color: c.textDim, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 14, marginTop: 6 },
    empty: { color: c.textDim, fontStyle: 'italic' },
    exCard: { flexDirection: 'row', backgroundColor: c.bgCard, borderRadius: 14, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: c.border, gap: 12 },
    exNum: { width: 32, height: 32, borderRadius: 16, backgroundColor: c.primary + '20', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: c.primary + '40' },
    exNumText: { fontSize: 13, fontWeight: '800', color: c.primary },
    exBody: { flex: 1 },
    exName: { fontSize: 14, fontWeight: '700', color: c.text },
    catBadge: { alignSelf: 'flex-start', borderWidth: 1, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3, marginBottom: 6, marginTop: 4 },
    catText: { fontSize: 10, fontWeight: '700' },
    exMeta: { flexDirection: 'row', gap: 10 },
    exMetaText: { fontSize: 11, color: c.textDim },
    exNotes: { fontSize: 11, color: c.textMuted, fontStyle: 'italic' },
    totalCard: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: c.bgCard, borderRadius: 14, padding: 16, marginTop: 8, marginBottom: 14, borderWidth: 1, borderColor: c.primary + '30' },
    totalText: { fontSize: 14, color: c.textMuted },
    totalBold: { color: c.primary, fontWeight: '800' },
    error: { color: c.danger, textAlign: 'center', marginTop: 40 },
    errorTxt: { color: c.danger, fontSize: 13, fontWeight: "600", marginVertical: 8 },
    label: { fontSize: 12, fontWeight: "700", color: c.textMuted, marginBottom: 6, marginTop: 8 },
    input: { backgroundColor: c.bgCard, borderRadius: 12, padding: 13, color: c.text, borderWidth: 1, borderColor: c.border, marginBottom: 8, fontSize: 15 },
    editRow: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: c.bgCard, borderRadius: 12, padding: 10, marginBottom: 6, borderWidth: 1, borderColor: c.border },
    stepper: { flexDirection: "row", alignItems: "center", gap: 4 },
    stepBtn: { width: 24, height: 24, borderRadius: 12, backgroundColor: c.bg, borderWidth: 1, borderColor: c.border, alignItems: "center", justifyContent: "center" },
    stepVal: { fontSize: 12, fontWeight: "800", color: c.text, minWidth: 30, textAlign: "center" },
    miniBtn: { padding: 4 },
    primaryBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: c.primary, borderRadius: 12, paddingVertical: 14, marginTop: 10 },
    primaryBtnTxt: { color: "#fff", fontWeight: "800", fontSize: 14 },
    secondaryBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: 12, paddingVertical: 13, marginTop: 10, borderWidth: 1, borderColor: c.primary },
    secondaryBtnTxt: { color: c.primary, fontWeight: "800", fontSize: 14 },
    cancelBtnFull: { flex: 1, alignItems: "center", justifyContent: "center", paddingVertical: 14, borderRadius: 12, borderWidth: 1, borderColor: c.border },
    cancelBtnTxt: { fontSize: 14, fontWeight: "700", color: c.textMuted },
    modalOverlay: { flex: 1, backgroundColor: '#000000aa', justifyContent: 'flex-end' },
    modalBox: { backgroundColor: c.bgCard, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, maxHeight: "88%" },
    modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
    modalTitle: { fontSize: 18, fontWeight: '800', color: c.text, marginBottom: 6 },
    libRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: c.border },
  });
}
