import { useEffect, useState } from "react";
import { Platform } from "react-native";
import { seedDefaultExercises } from "./db";
import { migrations } from "./db/migrations";

let initialized = false;

export function useDbInit() {
  // Su web non c'è SQLite da inizializzare: ready da subito, niente spinner
  // (e niente ritardo nel mount dello Slot del Root Layout).
  const [ready, setReady] = useState(initialized || Platform.OS === "web");

  useEffect(() => {
    if (initialized) { setReady(true); return; }
    (async () => {
      try {
        if (Platform.OS !== "web") {
          // Only attempt SQLite on native
          const { openDatabaseSync } = require("expo-sqlite");
          const expo = openDatabaseSync("coachboard.db");
          const stmts = migrations
            .split(";")
            .map((s: string) => s.trim())
            .filter((s: string) => s.length > 0);
          for (const stmt of stmts) {
            expo.execSync(stmt + ";");
          }
          // Migrations for existing DBs
          try { expo.execSync("ALTER TABLE exercises ADD COLUMN diagram_image TEXT;"); } catch (_) {}
          try { expo.execSync("ALTER TABLE matches ADD COLUMN meeting_time TEXT;"); } catch (_) {}
          try { expo.execSync("ALTER TABLE matches ADD COLUMN meeting_place TEXT;"); } catch (_) {}
          try { expo.execSync("ALTER TABLE match_convocations ADD COLUMN rating REAL;"); } catch (_) {}
          try { expo.execSync("ALTER TABLE match_lineup ADD COLUMN role_manual INTEGER DEFAULT 0;"); } catch (_) {}
          await seedDefaultExercises();
        }
      } catch (e) {
        console.error("[CoachBoard] DB init error:", e);
      } finally {
        initialized = true;
        setReady(true);
      }
    })();
  }, []);

  return ready;
}
