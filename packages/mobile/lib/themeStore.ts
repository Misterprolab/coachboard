import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';

export type ThemeId = 'green' | 'dark' | 'light' | 'custom';

export interface ThemeColors {
  bg: string;
  bgCard: string;
  bgCardAlt: string;
  surface2: string;
  bgInput: string;
  primary: string;
  primaryDark: string;
  accent: string;
  accentDark: string;
  white: string;
  text: string;
  textMuted: string;
  textDim: string;
  border: string;
  danger: string;
  dangerLight: string;
  // category colors — fixed
  riscaldamento: string;
  tecnica: string;
  tattica: string;
  atletico: string;
  partitella: string;
  calci_piazzati: string;
  portieri: string;
}

// ── Palette presets ──────────────────────────────────────────────────────────

export const PRESET_GREEN: ThemeColors = {
  bg: '#0d1f13',
  bgCard: '#1a2e1e',
  bgCardAlt: '#1f3a24',
  surface2: '#24402a',
  bgInput: '#122619',
  primary: '#2ecc71',
  primaryDark: '#27ae60',
  accent: '#f1c40f',
  accentDark: '#d4ac0d',
  white: '#ffffff',
  text: '#e8f5e9',
  textMuted: '#8fbc8f',
  textDim: '#7fb069',
  border: '#2d4a32',
  danger: '#e74c3c',
  dangerLight: '#ff6b6b',
  riscaldamento: '#e67e22',
  tecnica: '#3498db',
  tattica: '#9b59b6',
  atletico: '#e74c3c',
  partitella: '#2ecc71',
  calci_piazzati: '#f1c40f',
  portieri: '#1abc9c',
};

export const PRESET_DARK: ThemeColors = {
  bg: '#0a0a0a',
  bgCard: '#1a1a1a',
  bgCardAlt: '#222222',
  surface2: '#2a2a2a',
  bgInput: '#141414',
  primary: '#e0e0e0',
  primaryDark: '#bdbdbd',
  accent: '#f1c40f',
  accentDark: '#d4ac0d',
  white: '#ffffff',
  text: '#f0f0f0',
  textMuted: '#888888',
  textDim: '#8a8a8a',
  border: '#2a2a2a',
  danger: '#e74c3c',
  dangerLight: '#ff6b6b',
  riscaldamento: '#e67e22',
  tecnica: '#3498db',
  tattica: '#9b59b6',
  atletico: '#e74c3c',
  partitella: '#2ecc71',
  calci_piazzati: '#f1c40f',
  portieri: '#1abc9c',
};

export const PRESET_LIGHT: ThemeColors = {
  bg: '#f4f6f8',
  bgCard: '#ffffff',
  bgCardAlt: '#eef1f4',
  surface2: '#e4e9ee',
  bgInput: '#ffffff',
  primary: '#1a8a4a',
  primaryDark: '#136e3a',
  accent: '#d4a017',
  accentDark: '#b8870e',
  white: '#ffffff',
  text: '#1a1a1a',
  textMuted: '#555555',
  textDim: '#5f6b7a',
  border: '#dde1e7',
  danger: '#c0392b',
  dangerLight: '#e74c3c',
  riscaldamento: '#e67e22',
  tecnica: '#2980b9',
  tattica: '#8e44ad',
  atletico: '#c0392b',
  partitella: '#27ae60',
  calci_piazzati: '#d4a017',
  portieri: '#16a085',
};

// Build a custom theme from two brand colors
export function buildCustomTheme(primary: string, accent: string): ThemeColors {
  // Derive bg/card from primary (darkened)
  const bg = blendWithBlack(primary, 0.85);
  const bgCard = blendWithBlack(primary, 0.75);
  const bgCardAlt = blendWithBlack(primary, 0.70);
  const border = blendWithBlack(primary, 0.55);
  const text = isLight(bg) ? '#1a1a1a' : '#f0f0f0';
  const textMuted = isLight(bg) ? '#555555' : '#aaaaaa';
  const textDim = isLight(bg) ? '#999999' : '#666666';
  const primaryDark = blendWithBlack(primary, 0.15);
  const accentDark = blendWithBlack(accent, 0.15);

  return {
    bg, bgCard, bgCardAlt,
    surface2: blendWithBlack(primary, 0.65),
    bgInput: blendWithBlack(primary, 0.80),
    primary, primaryDark,
    accent, accentDark,
    white: '#ffffff',
    text, textMuted, textDim, border,
    danger: '#e74c3c',
    dangerLight: '#ff6b6b',
    riscaldamento: '#e67e22',
    tecnica: '#3498db',
    tattica: '#9b59b6',
    atletico: '#e74c3c',
    partitella: primary,
    calci_piazzati: accent,
    portieri: '#1abc9c',
  };
}

// ── Color math helpers ───────────────────────────────────────────────────────

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex(r: number, g: number, b: number): string {
  return '#' + [r, g, b].map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
}

function blendWithBlack(hex: string, darkness: number): string {
  try {
    const [r, g, b] = hexToRgb(hex);
    return rgbToHex(r * (1 - darkness), g * (1 - darkness), b * (1 - darkness));
  } catch { return '#111111'; }
}

function isLight(hex: string): boolean {
  try {
    const [r, g, b] = hexToRgb(hex);
    return (r * 299 + g * 587 + b * 114) / 1000 > 128;
  } catch { return false; }
}

// ── Store ────────────────────────────────────────────────────────────────────

export interface ThemeChoice { themeId: ThemeId; customPrimary: string; customAccent: string; updatedAt: number }

// Vince la scelta più recente; a parità (o timestamp assenti) vince il locale,
// così un salvataggio server in ritardo non fa "cambiare tema da solo" l'app.
export function chooseTheme(local: ThemeChoice | null, server: ThemeChoice | null): ThemeChoice | null {
  if (!local) return server;
  if (!server) return local;
  return server.updatedAt > local.updatedAt ? server : local;
}

interface ThemeStore {
  themeId: ThemeId;
  customPrimary: string;
  customAccent: string;
  updatedAt: number;
  colors: ThemeColors;

  setTheme: (id: ThemeId) => void;
  setCustomColors: (primary: string, accent: string) => void;

  load: () => Promise<void>;
  _persist: () => Promise<void>;
}

function themeStorageKey(): string {
  try {
    const email = localStorage.getItem('cb_auth_email') ?? 'default';
    return `misterprolab_theme_v1_${email}`;
  } catch { return 'misterprolab_theme_v1'; }
}

function resolveColors(id: ThemeId, customPrimary: string, customAccent: string): ThemeColors {
  switch (id) {
    case 'dark': return PRESET_DARK;
    case 'light': return PRESET_LIGHT;
    case 'custom': return buildCustomTheme(customPrimary, customAccent);
    default: return PRESET_GREEN;
  }
}

// Default per chi non ha mai scelto un tema: Chiaro (bianco, pulito).
// Il verde MisterProLab resta disponibile come scelta esplicita.
export const DEFAULT_THEME_ID: ThemeId = 'light';

async function serverPersistTheme(choice: ThemeChoice) {
  try {
    const { apiPut } = await import('./authStore');
    await apiPut('/profile', { themeId: choice.themeId, themeCustomPrimary: choice.customPrimary, themeCustomAccent: choice.customAccent, themeUpdatedAt: choice.updatedAt });
  } catch (_) {}
}

function readLocalThemeSync(): ThemeChoice | null {
  try {
    const raw = localStorage.getItem(themeStorageKey());
    if (!raw) return null;
    const d = JSON.parse(raw);
    if (!d.themeId) return null;
    return { themeId: d.themeId, customPrimary: d.customPrimary ?? '#e63946', customAccent: d.customAccent ?? '#f1c40f', updatedAt: d.updatedAt ?? 0 };
  } catch { return null; }
}

// Tema locale applicato già al primo render: niente flash Chiaro→tema scelto.
const initialLocalTheme = readLocalThemeSync();

export const useTheme = create<ThemeStore>((set, get) => ({
  themeId: initialLocalTheme?.themeId ?? DEFAULT_THEME_ID,
  customPrimary: initialLocalTheme?.customPrimary ?? '#e63946',
  customAccent: initialLocalTheme?.customAccent ?? '#f1c40f',
  updatedAt: initialLocalTheme?.updatedAt ?? 0,
  colors: initialLocalTheme ? resolveColors(initialLocalTheme.themeId, initialLocalTheme.customPrimary, initialLocalTheme.customAccent) : PRESET_LIGHT,

  setTheme: (id) => {
    const { customPrimary, customAccent } = get();
    set({ themeId: id, updatedAt: Date.now(), colors: resolveColors(id, customPrimary, customAccent) });
    get()._persist();
  },

  setCustomColors: (primary, accent) => {
    set({ customPrimary: primary, customAccent: accent, updatedAt: Date.now(), colors: buildCustomTheme(primary, accent) });
    get()._persist();
  },

  load: async () => {
    try {
      // 1) Locale subito (già applicato al primo render su web)
      let local: ThemeChoice | null = readLocalThemeSync();
      if (!local) {
        try {
          const raw = await AsyncStorage.getItem(themeStorageKey());
          if (raw) { const d = JSON.parse(raw); if (d.themeId) local = { themeId: d.themeId, customPrimary: d.customPrimary ?? '#e63946', customAccent: d.customAccent ?? '#f1c40f', updatedAt: d.updatedAt ?? 0 }; }
        } catch (_) {}
      }
      if (local) set({ themeId: local.themeId, customPrimary: local.customPrimary, customAccent: local.customAccent, updatedAt: local.updatedAt, colors: resolveColors(local.themeId, local.customPrimary, local.customAccent) });
      // 2) Server: vince solo se più recente del locale
      let server: ThemeChoice | null = null;
      try {
        const { apiGet } = await import('./authStore');
        const p = await apiGet('/profile');
        if (p && p.themeId) server = { themeId: p.themeId as ThemeId, customPrimary: p.themeCustomPrimary ?? '#e63946', customAccent: p.themeCustomAccent ?? '#f1c40f', updatedAt: p.themeUpdatedAt ?? 0 };
      } catch (_) {}
      const winner = chooseTheme(local, server);
      if (!winner) { set({ themeId: DEFAULT_THEME_ID, customPrimary: '#e63946', customAccent: '#f1c40f', updatedAt: 0, colors: PRESET_LIGHT }); return; }
      set({ themeId: winner.themeId, customPrimary: winner.customPrimary, customAccent: winner.customAccent, updatedAt: winner.updatedAt, colors: resolveColors(winner.themeId, winner.customPrimary, winner.customAccent) });
      try { await AsyncStorage.setItem(themeStorageKey(), JSON.stringify(winner)); } catch (_) {}
      if (winner === local && local && (!server || server.themeId !== local.themeId || server.updatedAt < local.updatedAt)) serverPersistTheme(local);
    } catch (_) {}
  },

  _persist: async () => {
    try {
      const key = themeStorageKey();
      const { themeId, customPrimary, customAccent, updatedAt } = get();
      const choice: ThemeChoice = { themeId, customPrimary, customAccent, updatedAt };
      await AsyncStorage.setItem(key, JSON.stringify(choice));
      serverPersistTheme(choice);
    } catch (_) {}
  },
}));
