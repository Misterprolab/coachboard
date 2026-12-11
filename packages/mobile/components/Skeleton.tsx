import React, { useEffect, useRef } from "react";
import { Animated, StyleSheet, View } from "react-native";
import { useTheme } from "../lib/themeStore";

// Segnaposto "scheletro" per le liste in caricamento: sagome pulsanti al posto
// dello spinner, così la schermata sembra già quasi pronta.
function usePulse() {
  const opacity = useRef(new Animated.Value(0.45)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 0.9, duration: 650, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0.45, duration: 650, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [opacity]);
  return opacity;
}

export function SkeletonCard({ lines = 2 }: { lines?: number }) {
  const colors = useTheme((s) => s.colors);
  const opacity = usePulse();
  return (
    <Animated.View style={[styles.card, { backgroundColor: colors.bgCard, borderColor: colors.border, opacity }]}>
      <View style={[styles.lineTitle, { backgroundColor: colors.surface2 }]} />
      {Array.from({ length: lines }).map((_, i) => (
        <View
          key={i}
          style={[styles.line, { backgroundColor: colors.surface2, width: i === lines - 1 ? "55%" : "85%" }]}
        />
      ))}
    </Animated.View>
  );
}

export function SkeletonList({ count = 5, lines = 2 }: { count?: number; lines?: number }) {
  return (
    <View style={styles.list} accessibilityLabel="Caricamento in corso">
      {Array.from({ length: count }).map((_, i) => (
        <SkeletonCard key={i} lines={lines} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { paddingHorizontal: 16, paddingTop: 8, gap: 10 },
  card: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 8 },
  lineTitle: { height: 16, borderRadius: 6, width: "45%" },
  line: { height: 12, borderRadius: 6 },
});
