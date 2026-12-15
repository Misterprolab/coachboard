import React, { useState } from "react";
import {
  View, Text, TouchableOpacity,
  StyleSheet, Platform, ScrollView, ActivityIndicator,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useTheme } from "../lib/themeStore";
import { useI18n } from "../lib/i18n";

// Pagina pubblica raggiunta dal link di verifica email: collega l'email
// all'account esistente (anche vecchi account con solo username) senza
// creare un nuovo account: id, dati e accesso con username restano gli
// stessi. La conferma è un tocco esplicito, così gli scanner di posta che
// pre-aprono i link non consumano il token.
export default function VerifyEmailScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ token?: string | string[] }>();
  const token = Array.isArray(params.token) ? params.token[0] ?? "" : params.token ?? "";
  const { t } = useI18n();
  const colors = useTheme((s) => s.colors);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [doneMessage, setDoneMessage] = useState<string | null>(null);

  const goLogin = () => {
    if (Platform.OS === "web") window.location.href = "/login";
    else router.replace("/login");
  };
  const goHome = () => {
    if (Platform.OS === "web") window.location.href = "/";
    else router.replace("/");
  };

  const handleConfirm = async () => {
    setError(null);
    if (!token) {
      setError(t("Link non valido o scaduto. Richiedi un nuovo link da Impostazioni → Email e recupero password.", "Invalid or expired link. Request a new link from Settings → Email and password recovery."));
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/auth/email/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? t("Errore sconosciuto. Riprova.", "Unknown error. Try again."));
        return;
      }
      setDoneMessage(data.message ?? t("Email collegata. Account e dati invariati.", "Email linked. Account and data unchanged."));
    } catch {
      setError(t("Errore di rete. Riprova.", "Network error. Try again."));
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScrollView style={[styles.container, { backgroundColor: colors.bg }]} contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
      <View style={styles.card}>
        <Text style={[styles.title, { color: colors.text }]}>{t("Collega questa email", "Link this email")}</Text>
        {doneMessage ? (
          <>
            <View style={[styles.successBox, { borderColor: colors.primary }]}>
              <Text style={[styles.successText, { color: colors.text }]}>{doneMessage}</Text>
              <Text style={[styles.successSub, { color: colors.textDim }]}>
                {t("Se dimentichi la password, ora puoi recuperarla da solo con il link via email.", "If you forget your password, you can now reset it yourself with the email link.")}
              </Text>
            </View>
            <TouchableOpacity style={[styles.button, { backgroundColor: colors.primary }]} onPress={goHome}>
              <Text style={styles.buttonText}>{t("Apri CoachBoard", "Open CoachBoard")}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.linkBtn} onPress={goLogin}>
              <Text style={[styles.linkText, { color: colors.textDim }]}>{t("Vai all'accesso", "Go to sign in")}</Text>
            </TouchableOpacity>
          </>
        ) : (
          <>
            <Text style={[styles.subtitle, { color: colors.textDim }]}>
              {t("Conferma per collegare questa email al tuo account CoachBoard. Account, rosa, sedute e partite restano gli stessi: non viene creato nessun nuovo account e potrai accedere anche con il tuo username. Il link vale 60 minuti e una sola volta.", "Confirm to link this email to your CoachBoard account. Your account, squad, sessions and matches stay the same: no new account is created and you can still sign in with your username. The link is valid for 60 minutes and can be used once.")}
            </Text>
            {error && <Text style={styles.error}>{error}</Text>}
            <TouchableOpacity
              style={[styles.button, { backgroundColor: colors.primary, opacity: loading ? 0.6 : 1 }]}
              onPress={handleConfirm}
              disabled={loading}
            >
              {loading
                ? <ActivityIndicator color="#fff" />
                : <Text style={styles.buttonText}>{t("Conferma e collega l'email", "Confirm and link the email")}</Text>}
            </TouchableOpacity>
            <TouchableOpacity style={styles.linkBtn} onPress={goLogin}>
              <Text style={[styles.linkText, { color: colors.textDim }]}>{t("Torna all'accesso", "Back to sign in")}</Text>
            </TouchableOpacity>
          </>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { flexGrow: 1, justifyContent: "center", padding: 20 },
  card: { width: "100%", maxWidth: 440, alignSelf: "center" },
  title: { fontSize: 24, fontWeight: "800", marginBottom: 8 },
  subtitle: { fontSize: 14, lineHeight: 20, marginBottom: 8 },
  error: { color: "#e74c3c", fontSize: 13, marginTop: 14, lineHeight: 18 },
  successBox: { borderWidth: 1, borderRadius: 12, padding: 16, marginTop: 10 },
  successText: { fontSize: 15, lineHeight: 21, fontWeight: "600" },
  successSub: { fontSize: 13.5, lineHeight: 19, marginTop: 8 },
  button: { borderRadius: 10, paddingVertical: 14, alignItems: "center", marginTop: 20 },
  buttonText: { color: "#fff", fontSize: 15, fontWeight: "800", textAlign: "center" },
  linkBtn: { alignItems: "center", marginTop: 14, paddingVertical: 6 },
  linkText: { fontSize: 13, fontWeight: "600", textAlign: "center" },
});
