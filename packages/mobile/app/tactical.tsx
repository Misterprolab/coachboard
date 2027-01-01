import React, { useState, useRef, useCallback, useEffect, useMemo } from "react";
import {
  View, Text, StyleSheet, TouchableOpacity, ScrollView,
  PanResponder, GestureResponderEvent, PanResponderGestureState, Dimensions,
  Modal, TextInput, LayoutChangeEvent,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTheme } from "../lib/themeStore";
import type { ThemeColors } from "../lib/themeStore";
import { useI18n } from "../lib/i18n";
import { ArrowLeft, Eraser, ArrowCounterClockwise, ArrowRight, Minus, Cursor, FloppyDisk, FolderOpen, FilePdf, ImageSquare, BookmarkSimple, BookOpen } from "phosphor-react-native";
import { exportSchemePdf } from "../lib/pdfExport";
import { useProfile } from "../lib/profile";
import { useRouter, useLocalSearchParams, useFocusEffect } from "expo-router";
import { createExercise as dbCreateExercise } from "../lib/db/queries";
import { saveScheme, flushSyncQueue, type TacticalScheme } from "../lib/tacticalSync";
import {
  fitField, rescalePoints, rescaleLines, dragCoord, normalizeCoord,
  FIELD_RATIOS, type FieldType, type FieldDims,
} from "../lib/tacticalGeometry";
import { DotsThreeVertical } from "phosphor-react-native";
import { useDiagramStore } from "../lib/diagramStore";
import Svg, { Circle, Line, Rect, Path, G } from "react-native-svg";
import { showToast } from "../lib/toastStore";
import { isSubscriptionExpired } from "../lib/authStore";
import { showAlert } from "../lib/alert";

// ─── Dimensions ───────────────────────────────────────────────────────────────
// Misura iniziale prima del primo layout; poi il campo si adatta all'area
// reale (resize/rotazione/desktop con cap 560px) via fitField, e le
// coordinate vengono riscalate in proporzione a ogni cambio misura.
const INITIAL_DIMS: FieldDims = fitField(Dimensions.get("window").width, 0, "full");

type DrawMode = "move" | "arrow" | "line";
type TeamType = "home" | "away" | "ball";

interface PlayerToken {
  id: number;
  x: number;
  y: number;
  label: string;
  color: string;
  team: TeamType;
}

interface DrawnLine {
  id: number;
  x1: number; y1: number;
  x2: number; y2: number;
  type: "arrow" | "line";
}

interface FieldText {
  id: number;
  x: number;
  y: number;
  text: string;
}

// ─── Formations ───────────────────────────────────────────────────────────────
const FORMATIONS: Record<string, { label: string; positions: { x: number; y: number; label: string; color: string }[] }> = {
  "4-3-3": {
    label: "4-3-3",
    positions: [
      { x: 0.50, y: 0.91, label: "POR", color: "#1abc9c" },
      { x: 0.15, y: 0.76, label: "TD",  color: "#3498db" },
      { x: 0.38, y: 0.76, label: "DC",  color: "#3498db" },
      { x: 0.62, y: 0.76, label: "DC",  color: "#3498db" },
      { x: 0.85, y: 0.76, label: "TS",  color: "#3498db" },
      { x: 0.25, y: 0.55, label: "MCD", color: "#f1c40f" },
      { x: 0.50, y: 0.50, label: "CC",  color: "#f1c40f" },
      { x: 0.75, y: 0.55, label: "TRQ", color: "#f1c40f" },
      { x: 0.18, y: 0.26, label: "ES",  color: "#e74c3c" },
      { x: 0.50, y: 0.20, label: "PC",  color: "#e74c3c" },
      { x: 0.82, y: 0.26, label: "ED",  color: "#e74c3c" },
    ],
  },
  "4-4-2": {
    label: "4-4-2",
    positions: [
      { x: 0.50, y: 0.91, label: "POR", color: "#1abc9c" },
      { x: 0.15, y: 0.76, label: "TD",  color: "#3498db" },
      { x: 0.38, y: 0.76, label: "DC",  color: "#3498db" },
      { x: 0.62, y: 0.76, label: "DC",  color: "#3498db" },
      { x: 0.85, y: 0.76, label: "TS",  color: "#3498db" },
      { x: 0.12, y: 0.53, label: "ED",  color: "#f1c40f" },
      { x: 0.38, y: 0.53, label: "MCD", color: "#f1c40f" },
      { x: 0.62, y: 0.53, label: "CC",  color: "#f1c40f" },
      { x: 0.88, y: 0.53, label: "ES",  color: "#f1c40f" },
      { x: 0.35, y: 0.24, label: "PC",  color: "#e74c3c" },
      { x: 0.65, y: 0.24, label: "PC",  color: "#e74c3c" },
    ],
  },
  "4-2-3-1": {
    label: "4-2-3-1",
    positions: [
      { x: 0.50, y: 0.91, label: "POR", color: "#1abc9c" },
      { x: 0.15, y: 0.76, label: "TD",  color: "#3498db" },
      { x: 0.38, y: 0.76, label: "DC",  color: "#3498db" },
      { x: 0.62, y: 0.76, label: "DC",  color: "#3498db" },
      { x: 0.85, y: 0.76, label: "TS",  color: "#3498db" },
      { x: 0.35, y: 0.60, label: "MCD", color: "#f1c40f" },
      { x: 0.65, y: 0.60, label: "MCD", color: "#f1c40f" },
      { x: 0.15, y: 0.40, label: "ED",  color: "#e67e22" },
      { x: 0.50, y: 0.38, label: "TRQ", color: "#e67e22" },
      { x: 0.85, y: 0.40, label: "ES",  color: "#e67e22" },
      { x: 0.50, y: 0.19, label: "PC",  color: "#e74c3c" },
    ],
  },
  "4-3-1-2": {
    label: "4-3-1-2",
    positions: [
      { x: 0.50, y: 0.91, label: "POR", color: "#1abc9c" },
      { x: 0.15, y: 0.76, label: "TD",  color: "#3498db" },
      { x: 0.38, y: 0.76, label: "DC",  color: "#3498db" },
      { x: 0.62, y: 0.76, label: "DC",  color: "#3498db" },
      { x: 0.85, y: 0.76, label: "TS",  color: "#3498db" },
      { x: 0.25, y: 0.56, label: "CC",  color: "#f1c40f" },
      { x: 0.50, y: 0.60, label: "CDC", color: "#f1c40f" },
      { x: 0.75, y: 0.56, label: "CC",  color: "#f1c40f" },
      { x: 0.50, y: 0.38, label: "TRQ", color: "#e67e22" },
      { x: 0.35, y: 0.20, label: "PC",  color: "#e74c3c" },
      { x: 0.65, y: 0.20, label: "PC",  color: "#e74c3c" },
    ],
  },
  "4-3-2-1": {
    label: "4-3-2-1",
    positions: [
      { x: 0.50, y: 0.91, label: "POR", color: "#1abc9c" },
      { x: 0.15, y: 0.76, label: "TD",  color: "#3498db" },
      { x: 0.38, y: 0.76, label: "DC",  color: "#3498db" },
      { x: 0.62, y: 0.76, label: "DC",  color: "#3498db" },
      { x: 0.85, y: 0.76, label: "TS",  color: "#3498db" },
      { x: 0.25, y: 0.56, label: "CC",  color: "#f1c40f" },
      { x: 0.50, y: 0.60, label: "CDC", color: "#f1c40f" },
      { x: 0.75, y: 0.56, label: "CC",  color: "#f1c40f" },
      { x: 0.35, y: 0.38, label: "TRQ", color: "#e67e22" },
      { x: 0.65, y: 0.38, label: "TRQ", color: "#e67e22" },
      { x: 0.50, y: 0.19, label: "PC",  color: "#e74c3c" },
    ],
  },
  "3-5-2": {
    label: "3-5-2",
    positions: [
      { x: 0.50, y: 0.91, label: "POR", color: "#1abc9c" },
      { x: 0.25, y: 0.76, label: "DC",  color: "#3498db" },
      { x: 0.50, y: 0.79, label: "DC",  color: "#3498db" },
      { x: 0.75, y: 0.76, label: "DC",  color: "#3498db" },
      { x: 0.08, y: 0.55, label: "ALA-S",  color: "#f1c40f" },
      { x: 0.30, y: 0.52, label: "MCD", color: "#f1c40f" },
      { x: 0.50, y: 0.50, label: "CC",  color: "#f1c40f" },
      { x: 0.70, y: 0.52, label: "TRQ", color: "#f1c40f" },
      { x: 0.92, y: 0.55, label: "ALA-D",  color: "#f1c40f" },
      { x: 0.35, y: 0.24, label: "PC",  color: "#e74c3c" },
      { x: 0.65, y: 0.24, label: "PC",  color: "#e74c3c" },
    ],
  },
  "3-4-3": {
    label: "3-4-3",
    positions: [
      { x: 0.50, y: 0.91, label: "POR", color: "#1abc9c" },
      { x: 0.25, y: 0.76, label: "DC",  color: "#3498db" },
      { x: 0.50, y: 0.79, label: "DC",  color: "#3498db" },
      { x: 0.75, y: 0.76, label: "DC",  color: "#3498db" },
      { x: 0.08, y: 0.55, label: "ALA-S",  color: "#f1c40f" },
      { x: 0.38, y: 0.53, label: "MCD", color: "#f1c40f" },
      { x: 0.62, y: 0.53, label: "TRQ", color: "#f1c40f" },
      { x: 0.92, y: 0.55, label: "ALA-D",  color: "#f1c40f" },
      { x: 0.18, y: 0.24, label: "ES",  color: "#e74c3c" },
      { x: 0.50, y: 0.19, label: "PC",  color: "#e74c3c" },
      { x: 0.82, y: 0.24, label: "ED",  color: "#e74c3c" },
    ],
  },
  "4-1-4-1": {
    label: "4-1-4-1",
    positions: [
      { x: 0.50, y: 0.91, label: "POR", color: "#1abc9c" },
      { x: 0.15, y: 0.77, label: "TD",  color: "#3498db" },
      { x: 0.38, y: 0.77, label: "DC",  color: "#3498db" },
      { x: 0.62, y: 0.77, label: "DC",  color: "#3498db" },
      { x: 0.85, y: 0.77, label: "TS",  color: "#3498db" },
      { x: 0.50, y: 0.64, label: "MCD", color: "#9b59b6" },
      { x: 0.10, y: 0.46, label: "ED",  color: "#f1c40f" },
      { x: 0.36, y: 0.44, label: "CC",  color: "#f1c40f" },
      { x: 0.64, y: 0.44, label: "TRQ", color: "#f1c40f" },
      { x: 0.90, y: 0.46, label: "ES",  color: "#f1c40f" },
      { x: 0.50, y: 0.21, label: "PC",  color: "#e74c3c" },
    ],
  },
  "5-3-2": {
    label: "5-3-2",
    positions: [
      { x: 0.50, y: 0.91, label: "POR", color: "#1abc9c" },
      { x: 0.08, y: 0.73, label: "ALA-S",  color: "#3498db" },
      { x: 0.28, y: 0.77, label: "DC",  color: "#3498db" },
      { x: 0.50, y: 0.79, label: "DC",  color: "#3498db" },
      { x: 0.72, y: 0.77, label: "DC",  color: "#3498db" },
      { x: 0.92, y: 0.73, label: "ALA-D",  color: "#3498db" },
      { x: 0.25, y: 0.52, label: "MCD", color: "#f1c40f" },
      { x: 0.50, y: 0.50, label: "CC",  color: "#f1c40f" },
      { x: 0.75, y: 0.52, label: "TRQ", color: "#f1c40f" },
      { x: 0.35, y: 0.24, label: "PC",  color: "#e74c3c" },
      { x: 0.65, y: 0.24, label: "PC",  color: "#e74c3c" },
    ],
  },
};

function calcArrowHead(x1: number, y1: number, x2: number, y2: number) {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const L = 14;
  const spread = 0.42;
  return {
    ax: x2 - L * Math.cos(angle - spread),
    ay: y2 - L * Math.sin(angle - spread),
    bx: x2 - L * Math.cos(angle + spread),
    by: y2 - L * Math.sin(angle + spread),
  };
}

// ─── Colori fissi per tipologia ──────────────────────────────────────────────
const HOME_FORMATION_COLOR = "#2980b9"; // azzurro — giocatori da modulo
const HOME_MANUAL_COLOR    = "#f1c40f"; // giallo  — giocatori casa aggiunti manualmente
const AWAY_COLOR           = "#e74c3c"; // rosso   — avversari

// Colori per linea, stessi del campo Formazione: portiere/difesa/centrocampo/attacco.
const LINE_COLORS = { gk: "#1abc9c", def: "#3498db", mid: "#f1c40f", att: "#e74c3c" };
function colorForLabel(label: string): string {
  if (label === "POR") return LINE_COLORS.gk;
  if (["DC", "TD", "TS", "DS", "DD", "LIB"].includes(label)) return LINE_COLORS.def;
  if (["PC", "SEC", "ALA-D", "ALA-S", "FA", "ED", "ES"].includes(label)) return LINE_COLORS.att;
  return LINE_COLORS.mid; // MCD, CC, TRQ, MEZ...
}
function normalizeLabel(label: string): string {
  const map: Record<string, string> = { MCB: "MCD", MCO: "TRQ", MC: "CC", MED: "MCD", AC: "PC", AT: "PC" };
  return map[label] ?? label;
}
function buildPlayers(formKey: string, dims: FieldDims): PlayerToken[] {
  return FORMATIONS[formKey].positions.map((p, i) => ({
    id: i,
    x: p.x * dims.w,
    y: p.y * dims.h,
    label: p.label,
    color: p.color, // colore per linea come nel campo Formazione
    team: "home" as TeamType,
  }));
}

// ─── Field SVG components — always green, hardcoded ──────────────────────────
function FieldFull({ fh, fw }: { fh: number; fw: number }) {
  const W = fw; const H = fh; const pad = 12;
  return (
    <>
      <Rect x="0" y="0" width={W} height={H} fill="#1a4a22" rx="12" />
      {[0,1,2,3,4,5,6,7,8,9].map(i => (
        <Rect key={i} x="0" y={i * H / 10} width={W} height={H / 20} fill="#1e5428" opacity="0.4" />
      ))}
      <Rect x={pad} y={pad} width={W - pad * 2} height={H - pad * 2} fill="none" stroke="white" strokeWidth="2" strokeOpacity="0.65" />
      <Line x1={pad} y1={H / 2} x2={W - pad} y2={H / 2} stroke="white" strokeWidth="1.5" strokeOpacity="0.6" />
      <Circle cx={W / 2} cy={H / 2} r={W * 0.155} fill="none" stroke="white" strokeWidth="1.5" strokeOpacity="0.6" />
      <Circle cx={W / 2} cy={H / 2} r="4" fill="white" opacity="0.6" />
      <Rect x={W * 0.21} y={pad} width={W * 0.58} height={H * 0.16} fill="none" stroke="white" strokeWidth="1.5" strokeOpacity="0.55" />
      <Rect x={W * 0.21} y={H - H * 0.16 - pad} width={W * 0.58} height={H * 0.16} fill="none" stroke="white" strokeWidth="1.5" strokeOpacity="0.55" />
      <Rect x={W * 0.34} y={pad} width={W * 0.32} height={H * 0.07} fill="none" stroke="white" strokeWidth="1.5" strokeOpacity="0.5" />
      <Rect x={W * 0.34} y={H - H * 0.07 - pad} width={W * 0.32} height={H * 0.07} fill="none" stroke="white" strokeWidth="1.5" strokeOpacity="0.5" />
      <Rect x={W * 0.38} y={2} width={W * 0.24} height={pad} fill="none" stroke="white" strokeWidth="2" strokeOpacity="0.85" />
      <Rect x={W * 0.38} y={H - pad - 2} width={W * 0.24} height={pad} fill="none" stroke="white" strokeWidth="2" strokeOpacity="0.85" />
      <Circle cx={W / 2} cy={H * 0.115 + pad} r="3" fill="white" opacity="0.6" />
      <Circle cx={W / 2} cy={H - H * 0.115 - pad} r="3" fill="white" opacity="0.6" />
    </>
  );
}

function FieldHalf({ fh, fw }: { fh: number; fw: number }) {
  const W = fw; const H = fh; const pad = 12;
  return (
    <>
      <Rect x="0" y="0" width={W} height={H} fill="#1a4a22" rx="12" />
      {[0,1,2,3,4,5].map(i => (
        <Rect key={i} x="0" y={i * H / 6} width={W} height={H / 12} fill="#1e5428" opacity="0.4" />
      ))}
      <Rect x={pad} y={pad} width={W - pad * 2} height={H - pad * 2} fill="none" stroke="white" strokeWidth="2" strokeOpacity="0.65" />
      <Rect x={W * 0.38} y={2} width={W * 0.24} height={pad} fill="none" stroke="white" strokeWidth="2" strokeOpacity="0.85" />
      <Rect x={W * 0.34} y={pad} width={W * 0.32} height={H * 0.14} fill="none" stroke="white" strokeWidth="1.5" strokeOpacity="0.5" />
      <Rect x={W * 0.21} y={pad} width={W * 0.58} height={H * 0.33} fill="none" stroke="white" strokeWidth="1.5" strokeOpacity="0.55" />
      <Circle cx={W / 2} cy={pad + H * 0.22} r="3" fill="white" opacity="0.6" />
      <Line x1={pad} y1={H - pad} x2={W - pad} y2={H - pad} stroke="white" strokeWidth="2.5" strokeOpacity="0.8" />
      <Circle cx={W / 2} cy={H - pad} r="4" fill="white" opacity="0.6" />
      <Path d={`M ${pad} ${pad + 18} A 18 18 0 0 1 ${pad + 18} ${pad}`} fill="none" stroke="white" strokeWidth="1.5" strokeOpacity="0.55" />
      <Path d={`M ${W - pad - 18} ${pad} A 18 18 0 0 1 ${W - pad} ${pad + 18}`} fill="none" stroke="white" strokeWidth="1.5" strokeOpacity="0.55" />
    </>
  );
}

function FieldThreeQuarter({ fh, fw }: { fh: number; fw: number }) {
  const W = fw; const H = fh; const pad = 12;
  const midY = H * 0.70;
  return (
    <>
      <Rect x="0" y="0" width={W} height={H} fill="#1a4a22" rx="12" />
      {[0,1,2,3,4,5,6,7].map(i => (
        <Rect key={i} x="0" y={i * H / 8} width={W} height={H / 16} fill="#1e5428" opacity="0.4" />
      ))}
      <Rect x={pad} y={pad} width={W - pad * 2} height={H - pad * 2} fill="none" stroke="white" strokeWidth="2" strokeOpacity="0.65" />
      <Rect x={W * 0.38} y={2} width={W * 0.24} height={pad} fill="none" stroke="white" strokeWidth="2" strokeOpacity="0.85" />
      <Rect x={W * 0.34} y={pad} width={W * 0.32} height={H * 0.11} fill="none" stroke="white" strokeWidth="1.5" strokeOpacity="0.5" />
      <Rect x={W * 0.21} y={pad} width={W * 0.58} height={H * 0.24} fill="none" stroke="white" strokeWidth="1.5" strokeOpacity="0.55" />
      <Circle cx={W / 2} cy={pad + H * 0.16} r="3" fill="white" opacity="0.6" />
      <Line x1={pad} y1={midY} x2={W - pad} y2={midY} stroke="white" strokeWidth="1.5" strokeOpacity="0.5" strokeDasharray="8,5" />
      <Circle cx={W / 2} cy={midY} r="4" fill="white" opacity="0.5" />
      <Path d={`M ${pad} ${pad + 18} A 18 18 0 0 1 ${pad + 18} ${pad}`} fill="none" stroke="white" strokeWidth="1.5" strokeOpacity="0.55" />
      <Path d={`M ${W - pad - 18} ${pad} A 18 18 0 0 1 ${W - pad} ${pad + 18}`} fill="none" stroke="white" strokeWidth="1.5" strokeOpacity="0.55" />
    </>
  );
}

interface SingleLineProps {
  line: { x1: number; y1: number; x2: number; y2: number; type: "arrow" | "line" };
  opacity?: number;
}
function SingleLine({ line, opacity = 0.95 }: SingleLineProps) {
  const color = line.type === "arrow" ? "#ff6b6b" : "#f1c40f";
  const ah = calcArrowHead(line.x1, line.y1, line.x2, line.y2);
  const d = `M ${line.x2} ${line.y2} L ${ah.ax} ${ah.ay} L ${ah.bx} ${ah.by} Z`;
  return (
    <G>
      <Line x1={line.x1} y1={line.y1} x2={line.x2} y2={line.y2} stroke={color} strokeWidth="2.8" strokeOpacity={opacity} strokeDasharray={line.type === "line" ? "7,5" : undefined} />
      {line.type === "arrow" && <Path d={d} fill={color} opacity={opacity} />}
    </G>
  );
}

interface DrawnLinesProps {
  lines: DrawnLine[];
  preview: { x1: number; y1: number; x2: number; y2: number; type: "arrow" | "line" } | null;
}
function DrawnLines({ lines, preview }: DrawnLinesProps) {
  return (
    <>
      {preview !== null && <SingleLine line={preview} opacity={0.55} />}
      {lines.map(a => <SingleLine key={a.id} line={a} opacity={0.95} />)}
    </>
  );
}

// ─── Main screen ──────────────────────────────────────────────────────────────
export default function TacticalScreen() {
  const c = useTheme((s) => s.colors);
  const s = useMemo(() => mkStyles(c), [c]);
  const { t } = useI18n();
  const router = useRouter();
  const params = useLocalSearchParams<{ boardId?: string; boardData?: string; mode?: string; from?: string }>();
  const isIllustrationMode = params.mode === "illustrate";
  const fromRoute = params.from;
  const setPendingDiagram = useDiagramStore((s) => s.setPendingDiagram);
  const goBack = () => {
    if (fromRoute === "library") { router.replace("/(tabs)/library" as any); }
    else if (fromRoute === "tactical-library") { router.replace("/tactical-library" as any); }
    else { router.replace("/(tabs)" as any); }
  };

  const [fieldType, setFieldType] = useState<FieldType>("full");
  const [formation, setFormation] = useState("4-3-3");
  const [players, setPlayers] = useState<PlayerToken[]>(() => buildPlayers("4-3-3", INITIAL_DIMS));
  const [lines, setLines] = useState<DrawnLine[]>([]);
  const [drawMode, setDrawMode] = useState<DrawMode>("move");
  const [preview, setPreview] = useState<{ x1: number; y1: number; x2: number; y2: number; type: "arrow" | "line" } | null>(null);
  const [draggingIdState, setDraggingIdState] = useState<number | null>(null);
  // Available area for the field (measured at runtime)
  const [fieldAreaHeight, setFieldAreaHeight] = useState(0);
  const [fieldAreaWidth, setFieldAreaWidth] = useState(0);

  const [fieldTexts, setFieldTexts] = useState<FieldText[]>([]);
  const fieldTextsRef = useRef<FieldText[]>([]);
  useEffect(() => { fieldTextsRef.current = fieldTexts; }, [fieldTexts]);
  const textPRs = useRef<Record<number, ReturnType<typeof PanResponder.create>>>({});

  const profile = useProfile();
  const [saveModalVisible, setSaveModalVisible] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [currentBoardId, setCurrentBoardId] = useState<string | null>(null);
  const [currentBoardName, setCurrentBoardName] = useState<string>("");
  const [boardNotes, setBoardNotes] = useState<string>("");
  const [boardCategory, setBoardCategory] = useState<string | undefined>(undefined);
  const [boardFavorite, setBoardFavorite] = useState(false);
  // Modal salva in libreria
  const [saveLibraryModalVisible, setSaveLibraryModalVisible] = useState(false);
  const [libraryForm, setLibraryForm] = useState({ name: "", category: "tattica", description: "", duration: "30", players: "", intensity: "media", materials: "" });
  const [savingLibrary, setSavingLibrary] = useState(false);

  // Modal edit label pedina
  const [editingPlayer, setEditingPlayer] = useState<{ id: number; label: string } | null>(null);
  // Modal testo libero
  const [addingText, setAddingText] = useState(false);
  const [newTextValue, setNewTextValue] = useState("");
  const [editingText, setEditingText] = useState<{ id: number; text: string } | null>(null);

  // Misura reale del campo: entra nell'area disponibile preservando il
  // rapporto d'aspetto (se l'altezza è poca si restringe la larghezza,
  // mai campo schiacciato). Prima del primo layout: misura iniziale.
  const dims: FieldDims = fieldAreaWidth > 0 || fieldAreaHeight > 0
    ? fitField(fieldAreaWidth, fieldAreaHeight, fieldType)
    : fieldType === "full" ? INITIAL_DIMS : fitField(INITIAL_DIMS.w + 32, 0, fieldType);
  const fw = dims.w;
  const fh = dims.h;

  const drawModeRef = useRef<DrawMode>("move");
  const playersRef = useRef(players);
  const linesRef = useRef(lines);
  const dimsRef = useRef<FieldDims>(dims);
  const lineCounter = useRef(1000);
  const drawStartRef = useRef<{ nx: number; ny: number } | null>(null);
  // Partenza drag normalizzata (0..1): immune ai cambi misura a metà gesto.
  const dragStart = useRef({ nx: 0, ny: 0 });
  // Absolute position of the field view on screen (for pageX/Y → local coord conversion)
  const fieldViewRef = useRef<View>(null);
  const fieldOrigin = useRef({ x: 0, y: 0 });
  const draggingId = useRef<number | null>(null);
  const playerPRs = useRef<Record<number, ReturnType<typeof PanResponder.create>>>({});

  type Snapshot = { players: PlayerToken[]; lines: DrawnLine[]; fieldTexts: FieldText[]; dims: FieldDims };
  const undoStack = useRef<Snapshot[]>([]);

  const pushUndo = useCallback((snap: Omit<Snapshot, "dims">) => {
    undoStack.current = [...undoStack.current.slice(-49), { ...snap, dims: dimsRef.current }];
  }, []);

  const undo = useCallback(() => {
    if (undoStack.current.length === 0) return;
    const prev = undoStack.current[undoStack.current.length - 1];
    undoStack.current = undoStack.current.slice(0, -1);
    // Lo snapshot può essere di una misura campo precedente (resize nel
    // frattempo): riscalalo sulla misura attuale, niente salti.
    setPlayers(rescalePoints(prev.players, prev.dims, dimsRef.current));
    setLines(rescaleLines(prev.lines, prev.dims, dimsRef.current));
    setFieldTexts(rescalePoints(prev.fieldTexts, prev.dims, dimsRef.current));
    playerPRs.current = {};
  }, []);

  useEffect(() => { drawModeRef.current = drawMode; }, [drawMode]);
  useEffect(() => { playersRef.current = players; }, [players]);
  useEffect(() => { linesRef.current = lines; }, [lines]);
  // Resize/rotazione/cambio tipo campo: riscalo pedine, frecce e testi in
  // proporzione alla nuova misura. Le posizioni relative sul campo restano
  // identiche a qualsiasi larghezza (telefono, desktop cap 560px, rotazione).
  const prevDimsRef = useRef<FieldDims | null>(null);
  useEffect(() => {
    const prev = prevDimsRef.current;
    prevDimsRef.current = dims;
    dimsRef.current = dims;
    if (!prev || (Math.abs(prev.w - dims.w) < 0.5 && Math.abs(prev.h - dims.h) < 0.5)) return;
    setPlayers(cur => rescalePoints(cur, prev, dims));
    setLines(cur => rescaleLines(cur, prev, dims));
    setFieldTexts(cur => rescalePoints(cur, prev, dims));
    setPreview(cur => cur ? rescaleLines([cur], prev, dims)[0] : cur);
    // Origine schermo del campo: cambia con la misura, rimisurala.
    fieldViewRef.current?.measure((_x, _y, _w, _h, px, py) => {
      fieldOrigin.current = { x: px, y: py };
    });
  }, [dims.w, dims.h]); // eslint-disable-line react-hooks/exhaustive-deps

  // Ritorno rete/focus: ritenta la coda offline degli schemi.
  useFocusEffect(useCallback(() => { flushSyncQueue().catch(() => {}); }, []));
  useEffect(() => {
    if (typeof window === "undefined" || !window.addEventListener) return;
    const retry = () => { flushSyncQueue().catch(() => {}); };
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, []);

  useEffect(() => {
    if (params.boardData) {
      try {
        const board: any = JSON.parse(decodeURIComponent(params.boardData as string));
        setFieldType(board.fieldType ?? "full");
        setFormation(board.formation ?? "4-3-3");
        // Riscala le coordinate salvate sul campo attuale e uniforma codici/colore per linea.
        const ft: FieldType = board.fieldType ?? "full";
        const src: FieldDims = {
          w: board.fieldW > 0 ? board.fieldW : INITIAL_DIMS.w,
          h: board.fieldH > 0 ? board.fieldH : (board.fieldW > 0 ? board.fieldW : INITIAL_DIMS.w) * FIELD_RATIOS[ft],
        };
        const dst = fitField(dimsRef.current.w + 32, dimsRef.current.h, ft);
        setPlayers(rescalePoints((board.players ?? []).map((pl: any) => {
          const label = normalizeLabel(pl.label ?? "");
          return { ...pl, label, x: pl.x ?? 0, y: pl.y ?? 0, color: pl.team === "home" ? colorForLabel(label) : pl.color };
        }), src, dst));
        setLines(rescaleLines(board.lines ?? [], src, dst));
        setFieldTexts(rescalePoints(board.fieldTexts ?? [], src, dst));
        // Le coordinate caricate sono già a misura dst: l'effetto resize deve
        // riscalare da dst alla misura reale, non dalla misura precedente.
        prevDimsRef.current = dst;
        dimsRef.current = dst;
        setCurrentBoardId(board.id);
        setCurrentBoardName(board.name);
        setBoardNotes(board.notes ?? "");
        setBoardCategory(board.category ?? undefined);
        setBoardFavorite(!!board.favorite);
        playerPRs.current = {};
        undoStack.current = [];
      } catch { /* ignore */ }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const changeFormation = (f: string) => {
    undoStack.current = [];
    setFormation(f);
    setPlayers(buildPlayers(f, dims));
    setLines([]);
    setPreview(null);
    playerPRs.current = {};
  };

  const changeField = (ft: FieldType) => {
    if (ft === fieldType) return;
    undoStack.current = [];
    setFieldType(ft);
    // Pedine e testi vengono riscalati in proporzione dall'effetto resize
    // (la nuova misura dipende da area e rapporto del nuovo tipo campo).
    setLines([]);
    setPreview(null);
    playerPRs.current = {};
  };

  const addHomePlayer = () => {
    pushUndo({ players: playersRef.current, lines: linesRef.current, fieldTexts: fieldTextsRef.current });
    const homeManual = playersRef.current.filter(p => p.team === "home" && p.color === HOME_MANUAL_COLOR).length;
    const newId = Date.now();
    const col = homeManual % 5;
    const row = Math.floor(homeManual / 5);
    setPlayers(prev => [...prev, {
      id: newId,
      x: dimsRef.current.w * (0.15 + col * 0.175),
      y: dimsRef.current.h * (0.75 - row * 0.18),
      label: "",
      color: HOME_MANUAL_COLOR,
      team: "home",
    }]);
  };

  const addAwayPlayer = () => {
    const awayCount = playersRef.current.filter(p => p.team === "away").length;
    if (awayCount >= 11) return; // max 11
    pushUndo({ players: playersRef.current, lines: linesRef.current, fieldTexts: fieldTextsRef.current });
    const newId = Date.now();
    // Griglia 6x2 nella zona alta del campo — non escono mai fuori
    const col = awayCount % 6;
    const row = Math.floor(awayCount / 6);
    setPlayers(prev => [...prev, {
      id: newId,
      x: dimsRef.current.w * (0.08 + col * 0.165),
      y: dimsRef.current.h * (0.12 + row * 0.10),
      label: "",
      color: AWAY_COLOR,
      team: "away",
    }]);
  };

  const addBall = () => {
    pushUndo({ players: playersRef.current, lines: linesRef.current, fieldTexts: fieldTextsRef.current });
    const newId = Date.now() + 1;
    setPlayers(prev => [...prev, { id: newId, x: dimsRef.current.w / 2, y: dimsRef.current.h * 0.50, label: "⚽", color: "#ffffff", team: "ball" }]);
  };

  const addFieldText = (text: string) => {
    if (!text.trim()) return;
    pushUndo({ players: playersRef.current, lines: linesRef.current, fieldTexts: fieldTextsRef.current });
    const newId = Date.now() + 2;
    setFieldTexts(prev => [...prev, { id: newId, x: dimsRef.current.w / 2, y: dimsRef.current.h * 0.50, text: text.trim() }]);
  };

  const getTextPR = useCallback((tid: number) => {
    if (!textPRs.current[tid]) {
      const dragStart = { nx: 0, ny: 0 };
      let longPressTimer: ReturnType<typeof setTimeout> | null = null;
      let moved = false;
      const clearLongPress = () => {
        if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = null; }
      };
      textPRs.current[tid] = PanResponder.create({
        onStartShouldSetPanResponder: () => drawModeRef.current === "move",
        onMoveShouldSetPanResponder: () => drawModeRef.current === "move",
        onStartShouldSetPanResponderCapture: () => drawModeRef.current === "move",
        onMoveShouldSetPanResponderCapture: () => drawModeRef.current === "move",
        onPanResponderTerminationRequest: () => false,
        onShouldBlockNativeResponder: () => true,
        onPanResponderGrant: () => {
          moved = false;
          const t = fieldTextsRef.current.find(t => t.id === tid);
          if (t) {
            dragStart.nx = normalizeCoord(t.x, dimsRef.current.w);
            dragStart.ny = normalizeCoord(t.y, dimsRef.current.h);
          }
          clearLongPress();
          longPressTimer = setTimeout(() => {
            const current = fieldTextsRef.current.find(t => t.id === tid);
            if (!moved && current) setEditingText({ id: current.id, text: current.text });
          }, 450);
        },
        onPanResponderMove: (_: GestureResponderEvent, g: PanResponderGestureState) => {
          if (Math.abs(g.dx) > 6 || Math.abs(g.dy) > 6) { moved = true; clearLongPress(); }
          const nx = dragCoord(dragStart.nx, g.dx, dimsRef.current.w, 0);
          const ny = dragCoord(dragStart.ny, g.dy, dimsRef.current.h, 0);
          setFieldTexts(prev => prev.map(t => t.id === tid ? { ...t, x: nx, y: ny } : t));
        },
        onPanResponderRelease: clearLongPress,
        onPanResponderTerminate: clearLongPress,
      });
    }
    return textPRs.current[tid];
  }, []);

  const getPlayerPR = useCallback((pid: number) => {
    if (!playerPRs.current[pid]) {
      let longPressTimer: ReturnType<typeof setTimeout> | null = null;
      let moved = false;
      const clearLongPress = () => {
        if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = null; }
      };
      const finishDrag = () => {
        clearLongPress();
        draggingId.current = null;
        setDraggingIdState(null);
      };
      playerPRs.current[pid] = PanResponder.create({
        onStartShouldSetPanResponder: () => drawModeRef.current === "move",
        onMoveShouldSetPanResponder: () => drawModeRef.current === "move",
        onStartShouldSetPanResponderCapture: () => drawModeRef.current === "move",
        onMoveShouldSetPanResponderCapture: () => drawModeRef.current === "move",
        onPanResponderTerminationRequest: () => false,
        onShouldBlockNativeResponder: () => true,
        onPanResponderGrant: () => {
          moved = false;
          draggingId.current = pid;
          setDraggingIdState(pid);
          const pl = playersRef.current.find(p => p.id === pid);
          if (pl) {
            dragStart.current = {
              nx: normalizeCoord(pl.x, dimsRef.current.w),
              ny: normalizeCoord(pl.y, dimsRef.current.h),
            };
            pushUndo({ players: playersRef.current, lines: linesRef.current, fieldTexts: fieldTextsRef.current });
          }
          clearLongPress();
          longPressTimer = setTimeout(() => {
            const current = playersRef.current.find(p => p.id === pid);
            if (!moved && current && current.team !== "ball") {
              setEditingPlayer({ id: current.id, label: current.label });
            }
          }, 450);
        },
        onPanResponderMove: (_: GestureResponderEvent, g: PanResponderGestureState) => {
          if (Math.abs(g.dx) > 6 || Math.abs(g.dy) > 6) { moved = true; clearLongPress(); }
          const nx = dragCoord(dragStart.current.nx, g.dx, dimsRef.current.w, 14);
          const ny = dragCoord(dragStart.current.ny, g.dy, dimsRef.current.h, 14);
          setPlayers(prev => prev.map(p => p.id === pid ? { ...p, x: nx, y: ny } : p));
        },
        onPanResponderRelease: finishDrag,
        onPanResponderTerminate: finishDrag,
      });
    }
    return playerPRs.current[pid];
  }, []);

  // pageX/Y (coordinate schermo) → coordinate locali del campo, usando
  // l'origine misurata e la misura attuale: corretto a ogni resize.
  const toFieldCoords = useCallback((pageX: number, pageY: number): { x: number; y: number } => {
    return {
      x: Math.max(0, Math.min(dimsRef.current.w, pageX - fieldOrigin.current.x)),
      y: Math.max(0, Math.min(dimsRef.current.h, pageY - fieldOrigin.current.y)),
    };
  }, []);

  const fieldPR = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => drawModeRef.current !== "move",
      onMoveShouldSetPanResponder: () => drawModeRef.current !== "move",
      onStartShouldSetPanResponderCapture: () => drawModeRef.current !== "move",
      onMoveShouldSetPanResponderCapture: () => drawModeRef.current !== "move",
      onShouldBlockNativeResponder: () => true,
      onPanResponderGrant: (e: GestureResponderEvent) => {
        const { pageX, pageY } = e.nativeEvent;
        const { x, y } = toFieldCoords(pageX, pageY);
        drawStartRef.current = {
          nx: normalizeCoord(x, dimsRef.current.w),
          ny: normalizeCoord(y, dimsRef.current.h),
        };
        const mode = drawModeRef.current as "arrow" | "line";
        setPreview({ x1: x, y1: y, x2: x, y2: y, type: mode });
      },
      onPanResponderMove: (e: GestureResponderEvent) => {
        if (!drawStartRef.current) return;
        const { pageX, pageY } = e.nativeEvent;
        const { x: x2, y: y2 } = toFieldCoords(pageX, pageY);
        const mode = drawModeRef.current as "arrow" | "line";
        setPreview({
          x1: drawStartRef.current.nx * dimsRef.current.w,
          y1: drawStartRef.current.ny * dimsRef.current.h,
          x2, y2, type: mode,
        });
      },
      onPanResponderRelease: (e: GestureResponderEvent) => {
        if (!drawStartRef.current) return;
        const { pageX, pageY } = e.nativeEvent;
        const { x: x2, y: y2 } = toFieldCoords(pageX, pageY);
        const dx = x2 - drawStartRef.current.nx * dimsRef.current.w;
        const dy = y2 - drawStartRef.current.ny * dimsRef.current.h;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist > 8) {
          const mode = drawModeRef.current as "arrow" | "line";
          const x1 = drawStartRef.current.nx * dimsRef.current.w;
          const y1 = drawStartRef.current.ny * dimsRef.current.h;
          pushUndo({ players: playersRef.current, lines: linesRef.current, fieldTexts: fieldTextsRef.current });
          setLines(prev => [...prev, { id: lineCounter.current++, x1, y1, x2, y2, type: mode }]);
        }
        drawStartRef.current = null;
        setPreview(null);
      },
      onPanResponderTerminate: () => {
        drawStartRef.current = null;
        setPreview(null);
      },
    })
  ).current;

  const renderField = () => {
    if (fieldType === "full") return <FieldFull fh={fh} fw={fw} />;
    if (fieldType === "half") return <FieldHalf fh={fh} fw={fw} />;
    return <FieldThreeQuarter fh={fh} fw={fw} />;
  };

  const generateSvgSnapshot = (): string => {
    const pW = 260;
    const pH = fieldType === "full" ? 380 : fieldType === "half" ? 210 : 290;
    const stripes = Array.from({ length: 10 }, (_, i) =>
      `<rect x="0" y="${i * pH / 10}" width="${pW}" height="${pH / 20}" fill="${i % 2 === 0 ? "#1a4a22" : "#1e5428"}" opacity="0.5"/>`
    ).join("");
    const lc = "rgba(255,255,255,0.45)";
    const fieldSvgLines = `
      <rect x="8" y="8" width="${pW - 16}" height="${pH - 16}" fill="none" stroke="${lc}" stroke-width="1.5" rx="3"/>
      ${fieldType !== "half" ? `<line x1="8" y1="${pH / 2}" x2="${pW - 8}" y2="${pH / 2}" stroke="${lc}" stroke-width="1.2"/>` : ""}
      <rect x="${pW * 0.21}" y="8" width="${pW * 0.58}" height="${pH * 0.16}" fill="none" stroke="${lc}" stroke-width="1.2"/>
      <rect x="${pW * 0.34}" y="8" width="${pW * 0.32}" height="${pH * 0.07}" fill="none" stroke="${lc}" stroke-width="1.2"/>
      ${fieldType !== "half" ? `
        <rect x="${pW * 0.21}" y="${pH - 8 - pH * 0.16}" width="${pW * 0.58}" height="${pH * 0.16}" fill="none" stroke="${lc}" stroke-width="1.2"/>
        <rect x="${pW * 0.34}" y="${pH - 8 - pH * 0.07}" width="${pW * 0.32}" height="${pH * 0.07}" fill="none" stroke="${lc}" stroke-width="1.2"/>
        <circle cx="${pW / 2}" cy="${pH / 2}" r="${pW * 0.13}" fill="none" stroke="${lc}" stroke-width="1.2"/>
      ` : ""}
    `;
    const scaleX = pW / fw;
    const scaleY = pH / fh;
    const playerTokens = players.map(p => {
      const px = p.x * scaleX; const py = p.y * scaleY;
      const isBall = p.team === "ball";
      const fill = isBall ? "rgba(255,255,255,0.3)" : p.color;
      const stroke = isBall ? "rgba(255,255,255,0.8)" : "rgba(255,255,255,0.6)";
      const labelText = p.label || (isBall ? "⚽" : "");
      return `<circle cx="${px}" cy="${py}" r="10" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>
        ${labelText ? `<text x="${px}" y="${py + 3.5}" text-anchor="middle" font-size="7" font-weight="900" fill="#fff">${labelText}</text>` : ""}`;
    }).join("");
    const lineTokens = lines.map(l => {
      const x1 = l.x1 * scaleX; const y1 = l.y1 * scaleY;
      const x2 = l.x2 * scaleX; const y2 = l.y2 * scaleY;
      const color = l.type === "arrow" ? "#ff6b6b" : "#f1c40f";
      const angle = Math.atan2(y2 - y1, x2 - x1);
      const L = 10; const spread = 0.42;
      const ax = x2 - L * Math.cos(angle - spread); const ay = y2 - L * Math.sin(angle - spread);
      const bx = x2 - L * Math.cos(angle + spread); const by = y2 - L * Math.sin(angle + spread);
      return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="2" stroke-dasharray="${l.type === "line" ? "6,4" : "none"}" opacity="0.9"/>
        ${l.type === "arrow" ? `<polygon points="${x2},${y2} ${ax},${ay} ${bx},${by}" fill="${color}" opacity="0.9"/>` : ""}`;
    }).join("");
    const textTokens = fieldTexts.map(ft => {
      const px = ft.x * scaleX; const py = ft.y * scaleY;
      return `<text x="${px}" y="${py}" font-size="9" font-weight="700" fill="#fff" stroke="rgba(0,0,0,0.6)" stroke-width="2">${ft.text}</text>`;
    }).join("");
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${pW}" height="${pH}" viewBox="0 0 ${pW} ${pH}"><rect x="0" y="0" width="${pW}" height="${pH}" fill="#1a4a22" rx="10"/>${stripes}${fieldSvgLines}${lineTokens}${playerTokens}${textTokens}</svg>`;
  };

  const handleSaveToLibrary = async () => {
    if (!libraryForm.name.trim()) return;
    setSavingLibrary(true);
    try {
      const svg = generateSvgSnapshot();
      await dbCreateExercise({
        name: libraryForm.name.trim(),
        category: libraryForm.category,
        description: libraryForm.description.trim() || `Schema tattico: ${libraryForm.name.trim()}`,
        duration: parseInt(libraryForm.duration) || 30,
        players: libraryForm.players ? parseInt(libraryForm.players) : null,
        intensity: libraryForm.intensity,
        materials: libraryForm.materials.trim() || null,
        isCustom: true,
        diagramImage: svg,
      });
      setSaveLibraryModalVisible(false);
      setLibraryForm({ name: "", category: "tattica", description: "", duration: "30", players: "", intensity: "media", materials: "" });
      router.replace("/(tabs)/library" as any);
    } catch {
      showAlert(t("Errore", "Error"), t("Impossibile salvare nella libreria.", "Could not save to library."));
    } finally {
      setSavingLibrary(false);
    }
  };

  const handleUseAsIllustration = () => {
    const svg = generateSvgSnapshot();
    setPendingDiagram(svg);
    router.replace("/(tabs)/library" as any);
  };

  const handleExportPdf = () => {
    const team = profile.activeTeam?.();
    exportSchemePdf(
      {
        teamName: team?.name || "MisterProLab",
        logoUrl: team?.logoUri,
        accentColor: team?.color ?? null,
        title: currentBoardName || t("Campo Tattico", "Tactical Board"),
      },
      {
        name: currentBoardName || t("Schema tattico", "Tactical scheme"),
        formation,
        fieldType,
        category: boardCategory ?? null,
        notes: boardNotes || null,
        players: players.map(pl => ({ x: pl.x, y: pl.y, label: pl.label, color: pl.color, team: pl.team })),
        lines: lines.map(l => ({ x1: l.x1, y1: l.y1, x2: l.x2, y2: l.y2, type: l.type })),
        fieldTexts: fieldTexts.map(ft => ({ x: ft.x, y: ft.y, text: ft.text })),
        fieldW: fw,
        fieldH: fh,
      }
    );
  };

  const handleSave = async (name: string) => {
    const scheme: TacticalScheme = {
      id: currentBoardId ?? `board_${Date.now()}`,
      clientId: currentBoardId && !/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(currentBoardId) ? currentBoardId : null,
      name: name.trim() || t("Schema senza nome", "Untitled scheme"),
      formation,
      fieldType,
      category: boardCategory,
      // Senza questo, risalvare uno schema preferito lo de-preferiva.
      favorite: boardFavorite,
      notes: boardNotes.trim() || undefined,
      players: players.map(pl => ({ ...pl })),
      lines: lines.map(l => ({ ...l })),
      fieldTexts: fieldTexts.map(ft => ({ ...ft })),
      fieldW: fw,
      fieldH: fh,
      savedAt: Date.now(),
    };
    const saved = await saveScheme(scheme);
    setCurrentBoardId(saved.id);
    setCurrentBoardName(saved.name);
    setSaveModalVisible(false);
    showToast(saved.syncError
      ? t(`Salvato solo sul dispositivo: ${saved.syncError}`, `Saved on device only: ${saved.syncError}`)
      : saved.pendingSync
        ? isSubscriptionExpired() ? t("Salvato solo sul dispositivo: rinnova per sincronizzare", "Saved on device only: renew to sync") : t(`Salvato sul dispositivo, si sincronizzerà appena torna la rete`, `Saved on device, will sync when back online`)
        : t(`Salvato sul server ✓ "${saved.name}"`, `Saved to server ✓ "${saved.name}"`));
  };

  return (
    <SafeAreaView style={s.safe} edges={["top", "left", "right"]}>
      {/* Save modal */}
      <Modal visible={saveModalVisible} transparent animationType="fade" onRequestClose={() => setSaveModalVisible(false)}>
        <View style={s.modalOverlay}>
          <View style={s.modalCard}>
            <Text style={s.modalTitle}>{t("Salva schema", "Save scheme")}</Text>
            <TextInput
              style={s.modalInput}
              value={saveName}
              onChangeText={setSaveName}
              placeholder={t("Nome schema...", "Scheme name...")}
              placeholderTextColor={c.textMuted}
              autoFocus
              onSubmitEditing={() => handleSave(saveName)}
            />
            <TextInput
              style={[s.modalInput, { height: 76, textAlignVertical: "top", marginTop: -8 }]}
              value={boardNotes}
              onChangeText={setBoardNotes}
              placeholder={t("Note sullo schema (opzionale): cosa vuoi ricordare, cosa guardare in partita...", "Scheme notes (optional)...")}
              placeholderTextColor={c.textMuted}
              multiline
            />
            <View style={s.modalBtns}>
              <TouchableOpacity style={s.modalBtnCancel} onPress={() => setSaveModalVisible(false)}>
                <Text style={s.modalBtnCancelTxt}>{t("Annulla", "Cancel")}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={s.modalBtnSave} onPress={() => handleSave(saveName)}>
                <Text style={s.modalBtnSaveTxt}>{t("Salva", "Save")}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal salva in libreria - bottom sheet */}
      <Modal visible={saveLibraryModalVisible} transparent animationType="slide" onRequestClose={() => setSaveLibraryModalVisible(false)}>
        <View style={{ flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.55)" }}>
          <View style={{ backgroundColor: c.bgCard, borderTopLeftRadius: 20, borderTopRightRadius: 20, borderTopWidth: 1, borderColor: c.border, maxHeight: "80%" }}>
            {/* Handle bar */}
            <View style={{ alignItems: "center", paddingTop: 10, paddingBottom: 4 }}>
              <View style={{ width: 36, height: 4, borderRadius: 2, backgroundColor: c.border }} />
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 }}>
              <Text style={{ fontSize: 15, fontWeight: "700", color: c.text, marginBottom: 10 }}>{t("Salva in Libreria", "Save to Library")}</Text>
              {/* Nome */}
              <TextInput
                style={[s.libInput]}
                value={libraryForm.name}
                onChangeText={v => setLibraryForm(f => ({ ...f, name: v }))}
                placeholder={t("Nome esercitazione...", "Exercise name...")}
                placeholderTextColor={c.textMuted}
                autoFocus
              />
              {/* Descrizione */}
              <TextInput
                style={[s.libInput, { height: 44, textAlignVertical: "top" }]}
                value={libraryForm.description}
                onChangeText={v => setLibraryForm(f => ({ ...f, description: v }))}
                placeholder={t("Descrizione (opzionale)", "Description (optional)")}
                placeholderTextColor={c.textMuted}
                multiline
              />
              {/* Durata + Giocatori */}
              <View style={{ flexDirection: "row", gap: 8 }}>
                <TextInput
                  style={[s.libInput, { flex: 1 }]}
                  value={libraryForm.duration}
                  onChangeText={v => setLibraryForm(f => ({ ...f, duration: v.replace(/[^0-9]/g,"") }))}
                  placeholder={t("Durata (min)", "Min")}
                  placeholderTextColor={c.textMuted}
                  keyboardType="numeric"
                />
                <TextInput
                  style={[s.libInput, { flex: 1 }]}
                  value={libraryForm.players}
                  onChangeText={v => setLibraryForm(f => ({ ...f, players: v.replace(/[^0-9]/g,"") }))}
                  placeholder={t("Giocatori", "Players")}
                  placeholderTextColor={c.textMuted}
                  keyboardType="numeric"
                />
              </View>
              {/* Materiali */}
              <TextInput
                style={[s.libInput]}
                value={libraryForm.materials}
                onChangeText={v => setLibraryForm(f => ({ ...f, materials: v }))}
                placeholder={t("Materiali (opzionale)", "Materials (optional)")}
                placeholderTextColor={c.textMuted}
              />
              {/* Categoria */}
              <Text style={{ fontSize: 11, fontWeight: "600", color: c.textMuted, marginBottom: 4 }}>{t("CATEGORIA", "CATEGORY")}</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ flexDirection: "row", gap: 6, marginBottom: 8 }}>
                {["riscaldamento","tecnica","tattica","atletico","partitella","calci_piazzati","portieri"].map(cat => (
                  <TouchableOpacity
                    key={cat}
                    style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 20, borderWidth: 1,
                      borderColor: libraryForm.category === cat ? c.primary : c.border,
                      backgroundColor: libraryForm.category === cat ? c.primary : "transparent" }}
                    onPress={() => setLibraryForm(f => ({ ...f, category: cat }))}
                  >
                    <Text style={{ fontSize: 11, fontWeight: "600", color: libraryForm.category === cat ? "#fff" : c.textMuted }}>{cat}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
              {/* Intensità */}
              <Text style={{ fontSize: 11, fontWeight: "600", color: c.textMuted, marginBottom: 4 }}>{t("INTENSITÀ", "INTENSITY")}</Text>
              <View style={{ flexDirection: "row", gap: 6, marginBottom: 12 }}>
                {["bassa","media","alta"].map(int => (
                  <TouchableOpacity
                    key={int}
                    style={{ flex: 1, alignItems: "center", paddingVertical: 6, borderRadius: 20, borderWidth: 1,
                      borderColor: libraryForm.intensity === int ? c.primary : c.border,
                      backgroundColor: libraryForm.intensity === int ? c.primary : "transparent" }}
                    onPress={() => setLibraryForm(f => ({ ...f, intensity: int }))}
                  >
                    <Text style={{ fontSize: 12, fontWeight: "600", color: libraryForm.intensity === int ? "#fff" : c.textMuted }}>{int}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              {/* Bottoni */}
              <View style={{ flexDirection: "row", gap: 10 }}>
                <TouchableOpacity
                  style={{ flex: 1, alignItems: "center", paddingVertical: 11, borderRadius: 12, borderWidth: 1, borderColor: c.border }}
                  onPress={() => setSaveLibraryModalVisible(false)}
                >
                  <Text style={{ fontSize: 14, fontWeight: "600", color: c.textMuted }}>{t("Annulla", "Cancel")}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={{ flex: 1, alignItems: "center", paddingVertical: 11, borderRadius: 12, backgroundColor: c.primary, opacity: (!libraryForm.name.trim() || savingLibrary) ? 0.4 : 1 }}
                  onPress={handleSaveToLibrary}
                  disabled={!libraryForm.name.trim() || savingLibrary}
                >
                  <Text style={{ fontSize: 14, fontWeight: "700", color: "#fff" }}>{t("Salva", "Save")}</Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Edit label pedina (long press) */}
      <Modal visible={!!editingPlayer} transparent animationType="fade" onRequestClose={() => setEditingPlayer(null)}>
        <View style={s.modalOverlay}>
          <View style={s.modalCard}>
            <Text style={s.modalTitle}>{t("Testo pedina", "Token label")}</Text>
            <TextInput
              style={s.modalInput}
              value={editingPlayer?.label ?? ""}
              onChangeText={(txt) => setEditingPlayer(prev => prev ? { ...prev, label: txt } : null)}
              placeholder={t("Es. 9, Totti, AT...", "E.g. 9, name, role...")}
              placeholderTextColor={c.textMuted}
              autoFocus
              maxLength={6}
              onSubmitEditing={() => {
                if (editingPlayer) {
                  setPlayers(prev => prev.map(p => p.id === editingPlayer.id ? { ...p, label: editingPlayer.label } : p));
                  setEditingPlayer(null);
                }
              }}
            />
            <View style={s.modalBtns}>
              <TouchableOpacity style={s.modalBtnCancel} onPress={() => setEditingPlayer(null)}>
                <Text style={s.modalBtnCancelTxt}>{t("Annulla", "Cancel")}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={s.modalBtnSave} onPress={() => {
                if (editingPlayer) {
                  setPlayers(prev => prev.map(p => p.id === editingPlayer.id ? { ...p, label: editingPlayer.label } : p));
                  setEditingPlayer(null);
                }
              }}>
                <Text style={s.modalBtnSaveTxt}>{t("OK", "OK")}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal aggiungi testo libero */}
      <Modal visible={addingText} transparent animationType="fade" onRequestClose={() => setAddingText(false)}>
        <View style={s.modalOverlay}>
          <View style={s.modalCard}>
            <Text style={s.modalTitle}>{t("Aggiungi testo al campo", "Add field text")}</Text>
            <TextInput
              style={s.modalInput}
              value={newTextValue}
              onChangeText={setNewTextValue}
              placeholder={t("Es. Corner, Pressing, Zona...", "E.g. Corner, Press, Zone...")}
              placeholderTextColor={c.textMuted}
              autoFocus
              maxLength={30}
              onSubmitEditing={() => { addFieldText(newTextValue); setAddingText(false); }}
            />
            <View style={s.modalBtns}>
              <TouchableOpacity style={s.modalBtnCancel} onPress={() => setAddingText(false)}>
                <Text style={s.modalBtnCancelTxt}>{t("Annulla", "Cancel")}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={s.modalBtnSave} onPress={() => { addFieldText(newTextValue); setAddingText(false); }}>
                <Text style={s.modalBtnSaveTxt}>{t("Aggiungi", "Add")}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal modifica/elimina testo libero */}
      <Modal visible={!!editingText} transparent animationType="fade" onRequestClose={() => setEditingText(null)}>
        <View style={s.modalOverlay}>
          <View style={s.modalCard}>
            <Text style={s.modalTitle}>{t("Modifica testo", "Edit text")}</Text>
            <TextInput
              style={s.modalInput}
              value={editingText?.text ?? ""}
              onChangeText={(txt) => setEditingText(prev => prev ? { ...prev, text: txt } : null)}
              placeholderTextColor={c.textMuted}
              autoFocus
              maxLength={30}
              onSubmitEditing={() => {
                if (editingText) {
                  if (!editingText.text.trim()) {
                    setFieldTexts(prev => prev.filter(t => t.id !== editingText.id));
                  } else {
                    setFieldTexts(prev => prev.map(t => t.id === editingText.id ? { ...t, text: editingText.text } : t));
                  }
                  setEditingText(null);
                }
              }}
            />
            <View style={s.modalBtns}>
              <TouchableOpacity style={[s.modalBtnCancel, { flex: 1 }]} onPress={() => {
                if (editingText) setFieldTexts(prev => prev.filter(t => t.id !== editingText.id));
                setEditingText(null);
              }}>
                <Text style={[s.modalBtnCancelTxt, { color: "#e74c3c" }]}>{t("Elimina", "Delete")}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={s.modalBtnSave} onPress={() => {
                if (editingText) {
                  if (!editingText.text.trim()) {
                    setFieldTexts(prev => prev.filter(t => t.id !== editingText.id));
                  } else {
                    setFieldTexts(prev => prev.map(t => t.id === editingText.id ? { ...t, text: editingText.text } : t));
                  }
                  setEditingText(null);
                }
              }}>
                <Text style={s.modalBtnSaveTxt}>{t("OK", "OK")}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Top bar: titolo su una riga, azioni secondarie nel menu ⋯ */}
      <View style={s.topBar}>
        <TouchableOpacity onPress={goBack} style={s.back} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <ArrowLeft color={c.text} size={22} />
        </TouchableOpacity>
        <Text style={s.title} numberOfLines={1}>{currentBoardName || t("Campo Tattico", "Tactical Board")}</Text>
        <View style={s.topActions}>
          {isIllustrationMode ? (
            <TouchableOpacity style={[s.iconBtn, { backgroundColor: c.primary, borderColor: c.primary }]} onPress={handleUseAsIllustration} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityLabel={t("Usa come illustrazione", "Use as illustration")}>
              <ImageSquare color="#fff" size={18} />
            </TouchableOpacity>
          ) : (
            <TouchableOpacity style={[s.iconBtn, { backgroundColor: c.primary, borderColor: c.primary }]} onPress={() => { setSaveName(currentBoardName || ""); setSaveModalVisible(true); }} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityLabel={t("Salva schema", "Save scheme")}>
              <FloppyDisk color="#fff" size={18} />
            </TouchableOpacity>
          )}
          <TouchableOpacity style={s.iconBtn} onPress={() => setMenuOpen(true)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityLabel={t("Altre azioni", "More actions")}>
            <DotsThreeVertical color={c.text} size={20} weight="bold" />
          </TouchableOpacity>
        </View>
      </View>

      {/* Menu azioni secondarie con etichette */}
      <Modal visible={menuOpen} transparent animationType="fade" onRequestClose={() => setMenuOpen(false)}>
        <TouchableOpacity style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.55)", justifyContent: "flex-end" }} activeOpacity={1} onPress={() => setMenuOpen(false)}>
          <View style={{ backgroundColor: c.bgCard, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 16, paddingBottom: 28 }}>
            <Text style={{ fontSize: 15, fontWeight: "800", color: c.text, marginBottom: 8 }}>{t("Azioni", "Actions")}</Text>
            {[
              { label: t("Annulla ultima azione", "Undo last action"), icon: <ArrowCounterClockwise color={c.textMuted} size={19} />, fn: () => { setMenuOpen(false); undo(); } },
              { label: t("Pulisci campo", "Clear pitch"), icon: <Eraser color={c.textMuted} size={19} />, fn: () => { setMenuOpen(false); pushUndo({ players: playersRef.current, lines: linesRef.current, fieldTexts: fieldTextsRef.current }); setLines([]); setPlayers(buildPlayers(formation, dims)); setFieldTexts([]); playerPRs.current = {}; textPRs.current = {}; } },
              { label: t("Libreria schemi (server)", "Scheme library (server)"), icon: <FolderOpen color={c.textMuted} size={19} />, fn: () => { setMenuOpen(false); router.push({ pathname: "/tactical-library", params: { from: "tactical" } } as any); } },
              { label: t("PDF di questo schema", "PDF of this scheme"), icon: <FilePdf color="#D4AF37" size={19} weight="fill" />, fn: () => { setMenuOpen(false); handleExportPdf(); } },
              { label: t("Libro schemi PDF (tutti gli schemi)", "Scheme book PDF (all schemes)"), icon: <BookOpen color="#D4AF37" size={19} weight="fill" />, fn: () => { setMenuOpen(false); router.push({ pathname: "/tactical-library", params: { from: "tactical", select: "1" } } as any); } },
              { label: t("Salva come esercizio in libreria", "Save as exercise to library"), icon: <BookmarkSimple color="#52b788" size={19} />, fn: () => { setMenuOpen(false); setSaveLibraryModalVisible(true); } },
            ].map((item, i) => (
              <TouchableOpacity key={i} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 13, borderTopWidth: 1, borderTopColor: c.border }} onPress={item.fn}>
                {item.icon}
                <Text style={{ fontSize: 14, fontWeight: "600", color: c.text }}>{item.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Field type selector */}
      <View style={s.fieldTypeRow}>
        {(["full", "half", "threequarter"] as FieldType[]).map(ft => (
          <TouchableOpacity key={ft} style={[s.ftChip, fieldType === ft && s.ftChipActive]} onPress={() => changeField(ft)} activeOpacity={0.8}>
            <Text style={[s.ftText, fieldType === ft && s.ftTextActive]}>
              {ft === "full" ? t("Intero", "Full") : ft === "half" ? t("Metà", "Half") : t("¾ Campo", "¾ Field")}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* Formation selector */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.formRow} style={s.formScroll}>
        {Object.keys(FORMATIONS).map(f => (
          <TouchableOpacity key={f} style={[s.formChip, formation === f && s.formChipActive]} onPress={() => changeFormation(f)} activeOpacity={0.8}>
            <Text style={[s.formText, formation === f && s.formTextActive]}>{f}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {/* Toolbar: icona + etichetta sotto, sempre leggibile */}
      <View style={s.toolbar}>
        <TouchableOpacity style={[s.toolBtn, drawMode === "move" && s.toolBtnMove]} onPress={() => setDrawMode("move")} activeOpacity={0.8}>
          <Cursor color={drawMode === "move" ? "#fff" : c.textMuted} size={17} />
          <Text style={[s.toolTxt, drawMode === "move" && { color: "#fff" }]}>{t("Muovi", "Move")}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[s.toolBtn, drawMode === "arrow" && s.toolBtnArrow]} onPress={() => setDrawMode(drawMode === "arrow" ? "move" : "arrow")} activeOpacity={0.8}>
          <ArrowRight color={drawMode === "arrow" ? "#fff" : c.textMuted} size={17} />
          <Text style={[s.toolTxt, drawMode === "arrow" && { color: "#fff" }]}>{t("Freccia", "Arrow")}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[s.toolBtn, drawMode === "line" && s.toolBtnLine]} onPress={() => setDrawMode(drawMode === "line" ? "move" : "line")} activeOpacity={0.8}>
          <Minus color={drawMode === "line" ? "#fff" : c.textMuted} size={17} />
          <Text style={[s.toolTxt, drawMode === "line" && { color: "#fff" }]}>{t("Linea", "Line")}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[s.toolBtn, { borderColor: "#ffffff66" }]} onPress={addBall} activeOpacity={0.8}>
          <Text style={{ fontSize: 16 }}>⚽</Text>
          <Text style={s.toolTxt}>{t("Pallone", "Ball")}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[s.toolBtn, { borderColor: HOME_MANUAL_COLOR }]} onPress={addHomePlayer} activeOpacity={0.8}>
          <Text style={{ color: HOME_MANUAL_COLOR, fontSize: 15, fontWeight: "900" }}>+</Text>
          <Text style={[s.toolTxt, { color: HOME_MANUAL_COLOR }]}>{t("Casa", "Home")}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[s.toolBtn, { borderColor: AWAY_COLOR }]} onPress={addAwayPlayer} activeOpacity={0.8}>
          <Text style={{ color: AWAY_COLOR, fontSize: 15, fontWeight: "900" }}>+</Text>
          <Text style={[s.toolTxt, { color: AWAY_COLOR }]}>{t("Avversari", "Away")}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[s.toolBtn, { borderColor: "#D4AF37", backgroundColor: "#1a3a2a" }]} onPress={() => { setNewTextValue(""); setAddingText(true); }} activeOpacity={0.8}>
          <Text style={{ color: "#D4AF37", fontSize: 15, fontWeight: "900" }}>T</Text>
          <Text style={[s.toolTxt, { color: "#D4AF37" }]}>{t("Testo", "Text")}</Text>
        </TouchableOpacity>
      </View>

      {/* Field — fixed, no scroll, scales to fit available height */}
      <View
        style={s.fieldArea}
        onLayout={(e: LayoutChangeEvent) => {
          setFieldAreaWidth(e.nativeEvent.layout.width);
          setFieldAreaHeight(e.nativeEvent.layout.height);
        }}
      >
        {fieldAreaHeight > 0 && (
          <View style={[s.fieldScaler, { width: fw, height: fh }]}>
            <View
              ref={fieldViewRef}
              style={[s.field, { width: fw, height: fh }]}
              onLayout={() => {
                fieldViewRef.current?.measure((_x, _y, _w, _h, px, py) => {
                  fieldOrigin.current = { x: px, y: py };
                });
              }}
              {...(drawMode !== "move" ? fieldPR.panHandlers : {})}
            >
              <Svg width={fw} height={fh} style={StyleSheet.absoluteFill} pointerEvents="none">
                {renderField()}
                <DrawnLines lines={lines} preview={preview} />
              </Svg>
              {players.map(p => {
                const pr = getPlayerPR(p.id);
                const isDragging = draggingIdState === p.id;
                const isBall = p.team === "ball";
                const isAway = p.team === "away";
                return (
                  // View, non Pressable: Pressable sovrascrive gli handler responder
                  // del PanResponder e impedisce il trascinamento su web/touch.
                  <View
                    key={p.id}
                    accessibilityRole="button"
                    accessibilityLabel={isBall ? t("Pallone", "Ball") : p.label || t("Giocatore", "Player")}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    style={[
                      s.token,
                      isBall && s.tokenBall,
                      {
                        left: p.x - 14,
                        top: p.y - 14,
                        backgroundColor: isBall ? "rgba(255,255,255,0.15)" : p.color,
                        borderColor: isDragging ? "#fff" : isBall ? "rgba(255,255,255,0.8)" : "rgba(255,255,255,0.5)",
                        borderWidth: isDragging ? 2.5 : isBall ? 2 : 1.5,
                        borderStyle: "solid",
                        zIndex: isDragging ? 999 : isBall ? 50 : 10,
                        opacity: isDragging ? 0.85 : 1,
                        transform: [{ scale: isDragging ? 1.12 : 1 }],
                      },
                    ]}
                    {...pr.panHandlers}
                  >
                    {(p.label !== "") && (
                      <Text pointerEvents="none" style={[s.tokenLabel, isBall && { fontSize: 18 }]}>{p.label}</Text>
                    )}
                  </View>
                );
              })}
              {/* Testi liberi sul campo */}
              {fieldTexts.map(ft => {
                const pr = getTextPR(ft.id);
                return (
                  <View
                    key={ft.id}
                    accessibilityRole="button"
                    accessibilityLabel={ft.text}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    style={{
                      position: "absolute",
                      left: ft.x,
                      top: ft.y,
                      zIndex: 100,
                      // @ts-ignore proprietà web: il drag non deve far scorrere la pagina
                      touchAction: "none", cursor: "grab", userSelect: "none",
                    }}
                    {...pr.panHandlers}
                  >
                    <Text pointerEvents="none" style={{
                      color: "#fff",
                      fontSize: 11,
                      fontWeight: "700",
                      backgroundColor: "rgba(0,0,0,0.55)",
                      paddingHorizontal: 5,
                      paddingVertical: 2,
                      borderRadius: 4,
                      overflow: "hidden",
                    }}>{ft.text}</Text>
                  </View>
                );
              })}
            </View>
          </View>
        )}
      </View>

      {/* Legend */}
      <View style={s.legend}>
        {[
          { color: LINE_COLORS.gk,  label: t("Portiere", "Goalkeeper") },
          { color: LINE_COLORS.def, label: t("Difesa", "Defense") },
          { color: LINE_COLORS.mid, label: t("Centrocampo", "Midfield") },
          { color: LINE_COLORS.att, label: t("Attacco", "Attack") },
          { color: AWAY_COLOR,      label: t("Avversari", "Away") },
        ].map((item, i) => (
          <View key={i} style={s.legendItem}>
            <View style={[s.legendDot, { backgroundColor: item.color }]} />
            <Text style={s.legendTxt}>{item.label}</Text>
          </View>
        ))}
      </View>
    </SafeAreaView>
  );
}

function mkStyles(c: ThemeColors) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: c.bg },
    topBar: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingTop: 4, paddingBottom: 8, gap: 10 },
    back: { padding: 4 },
    title: { flex: 1, fontSize: 18, fontWeight: "800", color: c.text },
    topActions: { flexDirection: "row", gap: 8 },
    iconBtn: { padding: 8, backgroundColor: c.bgCard, borderRadius: 10, borderWidth: 1, borderColor: c.border },

    fieldTypeRow: { flexDirection: "row", gap: 8, paddingHorizontal: 16, paddingBottom: 6 },
    ftChip: { flex: 1, alignItems: "center", paddingVertical: 7, borderRadius: 10, borderWidth: 1, borderColor: c.border, backgroundColor: c.bgCard },
    // Field chip active keeps hardcoded green — it's a pitch color not a UI theme color
    ftChipActive: { backgroundColor: "#2d6a4f", borderColor: "#52b788" },
    ftText: { fontSize: 11, fontWeight: "600", color: c.textMuted },
    ftTextActive: { color: "#b7e4c7" },

    formScroll: { flexGrow: 0 },
    formRow: { flexDirection: "row", gap: 8, paddingHorizontal: 16, paddingBottom: 6 },
    formChip: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 20, borderWidth: 1, borderColor: c.border, backgroundColor: c.bgCard },
    formChipActive: { backgroundColor: c.primary + "25", borderColor: c.primary },
    formText: { fontSize: 12, fontWeight: "600", color: c.textMuted },
    formTextActive: { color: c.primary },

    toolbar: { flexDirection: "row", alignItems: "stretch", gap: 5, paddingHorizontal: 12, paddingBottom: 8 },
    toolBtn: { flex: 1, flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 2, paddingHorizontal: 4, paddingVertical: 7, borderRadius: 12, borderWidth: 1, borderColor: c.border, backgroundColor: c.bgCard, minHeight: 48 },
    toolBtnMove: { backgroundColor: c.primary, borderColor: c.primary },
    toolBtnArrow: { backgroundColor: "#c0392b", borderColor: "#c0392b" },
    toolBtnLine: { backgroundColor: "#b7950b", borderColor: "#b7950b" },
    toolTxt: { fontSize: 9.5, color: c.textMuted, fontWeight: "700", textAlign: "center" },

    fieldArea: { flex: 1, alignItems: "center", justifyContent: "center", overflow: "hidden" },
    fieldScaler: { alignSelf: "center" },
    field: { position: "relative", borderRadius: 12, overflow: "hidden" },

    token: {
      position: "absolute", width: 28, height: 28, borderRadius: 14,
      alignItems: "center", justifyContent: "center",
      // @ts-ignore proprietà web: il drag non deve far scorrere la pagina
      touchAction: "none", cursor: "grab", userSelect: "none",
      elevation: 6,
      shadowColor: "#000", shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.5, shadowRadius: 4,
    },
    tokenBall: { width: 28, height: 28, borderRadius: 14 },
    tokenLabel: { fontSize: 6, fontWeight: "900", color: "white", textAlign: "center" },

    legend: { flexDirection: "row", justifyContent: "center", gap: 10, paddingHorizontal: 16, paddingVertical: 8, flexWrap: "wrap" },
    legendItem: { flexDirection: "row", alignItems: "center", gap: 3 },
    legendDot: { width: 9, height: 9, borderRadius: 5 },
    legendTxt: { fontSize: 10, color: c.textMuted, fontWeight: "600" },

    modalOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "center", alignItems: "center", padding: 32 },
    modalCard: { width: "100%", backgroundColor: c.bgCard, borderRadius: 18, padding: 24, borderWidth: 1, borderColor: c.border },
    modalTitle: { fontSize: 18, fontWeight: "700", color: c.text, marginBottom: 16 },
    modalInput: { backgroundColor: c.bg, borderWidth: 1.5, borderColor: c.border, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, color: c.text, marginBottom: 20 },
    libInput: { backgroundColor: c.bg, borderWidth: 1.5, borderColor: c.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9, fontSize: 14, color: c.text, marginBottom: 8 },
    modalBtns: { flexDirection: "row", gap: 10 },
    modalBtnCancel: { flex: 1, alignItems: "center", paddingVertical: 13, borderRadius: 12, borderWidth: 1, borderColor: c.border },
    modalBtnCancelTxt: { fontSize: 15, fontWeight: "600", color: c.textMuted },
    modalBtnSave: { flex: 1, alignItems: "center", paddingVertical: 13, borderRadius: 12, backgroundColor: c.primary },
    modalBtnSaveTxt: { fontSize: 15, fontWeight: "700", color: "#fff" },
  });
}
