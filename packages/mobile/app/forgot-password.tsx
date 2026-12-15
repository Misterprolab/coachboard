import React, { useState } from "react";
import {
  View, Text, TextInput, TouchableOpacity,
  StyleSheet, Platform, ScrollView, Linking, ActivityIndicator,
} from "react-native";
import { useRouter } from "expo-router";
import { useTheme } from "../lib/themeStore";
import { useI18n } from "../lib/i18n";

// Recupero password via email ufficiale MisterProLab (Resend): link singolo
// valido 60 minuti. Per i vecchi account con solo username resta l'assistenza
// Instagram/Telegram con password provvisoria da admin.
const INSTAGRAM_URL = "https://www.instagram.com/misterprolab/";
const TELEGRAM_URL = "https://t.me/+nUCo31Ppdy44NWJk";

export default function ForgotPasswordScreen() {
  const router = useRouter();
  const { t } = useI18n();
  const colors = useTheme((s) => s.colors);
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const goLogin = () => {
    if (Platform.OS === "web") window.location.href = "/login";
    else router.replace("/login");
  };

  const handleSubmit = async () => {
    const value = email.trim().toLowerCase();
    setError(null);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      setError(t("Inserisci l'email del tuo account CoachBoard, es. nome@email.it", "Enter your CoachBoard account email, e.g. name@email.com"));
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: value }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? t("Errore sconosciuto. Riprova.", "Unknown error. Try again."));
        return;
      }
      setSent(true);
    } catch {
      setError(t("Errore di rete. Riprova.", "Network error. Try again."));
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScrollView style={[styles.container, { backgroundColor: colors.bg }]} contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
      <View style={styles.card}>
        <Text style={[styles.title, { color: colors.text }]}>{t("Password dimenticata?", "Forgot your password?")}</Text>
        <Text style={[styles.subtitle, { color: colors.textDim }]}>
          {t("Inserisci l'email del tuo account: ti mandiamo un link ufficiale MisterProLab per scegliere una nuova password. Il link vale 60 minuti e una sola volta.", "Enter your account email: we will send you an official MisterProLab link to choose a new password. The link is valid for 60 minutes and can be used once.")}
        </Text>

        {sent ? (
          <View style={[styles.successBox, { borderColor: colors.primary }]}>
            <Text style={[styles.successText, { color: colors.text }]}>
              {t("Se esiste un account CoachBoard con questa email, il link è in arrivo. Controlla anche spam e promozioni.", "If a CoachBoard account exists with this email, the link is on its way. Check spam and promotions too.")}
            </Text>
          </View>
        ) : (
          <>
            <Text style={[styles.label, { color: colors.text }]}>Email</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.bgCard, borderColor: colors.border, color: colors.text }]}
              value={email}
              onChangeText={setEmail}
              placeholder="nome@email.it"
              placeholderTextColor={colors.textDim}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              autoComplete="email"
              textContentType="emailAddress"
              onSubmitEditing={handleSubmit}
            />
            {error && <Text style={styles.error}>{error}</Text>}
            <TouchableOpacity
              style={[styles.button, { backgroundColor: colors.primary, opacity: loading ? 0.6 : 1 }]}
              onPress={handleSubmit}
              disabled={loading}
            >
              {loading
                ? <ActivityIndicator color="#fff" />
                : <Text style={styles.buttonText}>{t("Mandami il link di recupero", "Send me the reset link")}</Text>}
            </TouchableOpacity>
          </>
        )}

        <Text style={[styles.helpText, { color: colors.textDim }]}>
          {t("Hai un vecchio account con solo username, senza email? Se riesci ancora ad accedere, aggiungi la tua email da Impostazioni → Email e recupero password: account e dati restano gli stessi. Se sei fuori, scrivici: un amministratore ti genera una password provvisoria personale da cambiare al primo accesso.", "Do you have an old username-only account, with no email? If you can still sign in, add your email from Settings → Email and password recovery: your account and data stay the same. If you are locked out, message us: an admin will generate a personal provisional password to change at first sign-in.")}
        </Text>
        <TouchableOpacity
          style={[styles.buttonOutline, { borderColor: colors.primary }]}
          onPress={() => Linking.openURL(INSTAGRAM_URL)}
        >
          <Text style={[styles.buttonOutlineText, { color: colors.primary }]}>{t("Scrivici su Instagram", "Message us on Instagram")}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.buttonOutline, { borderColor: colors.primary }]}
          onPress={() => Linking.openURL(TELEGRAM_URL)}
        >
          <Text style={[styles.buttonOutlineText, { color: colors.primary }]}>{t("Gruppo Telegram MisterProLab", "MisterProLab Telegram group")}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.linkBtn} onPress={goLogin}>
          <Text style={[styles.linkText, { color: colors.textDim }]}>{t("Torna all'accesso", "Back to sign in")}</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { flexGrow: 1, justifyContent: "center", padding: 20 },
  card: { width: "100%", maxWidth: 440, alignSelf: "center" },
  title: { fontSize: 24, fontWeight: "800", marginBottom: 8 },
  subtitle: { fontSize: 14, lineHeight: 20, marginBottom: 18 },
  label: { fontSize: 13, fontWeight: "700", marginBottom: 6 },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15 },
  error: { color: "#e74c3c", fontSize: 13, marginTop: 12, lineHeight: 18 },
  successBox: { borderWidth: 1, borderRadius: 12, padding: 16, marginBottom: 6 },
  successText: { fontSize: 15, lineHeight: 21, fontWeight: "600" },
  helpText: { fontSize: 13.5, lineHeight: 19, marginTop: 22 },
  button: { borderRadius: 10, paddingVertical: 14, alignItems: "center", marginTop: 16 },
  buttonText: { color: "#fff", fontSize: 15, fontWeight: "800", textAlign: "center" },
  buttonOutline: { borderWidth: 1, borderRadius: 10, paddingVertical: 13, alignItems: "center", marginTop: 10 },
  buttonOutlineText: { fontSize: 15, fontWeight: "800" },
  linkBtn: { alignItems: "center", marginTop: 16, paddingVertical: 6 },
  linkText: { fontSize: 13, fontWeight: "600" },
});
