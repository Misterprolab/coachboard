/**
 * Import rosa: incolla un elenco (un nome per riga, con numero e ruolo
 * facoltativi, es. "10 Rossi Mario ATT") oppure carica un file CSV.
 * Anteprima con rilevamento duplicati prima di confermare.
 */
import React, { useMemo, useState } from "react";
import { View, Text, TouchableOpacity, TextInput, Modal, ScrollView, StyleSheet, ActivityIndicator, Platform } from "react-native";
import { X, UploadSimple, Check, Warning } from "phosphor-react-native";
import { useTheme } from "../lib/themeStore";
import type { ThemeColors } from "../lib/themeStore";
import { useI18n } from "../lib/i18n";
import { showToast } from "../lib/toastStore";
import { previewRosterImport, importRosterPlayers } from "../lib/db/queries";

type PreviewRow = {
  name: string;
  number: number | null;
  role: string;
  duplicate: "existing" | "in-list" | null;
  numberWarning: string | null;
};

const ROLE_LABELS: Record<string, string> = {
  portiere: "Portiere", difensore: "Difensore", centrocampista: "Centrocampista", attaccante: "Attaccante",
};

function mkStyles(c: ThemeColors) {
  return StyleSheet.create({
    overlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.55)", justifyContent: "center", padding: 18 },
    box: { backgroundColor: c.bgCard, borderRadius: 16, borderWidth: 1, borderColor: c.border, padding: 18, maxWidth: 560, width: "100%", alignSelf: "center", maxHeight: "92%" },
    head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 8 },
    title: { fontSize: 17, fontWeight: "900", color: c.text },
    sub: { fontSize: 12.5, color: c.textMuted, lineHeight: 18, marginBottom: 12 },
    textarea: { borderWidth: 1, borderColor: c.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 13.5, color: c.text, backgroundColor: c.bg, minHeight: 140, textAlignVertical: "top", fontFamily: Platform.OS === "web" ? "monospace" : undefined },
    row: { flexDirection: "row", gap: 8, marginTop: 12, flexWrap: "wrap" },
    btn: { flexDirection: "row", alignItems: "center", gap: 7, borderWidth: 1, borderColor: c.border, borderRadius: 10, paddingHorizontal: 14, minHeight: 46 },
    btnTxt: { fontSize: 13.5, fontWeight: "800", color: c.text },
    primary: { flexDirection: "row", alignItems: "center", gap: 7, backgroundColor: c.primary, borderRadius: 10, paddingHorizontal: 16, minHeight: 46 },
    primaryTxt: { fontSize: 13.5, fontWeight: "800", color: "#fff" },
    err: { color: c.danger, fontSize: 13, fontWeight: "700", marginTop: 10 },
    previewRow: { flexDirection: "row", alignItems: "center", gap: 9, paddingVertical: 8, borderTopWidth: 1, borderTopColor: c.border },
    num: { width: 32, height: 32, borderRadius: 16, backgroundColor: c.primary + "22", alignItems: "center", justifyContent: "center" },
    numTxt: { fontSize: 12, fontWeight: "900", color: c.primary },
    name: { flex: 1, fontSize: 13.5, fontWeight: "700", color: c.text },
    role: { fontSize: 11.5, color: c.textMuted, fontWeight: "700" },
    badge: { borderRadius: 7, paddingHorizontal: 7, paddingVertical: 3 },
    badgeTxt: { fontSize: 10.5, fontWeight: "800" },
    warn: { fontSize: 11, color: c.accent, fontWeight: "700" },
    summary: { fontSize: 13, fontWeight: "800", color: c.text, marginTop: 12 },
    check: { width: 26, height: 26, borderRadius: 8, borderWidth: 2, borderColor: c.primary, alignItems: "center", justifyContent: "center" },
  });
}

export default function RosterImport({ visible, onClose, onDone }: { visible: boolean; onClose: () => void; onDone: () => void }) {
  const c = useTheme((s) => s.colors);
  const s = useMemo(() => mkStyles(c), [c]);
  const { t } = useI18n();
  const [text, setText] = useState("");
  const [preview, setPreview] = useState<PreviewRow[] | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reset = () => { setText(""); setPreview(null); setSelected(new Set()); setError(null); };
  const close = () => { reset(); onClose(); };

  const doPreview = async (input: string) => {
    setBusy(true); setError(null);
    try {
      const res: any = await previewRosterImport(input);
      const rows: PreviewRow[] = res.rows ?? [];
      setPreview(rows);
      setSelected(new Set(rows.map((r, i) => (r.duplicate ? -1 : i)).filter((i) => i >= 0)));
    } catch (e: any) {
      setError(e?.message ?? t("Anteprima non riuscita", "Preview failed"));
    } finally { setBusy(false); }
  };

  const pickCsv = () => {
    if (Platform.OS !== "web" || typeof document === "undefined") {
      setError(t("Su questa piattaforma incolla il contenuto del CSV nell'area di testo.", "Paste the CSV content into the text area."));
      return;
    }
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".csv,.txt,text/csv,text/plain";
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return;
      file.text().then((content) => { setText(content); doPreview(content); });
    };
    input.click();
  };

  const confirm = async () => {
    if (!preview) return;
    const rows = preview.filter((_, i) => selected.has(i)).map((r) => ({ name: r.name, number: r.number, role: r.role }));
    if (rows.length === 0) { setError(t("Seleziona almeno un giocatore da importare", "Select at least one player")); return; }
    setBusy(true); setError(null);
    try {
      const res: any = await importRosterPlayers(rows);
      showToast(t(
        `Importati ${res.imported} giocatori${res.skipped?.length ? ` · saltati ${res.skipped.length} già in rosa` : ""}`,
        `Imported ${res.imported} players`
      ));
      onDone();
      close();
    } catch (e: any) {
      setError(e?.message ?? t("Import non riuscito", "Import failed"));
    } finally { setBusy(false); }
  };

  const toggle = (i: number) => setSelected((prev) => {
    const n = new Set(prev);
    if (n.has(i)) n.delete(i); else n.add(i);
    return n;
  });

  const dupCount = preview?.filter((r) => r.duplicate).length ?? 0;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={close}>
      <View style={s.overlay}>
        <View style={s.box}>
          <View style={s.head}>
            <Text style={s.title}>{t("Importa la rosa", "Import roster")}</Text>
            <TouchableOpacity onPress={close} style={{ padding: 6 }}><X color={c.textMuted} size={22} /></TouchableOpacity>
          </View>
          <Text style={s.sub}>
            {t(
              "Un giocatore per riga. Numero e ruolo sono facoltativi: «10 Rossi Mario ATT», «Rossi Mario, 10, DIF» oppure solo il nome. Ruoli riconosciuti: POR, DIF, CEN, ATT (e le forme estese).",
              "One player per line. Number and role optional."
            )}
          </Text>

          {!preview ? (
            <>
              <TextInput
                style={s.textarea}
                value={text}
                onChangeText={setText}
                multiline
                placeholder={"10 Rossi Mario ATT\n4 Bianchi Luca DIF\nVerdi Paolo"}
                placeholderTextColor={c.textDim}
              />
              <View style={s.row}>
                <TouchableOpacity style={s.primary} onPress={() => doPreview(text)} disabled={busy || !text.trim()}>
                  {busy ? <ActivityIndicator size="small" color="#fff" /> : <Check color="#fff" size={16} weight="bold" />}
                  <Text style={s.primaryTxt}>{t("Anteprima", "Preview")}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={s.btn} onPress={pickCsv} disabled={busy}>
                  <UploadSimple color={c.primary} size={16} weight="bold" />
                  <Text style={s.btnTxt}>{t("Carica file CSV", "Upload CSV file")}</Text>
                </TouchableOpacity>
              </View>
            </>
          ) : (
            <>
              <Text style={s.summary}>
                {preview.length} {t("giocatori riconosciuti", "players found")}
                {dupCount > 0 ? ` · ${dupCount} ${t("già presenti o ripetuti (deselezionati)", "duplicates (deselected)")}` : ""}
              </Text>
              <ScrollView style={{ marginTop: 6 }} showsVerticalScrollIndicator={false}>
                {preview.map((r, i) => (
                  <View key={i} style={[s.previewRow, !selected.has(i) && { opacity: 0.45 }]}>
                    <TouchableOpacity style={[s.check, selected.has(i) && { backgroundColor: c.primary }]} onPress={() => toggle(i)}>
                      {selected.has(i) && <Check color="#fff" size={14} weight="bold" />}
                    </TouchableOpacity>
                    <View style={s.num}><Text style={s.numTxt}>{r.number ?? "–"}</Text></View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.name}>{r.name}</Text>
                      {r.numberWarning ? (
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 4, marginTop: 2 }}>
                          <Warning color={c.accent} size={12} weight="fill" />
                          <Text style={s.warn}>{r.numberWarning}</Text>
                        </View>
                      ) : null}
                    </View>
                    <Text style={s.role}>{ROLE_LABELS[r.role] ?? r.role}</Text>
                    {r.duplicate && (
                      <View style={[s.badge, { backgroundColor: c.danger + "22" }]}>
                        <Text style={[s.badgeTxt, { color: c.danger }]}>
                          {r.duplicate === "existing" ? t("Già in rosa", "Already in roster") : t("Ripetuto", "Repeated")}
                        </Text>
                      </View>
                    )}
                  </View>
                ))}
              </ScrollView>
              <View style={s.row}>
                <TouchableOpacity style={s.primary} onPress={confirm} disabled={busy}>
                  {busy ? <ActivityIndicator size="small" color="#fff" /> : <Check color="#fff" size={16} weight="bold" />}
                  <Text style={s.primaryTxt}>{t(`Importa ${selected.size} giocatori`, `Import ${selected.size} players`)}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={s.btn} onPress={() => setPreview(null)} disabled={busy}>
                  <Text style={s.btnTxt}>{t("Modifica elenco", "Edit list")}</Text>
                </TouchableOpacity>
              </View>
            </>
          )}
          {!!error && <Text style={s.err}>{error}</Text>}
        </View>
      </View>
    </Modal>
  );
}
