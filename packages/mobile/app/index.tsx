import { Redirect } from "expo-router";
import { Platform } from "react-native";
import { isLoggedIn, mustChangePassword } from "../lib/authStore";

export default function Root() {
  // Da sloggati (es. "Apri CoachBoard" dalla landing) si va dritti al login,
  // senza montare prima le tab protette e le loro chiamate API senza token.
  // Su native non c'è login (DB locale): sempre tab.
  if (Platform.OS === "web" && !isLoggedIn()) {
    return <Redirect href="/login" />;
  }
  if (Platform.OS === "web" && mustChangePassword()) {
    return <Redirect href={"/change-password" as any} />;
  }
  return <Redirect href="/(tabs)" />;
}
