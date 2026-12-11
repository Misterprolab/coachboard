import { View, Text, ScrollView, StyleSheet, TouchableOpacity, ActivityIndicator, Modal, TextInput } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useI18n } from "../../lib/i18n";
import { QueryError } from "../../components/QueryError";
import { Trash, CaretRight, CalendarBlank, Timer, FileText, X, Check, Plus, Copy, CaretUp, CaretDown, Minus } from "phosphor-react-native";
import { useRouter } from "expo-router";
import { useState, useMemo } from "react";
import { useTheme } from "../../lib/themeStore";
import type { ThemeColors } from "../../lib/themeStore";
import { getSessions, deleteSession as dbDeleteSession, getExercises, createSession, duplicateSession } from "../../lib/db/queries";
import { SkeletonList } from "../../components/Skeleton";
import { categoryColors, categoryLabels } from "../../lib/theme";
import { showToast } from "../../lib/toastStore";

type Session = {
  id: string;
  title: string;
  date: string;
  duration?: number | null;
  computedDuration?: number | null;
  exerciseCount?: number;
  notes?: string | null;
  createdAt: number;
};

type Picked = { exerciseId: string; name: string; category: string; baseDuration: number; customDuration: number };

function fmtDate(d: string) {
  const [y, m, day] = (d ?? "").split("-");
  return day ? `${day}/${m}/${y}` : d;
}

export default function SessionsScreen() {
  const { t, lang } = useI18n();
  const router = useRouter();
  const qc = useQueryClient();
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const c = useTheme((s) => s.colors);
  const s = useMemo(() => mkStyles(c), [c]);

  // ── Nuova seduta (costruttore manuale) ──
  const [createOpen, setCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newDate, setNewDate] = useState(new Date().toISOString().slice(0, 10));
  const [newNotes, setNewNotes] = useState("");
  const [picked, setPicked] = useState<Picked[]>([]);
  const [search, setSearch] = useState("");
  const [catFilter, setCatFilter] = useState<string>("tutti");
  const [createError, setCreateError] = useState("");
  const [creating, setCreating] = useState(false);

  // ── Duplica seduta ──
  const [dupTarget, setDupTarget] = useState<Session | null>(null);
  const [dupDate, setDupDate] = useState(new Date().toISOString().slice(0, 10));
  const [dupError, setDupError] = useState("");

  const sessions = useQuery({
    queryKey: ["sessions"],
    queryFn: () => getSessions() as Promise<Session[]>,
  });
  const exercisesQ = useQuery({
    queryKey: ["exercises"],
    queryFn: () => getExercises() as Promise<any[]>,
    enabled: createOpen,
  });

  const deleteSessionMutation = useMutation({
    mutationFn: (id: string) => dbDeleteSession(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["sessions"] });
      setConfirmingId(null);
    },
  });

  const sorted = [...(sessions.data || [])].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
  const pickedTotal = picked.reduce((sum, p) => sum + p.customDuration, 0);
  const pickedIds = new Set(picked.map(p => p.exerciseId));
  const library = (exercisesQ.data ?? []).filter((ex: any) => {
    if (pickedIds.has(ex.id)) return false;
    if (catFilter !== "tutti" && ex.category !== catFilter) return false;
    if (search.trim() && !`${ex.name} ${ex.nameEn ?? ""}`.toLowerCase().includes(search.trim().toLowerCase())) return false;
    return true;
  });

  const movePicked = (idx: number, dir: -1 | 1) => {
    setPicked(prev => {
      const next = [...prev];
      const j = idx + dir;
      if (j < 0 || j >= next.length) return prev;
      [next[idx], next[j]] = [next[j], next[idx]];
      return next;
    });
  };

  const handleCreate = async () => {
    if (!newTitle.trim()) { setCreateError(t("Inserisci un titolo", "Enter a title")); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(newDate)) { setCreateError(t("Data non valida (AAAA-MM-GG)", "Invalid date (YYYY-MM-DD)")); return; }
    if (picked.length === 0) { setCreateError(t("Aggiungi almeno un esercizio", "Add at least one exercise")); return; }
    setCreateError("");
    setCreating(true);
    try {
      const created: any = await createSession({
        title: newTitle.trim(), date: newDate, notes: newNotes || null,
        exercises: picked.map(p => ({ exerciseId: p.exerciseId, customDuration: p.customDuration })),
      });
      qc.invalidateQueries({ queryKey: ["sessions"] });
      setCreateOpen(false);
      setPicked([]); setNewTitle(""); setNewNotes("");
      showToast(t("Seduta creata ✓", "Session created ✓"));
      if (created?.id) router.push({ pathname: `/session/${created.id}`, params: { from: "sessions" } } as any);
    } catch (e: any) {
      setCreateError(e?.message ?? t("Errore durante la creazione. Riprova.", "Creation failed. Try again."));
    } finally { setCreating(false); }
  };

  const handleDuplicate = async () => {
    if (!dupTarget) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dupDate)) { setDupError(t("Data non valida (AAAA-MM-GG)", "Invalid date (YYYY-MM-DD)")); return; }
    setDupError("");
    try {
      const dup: any = await duplicateSession(dupTarget.id, { date: dupDate });
      qc.invalidateQueries({ queryKey: ["sessions"] });
      setDupTarget(null);
      showToast(t("Seduta duplicata ✓", "Session duplicated ✓"));
      if (dup?.id) router.push({ pathname: `/session/${dup.id}`, params: { from: "sessions" } } as any);
    } catch (e: any) {
      setDupError(e?.message ?? t("Duplicazione non riuscita. Riprova.", "Duplication failed. Try again."));
    }
  };

  return (
    <SafeAreaView style={s.safe} edges={["top", "left", "right"]}>
      <View style={s.header}>
        <View>
          <Text style={s.title}>{t('Le mie Sedute', 'My Sessions')}</Text>
          <Text style={s.count}>{sorted.length} {t('sedute', 'sessions')}</Text>
        </View>
        <TouchableOpacity style={s.newBtn} onPress={() => setCreateOpen(true)} activeOpacity={0.85}>
          <Plus color="#fff" size={16} weight="bold" />
          <Text style={s.newBtnText}>{t("Nuova seduta", "New session")}</Text>
        </TouchableOpacity>
      </View>

      {sessions.isLoading ? (
        <SkeletonList count={5} />
      ) : sessions.isError ? (
        <QueryError c={c} message={t('Non riesco a caricare le sedute. Controlla la connessione e riprova.', 'Could not load sessions. Check your connection and retry.')} onRetry={() => sessions.refetch()} retryLabel={t('Riprova', 'Retry')} />
      ) : (
        <ScrollView contentContainerStyle={s.list} showsVerticalScrollIndicator={false}>
          {sorted.length === 0 ? (
            <View style={s.empty}>
              <FileText color={c.textDim} size={48} weight="thin" />
              <Text style={s.emptyText}>{t('Nessuna seduta ancora', 'No sessions yet')}</Text>
              <Text style={s.emptySub}>{t('Crea la prima con il pulsante "Nuova seduta" o dal Generatore.', 'Create the first with "New session" or the Generator.')}</Text>
              <TouchableOpacity style={s.newBtn} onPress={() => setCreateOpen(true)}>
                <Plus color="#fff" size={16} weight="bold" />
                <Text style={s.newBtnText}>{t("Nuova seduta", "New session")}</Text>
              </TouchableOpacity>
            </View>
          ) : (
            sorted.map(session => {
              const isConfirming = confirmingId === session.id;
              const isDeleting = deleteSessionMutation.isPending && deleteSessionMutation.variables === session.id;
              const dur = session.computedDuration ?? session.duration ?? null;
              return (
                <TouchableOpacity
                  key={session.id}
                  style={[s.card, isConfirming && s.cardConfirming]}
                  onPress={() => {
                    if (isConfirming) setConfirmingId(null);
                    else router.push({ pathname: `/session/${session.id}`, params: { from: 'sessions' } } as any);
                  }}
                  activeOpacity={0.8}
                >
                  <View style={s.cardContent}>
                    {isConfirming ? (
                      <Text style={s.confirmText}>{t('Eliminare questa seduta?', 'Delete this session?')}</Text>
                    ) : (
                      <>
                        <Text style={s.cardTitle} numberOfLines={1}>{session.title}</Text>
                        <View style={s.cardMeta}>
                          <View style={s.metaItem}>
                            <CalendarBlank color={c.textDim} size={13} />
                            <Text style={s.metaText}>{fmtDate(session.date)}</Text>
                          </View>
                          {dur ? (
                            <View style={s.metaItem}>
                              <Timer color={c.textDim} size={13} />
                              <Text style={s.metaText}>{dur} min</Text>
                            </View>
                          ) : null}
                          {session.exerciseCount != null && (
                            <Text style={s.metaText}>{session.exerciseCount} {t("es.", "ex.")}</Text>
                          )}
                        </View>
                        {session.notes ? <Text style={s.cardNotes} numberOfLines={1}>{session.notes}</Text> : null}
                      </>
                    )}
                  </View>
                  <View style={s.cardActions}>
                    {isConfirming ? (
                      <>
                        <TouchableOpacity onPress={() => setConfirmingId(null)} style={[s.actionBtn, s.cancelBtn]} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                          <X color={c.textMuted} size={16} weight="bold" />
                        </TouchableOpacity>
                        <TouchableOpacity onPress={() => deleteSessionMutation.mutate(session.id)} style={[s.actionBtn, s.confirmBtn]} disabled={isDeleting} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                          {isDeleting ? <ActivityIndicator size={14} color="#fff" /> : <Check color="#fff" size={16} weight="bold" />}
                        </TouchableOpacity>
                      </>
                    ) : (
                      <>
                        <TouchableOpacity
                          onPress={() => { setDupTarget(session); setDupDate(new Date().toISOString().slice(0, 10)); setDupError(""); }}
                          style={s.iconAction} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                          accessibilityLabel={t("Duplica seduta", "Duplicate session")}
                        >
                          <Copy color={c.primary} size={18} />
                        </TouchableOpacity>
                        <TouchableOpacity onPress={() => setConfirmingId(session.id)} style={s.iconAction} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityLabel={t("Elimina seduta", "Delete session")}>
                          <Trash color={c.danger} size={18} weight="fill" />
                        </TouchableOpacity>
                        <CaretRight color={c.textDim} size={20} />
                      </>
                    )}
                  </View>
                </TouchableOpacity>
              );
            })
          )}
          <View style={{ height: 30 }} />
        </ScrollView>
      )}

      {/* ── Modal: nuova seduta manuale ── */}
      <Modal visible={createOpen} transparent animationType="slide" onRequestClose={() => setCreateOpen(false)}>
        <View style={s.modalOverlay}>
          <View style={s.modalBox}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>{t("Nuova seduta", "New session")}</Text>
              <TouchableOpacity onPress={() => setCreateOpen(false)}><X color={c.textMuted} size={24} /></TouchableOpacity>
            </View>
            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              <TextInput style={s.input} placeholder={t("Titolo seduta", "Session title")} placeholderTextColor={c.textDim} value={newTitle} onChangeText={setNewTitle} />
              <TextInput style={s.input} placeholder={t("Data (AAAA-MM-GG)", "Date (YYYY-MM-DD)")} placeholderTextColor={c.textDim} value={newDate} onChangeText={setNewDate} />
              <TextInput style={[s.input, { height: 56, textAlignVertical: "top" }]} placeholder={t("Note opzionali...", "Optional notes...")} placeholderTextColor={c.textDim} value={newNotes} onChangeText={setNewNotes} multiline />

              <Text style={s.modalSection}>{t("Esercizi scelti", "Chosen exercises")} · {picked.length} · {pickedTotal} min</Text>
              {picked.length === 0 && <Text style={s.hint}>{t("Scegli gli esercizi dalla libreria qui sotto.", "Pick exercises from the library below.")}</Text>}
              {picked.map((p, idx) => (
                <View key={p.exerciseId} style={s.pickRow}>
                  <Text style={s.pickNum}>{idx + 1}</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={s.pickName} numberOfLines={1}>{p.name}</Text>
                    <Text style={[s.pickCat, { color: categoryColors[p.category] ?? c.textDim }]}>{lang === "it" ? categoryLabels[p.category]?.it : categoryLabels[p.category]?.en}</Text>
                  </View>
                  <View style={s.stepper}>
                    <TouchableOpacity onPress={() => setPicked(prev => prev.map((x, i) => i === idx ? { ...x, customDuration: Math.max(1, x.customDuration - 1) } : x))} style={s.stepBtn}><Minus color={c.text} size={12} weight="bold" /></TouchableOpacity>
                    <Text style={s.stepVal}>{p.customDuration}'</Text>
                    <TouchableOpacity onPress={() => setPicked(prev => prev.map((x, i) => i === idx ? { ...x, customDuration: Math.min(120, x.customDuration + 1) } : x))} style={s.stepBtn}><Plus color={c.text} size={12} weight="bold" /></TouchableOpacity>
                  </View>
                  <TouchableOpacity onPress={() => movePicked(idx, -1)} style={s.miniBtn} disabled={idx === 0}><CaretUp color={idx === 0 ? c.textDim : c.textMuted} size={15} weight="bold" /></TouchableOpacity>
                  <TouchableOpacity onPress={() => movePicked(idx, 1)} style={s.miniBtn} disabled={idx === picked.length - 1}><CaretDown color={idx === picked.length - 1 ? c.textDim : c.textMuted} size={15} weight="bold" /></TouchableOpacity>
                  <TouchableOpacity onPress={() => setPicked(prev => prev.filter((_, i) => i !== idx))} style={s.miniBtn}><X color={c.danger} size={15} weight="bold" /></TouchableOpacity>
                </View>
              ))}

              <Text style={s.modalSection}>{t("Libreria esercizi", "Exercise library")}</Text>
              <TextInput style={s.input} placeholder={t("Cerca esercizio...", "Search exercise...")} placeholderTextColor={c.textDim} value={search} onChangeText={setSearch} />
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
                <View style={{ flexDirection: "row", gap: 6 }}>
                  {["tutti", ...Object.keys(categoryLabels)].map(cat => (
                    <TouchableOpacity key={cat} style={[s.catChip, catFilter === cat && s.catChipActive]} onPress={() => setCatFilter(cat)}>
                      <Text style={[s.catChipTxt, catFilter === cat && s.catChipTxtActive]}>{cat === "tutti" ? t("Tutti", "All") : (lang === "it" ? categoryLabels[cat]?.it : categoryLabels[cat]?.en)}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </ScrollView>
              {exercisesQ.isLoading ? <ActivityIndicator color={c.primary} style={{ marginVertical: 16 }} /> : library.slice(0, 40).map((ex: any) => (
                <TouchableOpacity key={ex.id} style={s.libRow} onPress={() => setPicked(prev => [...prev, { exerciseId: ex.id, name: lang === "it" ? ex.name : (ex.nameEn || ex.name), category: ex.category, baseDuration: ex.duration, customDuration: ex.duration }])} activeOpacity={0.8}>
                  <View style={[s.libDot, { backgroundColor: categoryColors[ex.category] ?? c.primary }]} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.pickName} numberOfLines={1}>{lang === "it" ? ex.name : (ex.nameEn || ex.name)}</Text>
                    <Text style={s.hint}>{ex.duration} min</Text>
                  </View>
                  <Plus color={c.primary} size={20} weight="bold" />
                </TouchableOpacity>
              ))}
              {!!createError && <Text style={s.errorTxt}>{createError}</Text>}
              <TouchableOpacity style={[s.saveBtn, creating && { opacity: 0.6 }]} onPress={handleCreate} disabled={creating}>
                {creating ? <ActivityIndicator color="#fff" /> : <Text style={s.saveBtnTxt}>{t("Crea seduta", "Create session")} · {pickedTotal} min</Text>}
              </TouchableOpacity>
              <View style={{ height: 24 }} />
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* ── Modal: duplica seduta ── */}
      <Modal visible={!!dupTarget} transparent animationType="fade" onRequestClose={() => setDupTarget(null)}>
        <View style={[s.modalOverlay, { justifyContent: "center", padding: 24 }]}>
          <View style={[s.modalBox, { borderRadius: 20, maxHeight: undefined }]}>
            <Text style={s.modalTitle}>{t("Duplica seduta", "Duplicate session")}</Text>
            <Text style={s.hint}>"{dupTarget?.title}" — {t("stessi esercizi e durate, nuova data.", "same exercises and durations, new date.")}</Text>
            <TextInput style={[s.input, { marginTop: 12 }]} placeholder={t("Nuova data (AAAA-MM-GG)", "New date (YYYY-MM-DD)")} placeholderTextColor={c.textDim} value={dupDate} onChangeText={setDupDate} />
            {!!dupError && <Text style={s.errorTxt}>{dupError}</Text>}
            <View style={{ flexDirection: "row", gap: 10 }}>
              <TouchableOpacity style={s.cancelBtnFull} onPress={() => setDupTarget(null)}><Text style={s.cancelBtnTxt}>{t("Annulla", "Cancel")}</Text></TouchableOpacity>
              <TouchableOpacity style={[s.saveBtn, { flex: 1, marginTop: 0 }]} onPress={handleDuplicate}><Text style={s.saveBtnTxt}>{t("Duplica", "Duplicate")}</Text></TouchableOpacity>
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
    header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 20, paddingBottom: 14, borderBottomWidth: 1, borderBottomColor: c.border },
    title: { fontSize: 24, fontWeight: '800', color: c.text },
    count: { fontSize: 13, color: c.textDim, fontWeight: '600', marginTop: 2 },
    newBtn: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: c.primary, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10 },
    newBtnText: { color: "#fff", fontWeight: "800", fontSize: 13 },
    list: { padding: 16, gap: 10 },
    empty: { alignItems: 'center', paddingTop: 60, gap: 10 },
    emptyText: { fontSize: 16, fontWeight: '700', color: c.textMuted },
    emptySub: { fontSize: 13, color: c.textDim, textAlign: 'center', paddingHorizontal: 24 },
    card: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: c.bgCard, borderRadius: 16, padding: 16, borderWidth: 1, borderColor: c.border },
    cardConfirming: { borderColor: c.danger, backgroundColor: c.danger + '10' },
    cardContent: { flex: 1, marginRight: 8 },
    cardTitle: { fontSize: 15, fontWeight: '700', color: c.text, marginBottom: 6 },
    cardMeta: { flexDirection: 'row', gap: 14, marginBottom: 4, flexWrap: "wrap" },
    metaItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    metaText: { fontSize: 12, color: c.textDim },
    cardNotes: { fontSize: 12, color: c.textMuted, fontStyle: 'italic' },
    cardActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    iconAction: { padding: 6, minWidth: 32, minHeight: 32, alignItems: "center", justifyContent: "center" },
    confirmText: { fontSize: 13, fontWeight: '700', color: c.danger },
    actionBtn: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
    cancelBtn: { backgroundColor: c.border },
    confirmBtn: { backgroundColor: c.danger },
    modalOverlay: { flex: 1, backgroundColor: '#000000aa', justifyContent: 'flex-end' },
    modalBox: { backgroundColor: c.bgCard, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, maxHeight: "92%" },
    modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
    modalTitle: { fontSize: 18, fontWeight: '800', color: c.text },
    modalSection: { fontSize: 12, fontWeight: "800", color: c.textDim, textTransform: "uppercase", letterSpacing: 0.7, marginTop: 16, marginBottom: 8 },
    input: { backgroundColor: c.bg, borderRadius: 12, padding: 13, color: c.text, borderWidth: 1, borderColor: c.border, marginBottom: 10, fontSize: 15 },
    hint: { fontSize: 12, color: c.textDim },
    errorTxt: { color: c.danger, fontSize: 13, fontWeight: "600", marginVertical: 8 },
    pickRow: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: c.bg, borderRadius: 12, padding: 10, marginBottom: 6, borderWidth: 1, borderColor: c.border },
    pickNum: { fontSize: 13, fontWeight: "900", color: c.primary, width: 18, textAlign: "center" },
    pickName: { fontSize: 13, fontWeight: "700", color: c.text },
    pickCat: { fontSize: 10, fontWeight: "700" },
    stepper: { flexDirection: "row", alignItems: "center", gap: 4 },
    stepBtn: { width: 24, height: 24, borderRadius: 12, backgroundColor: c.bgCard, borderWidth: 1, borderColor: c.border, alignItems: "center", justifyContent: "center" },
    stepVal: { fontSize: 12, fontWeight: "800", color: c.text, minWidth: 30, textAlign: "center" },
    miniBtn: { padding: 4 },
    libRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: c.border },
    libDot: { width: 10, height: 10, borderRadius: 5 },
    catChip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, borderWidth: 1, borderColor: c.border, backgroundColor: c.bg },
    catChipActive: { backgroundColor: c.primary, borderColor: c.primary },
    catChipTxt: { fontSize: 12, fontWeight: "700", color: c.textMuted },
    catChipTxtActive: { color: "#fff" },
    saveBtn: { backgroundColor: c.primary, borderRadius: 12, paddingVertical: 14, alignItems: 'center', marginTop: 14 },
    saveBtnTxt: { fontSize: 15, fontWeight: '800', color: '#fff' },
    cancelBtnFull: { flex: 1, alignItems: "center", paddingVertical: 14, borderRadius: 12, borderWidth: 1, borderColor: c.border },
    cancelBtnTxt: { fontSize: 14, fontWeight: "700", color: c.textMuted },
  });
}
