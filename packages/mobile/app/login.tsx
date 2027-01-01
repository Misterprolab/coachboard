import React, { useRef, useState } from "react";
import {
  View, Text, TextInput, TouchableOpacity,
  StyleSheet, ActivityIndicator, KeyboardAvoidingView,
  Platform, ScrollView, Image, Linking,
} from "react-native";
import { useRouter } from "expo-router";
import { setAuth } from "../lib/authStore";
import { useQueryClient } from "@tanstack/react-query";
import { useTheme } from "../lib/themeStore";
import { BookOpen, Users, CalendarBlank, SoccerBall, Crosshair, Eye, EyeSlash } from "phosphor-react-native";

type Mode = "login" | "register";

const INSTAGRAM_URL = "https://www.instagram.com/misterprolab/";

const FEATURES: Array<{ icon: React.ReactNode; title: string; text: string }> = [
  {
    icon: <BookOpen color="#2ecc71" size={22} weight="fill" />,
    title: "130+ esercitazioni",
    text: "Una libreria completa in 7 categorie, pronta da usare in ogni seduta.",
  },
  {
    icon: <Users color="#2ecc71" size={22} weight="fill" />,
    title: "Gestione rosa",
    text: "Giocatori, ruoli e schede sempre in ordine, esportabili in PDF.",
  },
  {
    icon: <CalendarBlank color="#2ecc71" size={22} weight="fill" />,
    title: "Sedute di allenamento",
    text: "Costruisci la seduta con le esercitazioni in ordine e i tempi giusti.",
  },
  {
    icon: <SoccerBall color="#2ecc71" size={22} weight="fill" />,
    title: "Partite e statistiche",
    text: "Convocazioni, formazione, gol, cambi, cartellini, voti e statistiche per giocatore.",
  },
  {
    icon: <Crosshair color="#2ecc71" size={22} weight="fill" />,
    title: "Campo tattico e Libro schemi",
    text: "Disegna schemi e movimenti con frecce, stampali in PDF o raccoglili nel tuo Libro schemi da portare in campo.",
  },
  {
    icon: <SoccerBall color="#f1c40f" size={22} weight="fill" />,
    title: "Comandi Partita e presenze",
    text: "La scheda dei calci piazzati pronta da stampare in A4 e le presenze agli allenamenti con le statistiche di ogni giocatore.",
  },
];

export default function LoginScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const loadTheme = useTheme((s) => s.load);
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [inviteCode, setInviteCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<ScrollView>(null);
  const authY = useRef(0);

  const goToAuth = (m: Mode) => {
    setMode(m);
    setShowPassword(false);
    setError(null);
    scrollRef.current?.scrollTo({ y: Math.max(authY.current - 16, 0), animated: true });
  };

  const handleSubmit = async () => {
    setError(null);
    if (!email.trim() || !password.trim()) {
      setError(mode === "register" ? "Email e password obbligatorie" : "Email o username e password obbligatori");
      return;
    }
    if (mode === "register" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError("Inserisci un'email valida, es. nome@email.it");
      return;
    }
    if (mode === "register" && password.length < 8) {
      setError("Password minimo 8 caratteri");
      return;
    }
    if (mode === "register" && !inviteCode.trim()) {
      setError("Codice invito obbligatorio per registrarsi");
      return;
    }

    setLoading(true);
    try {
      const endpoint = mode === "login" ? "/api/auth/login" : "/api/auth/register";
      const body: any = { email: email.trim().toLowerCase(), password };
      if (mode === "register") body.inviteCode = inviteCode.trim();

      // Un riavvio/deploy del server può tagliare la richiesta a metà:
      // ritenta in automatico invece di mostrare "Errore di rete".
      // Se la prima registrazione era in realtà andata a buon fine ma la
      // risposta si è persa, il ritentativo trova email/codice già usati:
      // in quel caso si entra con le stesse credenziali.
      const postJson = async (url: string, payload: any) => {
        let networkFailed = false;
        for (let attempt = 0; attempt < 3; attempt++) {
          if (attempt > 0) await new Promise((r) => setTimeout(r, attempt * 900));
          try {
            const res = await fetch(url, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(payload),
            });
            const data = await res.json().catch(() => null);
            if (data === null || res.status >= 502) { networkFailed = true; continue; }
            return { ok: res.ok, status: res.status, data, networkFailed };
          } catch {
            networkFailed = true;
          }
        }
        return null;
      };

      let result = await postJson(endpoint, body);
      if (!result) {
        setError("Errore di rete. Riprova.");
        return;
      }
      if (
        mode === "register" && !result.ok && result.networkFailed &&
        (result.status === 409 || String(result.data.error ?? "").includes("già usato"))
      ) {
        const loginResult = await postJson("/api/auth/login", { email: body.email, password });
        if (loginResult?.ok) result = loginResult;
      }
      const data = result.data;

      if (!result.ok) {
        setError(data.error ?? "Errore sconosciuto");
        return;
      }

      setAuth(data.token, data.role, (data.email ?? email.trim().toLowerCase()), {
        subscriptionExpired: data.subscriptionExpired ?? false,
        subscriptionExpiry: data.subscriptionExpiry ?? null,
        subscriptionStatus: data.subscriptionStatus ?? "trial",
        subscriptionExpiredKind: data.subscriptionExpiredKind ?? null,
        mustChangePassword: data.mustChangePassword ?? false,
        billingEnabled: data.billingEnabled === true,
        billingOffer: data.billingOffer ?? "standard",
      });
      qc.clear();
      await loadTheme();
      // Password temporanea da reset admin: prima si cambia la password
      const dest = data.mustChangePassword ? "/change-password" : "/";
      if (Platform.OS === "web") {
        window.scrollTo(0, 0);
        window.location.href = dest;
      } else {
        router.replace(dest as any);
      }
    } catch {
      setError("Errore di rete. Riprova.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
      >
        {/* ── Hero ── */}
        <View style={styles.brand}>
          <Image
            source={require("../assets/logo.png")}
            style={styles.logoImage}
            resizeMode="contain"
          />
          <Text style={styles.appName}>CoachBoard</Text>
          <Text style={styles.heroTitle}>Allenare i dilettanti{"\n"}come professionisti</Text>
          <Text style={styles.tagline}>
            La piattaforma di MisterProLab per organizzare rosa, sedute e partite
            con il metodo dei grandi allenatori.
          </Text>
          <View style={styles.heroCtas}>
            <TouchableOpacity style={styles.ctaGold} onPress={() => goToAuth("register")}>
              <Text style={styles.ctaGoldText}>Prova gratuita 15 giorni</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.ctaOutline} onPress={() => goToAuth("login")}>
              <Text style={styles.ctaOutlineText}>Accedi</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* ── Features ── */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Cosa trovi in CoachBoard</Text>
          {FEATURES.map((f) => (
            <View key={f.title} style={styles.featureRow}>
              <View style={styles.featureIcon}>{f.icon}</View>
              <View style={styles.featureBody}>
                <Text style={styles.featureTitle}>{f.title}</Text>
                <Text style={styles.featureText}>{f.text}</Text>
              </View>
            </View>
          ))}
        </View>

        {/* ── Pricing ── */}
        <View style={styles.priceCard}>
          <Text style={styles.priceKicker}>PREZZO SEMPLICE, TUTTO INCLUSO</Text>
          <Text style={styles.priceMain}>15 giorni gratis</Text>
          <Text style={styles.priceSub}>poi 19,99€/anno — circa 1,67€ al mese</Text>
          <Text style={styles.priceNote}>
            Prova gratuita immediata alla registrazione. Nessun pagamento richiesto
            per iniziare la prova.
          </Text>
        </View>

        {/* ── Invite code path ── */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Come ottenere il codice invito</Text>
          <Text style={styles.inviteIntro}>
            CoachBoard è riservata agli allenatori della community MisterProLab:
            per registrarti serve un codice invito personale, valido una sola volta.
          </Text>
          <View style={styles.stepRow}>
            <View style={styles.stepNum}><Text style={styles.stepNumText}>1</Text></View>
            <Text style={styles.stepText}>Segui <Text style={styles.stepBold}>@misterprolab</Text> su Instagram</Text>
          </View>
          <View style={styles.stepRow}>
            <View style={styles.stepNum}><Text style={styles.stepNumText}>2</Text></View>
            <Text style={styles.stepText}>Commenta <Text style={styles.stepBold}>COACH</Text> sotto un post, oppure scrivi in DM</Text>
          </View>
          <View style={styles.stepRow}>
            <View style={styles.stepNum}><Text style={styles.stepNumText}>3</Text></View>
            <Text style={styles.stepText}>Ricevi il tuo codice in DM e registrati qui sotto</Text>
          </View>
          <TouchableOpacity
            style={styles.ctaGold}
            onPress={() => Linking.openURL(INSTAGRAM_URL)}
          >
            <Text style={styles.ctaGoldText}>Richiedi il codice invito su Instagram</Text>
          </TouchableOpacity>
        </View>

        {/* ── Auth card ── */}
        <View
          style={styles.card}
          onLayout={(e) => { authY.current = e.nativeEvent.layout.y; }}
        >
          <View style={styles.tabs}>
            <TouchableOpacity
              style={[styles.tab, mode === "login" && styles.tabActive]}
              onPress={() => { setMode("login"); setShowPassword(false); setError(null); }}
            >
              <Text style={[styles.tabText, mode === "login" && styles.tabTextActive]}>Accedi</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.tab, mode === "register" && styles.tabActive]}
              onPress={() => { setMode("register"); setShowPassword(false); setError(null); }}
            >
              <Text style={[styles.tabText, mode === "register" && styles.tabTextActive]}>Registrati con codice invito</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.fields}>
            <Text style={styles.label}>{mode === "register" ? "Email" : "Email o username"}</Text>
            <TextInput
              style={styles.input}
              value={email}
              onChangeText={setEmail}
              placeholder={mode === "register" ? "nome@email.it" : "email o username"}
              placeholderTextColor="#4a5e4f"
              autoCapitalize="none"
              keyboardType={mode === "register" ? "email-address" : "default"}
              autoComplete={mode === "register" ? "email" : "username"}
              textContentType={mode === "register" ? "emailAddress" : "username"}
            />
            {mode === "login" ? (
              <Text style={styles.hint}>Account già esistenti: puoi accedere anche con il tuo username.</Text>
            ) : (
              <Text style={styles.hint}>La usiamo per il benvenuto, il recupero password e le comunicazioni sull'abbonamento. Niente spam.</Text>
            )}

            <Text style={styles.label}>Password</Text>
            <View style={styles.passwordField}>
              <TextInput
                style={styles.passwordInput}
                value={password}
                onChangeText={setPassword}
                placeholder={mode === "register" ? "Min. 8 caratteri" : "Password"}
                placeholderTextColor="#4a5e4f"
                secureTextEntry={!showPassword}
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                textContentType={mode === "login" ? "password" : "newPassword"}
              />
              <TouchableOpacity
                style={styles.passwordToggle}
                onPress={() => setShowPassword((visible) => !visible)}
                accessibilityRole="button"
                accessibilityLabel={showPassword ? "Nascondi password" : "Mostra password"}
                accessibilityState={{ selected: showPassword }}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                {showPassword ? (
                  <EyeSlash color="#9fc7a6" size={22} weight="bold" />
                ) : (
                  <Eye color="#9fc7a6" size={22} weight="bold" />
                )}
              </TouchableOpacity>
            </View>

            {mode === "login" && (
              <TouchableOpacity
                style={styles.forgotBtn}
                onPress={() => (Platform.OS === "web" ? (window.location.href = "/forgot-password") : router.push("/forgot-password" as any))}
              >
                <Text style={styles.forgotText}>Password dimenticata?</Text>
              </TouchableOpacity>
            )}

            {mode === "register" && (
              <>
                <Text style={styles.label}>Codice Invito</Text>
                <TextInput
                  style={styles.input}
                  value={inviteCode}
                  onChangeText={setInviteCode}
                  placeholder="Es: A3F2B8C1"
                  placeholderTextColor="#4a5e4f"
                  autoCapitalize="characters"
                />
                <Text style={styles.hint}>
                  Non hai ancora il codice? Richiedilo su Instagram a @misterprolab
                  (commenta COACH o scrivi in DM). La prova gratuita di 15 giorni
                  parte subito dopo la registrazione.
                </Text>
              </>
            )}
          </View>

          {error && (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          )}

          <TouchableOpacity
            style={[styles.btn, loading && styles.btnDisabled]}
            onPress={handleSubmit}
            disabled={loading}
          >
            {loading ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.btnText}>
                {mode === "login" ? "Accedi" : "Crea Account — prova gratuita 15 giorni"}
              </Text>
            )}
          </TouchableOpacity>
        </View>

        {Platform.OS === "web" && (
          <View style={styles.installHint}>
            <Text style={styles.installTitle}>Usa CoachBoard come un'app</Text>
            <Text style={styles.installText}>
              iPhone (Safari): tocca Condividi, poi «Aggiungi alla schermata Home».{"\n"}
              Android (Chrome): apri il menu ⋮, poi «Installa app» o «Aggiungi a schermata Home».
            </Text>
          </View>
        )}

        <Text style={styles.footer}>MisterProLab — Allenare i dilettanti come professionisti</Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#0d1f13",
  },
  scroll: {
    flexGrow: 1,
    alignItems: "center",
    padding: 24,
    paddingTop: 40,
    paddingBottom: 40,
  },
  brand: {
    alignItems: "center",
    marginBottom: 32,
    width: "100%",
    maxWidth: 520,
  },
  logoImage: {
    width: 100,
    height: 100,
    marginBottom: 12,
  },
  appName: {
    fontSize: 30,
    fontWeight: "800",
    color: "#e8f5e9",
    letterSpacing: 1,
  },
  heroTitle: {
    fontSize: 24,
    fontWeight: "800",
    color: "#D4AF37",
    textAlign: "center",
    marginTop: 10,
    lineHeight: 30,
  },
  tagline: {
    fontSize: 15,
    color: "#9fc7a6",
    marginTop: 10,
    textAlign: "center",
    lineHeight: 21,
  },
  heroCtas: {
    flexDirection: "row",
    gap: 10,
    marginTop: 20,
    flexWrap: "wrap",
    justifyContent: "center",
  },
  ctaGold: {
    backgroundColor: "#D4AF37",
    borderRadius: 10,
    paddingVertical: 13,
    paddingHorizontal: 20,
    alignItems: "center",
    marginTop: 16,
  },
  ctaGoldText: {
    color: "#0d1f13",
    fontWeight: "800",
    fontSize: 15,
  },
  ctaOutline: {
    borderWidth: 1,
    borderColor: "#2ecc71",
    borderRadius: 10,
    paddingVertical: 13,
    paddingHorizontal: 20,
    alignItems: "center",
    marginTop: 16,
  },
  ctaOutlineText: {
    color: "#2ecc71",
    fontWeight: "700",
    fontSize: 15,
  },
  section: {
    width: "100%",
    maxWidth: 520,
    marginBottom: 28,
  },
  sectionTitle: {
    fontSize: 19,
    fontWeight: "800",
    color: "#e8f5e9",
    marginBottom: 14,
  },
  featureRow: {
    flexDirection: "row",
    gap: 12,
    backgroundColor: "#132a1a",
    borderWidth: 1,
    borderColor: "#1e4029",
    borderRadius: 12,
    padding: 14,
    marginBottom: 10,
  },
  featureIcon: {
    width: 26,
    alignItems: "center",
  },
  featureBody: {
    flex: 1,
  },
  featureTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: "#e8f5e9",
    marginBottom: 3,
  },
  featureText: {
    fontSize: 13.5,
    color: "#9fc7a6",
    lineHeight: 19,
  },
  priceCard: {
    width: "100%",
    maxWidth: 520,
    backgroundColor: "#0E5A3C",
    borderWidth: 1,
    borderColor: "#D4AF37",
    borderRadius: 16,
    padding: 22,
    alignItems: "center",
    marginBottom: 28,
  },
  priceKicker: {
    fontSize: 11,
    fontWeight: "800",
    color: "#D4AF37",
    letterSpacing: 1.2,
  },
  priceMain: {
    fontSize: 30,
    fontWeight: "900",
    color: "#ffffff",
    marginTop: 8,
  },
  priceSub: {
    fontSize: 16,
    fontWeight: "700",
    color: "#e8f5e9",
    marginTop: 4,
  },
  priceNote: {
    fontSize: 13,
    color: "#cfe8d4",
    textAlign: "center",
    marginTop: 10,
    lineHeight: 19,
  },
  inviteIntro: {
    fontSize: 14,
    color: "#9fc7a6",
    lineHeight: 20,
    marginBottom: 14,
  },
  stepRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginBottom: 12,
  },
  stepNum: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: "#D4AF37",
    alignItems: "center",
    justifyContent: "center",
  },
  stepNumText: {
    color: "#0d1f13",
    fontWeight: "900",
    fontSize: 15,
  },
  stepText: {
    flex: 1,
    fontSize: 14.5,
    color: "#e8f5e9",
    lineHeight: 20,
  },
  stepBold: {
    fontWeight: "800",
    color: "#D4AF37",
  },
  card: {
    backgroundColor: "#132a1a",
    borderRadius: 16,
    padding: 24,
    width: "100%",
    maxWidth: 460,
    borderWidth: 1,
    borderColor: "#1e4029",
  },
  tabs: {
    flexDirection: "row",
    marginBottom: 24,
    backgroundColor: "#0d1f13",
    borderRadius: 8,
    padding: 3,
  },
  tab: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 4,
    alignItems: "center",
    borderRadius: 6,
  },
  tabActive: {
    backgroundColor: "#2ecc71",
  },
  tabText: {
    color: "#6a9b72",
    fontWeight: "600",
    fontSize: 13,
    textAlign: "center",
  },
  tabTextActive: {
    color: "#0d1f13",
  },
  fields: {
    gap: 8,
    marginBottom: 16,
  },
  label: {
    color: "#8db893",
    fontSize: 13,
    fontWeight: "600",
    marginTop: 8,
    marginBottom: 2,
  },
  input: {
    backgroundColor: "#0d1f13",
    borderWidth: 1,
    borderColor: "#1e4029",
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: "#e8f5e9",
    fontSize: 15,
  },
  passwordField: {
    position: "relative",
    justifyContent: "center",
  },
  passwordInput: {
    backgroundColor: "#0d1f13",
    borderWidth: 1,
    borderColor: "#1e4029",
    borderRadius: 8,
    paddingLeft: 14,
    paddingRight: 52,
    paddingVertical: 12,
    color: "#e8f5e9",
    fontSize: 15,
  },
  passwordToggle: {
    position: "absolute",
    right: 4,
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    zIndex: 1,
  },
  forgotBtn: {
    alignSelf: "flex-end",
    paddingVertical: 4,
    marginTop: 2,
  },
  forgotText: {
    color: "#D4AF37",
    fontSize: 13,
    fontWeight: "700",
  },
  hint: {
    color: "#7ba583",
    fontSize: 12.5,
    marginTop: 6,
    lineHeight: 18,
  },
  errorBox: {
    backgroundColor: "#3a1515",
    borderWidth: 1,
    borderColor: "#7a2222",
    borderRadius: 8,
    padding: 12,
    marginBottom: 16,
  },
  errorText: {
    color: "#ff6b6b",
    fontSize: 13,
    textAlign: "center",
  },
  btn: {
    backgroundColor: "#2ecc71",
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: "center",
    marginTop: 4,
  },
  btnDisabled: {
    opacity: 0.6,
  },
  btnText: {
    color: "#0d1f13",
    fontWeight: "700",
    fontSize: 15,
    textAlign: "center",
  },
  installHint: {
    width: "100%",
    maxWidth: 460,
    marginTop: 16,
    backgroundColor: "#132a1a",
    borderWidth: 1,
    borderColor: "#1e4029",
    borderRadius: 12,
    padding: 14,
  },
  installTitle: {
    color: "#e8f5e9",
    fontSize: 13.5,
    fontWeight: "700",
    marginBottom: 5,
  },
  installText: {
    color: "#9fc7a6",
    fontSize: 12.5,
    lineHeight: 18,
  },
  footer: {
    color: "#4a5e4f",
    fontSize: 12,
    marginTop: 28,
    textAlign: "center",
  },
});
