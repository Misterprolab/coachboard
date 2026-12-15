import React, { useState } from "react";
import {
  View, Text, TextInput, TouchableOpacity,
  StyleSheet, Platform, ScrollView, ActivityIndicator,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Eye, EyeSlash } from "phosphor-react-native";
import { useTheme } from "../lib/themeStore";
import { useI18n } from "../lib/i18n";

// Pagina pubblica raggiunta dal link email: token singolo valido 60 minuti.
export default function ResetPasswordScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ token?: string | string[] }>();
  const token = Array.isArray(params.token) ? params.token[0] ?? "" : params.token ?? "";
  const { t } = useI18n();
  const colors = useTheme((s) => s.colors);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const goLogin = () => {
    if (Platform.OS === "web") window.location.href = "/login";
    else router.replace("/login");
  };
  const goForgot = () => {
    if (Platform.OS === "web") window.location.href = "/forgot-password";
    else router.replace("/forgot-password" as any);
  };

  const handleSubmit = async () => {
    setError(null);
    if (!token) {
      setError(t("Link non valido o scaduto. Richiedi un nuovo link di recupero.", "Invalid or expired link. Request a new reset link."));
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
    setLoading(true);
    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, newPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? t("Errore sconosciuto. Riprova.", "Unknown error. Try again."));
        return;
      }
      setDone(true);
      setShowPassword(false);
    } catch {
      setError(t("Errore di rete. Riprova.", "Network error. Try again."));
    } finally {
      setLoading(false);
    }
  };

  const passwordField = (
    label: string,
    value: string,
    onChangeText: (value: string) => void,
    placeholder: string,
  ) => (
    <>
      <Text style={[styles.label, { color: colors.text }]}>{label}</Text>
      <View style={styles.passwordField}>
        <TextInput
          style={[styles.passwordInput, { backgroundColor: colors.bgCard, borderColor: colors.border, color: colors.text }]}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={colors.textDim}
          secureTextEntry={!showPassword}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="new-password"
          textContentType="newPassword"
        />
        <TouchableOpacity
          style={styles.passwordToggle}
          onPress={() => setShowPassword((visible) => !visible)}
          accessibilityRole="button"
          accessibilityLabel={showPassword ? t("Nascondi password", "Hide password") : t("Mostra password", "Show password")}
          accessibilityState={{ selected: showPassword }}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          {showPassword
            ? <EyeSlash color={colors.textDim} size={22} weight="bold" />
            : <Eye color={colors.textDim} size={22} weight="bold" />}
        </TouchableOpacity>
      </View>
    </>
  );

  return (
    <ScrollView style={[styles.container, { backgroundColor: colors.bg }]} contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
      <View style={styles.card}>
        <Text style={[styles.title, { color: colors.text }]}>{t("Scegli la nuova password", "Choose your new password")}</Text>
        {done ? (
          <>
            <View style={[styles.successBox, { borderColor: colors.primary }]}>
              <Text style={[styles.successText, { color: colors.text }]}>
                {t("Password aggiornata. Ora puoi accedere a CoachBoard con la nuova password.", "Password updated. You can now sign in to CoachBoard with your new password.")}
              </Text>
            </View>
            <TouchableOpacity style={[styles.button, { backgroundColor: colors.primary }]} onPress={goLogin}>
              <Text style={styles.buttonText}>{t("Vai all'accesso", "Go to sign in")}</Text>
            </TouchableOpacity>
          </>
        ) : (
          <>
            <Text style={[styles.subtitle, { color: colors.textDim }]}>
              {t("Il link vale 60 minuti e una sola volta. Scegli una password di almeno 8 caratteri.", "The link is valid for 60 minutes and can be used once. Choose a password of at least 8 characters.")}
            </Text>
            {passwordField(t("Nuova password", "New password"), newPassword, setNewPassword, t("Minimo 8 caratteri", "At least 8 characters"))}
            {passwordField(t("Ripeti la nuova password", "Repeat the new password"), confirmPassword, setConfirmPassword, "••••••••")}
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
            <TouchableOpacity style={styles.linkBtn} onPress={goForgot}>
              <Text style={[styles.linkText, { color: colors.textDim }]}>{t("Link scaduto? Richiedine uno nuovo", "Expired link? Request a new one")}</Text>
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
  label: { fontSize: 13, fontWeight: "700", marginTop: 14, marginBottom: 6 },
  passwordField: { position: "relative", justifyContent: "center" },
  passwordInput: { borderWidth: 1, borderRadius: 10, paddingLeft: 14, paddingRight: 52, paddingVertical: 12, fontSize: 15 },
  passwordToggle: { position: "absolute", right: 4, width: 44, height: 44, alignItems: "center", justifyContent: "center", zIndex: 1 },
  error: { color: "#e74c3c", fontSize: 13, marginTop: 14, lineHeight: 18 },
  successBox: { borderWidth: 1, borderRadius: 12, padding: 16, marginTop: 10 },
  successText: { fontSize: 15, lineHeight: 21, fontWeight: "600" },
  button: { borderRadius: 10, paddingVertical: 14, alignItems: "center", marginTop: 20 },
  buttonText: { color: "#fff", fontSize: 15, fontWeight: "800", textAlign: "center" },
  linkBtn: { alignItems: "center", marginTop: 14, paddingVertical: 6 },
  linkText: { fontSize: 13, fontWeight: "600", textAlign: "center" },
});
