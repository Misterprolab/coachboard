import React from "react";
import {
  View, Text, TouchableOpacity,
  StyleSheet, Platform, ScrollView, Linking,
} from "react-native";
import { useRouter } from "expo-router";
import { useTheme } from "../lib/themeStore";
import { useI18n } from "../lib/i18n";

// Password dimenticata: niente email. L'utente chiede una password provvisoria
// all'assistenza MisterProLab (DM Instagram o gruppo Telegram); un admin la
// genera dal Pannello Admin e al primo accesso l'app chiede di cambiarla.
const INSTAGRAM_URL = "https://www.instagram.com/misterprolab/";
const TELEGRAM_URL = "https://t.me/+nUCo31Ppdy44NWJk";

export default function ForgotPasswordScreen() {
  const router = useRouter();
  const { t } = useI18n();
  const colors = useTheme((s) => s.colors);

  const goLogin = () => {
    if (Platform.OS === "web") window.location.href = "/login";
    else router.replace("/login");
  };

  const steps = [
    t("Scrivici in DM su Instagram a @misterprolab, oppure nel gruppo Telegram MisterProLab.", "Message us on Instagram DM at @misterprolab, or in the MisterProLab Telegram group."),
    t("Dicci l'email del tuo account CoachBoard: un amministratore ti genererà una password provvisoria personale.", "Tell us your CoachBoard account email: an admin will generate a personal provisional password for you."),
    t("Accedi con la password provvisoria: al primo accesso l'app ti chiederà di scegliere subito la tua nuova password personale.", "Sign in with the provisional password: at first login the app will ask you to choose your new personal password right away."),
  ];

  return (
    <ScrollView style={[styles.container, { backgroundColor: colors.bg }]} contentContainerStyle={styles.scroll}>
      <View style={styles.card}>
        <Text style={[styles.title, { color: colors.text }]}>{t("Password dimenticata?", "Forgot your password?")}</Text>
        <Text style={[styles.subtitle, { color: colors.textDim }]}>
          {t("Nessun problema: ti diamo una password provvisoria. È personale, vale per un solo accesso e dovrai cambiarla subito — così il tuo account resta sicuro e nessuna password vera viene mai scritta da nessuna parte.", "No problem: we will give you a provisional password. It is personal, works for a single sign-in and you will change it right away — so your account stays safe and no real password is ever stored anywhere.")}
        </Text>

        {steps.map((step, i) => (
          <View key={i} style={styles.stepRow}>
            <View style={[styles.stepNum, { backgroundColor: colors.accent }]}>
              <Text style={styles.stepNumText}>{i + 1}</Text>
            </View>
            <Text style={[styles.stepText, { color: colors.text }]}>{step}</Text>
          </View>
        ))}

        <TouchableOpacity
          style={[styles.button, { backgroundColor: colors.primary }]}
          onPress={() => Linking.openURL(INSTAGRAM_URL)}
        >
          <Text style={styles.buttonText}>{t("Scrivici su Instagram", "Message us on Instagram")}</Text>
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
  stepRow: { flexDirection: "row", alignItems: "flex-start", gap: 12, marginBottom: 14 },
  stepNum: { width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center", marginTop: 1 },
  stepNumText: { color: "#0d1f13", fontWeight: "900", fontSize: 14 },
  stepText: { flex: 1, fontSize: 14.5, lineHeight: 20 },
  button: { borderRadius: 10, paddingVertical: 14, alignItems: "center", marginTop: 14 },
  buttonText: { color: "#fff", fontSize: 15, fontWeight: "800" },
  buttonOutline: { borderWidth: 1, borderRadius: 10, paddingVertical: 13, alignItems: "center", marginTop: 10 },
  buttonOutlineText: { fontSize: 15, fontWeight: "800" },
  linkBtn: { alignItems: "center", marginTop: 16, paddingVertical: 6 },
  linkText: { fontSize: 13, fontWeight: "600" },
});
