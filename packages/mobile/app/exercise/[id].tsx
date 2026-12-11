import { View, Text, ScrollView, StyleSheet, TouchableOpacity, ActivityIndicator, Modal, TextInput } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { categoryColors, categoryLabels, intensityColors, intensityLabels } from "../../lib/theme";
import { useTheme } from "../../lib/themeStore";
import type { ThemeColors } from "../../lib/themeStore";
import { useI18n } from "../../lib/i18n";
import { QueryError } from "../../components/QueryError";
import { ArrowLeft, Timer, Users, Barbell, Tag, Star, Plus, PencilSimple, Copy, X, Check, Target } from "phosphor-react-native";
import { getExercises, getSessions, createSession, addExerciseToSession, setExerciseFavorite, duplicateExercise, updateExercise } from "../../lib/db/queries";
import { SvgXml } from "react-native-svg";
import { showToast } from "../../lib/toastStore";
import { DateField } from "../../components/DateTimeFields";
import { formatDateIt } from "../../lib/dateUtils";

type Exercise = {
  id: string;
  name: string;
  nameEn?: string | null;
  category: string;
  description: string;
  descriptionEn?: string | null;
  duration: number;
  players?: number | null;
  intensity: string;
  materials?: string | null;
  primaryObjective?: string | null;
  secondaryObjectives?: string | null;
  isCustom?: boolean | null;
  isShared?: boolean | null;
  isFavorite?: boolean | null;
  userId?: string | null;
  diagramImage?: string | null;
};

export default function ExerciseDetailScreen() {
  const c = useTheme((s) => s.colors);
  const s = useMemo(() => mkStyles(c), [c]);
  const { id, from, sessionId } = useLocalSearchParams<{ id: string; from?: string; sessionId?: string }>();
  const { t, lang } = useI18n();
  const router = useRouter();
  const qc = useQueryClient();
  const goBack = () => {
    if (from === 'session' && sessionId) router.replace({ pathname: `/session/${sessionId}`, params: { from: 'sessions' } } as any);
    else router.replace('/(tabs)/library' as any);
  };

  const [addOpen, setAddOpen] = useState(false);
  const [newSessionMode, setNewSessionMode] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newDate, setNewDate] = useState(new Date().toISOString().slice(0, 10));
  const [addError, setAddError] = useState("");
  const [adding, setAdding] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState({ name: "", description: "", duration: "", primaryObjective: "" });
  const [favBusy, setFavBusy] = useState(false);

  const exercises = useQuery({
    queryKey: ["exercises"],
    queryFn: () => getExercises() as Promise<Exercise[]>,
  });
  const sessionsQ = useQuery({
    queryKey: ["sessions"],
    queryFn: () => getSessions() as Promise<any[]>,
    enabled: addOpen,
  });

  const exercise = (exercises.data || []).find(e => e.id === id);
  const isShared = exercise ? (exercise.isShared ?? (!exercise.isCustom || exercise.userId === 'system-admin')) : true;

  const toggleFavorite = async () => {
    if (!exercise || favBusy) return;
    setFavBusy(true);
    try {
      const res: any = await setExerciseFavorite(exercise.id, !exercise.isFavorite);
      qc.setQueryData(["exercises"], (old: any) => (old ?? []).map((e: any) => e.id === exercise.id ? { ...e, isFavorite: res?.isFavorite ?? !exercise.isFavorite } : e));
      showToast(res?.isFavorite ? t("Aggiunto ai preferiti ★", "Added to favorites ★") : t("Rimosso dai preferiti", "Removed from favorites"));
    } catch {
      showToast(t("Preferito non salvato: riprova", "Favorite not saved: try again"));
    } finally { setFavBusy(false); }
  };

  const addToExisting = async (targetSessionId: string) => {
    if (!exercise) return;
    setAdding(true); setAddError("");
    try {
      await addExerciseToSession(targetSessionId, exercise.id, 999);
      qc.invalidateQueries({ queryKey: ["sessions"] });
      qc.invalidateQueries({ queryKey: ["session", targetSessionId] });
      setAddOpen(false);
      showToast(t("Esercizio aggiunto alla seduta ✓", "Exercise added to session ✓"));
      router.push({ pathname: `/session/${targetSessionId}`, params: { from: "sessions" } } as any);
    } catch (e: any) {
      setAddError(e?.message ?? t("Aggiunta non riuscita. Riprova.", "Add failed. Try again."));
    } finally { setAdding(false); }
  };

  const addToNew = async () => {
    if (!exercise) return;
    if (!newTitle.trim()) { setAddError(t("Inserisci un titolo", "Enter a title")); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(newDate)) { setAddError(t("Data non valida (AAAA-MM-GG)", "Invalid date (YYYY-MM-DD)")); return; }
    setAdding(true); setAddError("");
    try {
      const created: any = await createSession({
        title: newTitle.trim(), date: newDate,
        exercises: [{ exerciseId: exercise.id, customDuration: exercise.duration }],
      });
      qc.invalidateQueries({ queryKey: ["sessions"] });
      setAddOpen(false);
      showToast(t("Seduta creata con questo esercizio ✓", "Session created with this exercise ✓"));
      if (created?.id) router.push({ pathname: `/session/${created.id}`, params: { from: "sessions" } } as any);
    } catch (e: any) {
      setAddError(e?.message ?? t("Creazione non riuscita. Riprova.", "Creation failed. Try again."));
    } finally { setAdding(false); }
  };

  const handleDuplicate = async () => {
    if (!exercise) return;
    try {
      const copy: any = await duplicateExercise(exercise.id);
      qc.invalidateQueries({ queryKey: ["exercises"] });
      showToast(t("Esercizio duplicato ✓", "Exercise duplicated ✓"));
      if (copy?.id) router.push({ pathname: `/exercise/${copy.id}`, params: { from: "library" } } as any);
    } catch {
      showToast(t("Duplicazione non riuscita. Riprova.", "Duplication failed. Try again."));
    }
  };

  const openEdit = () => {
    if (!exercise) return;
    setEditForm({
      name: exercise.name, description: exercise.description,
      duration: String(exercise.duration), primaryObjective: exercise.primaryObjective ?? "",
    });
    setEditOpen(true);
  };
  const handleEditSave = async () => {
    if (!exercise) return;
    const dur = parseInt(editForm.duration);
    if (!editForm.name.trim() || !editForm.description.trim() || !(dur >= 1 && dur <= 600)) {
      setAddError(t("Controlla nome, descrizione e durata (1-600).", "Check name, description and duration (1-600)."));
      return;
    }
    try {
      await updateExercise(exercise.id, {
        name: editForm.name.trim(), description: editForm.description.trim(),
        duration: dur, primaryObjective: editForm.primaryObjective || null,
      });
      qc.invalidateQueries({ queryKey: ["exercises"] });
      setEditOpen(false);
      showToast(t("Esercizio salvato ✓", "Exercise saved ✓"));
    } catch (e: any) {
      setAddError(e?.message ?? t("Salvataggio non riuscito. Riprova.", "Save failed. Try again."));
    }
  };

  if (exercises.isLoading) {
    return (
      <SafeAreaView style={s.safe} edges={["top", "left", "right"]}>
        <ActivityIndicator color={c.primary} style={{ marginTop: 40 }} />
      </SafeAreaView>
    );
  }
  if (exercises.isError) {
    return (
      <SafeAreaView style={s.safe} edges={["top", "left", "right"]}>
        <QueryError c={c} message={t('Non riesco a caricare l\'esercizio. Controlla la connessione e riprova.', 'Could not load the exercise. Check your connection and retry.')} onRetry={() => exercises.refetch()} retryLabel={t('Riprova', 'Retry')} />
      </SafeAreaView>
    );
  }
  if (!exercise) {
    return (
      <SafeAreaView style={s.safe} edges={["top", "left", "right"]}>
        <Text style={s.error}>{t('Esercizio non trovato', 'Exercise not found')}</Text>
      </SafeAreaView>
    );
  }

  const catColor = categoryColors[exercise.category] || c.primary;
  const intColor = intensityColors[exercise.intensity] || c.primary;
  const secObjs: string[] = (() => {
    try {
      const parsed = JSON.parse(exercise.secondaryObjectives ?? "[]");
      return Array.isArray(parsed) ? parsed.filter((x: any) => typeof x === "string") : [];
    } catch { return exercise.secondaryObjectives ? [exercise.secondaryObjectives] : []; }
  })();

  return (
    <SafeAreaView style={s.safe} edges={["top", "left", "right"]}>
      <View style={s.topBar}>
        <TouchableOpacity onPress={goBack} style={s.back}><ArrowLeft color={c.text} size={24} /></TouchableOpacity>
        <Text style={[s.pageTitle, { flex: 1 }]}>{t('Dettaglio Esercizio', 'Exercise Detail')}</Text>
        <TouchableOpacity onPress={toggleFavorite} style={s.iconBtn} disabled={favBusy} accessibilityLabel={t("Preferito", "Favorite")}>
          <Star color={exercise.isFavorite ? "#f1c40f" : c.textMuted} size={23} weight={exercise.isFavorite ? "fill" : "regular"} />
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
        <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
          <View style={[s.catBadge, { backgroundColor: catColor + '20', borderColor: catColor, marginBottom: 0 }]}>
            <Text style={[s.catBadgeText, { color: catColor }]}>{lang === 'it' ? categoryLabels[exercise.category]?.it : categoryLabels[exercise.category]?.en}</Text>
          </View>
          <View style={[s.catBadge, { backgroundColor: c.accent + '20', borderColor: c.accent, marginBottom: 0 }]}>
            <Text style={[s.catBadgeText, { color: c.accent }]}>{isShared ? t("Libreria MisterProLab · sola lettura", "MisterProLab Library · read-only") : t("Personalizzato", "Custom")}</Text>
          </View>
        </View>

        <Text style={s.title}>{lang === 'it' ? exercise.name : (exercise.nameEn || exercise.name)}</Text>

        <View style={s.statsRow}>
          <View style={s.statBox}>
            <Timer color={c.primary} size={22} weight="fill" />
            <Text style={s.statVal}>{exercise.duration}</Text>
            <Text style={s.statUnit}>{t('min', 'min')}</Text>
          </View>
          {exercise.players ? (
            <View style={s.statBox}>
              <Users color="#3498db" size={22} weight="fill" />
              <Text style={s.statVal}>{exercise.players}+</Text>
              <Text style={s.statUnit}>{t('gioc.', 'players')}</Text>
            </View>
          ) : null}
          <View style={s.statBox}>
            <Barbell color={intColor} size={22} weight="fill" />
            <Text style={[s.statVal, { color: intColor }]}>{lang === 'it' ? intensityLabels[exercise.intensity]?.it : intensityLabels[exercise.intensity]?.en}</Text>
            <Text style={s.statUnit}>{t('intensità', 'intensity')}</Text>
          </View>
        </View>

        {(exercise.primaryObjective || secObjs.length > 0) && (
          <View style={s.section}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 10 }}>
              <Target color={c.accent} size={16} weight="fill" />
              <Text style={[s.sectionTitle, { marginBottom: 0 }]}>{t('Obiettivi', 'Objectives')}</Text>
            </View>
            {exercise.primaryObjective ? (
              <>
                <Text style={s.objLabel}>{t("Obiettivo primario", "Primary objective")}</Text>
                <Text style={s.desc}>{exercise.primaryObjective}</Text>
              </>
            ) : null}
            {secObjs.length > 0 && (
              <>
                <Text style={[s.objLabel, { marginTop: 10 }]}>{t("Obiettivi secondari", "Secondary objectives")}</Text>
                {secObjs.map((o, i) => <Text key={i} style={s.secObj}>· {o}</Text>)}
              </>
            )}
          </View>
        )}

        <View style={s.section}>
          <Text style={s.sectionTitle}>{t('Descrizione', 'Description')}</Text>
          <Text style={s.desc}>{lang === 'it' ? exercise.description : (exercise.descriptionEn || exercise.description)}</Text>
        </View>

        {exercise.materials ? (
          <View style={s.section}>
            <Text style={s.sectionTitle}>{t('Materiali', 'Materials')}</Text>
            <View style={s.materialRow}>
              <Tag color={c.accent} size={16} />
              <Text style={s.materialText}>{exercise.materials}</Text>
            </View>
          </View>
        ) : null}

        {exercise.diagramImage ? (
          <View style={s.section}>
            <Text style={s.sectionTitle}>{t('Diagramma Tattico', 'Tactical Diagram')}</Text>
            <View style={{ alignItems: "center" }}>
              <SvgXml xml={exercise.diagramImage} width="100%" height={exercise.diagramImage.includes('height="210"') ? 160 : 220} style={{ borderRadius: 10 }} />
            </View>
          </View>
        ) : null}

        <TouchableOpacity style={s.primaryBtn} onPress={() => { setAddOpen(true); setNewSessionMode(false); setAddError(""); }}>
          <Plus color="#fff" size={17} weight="bold" />
          <Text style={s.primaryBtnTxt}>{t("Aggiungi a seduta", "Add to session")}</Text>
        </TouchableOpacity>
        <View style={{ flexDirection: "row", gap: 10 }}>
          <TouchableOpacity style={[s.secondaryBtn, { flex: 1 }]} onPress={toggleFavorite}>
            <Star color={exercise.isFavorite ? "#f1c40f" : c.primary} size={16} weight={exercise.isFavorite ? "fill" : "regular"} />
            <Text style={s.secondaryBtnTxt}>{exercise.isFavorite ? t("Preferito", "Favorite") : t("Preferito", "Favorite")}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[s.secondaryBtn, { flex: 1 }]} onPress={handleDuplicate}>
            <Copy color={c.primary} size={16} />
            <Text style={s.secondaryBtnTxt}>{t("Duplica", "Duplicate")}</Text>
          </TouchableOpacity>
          {!isShared && (
            <TouchableOpacity style={[s.secondaryBtn, { flex: 1 }]} onPress={openEdit}>
              <PencilSimple color={c.primary} size={16} />
              <Text style={s.secondaryBtnTxt}>{t("Modifica", "Edit")}</Text>
            </TouchableOpacity>
          )}
        </View>
        {isShared && (
          <Text style={s.readOnlyNote}>{t("Le esercitazioni della libreria MisterProLab sono in sola lettura: duplicala per crearne una tua modificabile.", "MisterProLab library exercises are read-only: duplicate it to make your own editable copy.")}</Text>
        )}
      </ScrollView>

      {/* Modal: aggiungi a seduta */}
      <Modal visible={addOpen} transparent animationType="slide" onRequestClose={() => setAddOpen(false)}>
        <View style={s.modalOverlay}>
          <View style={s.modalBox}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>{t("Aggiungi a seduta", "Add to session")}</Text>
              <TouchableOpacity onPress={() => setAddOpen(false)}><X color={c.textMuted} size={24} /></TouchableOpacity>
            </View>
            <View style={{ flexDirection: "row", gap: 8, marginBottom: 12 }}>
              <TouchableOpacity style={[s.seg, !newSessionMode && s.segActive]} onPress={() => setNewSessionMode(false)}><Text style={[s.segTxt, !newSessionMode && s.segTxtActive]}>{t("Seduta esistente", "Existing session")}</Text></TouchableOpacity>
              <TouchableOpacity style={[s.seg, newSessionMode && s.segActive]} onPress={() => setNewSessionMode(true)}><Text style={[s.segTxt, newSessionMode && s.segTxtActive]}>{t("Nuova seduta", "New session")}</Text></TouchableOpacity>
            </View>
            {!!addError && <Text style={s.errorTxt}>{addError}</Text>}
            {!newSessionMode ? (
              <ScrollView showsVerticalScrollIndicator={false}>
                {sessionsQ.isLoading ? <ActivityIndicator color={c.primary} style={{ marginVertical: 20 }} /> :
                  (sessionsQ.data ?? []).length === 0 ? <Text style={s.materialText}>{t("Nessuna seduta: creane una nuova.", "No sessions yet: create a new one.")}</Text> :
                  (sessionsQ.data ?? []).map((sess: any) => (
                    <TouchableOpacity key={sess.id} style={s.sessRow} onPress={() => addToExisting(sess.id)} disabled={adding}>
                      <View style={{ flex: 1 }}>
                        <Text style={s.sessName} numberOfLines={1}>{sess.title}</Text>
                        <Text style={s.materialText}>{formatDateIt(sess.date)} · {(sess.computedDuration ?? sess.duration ?? 0)} min</Text>
                      </View>
                      {adding ? <ActivityIndicator size={14} color={c.primary} /> : <Plus color={c.primary} size={20} weight="bold" />}
                    </TouchableOpacity>
                  ))}
              </ScrollView>
            ) : (
              <View>
                <TextInput style={s.input} placeholder={t("Titolo seduta", "Session title")} placeholderTextColor={c.textDim} value={newTitle} onChangeText={setNewTitle} />
                <DateField value={newDate} onChange={setNewDate} />
                <TouchableOpacity style={[s.primaryBtn, adding && { opacity: 0.6 }]} onPress={addToNew} disabled={adding}>
                  {adding ? <ActivityIndicator color="#fff" /> : <Text style={s.primaryBtnTxt}>{t("Crea seduta con questo esercizio", "Create session with this exercise")}</Text>}
                </TouchableOpacity>
              </View>
            )}
          </View>
        </View>
      </Modal>

      {/* Modal: modifica esercizio custom */}
      <Modal visible={editOpen} transparent animationType="slide" onRequestClose={() => setEditOpen(false)}>
        <View style={s.modalOverlay}>
          <View style={s.modalBox}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>{t("Modifica esercizio", "Edit exercise")}</Text>
              <TouchableOpacity onPress={() => setEditOpen(false)}><X color={c.textMuted} size={24} /></TouchableOpacity>
            </View>
            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              <Text style={s.objLabel}>{t("Nome", "Name")}</Text>
              <TextInput style={s.input} value={editForm.name} onChangeText={v => setEditForm(f => ({ ...f, name: v }))} placeholderTextColor={c.textDim} />
              <Text style={s.objLabel}>{t("Descrizione", "Description")}</Text>
              <TextInput style={[s.input, { height: 90, textAlignVertical: "top" }]} value={editForm.description} onChangeText={v => setEditForm(f => ({ ...f, description: v }))} multiline placeholderTextColor={c.textDim} />
              <Text style={s.objLabel}>{t("Durata (min)", "Duration (min)")}</Text>
              <TextInput style={s.input} value={editForm.duration} onChangeText={v => setEditForm(f => ({ ...f, duration: v.replace(/[^0-9]/g, "") }))} keyboardType="number-pad" placeholderTextColor={c.textDim} />
              <Text style={s.objLabel}>{t("Obiettivo primario", "Primary objective")}</Text>
              <TextInput style={s.input} value={editForm.primaryObjective} onChangeText={v => setEditForm(f => ({ ...f, primaryObjective: v }))} placeholderTextColor={c.textDim} />
              {!!addError && <Text style={s.errorTxt}>{addError}</Text>}
              <TouchableOpacity style={s.primaryBtn} onPress={handleEditSave}>
                <Check color="#fff" size={16} weight="bold" />
                <Text style={s.primaryBtnTxt}>{t("Salva", "Save")}</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function mkStyles(c: ThemeColors) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: c.bg },
    topBar: { flexDirection: 'row', alignItems: 'center', padding: 20, paddingBottom: 10, gap: 12 },
    back: { padding: 4 },
    iconBtn: { padding: 6, minWidth: 34, minHeight: 34, alignItems: "center", justifyContent: "center" },
    pageTitle: { fontSize: 16, fontWeight: '700', color: c.textMuted },
    content: { padding: 20, paddingBottom: 60 },
    catBadge: { alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20, borderWidth: 1 },
    catBadgeText: { fontSize: 11, fontWeight: '700' },
    title: { fontSize: 24, fontWeight: '800', color: c.text, marginBottom: 20, lineHeight: 30 },
    statsRow: { flexDirection: 'row', gap: 12, marginBottom: 20 },
    statBox: { flex: 1, backgroundColor: c.bgCard, borderRadius: 16, padding: 14, alignItems: 'center', gap: 4, borderWidth: 1, borderColor: c.border },
    statVal: { fontSize: 18, fontWeight: '800', color: c.text },
    statUnit: { fontSize: 10, color: c.textDim, textAlign: 'center' },
    section: { backgroundColor: c.bgCard, borderRadius: 16, padding: 16, marginBottom: 14, borderWidth: 1, borderColor: c.border },
    sectionTitle: { fontSize: 12, fontWeight: '700', color: c.textDim, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 10 },
    desc: { fontSize: 15, color: c.text, lineHeight: 22 },
    objLabel: { fontSize: 11, fontWeight: "800", color: c.accent, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 4 },
    secObj: { fontSize: 13, color: c.textMuted, lineHeight: 19 },
    materialRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    materialText: { fontSize: 13, color: c.textMuted },
    primaryBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: c.primary, borderRadius: 12, paddingVertical: 14, marginTop: 8 },
    primaryBtnTxt: { color: "#fff", fontWeight: "800", fontSize: 14 },
    secondaryBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: 12, paddingVertical: 12, marginTop: 10, borderWidth: 1, borderColor: c.primary },
    secondaryBtnTxt: { color: c.primary, fontWeight: "800", fontSize: 13 },
    readOnlyNote: { fontSize: 12, color: c.textDim, fontStyle: "italic", marginTop: 12, lineHeight: 17 },
    error: { color: c.danger, textAlign: 'center', marginTop: 40 },
    errorTxt: { color: c.danger, fontSize: 13, fontWeight: "600", marginVertical: 8 },
    modalOverlay: { flex: 1, backgroundColor: '#000000aa', justifyContent: 'flex-end' },
    modalBox: { backgroundColor: c.bgCard, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, maxHeight: "88%" },
    modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
    modalTitle: { fontSize: 18, fontWeight: '800', color: c.text },
    seg: { flex: 1, alignItems: "center", paddingVertical: 10, borderRadius: 10, borderWidth: 1, borderColor: c.border },
    segActive: { backgroundColor: c.primary, borderColor: c.primary },
    segTxt: { fontSize: 12, fontWeight: "700", color: c.textMuted },
    segTxtActive: { color: "#fff" },
    input: { backgroundColor: c.bg, borderRadius: 12, padding: 13, color: c.text, borderWidth: 1, borderColor: c.border, marginBottom: 10, fontSize: 15 },
    sessRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: c.border },
    sessName: { fontSize: 14, fontWeight: "700", color: c.text },
  });
}
