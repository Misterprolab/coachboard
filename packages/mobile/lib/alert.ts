import { Alert, Platform } from "react-native";

export type AlertButton = {
  text: string;
  style?: "default" | "cancel" | "destructive";
  onPress?: () => void;
};

/**
 * Alert cross-platform.
 * React Native Web's Alert.alert is effectively a no-op for these flows:
 * confirmations never appear and button callbacks never run. On web we use
 * the browser dialogs so destructive actions and error messages are visible.
 */
export function showAlert(title: string, message?: string, buttons?: AlertButton[]): void {
  if (Platform.OS !== "web" || typeof window === "undefined") {
    Alert.alert(title, message, buttons);
    return;
  }

  const text = [title, message].filter(Boolean).join("\n\n");
  const list = buttons?.length ? buttons : [{ text: "OK" }];
  const cancel = list.find((b) => b.style === "cancel");
  const action = list.find((b) => b.style !== "cancel");

  if (cancel && action) {
    if (window.confirm(text)) action.onPress?.();
    else cancel.onPress?.();
    return;
  }

  window.alert(text);
  action?.onPress?.();
}
