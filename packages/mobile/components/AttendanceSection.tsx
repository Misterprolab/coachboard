/**
 * Presenze allenamento: per ogni seduta segna presente / assente / giustificato
 * con tocchi rapidi e scorciatoia "Tutti presenti". Salvataggio automatico.
 */
import React, { useEffect, useMemo, useRef, useState } from "react";
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { Check, X, NotePencil, Users } from "phosphor-react-native";
import { useTheme } from "../lib/themeStore";
import type { ThemeColors } from "../lib/themeStore";
import { useI18n } from "../lib/i18n";
import { showToast } from "../lib/toastStore";
import { getSessionAttendance, saveSessionAttendance } from "../lib/db/queries";

type Status = "present" | "absent" | "excused" | null;
type Entry = { playerId: string; name: string; number: number | null; role: string; status: Status };

const ROLE_ORDER: Record<string, number> = { portiere: 0, difensore: 1, centrocampista: 2, attaccante: 3 };

function mkStyles(c: ThemeColors) {
  return StyleSheet.create({
    card: { backgroundColor: c.bgCard, borderWidth: 1, borderColor: c.border, borderRadius: 14, padding: 14, marginTop: 14 },
    titleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" },
    title: { fontSize: 16, fontWeight: "900", color: c.text },
    sub: { fontSize: 12.5, color: c.textMuted, marginTop: 4, lineHeight: 17 },
    summary: { flexDirection: "row", gap: 8, marginTop: 12, flexWrap: "wrap" },
    sumChip: { borderWidth: 1, borderColor: c.border, borderRadius: 999, paddingHorizontal: 11, minHeight: 34, alignItems: "center", justifyContent: "center" },
    sumTxt: { fontSize: 12.5, fontWeight: "800", color: c.text },
    allBtn: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: c.primary, borderRadius: 10, paddingHorizontal: 14, minHeight: 44 },
    allTxt: { color: "#fff", fontWeight: "800", fontSize: 13 },
    row: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 9, borderTopWidth: 1, borderTopColor: c.border },
    num: { width: 32, height: 32, borderRadius: 16, backgroundColor: c.primary + "22", alignItems: "center", justifyContent: "center" },
    numTxt: { fontSize: 12, fontWeight: "900", color: c.primary },
    name: { flex: 1, fontSize: 14, fontWeight: "700", color: c.text },
    seg: { flexDirection: "row", gap: 5 },
    segBtn: { width: 44, height: 44, borderRadius: 10, borderWidth: 1, borderColor: c.border, alignItems: "center", justifyContent: "center" },
    saveState: { fontSize: 12, color: c.textDim, marginTop: 10, fontWeight: "600" },
    empty: { fontSize: 13, color: c.textMuted, textAlign: "center", paddingVertical: 14, lineHeight: 18 },
  });
}

export default function AttendanceSection({ sessionId }: { sessionId: string }) {
  const c = useTheme((s) => s.colors);
  const s = useMemo(() => mkStyles(c), [c]);
  const { t } = useI18n();
  const [entries, setEntries] = useState<Entry[]>([]);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const timerRef = useRef<any>(null);
  const entriesRef = useRef<Entry[]>([]);
  entriesRef.current = entries;

  const attQ = useQuery({
    queryKey: ["attendance", sessionId],
    queryFn: () => getSessionAttendance(sessionId),
    enabled: !!sessionId,
  });

  useEffect(() => {
    const raw: Entry[] = (attQ.data as any)?.entries ?? [];
    const sorted = [...raw].sort((a, b) => {
      const d = (ROLE_ORDER[a.role] ?? 4) - (ROLE_ORDER[b.role] ?? 4);
      return d !== 0 ? d : a.name.localeCompare(b.name);
    });
    setEntries(sorted);
  }, [attQ.data]);

  const scheduleSave = (next: Entry[]) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setSaveState("saving");
    timerRef.current = setTimeout(async () => {
      try {
        await saveSessionAttendance(sessionId, next.map((e) => ({ playerId: e.playerId, status: e.status })));
        setSaveState("saved");
      } catch (e: any) {
        setSaveState("error");
        showToast(e?.message ?? t("Salvataggio presenze non riuscito", "Could not save attendance"));
      }
    }, 600);
  };

  useEffect(() => () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      saveSessionAttendance(sessionId, entriesRef.current.map((e) => ({ playerId: e.playerId, status: e.status }))).catch(() => {});
    }
  }, [sessionId]);

  const setStatus = (playerId: string, status: Status) => {
    const next = entries.map((e) => (e.playerId === playerId ? { ...e, status: e.status === status ? null : status } : e));
    setEntries(next);
    scheduleSave(next);
  };

  const allPresent = () => {
    const next = entries.map((e) => ({ ...e, status: "present" as Status }));
    setEntries(next);
    scheduleSave(next);
  };

  const present = entries.filter((e) => e.status === "present").length;
  const absent = entries.filter((e) => e.status === "absent").length;
  const excused = entries.filter((e) => e.status === "excused").length;
  const marked = present + absent + excused;

  const segColor = (status: Status, active: boolean) => {
    if (!active) return c.textDim;
    if (status === "present") return c.primary;
    if (status === "absent") return c.danger;
    return c.accent;
  };

  return (
    <View style={s.card}>
      <View style={s.titleRow}>
        <Text style={s.title}>{t("Presenze", "Attendance")}</Text>
        <TouchableOpacity style={s.allBtn} onPress={allPresent} disabled={entries.length === 0}>
          <Users color="#fff" size={16} weight="bold" />
          <Text style={s.allTxt}>{t("Tutti presenti", "All present")}</Text>
        </TouchableOpacity>
      </View>
      <Text style={s.sub}>
        {t("Segna chi c'era: presente, assente o giustificato. Tocca di nuovo per annullare. Le statistiche finiscono nel profilo di ogni giocatore.", "Mark present, absent or excused. Tap again to clear.")}
      </Text>
      <View style={s.summary}>
        <View style={[s.sumChip, { borderColor: c.primary + "66" }]}><Text style={[s.sumTxt, { color: c.primary }]}>{present} {t("presenti", "present")}</Text></View>
        <View style={[s.sumChip, { borderColor: c.danger + "66" }]}><Text style={[s.sumTxt, { color: c.danger }]}>{absent} {t("assenti", "absent")}</Text></View>
        <View style={[s.sumChip, { borderColor: c.accent + "66" }]}><Text style={[s.sumTxt, { color: c.accent }]}>{excused} {t("giustificati", "excused")}</Text></View>
        <View style={s.sumChip}><Text style={s.sumTxt}>{marked}/{entries.length} {t("segnati", "marked")}</Text></View>
      </View>

      {attQ.isLoading ? (
        <ActivityIndicator color={c.primary} style={{ marginVertical: 18 }} />
      ) : entries.length === 0 ? (
        <Text style={s.empty}>{t("La rosa è vuota: aggiungi i giocatori nella scheda Rosa per segnare le presenze.", "Roster is empty.")}</Text>
      ) : (
        entries.map((e) => (
          <View key={e.playerId} style={s.row}>
            <View style={s.num}><Text style={s.numTxt}>{e.number ?? "–"}</Text></View>
            <Text style={s.name} numberOfLines={1}>{e.name}</Text>
            <View style={s.seg}>
              <TouchableOpacity
                style={[s.segBtn, e.status === "present" && { backgroundColor: c.primary + "22", borderColor: c.primary }]}
                onPress={() => setStatus(e.playerId, "present")}
                accessibilityLabel={`${e.name}: ${t("presente", "present")}`}
              >
                <Check color={segColor("present", e.status === "present")} size={19} weight="bold" />
              </TouchableOpacity>
              <TouchableOpacity
                style={[s.segBtn, e.status === "absent" && { backgroundColor: c.danger + "22", borderColor: c.danger }]}
                onPress={() => setStatus(e.playerId, "absent")}
                accessibilityLabel={`${e.name}: ${t("assente", "absent")}`}
              >
                <X color={segColor("absent", e.status === "absent")} size={19} weight="bold" />
              </TouchableOpacity>
              <TouchableOpacity
                style={[s.segBtn, e.status === "excused" && { backgroundColor: c.accent + "22", borderColor: c.accent }]}
                onPress={() => setStatus(e.playerId, "excused")}
                accessibilityLabel={`${e.name}: ${t("giustificato", "excused")}`}
              >
                <NotePencil color={segColor("excused", e.status === "excused")} size={19} weight="bold" />
              </TouchableOpacity>
            </View>
          </View>
        ))
      )}
      <Text style={s.saveState}>
        {saveState === "saving" ? t("Salvataggio in corso…", "Saving…")
          : saveState === "saved" ? t("Presenze salvate ✓", "Attendance saved ✓")
          : saveState === "error" ? t("Salvataggio non riuscito: controlla la connessione", "Save failed")
          : t("Le presenze si salvano da sole", "Attendance saves automatically")}
      </Text>
    </View>
  );
}
