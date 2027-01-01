import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { deriveRoles, type RoleSlot } from "../../mobile/lib/formationRoles";

const read = (rel: string) => readFileSync(join(import.meta.dir, rel), "utf8");
const match = read("../../mobile/app/match/[id].tsx");
const tactical = read("../../mobile/app/tactical.tsx");
const tacticalLibrary = read("../../mobile/app/tactical-library.tsx");
const comandi = read("../../mobile/components/ComandiSection.tsx");
const settings = read("../../mobile/components/SettingsModal.tsx");
const roster = read("../../mobile/app/(tabs)/roster.tsx");
const comandiLib = read("../../mobile/lib/comandi.ts");
const billing = read("../../mobile/lib/billing.ts");
const alert = read("../../mobile/lib/alert.ts");
const layout = read("../../mobile/app/_layout.tsx");
const rootIndex = read("../../mobile/app/index.tsx");
const login = read("../../mobile/app/login.tsx");
const forgotPassword = read("../../mobile/app/forgot-password.tsx");
const resetPassword = read("../../mobile/app/reset-password.tsx");
const verifyEmail = read("../../mobile/app/verify-email.tsx");
const expiredScreen = read("../../mobile/components/SubscriptionExpiredScreen.tsx");
const authStore = read("../../mobile/lib/authStore.ts");
const subscriptionBanner = read("../../mobile/components/SubscriptionBanner.tsx");
const server = read("../src/server.ts");
const expoIndex = read("../expo-dist/index.html");
const manifest = JSON.parse(read("../../mobile/public/manifest.json"));
const mobilePkg = JSON.parse(read("../../mobile/package.json"));

describe("QA frontend A1-A5 (15 dic 2026)", () => {
  test("A1: alert/confirm web non sono no-op", () => {
    expect(alert).toContain("window.confirm(text)");
    expect(alert).toContain("window.alert(text)");
    expect(settings).toContain("showAlert(t('Elimina squadra'");
    expect(settings).not.toContain("Alert.alert(");
    expect(billing).toContain("showAlert(");
    expect(billing).not.toContain("Alert.alert(");
  });

  test("A2: copia convocati popola solo selezione locale vuota e pulita", () => {
    expect(match).toContain("serverConvSignature");
    expect(match).toContain("if (selectedRef.current.size > 0 || match.convocations.length === 0) return;");
    expect(match).toContain("selectedRef.current = nextSelected");
    expect(match).toContain("setSelected(nextSelected)");
  });

  test("A2b: stato locale convocati intoccabile da refetch/autosave", () => {
    // Bug 18 dic 2026: seleziona giocatore, autosave+refetch riallineava la
    // selezione locale ai dati server e cancellava i tocchi nel frattempo.
    expect(match).toContain("convDirtyRef");
    expect(match).toContain("if (convDirtyRef.current || pendingAutoSaveRef.current || convSavePromiseRef.current) return;");
    expect(match).toContain("convDirtyRef.current = true;");
    expect(match).toContain("sameSelection(selectedRef.current, sel)");
    expect(match).not.toContain("selectedRef.current = selected;");
  });

  test("A2c: un solo salvataggio convocati leggero, niente catene/refetch", () => {
    // Sera 18 dic 2026: catena PUT + refetch partita + retry 20s x3 =
    // spinner infinito e partita impallata quando una richiesta resta appesa.
    expect(match).toContain("convSavePromiseRef");
    expect(match).toContain("convSaveQueuedRef.current = true;");
    expect(match).toContain("setTimeout(flushAutoSave, 1200)");
    expect(match).toContain("qc.setQueryData([\"match\", id]");
    expect(match).not.toContain("convSaveChainRef");
    expect(match).toContain("usedJerseys.has(n)");
    expect(match).toContain("Convocati non salvati");
    const queriesWeb = read("../../mobile/lib/db/queries.web.ts");
    expect(queriesWeb).toContain("timeoutMs: 8000, maxAttempts: 1");
  });

  test("A3: input numero panchina fuori dal touchable che schiera", () => {
    const benchStart = match.indexOf("{bench.map(p => (");
    const benchEnd = match.indexOf("{bench.length === 0 && eligible.length > 0", benchStart);
    const bench = match.slice(benchStart, benchEnd);
    expect(bench).toContain("<View key={p.id} style={s2.benchCard}>");
    expect(bench.indexOf("</TouchableOpacity>")).toBeLessThan(bench.indexOf("<TextInput"));
    expect(bench).not.toContain("<TouchableOpacity key={p.id} style={s2.benchCard}");
  });

  test("A4: Risultato salva allo smontaggio solo se dirty", () => {
    expect(match).toContain("if (!resultDirtyRef.current) return;");
    expect(match).toContain("if (resultDirtyRef.current) persistResult();");
    expect(match).not.toContain("    persistResult();\n    // eslint-disable-next-line react-hooks/exhaustive-deps\n  }, []);");
  });

  test("A5: copia Comandi conferma e GET fallita blocca salvataggi", () => {
    expect(comandi).toContain("copyNeedsConfirm");
    expect(comandi).toContain("(match.convocations?.length ?? 0) > 0");
    expect(comandi).toContain("comandiLoadFailed");
    expect(comandi).toContain("if (!loadedRef.current)");
    expect(comandi).toContain("comandiQ.refetch()");
  });

  test("A6: root da sloggati va al login senza ErrorBoundary", () => {
    // Lo Slot deve restare montato durante check auth/scadenza: spinner e
    // schermata scaduta sono overlay, mai sostituti delle schermate, altrimenti
    // router.replace("/login") esplode prima del mount del Root Layout.
    expect(layout).not.toContain("if (!checked) return (");
    expect(layout).not.toContain("if (!dbReady) {");
    expect(layout).toContain("{!checked && (");
    expect(layout).toContain("{!dbReady && (");
    expect(layout).toContain("position: \"absolute\"");
    expect(layout.indexOf("{children}")).toBeLessThan(layout.indexOf("{!checked && ("));
    // Il redirect aspetta che il NavigationContainer sia ready.
    expect(layout).toContain("useNavigationContainerRef");
    expect(layout).toContain("navigationContainerRef.isReady()");
    expect(layout).toContain('return replaceWhenReady("/login")');
    expect(layout).not.toContain('router.replace("/login")');
    // La root da sloggati non monta le tab protette: dritta al login.
    expect(rootIndex).toContain('Platform.OS === "web" && !isLoggedIn()');
    expect(rootIndex).toContain('<Redirect href="/login" />');
  });

  test("A7: occhietto mostra/nascondi password in login e registrazione", () => {
    expect(login).toContain("const [showPassword, setShowPassword] = useState(false);");
    expect(login).toContain("secureTextEntry={!showPassword}");
    expect(login).toContain('accessibilityLabel={showPassword ? "Nascondi password" : "Mostra password"}');
    expect(login).toContain("setShowPassword((visible) => !visible)");
    expect(login).toContain("<EyeSlash");
    expect(login).toContain("<Eye ");
    // Il campo password è condiviso dalle due modalità; cambiando scheda si richiude.
    expect(login).toContain('setMode("login"); setShowPassword(false);');
    expect(login).toContain('setMode("register"); setShowPassword(false);');
  });

  test("A8: recupero password via email con pagina pubblica e occhietto", () => {
    expect(forgotPassword).toContain('fetch("/api/auth/forgot-password"');
    expect(forgotPassword).toContain("Mandami il link di recupero");
    expect(forgotPassword).toContain("vecchio account con solo username");
    expect(resetPassword).toContain('fetch("/api/auth/reset-password"');
    expect(resetPassword).toContain("secureTextEntry={!showPassword}");
    expect(resetPassword).toContain("Mostra password");
    expect(layout).toContain('segments[0] === "reset-password"');
    expect(login).toContain("benvenuto, il recupero password");
  });

  test("A9: registrazione ritenta se la rete/deploy taglia la richiesta", () => {
    // 15/12/2026: "Errore di rete" in registrazione con codice non consumato.
    expect(login).toContain("for (let attempt = 0; attempt < 3; attempt++)");
    expect(login).toContain("res.status >= 502");
    expect(login).toContain("result.networkFailed");
    // Se la prima registrazione era riuscita ma la risposta si è persa,
    // il ritentativo entra con le stesse credenziali.
    expect(login).toContain('postJson("/api/auth/login", { email: body.email, password })');
  });

  test("A10: sessione invalida/blocco non sono licenza scaduta", () => {
    // 15/12/2026: amico sloggato con schermata "Licenza scaduta".
    // 401 = sessione morta (logout pulito), 403 = account bloccato,
    // scadenza solo dal campo subscriptionExpired del server.
    expect(layout).not.toContain("res.status === 401 || res.status === 403) return { expired: true");
    expect(layout).toContain('if (res.status === 401 && (!data.code || data.code === "SESSION_INVALID")) return { ...base, sessionInvalid: true };');
    expect(layout).toContain('if (res.status === 403 && data.code === "ACCOUNT_BLOCKED") return { ...base, blocked: true };');
    expect(layout).toContain("expired: data.subscriptionExpired === true");
    expect(layout).toContain("blocked={blocked}");
    expect(expiredScreen).toContain('t("Account bloccato", "Account blocked")');
    expect(expiredScreen).toContain("Non è un problema di scadenza");
  });

  test("A11: niente logout/scadenza falsi da race, cache o bundle vecchio", () => {
    // Una risposta vecchia non cancella un login nuovo.
    expect(authStore).toContain("clearAuthIfToken(tokenSnapshot)");
    expect(layout).toContain("if (!token || getToken() !== token) return;");
    expect(layout).toContain("subscriptionCheckInFlight");
    // Solo SESSION_INVALID slogga; altri 401 non toccano la sessione.
    expect(authStore).toContain('code === "SESSION_INVALID" || !code');
    // Licenza: solo verdetto server, mai stato locale/orologio telefono.
    expect(subscriptionBanner).toContain("const expired = isSubscriptionExpired();");
    expect(subscriptionBanner).not.toContain('status === "expired" ||');
    // Cache: API e shell mai riusate vecchie; PWA controlla nuovo bundle.
    expect(authStore).toContain('cache: "no-store"');
    expect(layout).toContain("checkForNewBundle");
    expect(layout).toContain('fetch("/", { cache: "no-store"');
    expect(server).toContain('return "no-store"');
  });

  test("A12: aggiunta email account username da Impostazioni con verifica", () => {
    // 15/12/2026: vecchi account solo username non devono perdere dati.
    expect(settings).toContain("Email e recupero password");
    expect(settings).toContain("fetch('/api/auth/email/request'");
    expect(settings).toContain("accountHasEmail");
    expect(settings).toContain("pendingEmail");
    expect(settings).toContain("account e dati restano gli stessi");
    expect(verifyEmail).toContain('fetch("/api/auth/email/confirm"');
    expect(verifyEmail).toContain("non viene creato nessun nuovo account");
    expect(layout).toContain('segments[0] === "verify-email"');
    expect(forgotPassword).toContain("Impostazioni → Email e recupero password");
  });

  test("A13: icona schermata Home iOS/Android (niente miniatura pagina)", () => {
    // 15/12/2026: manifest e icone rispondevano con index.html (fallback),
    // quindi iOS/Android usavano una miniatura della pagina come icona.
    expect(expoIndex).toContain('<link rel="manifest" href="/manifest.json" />');
    expect(expoIndex).toContain('<link rel="apple-touch-icon" href="/apple-touch-icon.png" />');
    expect(expoIndex).toContain('apple-mobile-web-app-title');
    expect(manifest.short_name).toBe("CoachBoard");
    expect(manifest.display).toBe("standalone");
    const sizes = manifest.icons.map((i: any) => `${i.sizes}:${i.purpose}`);
    expect(sizes).toContain("192x192:any");
    expect(sizes).toContain("512x512:any");
    expect(sizes).toContain("512x512:maskable");
    // La build deve reiniettare i tag a ogni export, non solo una volta.
    expect(mobilePkg.scripts["build:web"]).toContain("inject-pwa-head.mjs");
  });

  test("A14: formazioni 4-3-1-2 e 4-3-2-1 in partita e Campo Tattico", () => {
    // 15/12/2026: sono i moduli che gioca Giacomo, mancavano.
    expect(match).toContain('"4-3-1-2","4-3-2-1"');
    for (const f of ["4-3-1-2", "4-3-2-1"]) {
      const start = tactical.indexOf(`"${f}": {`);
      expect(start).toBeGreaterThan(-1);
      const block = tactical.slice(start, tactical.indexOf("\n  },", start));
      // 11 pedine per modulo, trequartista/i e punte con le etichette giuste.
      expect(block.match(/label: "/g)).toHaveLength(12); // label modulo + 11 posizioni
      expect(block.match(/label: "TRQ"/g)).toHaveLength(f === "4-3-1-2" ? 1 : 2);
      expect(block.match(/label: "PC"/g)).toHaveLength(f === "4-3-1-2" ? 2 : 1);
      expect(block).toContain('label: "CDC"');
    }
    // Ruoli derivati dalle coordinate di default del campo Formazione
    // (linee y 68/52/36/18): devono uscire TRQ singolo/doppio e punte giuste.
    const slots = (advanced: number[], attack: number[]): RoleSlot[] => {
      const pts: [number, number][] = [
        [50, 88],
        [10, 68], [36.7, 68], [63.3, 68], [90, 68],
        [14, 52], [50, 52], [86, 52],
        ...advanced.map((x): [number, number] => [x, 36]),
        ...attack.map((x): [number, number] => [x, 18]),
      ];
      return pts.map(([x, y], i) => ({ playerId: `p${i}`, x, y }));
    };
    const roles4312 = [...deriveRoles(slots([50], [20, 80])).values()];
    expect(roles4312).toEqual(["POR", "TS", "DC", "DC", "TD", "CC", "CDC", "CC", "TRQ", "PC", "PC"]);
    const roles4321 = [...deriveRoles(slots([20, 80], [50])).values()];
    expect(roles4321).toEqual(["POR", "TS", "DC", "DC", "TD", "CC", "CDC", "CC", "TRQ", "TRQ", "PC"]);
  });
  test("A15: inversione nome/cognome rosa singolo/massa, Comandi mostra cognome vero", () => {
    // 15/12/2026: salvati Nome Cognome, il mister vuole Cognome Nome in
    // autonomia; nei Comandi piazzati deve uscire il cognome, non il nome.
    expect(roster).toContain("Inverti nome/cognome di tutta la rosa");
    expect(roster).toContain('setSwapConfirm({ type: "one", player: p })');
    expect(roster).toContain("swapPlayerNames([swapConfirm.player.id], mode)");
    expect(roster).toContain("swapPlayerNames(undefined, mode)");
    expect(roster).toContain("Li ho salvati Cognome Nome: correggi il cognome");
    expect(roster).toContain("Ordine visualizzato");
    expect(roster).toContain("Hai salvato Cognome Nome? Scambia i campi");
    expect(comandi).toContain("surnameOf(byId.get(pid))");
    expect(comandi).toContain("surnameOf(p)");
    expect(comandiLib).toContain("player.lastName");
    expect(match).not.toContain('name?.split(" ").pop()');
    expect(settings).toContain("Inverti nome/cognome");
  });

  test("A16: menu Impostazioni scorrevole, Esci raggiungibile su mobile", () => {
    // 17/12/2026: con voci admin/email/password/nuova stagione il menu
    // superava l'altezza del telefono e, essendo una View, non scorreva:
    // il tasto Esci restava fuori schermo e irraggiungibile.
    const menuStart = settings.indexOf("const renderMenu = () => (");
    const menuEnd = settings.indexOf("const renderProfile = () => (", menuStart);
    const menu = settings.slice(menuStart, menuEnd);
    expect(menu).toContain("<ScrollView");
    expect(menu).toContain("style={s.menuScroll}");
    expect(menu).toContain("contentContainerStyle={s.menuList}");
    expect(menu).toContain("onPress={handleLogout}");
    expect(menu.indexOf("<ScrollView")).toBeLessThan(menu.indexOf("onPress={handleLogout}"));
    expect(menu.indexOf("onPress={handleLogout}")).toBeLessThan(menu.indexOf("</ScrollView>"));
    expect(settings).toContain("menuScroll: { flex: 1, minHeight: 0 }");
    expect(settings).toContain("menuList: { paddingTop: 8, paddingBottom: 40 }");
    expect(settings).toContain("body: { flex: 1, minHeight: 0 }");
  });


  test("A17: scadenza prova/autosalvataggi/schemi dicono la verità", () => {
    expect(expiredScreen).toContain('getSubscriptionExpiredKind() === "trial"');
    expect(subscriptionBanner).toContain("Trial scaduto — sola lettura");
    expect(authStore).toContain('code === "SUBSCRIPTION_EXPIRED"');
    expect(authStore).toContain("Non salvato: prova/abbonamento scaduto. Rinnova per salvare.");
    expect(tactical).toContain("Salvato solo sul dispositivo: rinnova per sincronizzare");
    expect(tacticalLibrary).toContain("Cancellato solo sul dispositivo: rinnova per sincronizzare");
  });
});
