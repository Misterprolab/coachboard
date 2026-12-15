import React, { useState } from "react";
import {
  View, Text, TextInput, TouchableOpacity,
  StyleSheet, ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView,
} from "react-native";
import { useRouter } from "expo-router";
import { authHeaders, clearAuth, getBillingOffer, getEmail, getRole, getSubscriptionExpiry, getSubscriptionStatus, isBillingEnabled, isSubscriptionExpired, mustChangePassword, setAuth, setMustChangePassword } from "../lib/authStore";
import { useTheme } from "../lib/themeStore";
import { useI18n } from "../lib/i18n";

export default function ChangePasswordScreen() {
  const router = useRouter();
  const { t } = useI18n();
  const colors = useTheme((s) => s.colors);
  const forced = mustChangePassword();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async () => {
    setError(null);
    if (!currentPassword || !newPassword || !confirmPassword) {
      setError(t("Compila tutti i campi", "Fill in all fields"));
      return;
    }
    if (newPassword.length < 8) {
      setError(t("La nuova password deve avere almeno 8 caratteri", "The new password must be at least 8 characters"));
      return;
    }
    if (newPassword !== confirmPassword) {
      setError(t("Le due nuove password non coincidono", "The two new passwords do not match"));
      return;
    }
    if (newPassword === currentPassword) {
      setError(t("La nuova password deve essere diversa da quella attuale", "The new password must differ from the current one"));
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? t("Errore sconosciuto", "Unknown error"));
        return;
      }
      setMustChangePassword(false);
      if (data.token) setAuth(data.token, getRole() ?? "coach", getEmail() ?? "", { mustChangePassword:false, subscriptionExpired:isSubscriptionExpired(), subscriptionExpiry:getSubscriptionExpiry(), subscriptionStatus:getSubscriptionStatus(), billingEnabled:isBillingEnabled(), billingOffer:getBillingOffer() });
      if (Platform.OS === "web") {
        window.location.href = "/";
      } else {
        router.replace("/");
      }
    } catch {
      setError(t("Errore di rete. Riprova.", "Network error. Try again."));
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = () => {
    clearAuth();
    if (Platform.OS === "web") window.location.href = "/login";
    else router.replace("/login");
  };

  const inputStyle = {
    backgroundColor: colors.bgCard,
    borderColor: colors.border,
    color: colors.text,
  };

  return (
    <KeyboardAvoidingView style={[styles.container, { backgroundColor: colors.bg }]} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.card}>
          <Text style={[styles.title, { color: colors.text }]}>
            {forced ? t("Imposta la tua nuova password", "Set your new password") : t("Cambia password", "Change password")}
          </Text>
          <Text style={[styles.subtitle, { color: colors.textDim }]}>
            {forced
              ? t("Hai effettuato l'accesso con una password temporanea. Per sicurezza, scegli ora la tua password personale: la userai per i prossimi accessi.", "You signed in with a temporary password. For your security, choose your personal password now: you will use it for future sign-ins.")
              : t("Inserisci la password attuale e scegli la nuova.", "Enter your current password and choose the new one.")}
          </Text>
          {!!getEmail() && (
            <Text style={[styles.email, { color: colors.textDim }]}>{getEmail()}</Text>
          )}

          <Text style={[styles.label, { color: colors.text }]}>{forced ? t("Password temporanea", "Temporary password") : t("Password attuale", "Current password")}</Text>
          <TextInput
            style={[styles.input, inputStyle]}
            value={currentPassword}
            onChangeText={setCurrentPassword}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="••••••••"
            placeholderTextColor={colors.textDim}
          />

          <Text style={[styles.label, { color: colors.text }]}>{t("Nuova password", "New password")}</Text>
          <TextInput
            style={[styles.input, inputStyle]}
            value={newPassword}
            onChangeText={setNewPassword}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            placeholder={t("Minimo 8 caratteri", "At least 8 characters")}
            placeholderTextColor={colors.textDim}
          />

          <Text style={[styles.label, { color: colors.text }]}>{t("Ripeti la nuova password", "Repeat the new password")}</Text>
          <TextInput
            style={[styles.input, inputStyle]}
            value={confirmPassword}
            onChangeText={setConfirmPassword}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="••••••••"
            placeholderTextColor={colors.textDim}
          />

          {error && <Text style={styles.error}>{error}</Text>}

          <TouchableOpacity
            style={[styles.button, { backgroundColor: colors.primary, opacity: loading ? 0.6 : 1 }]}
            onPress={handleSubmit}
            disabled={loading}
          >
            {loading
              ? <ActivityIndicator color="#fff" />
              : <Text style={styles.buttonText}>{t("Salva la nuova password", "Save new password")}</Text>}
          </TouchableOpacity>

          {forced ? (
            <TouchableOpacity style={styles.linkBtn} onPress={handleLogout}>
              <Text style={[styles.linkText, { color: colors.textDim }]}>{t("Esci", "Log out")}</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity style={styles.linkBtn} onPress={() => router.replace("/")}>
              <Text style={[styles.linkText, { color: colors.textDim }]}>{t("Annulla", "Cancel")}</Text>
            </TouchableOpacity>
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { flexGrow: 1, justifyContent: "center", padding: 20 },
  card: { width: "100%", maxWidth: 440, alignSelf: "center" },
  title: { fontSize: 24, fontWeight: "800", marginBottom: 8 },
  subtitle: { fontSize: 14, lineHeight: 20, marginBottom: 6 },
  email: { fontSize: 13, marginBottom: 16 },
  label: { fontSize: 13, fontWeight: "700", marginTop: 14, marginBottom: 6 },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15 },
  error: { color: "#e74c3c", fontSize: 13, marginTop: 14 },
  button: { borderRadius: 10, paddingVertical: 14, alignItems: "center", marginTop: 22 },
  buttonText: { color: "#fff", fontSize: 15, fontWeight: "800" },
  linkBtn: { alignItems: "center", marginTop: 16, paddingVertical: 6 },
  linkText: { fontSize: 13, fontWeight: "600" },
});
