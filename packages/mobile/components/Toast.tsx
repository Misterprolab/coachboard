import React, { useEffect, useRef } from "react";
import { Animated, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../lib/themeStore";
import { useToastStore } from "../lib/toastStore";

// Banner di conferma in basso, discreto e uniforme in tutta l'app.
// Tocca per chiuderlo; si chiude da solo dopo ~2,6 secondi.
export function ToastHost() {
  const colors = useTheme((s) => s.colors);
  const message = useToastStore((s) => s.message);
  const action = useToastStore((s) => s.action);
  const toastId = useToastStore((s) => s.toastId);
  const hide = useToastStore((s) => s.hide);
  const insets = useSafeAreaInsets();
  const opacity = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(12)).current;

  useEffect(() => {
    if (!message) return;
    opacity.setValue(0);
    translateY.setValue(12);
    Animated.parallel([
      Animated.timing(opacity, { toValue: 1, duration: 180, useNativeDriver: true }),
      Animated.timing(translateY, { toValue: 0, duration: 180, useNativeDriver: true }),
    ]).start();
  }, [message, toastId, opacity, translateY]);

  if (!message) return null;

  return (
    <View pointerEvents="box-none" style={[styles.wrap, { bottom: insets.bottom + 18 }]}>
      <TouchableOpacity activeOpacity={0.9} onPress={hide}>
        <Animated.View
          style={[
            styles.toast,
            { backgroundColor: colors.bgCardAlt, borderColor: colors.primary, opacity, transform: [{ translateY }] },
          ]}
        >
          <Text style={[styles.text, { color: colors.text }]}>{message}</Text>
          {action && (
            <TouchableOpacity
              onPress={() => { hide(); action.onPress(); }}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityLabel={action.label}
            >
              <Text style={[styles.actionText, { color: colors.primary }]}>{action.label}</Text>
            </TouchableOpacity>
          )}
        </Animated.View>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: "absolute",
    left: 0,
    right: 0,
    alignItems: "center",
    zIndex: 9999,
    elevation: 9999,
  },
  toast: {
    borderWidth: 1,
    borderRadius: 999,
    paddingVertical: 10,
    paddingHorizontal: 18,
    maxWidth: "92%",
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    shadowColor: "#000",
    shadowOpacity: 0.35,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
  },
  text: {
    fontSize: 14,
    fontWeight: "700",
    textAlign: "center",
    flexShrink: 1,
  },
  actionText: {
    fontSize: 14,
    fontWeight: "900",
    textTransform: "uppercase",
  },
});
