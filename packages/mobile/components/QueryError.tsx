import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import type { ThemeColors } from "../lib/themeStore";
import { WifiSlash } from "phosphor-react-native";

/**
 * Stato di errore per le schermate che caricano dati:
 * messaggio chiaro + pulsante Riprova, invece di una pagina vuota.
 */
export function QueryError({
  c,
  message,
  onRetry,
  retryLabel = "Riprova",
}: {
  c: ThemeColors;
  message: string;
  onRetry: () => void;
  retryLabel?: string;
}) {
  return (
    <View style={s.wrap}>
      <WifiSlash color={c.textDim} size={44} weight="duotone" />
      <Text style={[s.msg, { color: c.text }]}>{message}</Text>
      <TouchableOpacity
        style={[s.btn, { backgroundColor: c.primary }]}
        onPress={onRetry}
        activeOpacity={0.85}
      >
        <Text style={s.btnTxt}>{retryLabel}</Text>
      </TouchableOpacity>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { alignItems: "center", paddingVertical: 36, paddingHorizontal: 24, gap: 12 },
  icon: { fontSize: 34 },
  msg: { fontSize: 15, fontWeight: "600", textAlign: "center", lineHeight: 21 },
  btn: { borderRadius: 10, paddingVertical: 11, paddingHorizontal: 26, marginTop: 4 },
  btnTxt: { color: "#fff", fontSize: 15, fontWeight: "800" },
});
