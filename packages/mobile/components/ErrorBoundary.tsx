import React, { Component, type ErrorInfo, type ReactNode } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Platform,
  StyleSheet,
} from "react-native";

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
  stack?: string;
  componentStack?: string;
  showDetails: boolean;
  copied: boolean;
  // Cambiando la chiave, l'albero dei figli viene rimontato da zero:
  // è il recupero vero, senza dover chiudere e riaprire l'app.
  resetKey: number;
  retryCount: number;
}

/**
 * Rete di sicurezza dell'app.
 *
 * Se una schermata va in errore, mostriamo un messaggio chiaro in italiano
 * con tre vie d'uscita: riprovare (rimonta la schermata), tornare alla home,
 * ricaricare l'app. Gli errori asincroni (rete, promesse) NON fanno cadere
 * l'interfaccia: vengono solo registrati in console, perché le schermate
 * li gestiscono già con i loro stati di errore e pulsanti "Riprova".
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = {
    hasError: false,
    message: "",
    showDetails: false,
    copied: false,
    resetKey: 0,
    retryCount: 0,
  };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { hasError: true, message: error?.message || "Errore sconosciuto" };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    this.setState({
      stack: error?.stack,
      componentStack: errorInfo?.componentStack ?? undefined,
    });
    console.error("[CoachBoard] Errore schermata:", error, errorInfo);
  }

  componentDidMount() {
    if (Platform.OS === "web" && typeof window !== "undefined") {
      window.addEventListener("unhandledrejection", this.onUnhandledRejection);
      window.addEventListener("error", this.onWindowError);
    }
  }

  componentWillUnmount() {
    if (Platform.OS === "web" && typeof window !== "undefined") {
      window.removeEventListener("unhandledrejection", this.onUnhandledRejection);
      window.removeEventListener("error", this.onWindowError);
    }
  }

  // Errori asincroni: si registrano, non si blocca l'app.
  private onUnhandledRejection = (e: PromiseRejectionEvent) => {
    console.warn("[CoachBoard] Promessa non gestita:", e.reason);
  };

  private onWindowError = (e: ErrorEvent) => {
    // Rumore noto e innocuo dei browser: ignorato del tutto.
    const msg = e.message || "";
    if (msg.includes("ResizeObserver loop")) return;
    console.warn("[CoachBoard] Errore finestra:", msg);
  };

  private retry = () => {
    this.setState((prev) => ({
      hasError: false,
      message: "",
      stack: undefined,
      componentStack: undefined,
      showDetails: false,
      copied: false,
      resetKey: prev.resetKey + 1,
      retryCount: prev.retryCount + 1,
    }));
  };

  private goHome = () => {
    this.retry();
    if (Platform.OS === "web" && typeof window !== "undefined") {
      window.location.href = "/";
    }
  };

  private reload = () => {
    if (Platform.OS === "web" && typeof window !== "undefined") {
      window.location.reload();
    } else {
      this.retry();
    }
  };

  private copyDetails = async () => {
    try {
      const text = [
        `Errore: ${this.state.message}`,
        this.state.stack ? `\n${this.state.stack}` : "",
        this.state.componentStack ? `\nComponenti:${this.state.componentStack}` : "",
      ].join("\n");
      await navigator.clipboard.writeText(text);
      this.setState({ copied: true });
      setTimeout(() => this.setState({ copied: false }), 2000);
    } catch {}
  };

  render() {
    const { hasError, message, showDetails, copied, resetKey, retryCount } = this.state;

    if (!hasError) {
      return <React.Fragment key={resetKey}>{this.props.children}</React.Fragment>;
    }

    return (
      <View style={s.screen}>
        <ScrollView contentContainerStyle={s.content}>
          <Text style={s.icon}>⚠️</Text>
          <Text style={s.title}>Qualcosa è andato storto</Text>
          <Text style={s.sub}>
            Questa schermata ha avuto un problema. I tuoi dati sono al sicuro:
            prova a ricaricarla, di solito basta questo.
          </Text>

          <TouchableOpacity style={s.primaryBtn} onPress={this.retry} activeOpacity={0.85}>
            <Text style={s.primaryBtnTxt}>Riprova</Text>
          </TouchableOpacity>

          <TouchableOpacity style={s.secondaryBtn} onPress={this.goHome} activeOpacity={0.85}>
            <Text style={s.secondaryBtnTxt}>Torna alla home</Text>
          </TouchableOpacity>

          {retryCount >= 2 && (
            <TouchableOpacity style={s.secondaryBtn} onPress={this.reload} activeOpacity={0.85}>
              <Text style={s.secondaryBtnTxt}>Ricarica l'app</Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={s.detailsToggle}
            onPress={() => this.setState({ showDetails: !showDetails })}
            activeOpacity={0.7}
          >
            <Text style={s.detailsToggleTxt}>
              {showDetails ? "Nascondi dettagli tecnici" : "Mostra dettagli tecnici"}
            </Text>
          </TouchableOpacity>

          {showDetails && (
            <View style={s.detailsBox}>
              <Text style={s.detailsMsg}>{message}</Text>
              {(this.state.stack || this.state.componentStack) && (
                <ScrollView style={s.stackScroll} nestedScrollEnabled>
                  <Text style={s.stackText} selectable>
                    {this.state.stack}
                    {this.state.componentStack
                      ? `\n\n── Componenti ──${this.state.componentStack}`
                      : ""}
                  </Text>
                </ScrollView>
              )}
              <TouchableOpacity style={s.copyBtn} onPress={this.copyDetails} activeOpacity={0.7}>
                <Text style={s.copyTxt}>{copied ? "Copiato ✓" : "Copia dettagli"}</Text>
              </TouchableOpacity>
            </View>
          )}
        </ScrollView>
      </View>
    );
  }
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#0d1f13" },
  content: {
    flexGrow: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 24,
    paddingVertical: 40,
    maxWidth: 520,
    width: "100%",
    alignSelf: "center",
  },
  icon: { fontSize: 44, marginBottom: 14 },
  title: {
    fontSize: 22,
    fontWeight: "800",
    color: "#e8f5e9",
    textAlign: "center",
    marginBottom: 10,
  },
  sub: {
    fontSize: 15,
    color: "#8fbc8f",
    textAlign: "center",
    lineHeight: 22,
    marginBottom: 26,
  },
  primaryBtn: {
    backgroundColor: "#2ecc71",
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 36,
    marginBottom: 12,
    minWidth: 220,
    alignItems: "center",
  },
  primaryBtnTxt: { color: "#0d1f13", fontSize: 16, fontWeight: "800" },
  secondaryBtn: {
    backgroundColor: "#1a2e1e",
    borderColor: "#2d4a32",
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 36,
    marginBottom: 12,
    minWidth: 220,
    alignItems: "center",
  },
  secondaryBtnTxt: { color: "#e8f5e9", fontSize: 15, fontWeight: "700" },
  detailsToggle: { paddingVertical: 10, marginTop: 6 },
  detailsToggleTxt: { color: "#5a8a5a", fontSize: 13, fontWeight: "600" },
  detailsBox: {
    width: "100%",
    backgroundColor: "#122619",
    borderColor: "#2d4a32",
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    marginTop: 6,
  },
  detailsMsg: { color: "#ff6b6b", fontSize: 13, lineHeight: 19, marginBottom: 10 },
  stackScroll: { maxHeight: 200, marginBottom: 10 },
  stackText: { color: "#d4d4d8", fontSize: 11, fontFamily: "monospace", lineHeight: 16 },
  copyBtn: {
    backgroundColor: "#1f3a24",
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 16,
    alignSelf: "flex-start",
  },
  copyTxt: { color: "#e8f5e9", fontSize: 13, fontWeight: "600" },
});
