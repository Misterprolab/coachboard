import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

export interface TeamProfile {
  id: string;
  name: string;
  season: string;
  logoUri: string | null;
  color?: string | null; // colore squadra (accenti app + PDF), hex #RRGGBB
}

export const DEFAULT_TEAM_COLOR = '#0E5A3C';

// Variante leggibile del colore squadra su sfondo chiaro (PDF/testi):
// se il colore è troppo chiaro viene scurito finché resta leggibile.
export function readableOnLight(hex: string | null | undefined): string {
  if (!hex || !/^#[0-9a-fA-F]{6}$/.test(hex)) return DEFAULT_TEAM_COLOR;
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const lum = () => {
    const f = (c: number) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  let guard = 0;
  while (lum() > 0.18 && guard++ < 12) { r *= 0.82; g *= 0.82; b *= 0.82; }
  return '#' + [r, g, b].map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
}

export interface CoachProfile {
  firstName: string;
  lastName: string;
  nickname: string;
}

interface ProfileStore {
  coach: CoachProfile;
  teams: TeamProfile[];
  activeTeamId: string | null;
  personalizeHintSeenAt: number | null;
  markPersonalizeHintSeen: () => void;
  activeTeamColor: () => string;

  setCoach: (c: Partial<CoachProfile>) => Promise<boolean>;
  addTeam: (t: TeamProfile) => void;
  updateTeam: (id: string, t: Partial<TeamProfile>) => void;
  removeTeam: (id: string) => void;
  setActiveTeam: (id: string | null) => void;

  displayName: () => string;
  activeTeam: () => TeamProfile | null;

  load: () => Promise<void>;
  save: () => Promise<boolean>;
}

const BASE_KEY = 'misterprolab_profile_v2';

function storageKey(): string {
  // Per-user key — uses email stored by authStore
  try {
    const email = localStorage.getItem('cb_auth_email') ?? 'default';
    return `${BASE_KEY}_${email}`;
  } catch { return BASE_KEY; }
}

function toApiProfile(coach: CoachProfile, teams: TeamProfile[], activeTeamId: string | null) {
  const name = coach.nickname?.trim() || [coach.firstName, coach.lastName].filter(Boolean).join(' ');
  const activeTeam = teams.find(t => t.id === activeTeamId);
  const teamName = activeTeam?.name ?? (teams[0]?.name ?? '');
  return {
    name,
    firstName: coach.firstName?.trim() ?? '',
    lastName: coach.lastName?.trim() ?? '',
    nickname: coach.nickname?.trim() ?? '',
    teamName, logoUrl: activeTeam?.logoUri ?? null, teamColor: activeTeam?.color ?? null,
  };
}

async function webLoad() {
  try {
    const { apiGet } = await import('./authStore');
    // Load from server first (source of truth for name/teamName)
    const serverData = await apiGet('/profile');

    // Load local structure (teams list) from per-user key
    const key = storageKey();
    const localRaw = localStorage.getItem(key);
    const local = localRaw ? JSON.parse(localRaw) : null;

    let coach: CoachProfile = local?.coach ?? { firstName: '', lastName: '', nickname: '' };
    let teams: TeamProfile[] = local?.teams ?? [];
    let activeTeamId: string | null = local?.activeTeamId ?? null;

    // Server = fonte di verità per nome/cognome/soprannome strutturati:
    // la modifica fatta su un dispositivo si vede ovunque.
    const serverCoach: CoachProfile = {
      firstName: serverData?.firstName ?? '',
      lastName: serverData?.lastName ?? '',
      nickname: serverData?.nickname ?? '',
    };
    if (serverCoach.firstName || serverCoach.lastName || serverCoach.nickname) {
      coach = serverCoach;
    } else if (coach.firstName || coach.lastName || coach.nickname) {
      // Vecchio profilo salvato solo sul telefono: lo sincronizziamo sul
      // server una volta, così non si perde cambiando dispositivo/email.
      try {
        const { apiPut } = await import('./authStore');
        await apiPut('/profile', {
          firstName: coach.firstName, lastName: coach.lastName, nickname: coach.nickname,
        });
      } catch {}
    }
    if (serverData?.teamName && teams.length === 0 && serverData.teamName !== '') {
      const t: TeamProfile = { id: 'default', name: serverData.teamName, season: '', logoUri: serverData.logoUrl ?? null, color: serverData.teamColor ?? null };
      teams = [t];
      activeTeamId = 'default';
    }
    // Colore squadra dal server se la copia locale non ce l'ha ancora
    if (serverData?.teamColor && teams.length > 0) {
      const at = teams.find(t => t.id === activeTeamId) ?? teams[0];
      if (at && !at.color) at.color = serverData.teamColor;
    }

    return { coach, teams, activeTeamId, personalizeHintSeenAt: serverData?.personalizeHintSeenAt ?? null };
  } catch { return null; }
}

async function webSave(coach: CoachProfile, teams: TeamProfile[], activeTeamId: string | null): Promise<boolean> {
  try {
    const key = storageKey();
    localStorage.setItem(key, JSON.stringify({ coach, teams, activeTeamId }));
  } catch {}
  try {
    const { apiPut } = await import('./authStore');
    await apiPut('/profile', toApiProfile(coach, teams, activeTeamId));
    return true;
  } catch { return false; }
}

export const useProfile = create<ProfileStore>((set, get) => ({
  coach: { firstName: '', lastName: '', nickname: '' },
  teams: [],
  activeTeamId: null,
  personalizeHintSeenAt: null,

  markPersonalizeHintSeen: () => {
    if (get().personalizeHintSeenAt) return;
    set({ personalizeHintSeenAt: Date.now() });
    (async () => {
      try {
        const { apiPut } = await import('./authStore');
        await apiPut('/profile', { personalizeHintSeen: true });
      } catch {}
    })();
  },

  activeTeamColor: () => {
    const t = get().activeTeam();
    return t?.color ?? DEFAULT_TEAM_COLOR;
  },

  setCoach: (c) => { set((s) => ({ coach: { ...s.coach, ...c } })); return get().save(); },
  addTeam: (t) => { set((s) => ({ teams: [...s.teams, t], activeTeamId: s.activeTeamId ?? t.id })); get().save(); },
  updateTeam: (id, t) => { set((s) => ({ teams: s.teams.map((tm) => (tm.id === id ? { ...tm, ...t } : tm)) })); get().save(); },
  removeTeam: (id) => {
    set((s) => {
      const teams = s.teams.filter((t) => t.id !== id);
      return { teams, activeTeamId: s.activeTeamId === id ? (teams[0]?.id ?? null) : s.activeTeamId };
    });
    get().save();
  },
  setActiveTeam: (id) => { set({ activeTeamId: id }); get().save(); },

  displayName: () => {
    const { coach } = get();
    if (coach.nickname?.trim()) return coach.nickname.trim();
    return [coach.firstName, coach.lastName].filter(Boolean).join(' ') || '';
  },

  activeTeam: () => {
    const { teams, activeTeamId } = get();
    return teams.find((t) => t.id === activeTeamId) ?? null;
  },

  load: async () => {
    try {
      if (Platform.OS === 'web') {
        const data = await webLoad();
        if (data) set(data);
      } else {
        const raw = await AsyncStorage.getItem(BASE_KEY);
        if (raw) {
          const data = JSON.parse(raw);
          set({
            coach: data.coach ?? { firstName: '', lastName: '', nickname: '' },
            teams: data.teams ?? [],
            activeTeamId: data.activeTeamId ?? null,
          });
        }
      }
    } catch (_) {}
  },

  save: async () => {
    try {
      if (Platform.OS === 'web') {
        const { coach, teams, activeTeamId } = get();
        return await webSave(coach, teams, activeTeamId);
      }
      const { coach, teams, activeTeamId } = get();
      await AsyncStorage.setItem(BASE_KEY, JSON.stringify({ coach, teams, activeTeamId }));
      return true;
    } catch (_) { return false; }
  },
}));
