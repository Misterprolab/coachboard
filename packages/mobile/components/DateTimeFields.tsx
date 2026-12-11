/**
 * Selettori data e ora (niente più testo libero "AAAA-MM-GG").
 * DateField: campo che apre un calendario mensile con navigazione mese/anno.
 * TimeField: campo che apre la scelta ora/minuti con scorciatoie.
 * Valori interni: data ISO "AAAA-MM-GG", ora "HH:MM". A video: italiano.
 */
import React, { useMemo, useState } from "react";
import { View, Text, TouchableOpacity, Modal, StyleSheet } from "react-native";
import { CalendarBlank, Clock, CaretLeft, CaretRight, X, Check } from "phosphor-react-native";
import { useTheme } from "../lib/themeStore";
import type { ThemeColors } from "../lib/themeStore";
import { useI18n } from "../lib/i18n";
import { formatDateIt, parseIsoDate, toIsoDate, todayIso, MONTHS_IT_LONG, WEEKDAYS_IT } from "../lib/dateUtils";

function mkStyles(c: ThemeColors) {
  return StyleSheet.create({
    field: {
      flexDirection: "row", alignItems: "center", gap: 10,
      backgroundColor: c.bgCard, borderWidth: 1, borderColor: c.border,
      borderRadius: 10, paddingHorizontal: 12, minHeight: 48,
    },
    fieldTxt: { flex: 1, fontSize: 15, color: c.text, fontWeight: "600" },
    fieldPlaceholder: { color: c.textDim, fontWeight: "500" },
    overlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.55)", justifyContent: "center", padding: 20 },
    sheet: { backgroundColor: c.bgCard, borderRadius: 16, borderWidth: 1, borderColor: c.border, padding: 18, maxWidth: 420, width: "100%", alignSelf: "center" },
    sheetHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 12 },
    sheetTitle: { fontSize: 16, fontWeight: "800", color: c.text, textTransform: "capitalize" },
    navBtn: { width: 44, height: 44, borderRadius: 10, borderWidth: 1, borderColor: c.border, alignItems: "center", justifyContent: "center" },
    monthRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 8 },
    monthTxt: { fontSize: 15, fontWeight: "800", color: c.text, textTransform: "capitalize" },
    yearBtns: { flexDirection: "row", gap: 6 },
    yearBtn: { paddingHorizontal: 10, minHeight: 36, borderRadius: 8, borderWidth: 1, borderColor: c.border, alignItems: "center", justifyContent: "center" },
    yearBtnTxt: { fontSize: 12, fontWeight: "700", color: c.textMuted },
    weekRow: { flexDirection: "row" },
    weekCell: { flex: 1, textAlign: "center", fontSize: 11, fontWeight: "700", color: c.textDim, paddingVertical: 4, textTransform: "uppercase" },
    dayCell: { flex: 1, aspectRatio: 1, alignItems: "center", justifyContent: "center", borderRadius: 10, minHeight: 40 },
    dayTxt: { fontSize: 14, fontWeight: "600", color: c.text },
    dayToday: { borderWidth: 1, borderColor: c.accent },
    daySel: { backgroundColor: c.primary },
    daySelTxt: { color: "#fff", fontWeight: "800" },
    dayOther: { color: c.textDim, opacity: 0.45 },
    quickRow: { flexDirection: "row", gap: 8, marginTop: 12, flexWrap: "wrap" },
    quickBtn: { paddingHorizontal: 12, minHeight: 40, borderRadius: 9, borderWidth: 1, borderColor: c.border, alignItems: "center", justifyContent: "center" },
    quickTxt: { fontSize: 12.5, fontWeight: "700", color: c.primary },
    timeRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 14, marginVertical: 10 },
    timeCol: { alignItems: "center", gap: 6 },
    timeVal: { fontSize: 34, fontWeight: "900", color: c.text, minWidth: 64, textAlign: "center" },
    timeLbl: { fontSize: 11, fontWeight: "700", color: c.textDim, textTransform: "uppercase" },
    stepBtn: { width: 48, height: 40, borderRadius: 9, borderWidth: 1, borderColor: c.border, alignItems: "center", justifyContent: "center" },
    stepTxt: { fontSize: 18, fontWeight: "800", color: c.primary },
    colon: { fontSize: 30, fontWeight: "900", color: c.textDim },
    actions: { flexDirection: "row", gap: 10, marginTop: 16 },
    cancelBtn: { flex: 1, minHeight: 48, borderRadius: 10, borderWidth: 1, borderColor: c.border, alignItems: "center", justifyContent: "center" },
    cancelTxt: { fontSize: 14, fontWeight: "700", color: c.textMuted },
    okBtn: { flex: 1, minHeight: 48, borderRadius: 10, backgroundColor: c.primary, flexDirection: "row", gap: 6, alignItems: "center", justifyContent: "center" },
    okTxt: { fontSize: 14, fontWeight: "800", color: "#fff" },
  });
}

export function DateField({
  value, onChange, placeholder, allowClear,
}: {
  value: string;
  onChange: (iso: string) => void;
  placeholder?: string;
  allowClear?: boolean;
}) {
  const c = useTheme((s) => s.colors);
  const s = useMemo(() => mkStyles(c), [c]);
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const base = parseIsoDate(value) ?? new Date();
  const [viewYear, setViewYear] = useState(base.getFullYear());
  const [viewMonth, setViewMonth] = useState(base.getMonth());
  const [picked, setPicked] = useState<string>(value || todayIso());

  const openPicker = () => {
    const b = parseIsoDate(value) ?? new Date();
    setViewYear(b.getFullYear()); setViewMonth(b.getMonth());
    setPicked(value || todayIso());
    setOpen(true);
  };
  const moveMonth = (delta: number) => {
    const d = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(d.getFullYear()); setViewMonth(d.getMonth());
  };
  const moveYear = (delta: number) => setViewYear((y) => y + delta);

  const first = new Date(viewYear, viewMonth, 1);
  const startOffset = (first.getDay() + 6) % 7; // lunedì = 0
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const cells: { iso: string; day: number; other: boolean }[] = [];
  for (let i = 0; i < startOffset; i++) {
    const d = new Date(viewYear, viewMonth, 1 - (startOffset - i));
    cells.push({ iso: toIsoDate(d), day: d.getDate(), other: true });
  }
  for (let d = 1; d <= daysInMonth; d++) cells.push({ iso: toIsoDate(new Date(viewYear, viewMonth, d)), day: d, other: false });
  while (cells.length % 7 !== 0) {
    const last = cells[cells.length - 1];
    const d = parseIsoDate(last.iso)!; d.setDate(d.getDate() + 1);
    cells.push({ iso: toIsoDate(d), day: d.getDate(), other: true });
  }
  const rows: typeof cells[] = [];
  for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7));
  const today = todayIso();

  return (
    <>
      <TouchableOpacity style={s.field} onPress={openPicker} accessibilityLabel={t("Scegli la data", "Pick a date")}>
        <CalendarBlank color={c.primary} size={20} weight="fill" />
        <Text style={[s.fieldTxt, !value && s.fieldPlaceholder]}>{value ? formatDateIt(value) : (placeholder ?? t("Scegli la data", "Pick a date"))}</Text>
        {allowClear && value ? (
          <TouchableOpacity onPress={() => onChange("")} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <X color={c.textDim} size={16} weight="bold" />
          </TouchableOpacity>
        ) : null}
      </TouchableOpacity>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={s.overlay}>
          <View style={s.sheet}>
            <View style={s.sheetHead}>
              <Text style={s.sheetTitle}>{t("Scegli la data", "Pick a date")}</Text>
              <TouchableOpacity style={s.navBtn} onPress={() => setOpen(false)}><X color={c.textMuted} size={18} weight="bold" /></TouchableOpacity>
            </View>
            <View style={s.monthRow}>
              <TouchableOpacity style={s.navBtn} onPress={() => moveMonth(-1)}><CaretLeft color={c.text} size={18} weight="bold" /></TouchableOpacity>
              <Text style={s.monthTxt}>{MONTHS_IT_LONG[viewMonth]} {viewYear}</Text>
              <TouchableOpacity style={s.navBtn} onPress={() => moveMonth(1)}><CaretRight color={c.text} size={18} weight="bold" /></TouchableOpacity>
            </View>
            <View style={s.yearBtns}>
              <TouchableOpacity style={s.yearBtn} onPress={() => moveYear(-5)}><Text style={s.yearBtnTxt}>−5 anni</Text></TouchableOpacity>
              <TouchableOpacity style={s.yearBtn} onPress={() => moveYear(-1)}><Text style={s.yearBtnTxt}>−1 anno</Text></TouchableOpacity>
              <TouchableOpacity style={s.yearBtn} onPress={() => moveYear(1)}><Text style={s.yearBtnTxt}>+1 anno</Text></TouchableOpacity>
              <TouchableOpacity style={s.yearBtn} onPress={() => moveYear(5)}><Text style={s.yearBtnTxt}>+5 anni</Text></TouchableOpacity>
            </View>
            <View style={[s.weekRow, { marginTop: 10 }]}>
              {WEEKDAYS_IT.map((w) => <Text key={w} style={s.weekCell}>{w}</Text>)}
            </View>
            {rows.map((row, ri) => (
              <View key={ri} style={s.weekRow}>
                {row.map((cell) => (
                  <TouchableOpacity
                    key={cell.iso}
                    style={[s.dayCell, cell.iso === today && s.dayToday, cell.iso === picked && s.daySel]}
                    onPress={() => setPicked(cell.iso)}
                  >
                    <Text style={[s.dayTxt, cell.other && s.dayOther, cell.iso === picked && s.daySelTxt]}>{cell.day}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            ))}
            <View style={s.quickRow}>
              <TouchableOpacity style={s.quickBtn} onPress={() => setPicked(today)}><Text style={s.quickTxt}>{t("Oggi", "Today")}</Text></TouchableOpacity>
              <TouchableOpacity style={s.quickBtn} onPress={() => { const d = new Date(); d.setDate(d.getDate() + 1); setPicked(toIsoDate(d)); }}><Text style={s.quickTxt}>{t("Domani", "Tomorrow")}</Text></TouchableOpacity>
              <TouchableOpacity style={s.quickBtn} onPress={() => { const d = new Date(); d.setDate(d.getDate() + 7); setPicked(toIsoDate(d)); }}><Text style={s.quickTxt}>{t("+1 settimana", "+1 week")}</Text></TouchableOpacity>
              <Text style={{ alignSelf: "center", fontSize: 13, fontWeight: "800", color: c.primary }}>{formatDateIt(picked)}</Text>
            </View>
            <View style={s.actions}>
              <TouchableOpacity style={s.cancelBtn} onPress={() => setOpen(false)}><Text style={s.cancelTxt}>{t("Annulla", "Cancel")}</Text></TouchableOpacity>
              <TouchableOpacity style={s.okBtn} onPress={() => { onChange(picked); setOpen(false); }}>
                <Check color="#fff" size={16} weight="bold" /><Text style={s.okTxt}>{t("Conferma", "Confirm")}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}

const TIME_PRESETS = ["09:00", "10:00", "15:00", "17:00", "18:00", "18:30", "19:00", "20:00", "20:30", "21:00"];

export function TimeField({
  value, onChange, placeholder, allowClear = true,
}: {
  value: string;
  onChange: (hhmm: string) => void;
  placeholder?: string;
  allowClear?: boolean;
}) {
  const c = useTheme((s) => s.colors);
  const s = useMemo(() => mkStyles(c), [c]);
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const parse = (v: string) => {
    const m = /^(\d{2}):(\d{2})$/.exec(v ?? "");
    return m ? { h: parseInt(m[1], 10), m: parseInt(m[2], 10) } : { h: 17, m: 0 };
  };
  const [h, setH] = useState(17);
  const [mi, setMi] = useState(0);
  const fmt = (hh: number, mm: number) => `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;

  const openPicker = () => { const p = parse(value); setH(p.h); setMi(p.m); setOpen(true); };

  return (
    <>
      <TouchableOpacity style={s.field} onPress={openPicker} accessibilityLabel={t("Scegli l'orario", "Pick a time")}>
        <Clock color={c.primary} size={20} weight="fill" />
        <Text style={[s.fieldTxt, !value && s.fieldPlaceholder]}>{value || (placeholder ?? t("Scegli l'orario", "Pick a time"))}</Text>
        {allowClear && value ? (
          <TouchableOpacity onPress={() => onChange("")} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <X color={c.textDim} size={16} weight="bold" />
          </TouchableOpacity>
        ) : null}
      </TouchableOpacity>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={s.overlay}>
          <View style={s.sheet}>
            <View style={s.sheetHead}>
              <Text style={s.sheetTitle}>{t("Scegli l'orario", "Pick a time")}</Text>
              <TouchableOpacity style={s.navBtn} onPress={() => setOpen(false)}><X color={c.textMuted} size={18} weight="bold" /></TouchableOpacity>
            </View>
            <View style={s.timeRow}>
              <View style={s.timeCol}>
                <Text style={s.timeLbl}>{t("Ore", "Hours")}</Text>
                <TouchableOpacity style={s.stepBtn} onPress={() => setH((v) => (v + 1) % 24)}><Text style={s.stepTxt}>+</Text></TouchableOpacity>
                <Text style={s.timeVal}>{String(h).padStart(2, "0")}</Text>
                <TouchableOpacity style={s.stepBtn} onPress={() => setH((v) => (v + 23) % 24)}><Text style={s.stepTxt}>−</Text></TouchableOpacity>
              </View>
              <Text style={s.colon}>:</Text>
              <View style={s.timeCol}>
                <Text style={s.timeLbl}>{t("Minuti", "Minutes")}</Text>
                <TouchableOpacity style={s.stepBtn} onPress={() => setMi((v) => (v + 5) % 60)}><Text style={s.stepTxt}>+</Text></TouchableOpacity>
                <Text style={s.timeVal}>{String(mi).padStart(2, "0")}</Text>
                <TouchableOpacity style={s.stepBtn} onPress={() => setMi((v) => (v + 55) % 60)}><Text style={s.stepTxt}>−</Text></TouchableOpacity>
              </View>
            </View>
            <View style={[s.quickRow, { justifyContent: "center" }]}>
              {TIME_PRESETS.map((p) => (
                <TouchableOpacity key={p} style={[s.quickBtn, fmt(h, mi) === p && { borderColor: c.primary, backgroundColor: c.primary + "18" }]} onPress={() => { const pp = parse(p); setH(pp.h); setMi(pp.m); }}>
                  <Text style={s.quickTxt}>{p}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <View style={s.actions}>
              <TouchableOpacity style={s.cancelBtn} onPress={() => setOpen(false)}><Text style={s.cancelTxt}>{t("Annulla", "Cancel")}</Text></TouchableOpacity>
              <TouchableOpacity style={s.okBtn} onPress={() => { onChange(fmt(h, mi)); setOpen(false); }}>
                <Check color="#fff" size={16} weight="bold" /><Text style={s.okTxt}>{t("Conferma", "Confirm")} · {fmt(h, mi)}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}
