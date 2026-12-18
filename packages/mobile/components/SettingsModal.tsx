import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Modal, View, Text, TextInput, TouchableOpacity,
  ScrollView, StyleSheet, Image, Platform, Linking, Clipboard,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { X, User, UsersThree, Translate, PencilSimple, Trash, Plus, Check, CaretRight, Palette, Info, SignOut, Key, Crown, Sparkle, EnvelopeSimple, Eye, EyeSlash, ArrowsLeftRight } from 'phosphor-react-native';
import { useTutorialStore } from '../lib/tutorialStore';
import { useTheme, PRESET_GREEN, PRESET_DARK, PRESET_LIGHT } from '../lib/themeStore';
import type { ThemeColors, ThemeId } from '../lib/themeStore';
import { useI18n } from '../lib/i18n';
import { useProfile, TeamProfile } from '../lib/profile';
import { clearAuth, getEmail, getRole, authHeaders, isStaffRole, isSuperAdminRole, isBillingEnabled } from '../lib/authStore';
import { billingPriceLabel, openStripeBilling } from '../lib/billing';
import { resetSeason } from '../lib/db/queries.web';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import Constants from 'expo-constants';
import { showToast } from "../lib/toastStore";
import { showAlert } from "../lib/alert";
import { DateField } from "./DateTimeFields";
import { formatTsIt, daysUntil } from "../lib/dateUtils";
import { subscriptionInfo } from "./SubscriptionBanner";
import { Copy, ShareNetwork, MagnifyingGlass, Warning, CheckCircle } from "phosphor-react-native";
type Section = 'menu' | 'profile' | 'team' | 'language' | 'team-edit' | 'theme' | 'personalize' | 'info' | 'invite' | 'users' | 'email';

interface Props {
  visible: boolean;
  onClose: () => void;
  initialSection?: Section;
}

export default function SettingsModal({ visible, onClose, initialSection }: Props) {
  const c = useTheme((s) => s.colors);
  const s = useMemo(() => mkStyles(c), [c]);
  const themeId = useTheme((s) => s.themeId);
  const customPrimary = useTheme((s) => s.customPrimary);
  const customAccent = useTheme((s) => s.customAccent);
  const setTheme = useTheme((s) => s.setTheme);
  const setCustomColors = useTheme((s) => s.setCustomColors);

  const { t, lang, setLang } = useI18n();
  const { coach, teams, activeTeamId, setCoach, addTeam, updateTeam, removeTeam, setActiveTeam } = useProfile();
  const router = useRouter();
  const qc = useQueryClient();

  // Auth state (web only)
  const userEmail = Platform.OS === 'web' ? getEmail() : null;
  const userRole = Platform.OS === 'web' ? getRole() : null;
  const isSuperAdmin = isSuperAdminRole(userRole);
  const isAdmin = isStaffRole(userRole); // admin o superadmin: vede il pannello
  // Un admin gestisce solo i coach; il superadmin anche gli admin. Nessuno tocca il superadmin.
  const canManageUser = (u: any) => isSuperAdmin ? u.role !== 'superadmin' : u.role === 'coach';

  const handleLogout = () => {
    clearAuth();
    onClose();
    if (Platform.OS === 'web') {
      window.location.href = '/login';
    } else {
      router.replace('/login');
    }
  };

  const [resetLoading, setResetLoading] = useState(false);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [resetDone, setResetDone] = useState(false);

  const handleResetSeason = () => setShowResetConfirm(true);

  const doResetSeason = async () => {
    setResetLoading(true);
    try {
      await resetSeason();
      qc.clear();
      setShowResetConfirm(false);
      setResetDone(true);
    } catch (e) {
      setShowResetConfirm(false);
      showAlert('Errore', 'Impossibile reimpostare la stagione.');
    } finally {
      setResetLoading(false);
    }
  };

  const [section, setSection] = useState<Section>('menu');

  // Email account / recupero password: i vecchi account con solo username
  // aggiungono qui un'email verificata senza perdere account e dati.
  const [accountEmail, setAccountEmail] = useState<string | null>(null);
  const [accountUsername, setAccountUsername] = useState<string | null>(null);
  const [accountHasEmail, setAccountHasEmail] = useState<boolean | null>(null);
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);
  const [newEmailInput, setNewEmailInput] = useState('');
  const [emailPasswordInput, setEmailPasswordInput] = useState('');
  const [showEmailPassword, setShowEmailPassword] = useState(false);
  const [emailLoading, setEmailLoading] = useState(false);
  const [emailMessage, setEmailMessage] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);

  const loadAccountEmail = async () => {
    try {
      const res = await fetch('/api/auth/me', { headers: authHeaders(), cache: 'no-store' as any });
      if (!res.ok) return;
      const data = await res.json().catch(() => ({}));
      setAccountEmail(typeof data.email === 'string' ? data.email : null);
      setAccountUsername(typeof data.username === 'string' ? data.username : null);
      setAccountHasEmail(data.hasEmail === true);
      setPendingEmail(typeof data.pendingEmail === 'string' ? data.pendingEmail : null);
      if (typeof data.pendingEmail === 'string') setNewEmailInput(data.pendingEmail);
    } catch {}
  };

  const submitEmailRequest = async () => {
    const email = newEmailInput.trim().toLowerCase();
    setEmailError(null);
    setEmailMessage(null);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setEmailError(t("Inserisci un'email valida, es. nome@email.it", 'Enter a valid email, e.g. name@email.com'));
      return;
    }
    if (!emailPasswordInput) {
      setEmailError(t('Inserisci la password attuale per confermare', 'Enter your current password to confirm'));
      return;
    }
    setEmailLoading(true);
    try {
      const res = await fetch('/api/auth/email/request', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ email, currentPassword: emailPasswordInput }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setEmailError(data.error ?? t('Errore sconosciuto. Riprova.', 'Unknown error. Try again.'));
        if (typeof data.pendingEmail === 'string') setPendingEmail(data.pendingEmail);
        return;
      }
      setPendingEmail(data.pendingEmail ?? email);
      setEmailPasswordInput('');
      setShowEmailPassword(false);
      setEmailMessage(data.message ?? t('Link di verifica inviato. Controlla anche spam e promozioni.', 'Verification link sent. Check spam and promotions too.'));
    } catch {
      setEmailError(t('Errore di rete. Riprova.', 'Network error. Try again.'));
    } finally { setEmailLoading(false); }
  };

  // Profile form
  const [firstName, setFirstName] = useState(coach.firstName);
  const [lastName, setLastName] = useState(coach.lastName);
  const [nickname, setNickname] = useState(coach.nickname);

  // Team edit form
  const [editingTeamId, setEditingTeamId] = useState<string | null>(null);
  const [teamName, setTeamName] = useState('');
  const [teamSeason, setTeamSeason] = useState('');
  const [teamLogoUri, setTeamLogoUri] = useState<string | null>(null);

  // Theme custom color pickers
  const [customPrimaryInput, setCustomPrimaryInput] = useState(customPrimary);
  const [customAccentInput, setCustomAccentInput] = useState(customAccent);

  // Invite codes state
  const [generatedCode, setGeneratedCode] = useState<string | null>(null);
  const [generatedCodes, setGeneratedCodes] = useState<string[]>([]);
  const [inviteOffer, setInviteOffer] = useState<'standard' | 'aiac' | 'telegram'>('standard');
  const [promoteEmail, setPromoteEmail] = useState('');
  const [promoting, setPromoting] = useState(false);
  const [actionUserId, setActionUserId] = useState<string | null>(null);
  const [generatingCode, setGeneratingCode] = useState(false);
  const [existingCodes, setExistingCodes] = useState<any[]>([]);

  // Users/licenze state (admin)
  const [usersList, setUsersList] = useState<any[]>([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [editExpiryInput, setEditExpiryInput] = useState(''); // YYYY-MM-DD
  const [editStatusInput, setEditStatusInput] = useState('active');
  const [savingLicense, setSavingLicense] = useState(false);
  const [deletingUserId, setDeletingUserId] = useState<string | null>(null);
  const [tempPasswordInfo, setTempPasswordInfo] = useState<{ userId: string; email: string; password: string } | null>(null);
  const [tempCopied, setTempCopied] = useState(false);
  const [userSearch, setUserSearch] = useState('');

  const loadUsers = async () => {
    setUsersLoading(true);
    try {
      const res = await fetch('/api/admin/users', { headers: authHeaders() });
      if (res.ok) setUsersList(await res.json());
    } catch {} finally { setUsersLoading(false); }
  };

  const saveLicense = async (userId: string) => {
    setSavingLicense(true);
    try {
      // Converti YYYY-MM-DD → ISO string per la API
      const expiryIso = editExpiryInput ? `${editExpiryInput}T23:59:59.000Z` : null;
      const res = await fetch(`/api/admin/users/${userId}/subscription`, {
        method: 'PUT',
        headers: authHeaders(),
        body: JSON.stringify({ status: editStatusInput, expiry: expiryIso }),
      });
      if (res.ok) {
        setEditingUserId(null);
        loadUsers();
        showToast(t('Salvato ✓', 'Saved ✓'));
      } else {
        showAlert('Errore', 'Salvataggio fallito');
      }
    } catch { showAlert('Errore', 'Errore di rete'); }
    finally { setSavingLicense(false); }
  };

  const confirmDeleteUser = (u: any) => {
    const name = u.name || u.email;
    const msg = t(
      `Vuoi eliminare "${name}"?\n\nTutti i suoi dati (giocatori, partite, sedute) verranno cancellati definitivamente.`,
      `Delete "${name}"?\n\nAll their data (players, matches, sessions) will be permanently deleted.`
    );
    const doDelete = async () => {
      setDeletingUserId(u.id);
      try {
        const res = await fetch(`/api/admin/users/${u.id}`, {
          method: 'DELETE',
          headers: authHeaders(),
        });
        if (res.ok) {
          loadUsers();
        } else {
          const err = await res.json().catch(() => ({}));
          const errMsg = err.error || 'Eliminazione fallita';
          showAlert('Errore', errMsg);
        }
      } catch {
        showAlert('Errore', 'Errore di rete');
      } finally { setDeletingUserId(null); }
    };

    showAlert(t('Elimina utente', 'Delete user'), msg, [
      { text: t('Annulla', 'Cancel'), style: 'cancel' },
      { text: t('Elimina', 'Delete'), style: 'destructive', onPress: doDelete },
    ]);
  };

  const generateInviteCode = async (count = 1) => {
    setGeneratingCode(true);
    try {
      const res = await fetch('/api/admin/invite-codes', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ count, offer: inviteOffer }),
      });
      const data = await res.json();
      if (res.ok) {
        setGeneratedCodes(data.codes ?? [data.code]);
        setGeneratedCode(data.code);
        loadInviteCodes();
      } else {
        showAlert('Errore', data.error ?? 'Impossibile generare il codice');
      }
    } catch { showAlert('Errore', 'Errore di rete'); }
    finally { setGeneratingCode(false); }
  };

  const revokeInviteCode = async (code: any) => {
    try {
      const res = await fetch(`/api/admin/invite-codes/${code.id}`, { method: 'DELETE', headers: authHeaders() });
      if (res.ok) loadInviteCodes();
      else { const e = await res.json().catch(() => ({})); showAlert('Errore', e.error ?? 'Revoca fallita'); }
    } catch { showAlert('Errore', 'Errore di rete'); }
  };

  const userAction = async (u: any, action: () => Promise<Response>, okMsg?: string) => {
    setActionUserId(u.id);
    try {
      const res = await action();
      if (res.ok) { loadUsers(); if (okMsg) showAlert('Fatto', okMsg); }
      else { const e = await res.json().catch(() => ({})); showAlert('Errore', e.error ?? 'Operazione fallita'); }
    } catch { showAlert('Errore', 'Errore di rete'); }
    finally { setActionUserId(null); }
  };

  const extendSubscription = (u: any) => userAction(u, () => fetch(`/api/admin/users/${u.id}/subscription`, {
    method: 'PUT', headers: authHeaders(), body: JSON.stringify({ extendMonths: 12 }),
  }));

  const toggleBlock = (u: any) => userAction(u, () => fetch(`/api/admin/users/${u.id}/block`, {
    method: 'PUT', headers: authHeaders(), body: JSON.stringify({ blocked: !u.blocked }),
  }));

  // Reset password assistito: genera una password temporanea da comunicare all'utente
  // (la vecchia password smette di funzionare; al primo accesso dovrà cambiarla).
  const resetPassword = (u: any) => {
    const name = u.name || u.email;
    const msg = t(
      `Reimpostare la password di "${name}"?\n\nLa sua password attuale smetterà di funzionare. Riceverai una password temporanea da comunicargli: al primo accesso dovrà sceglierne una nuova.`,
      `Reset the password for "${name}"?\n\nTheir current password will stop working. You will get a temporary password to share with them: at first sign-in they will have to choose a new one.`
    );
    const doReset = async () => {
      setActionUserId(u.id);
      try {
        const res = await fetch(`/api/admin/users/${u.id}/reset-password`, {
          method: 'POST', headers: authHeaders(), body: JSON.stringify({}),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.temporaryPassword) {
          setTempPasswordInfo({ userId: u.id, email: u.email, password: data.temporaryPassword });
          setTempCopied(false);
          loadUsers();
        } else {
          showAlert('Errore', data.error ?? t('Reset fallito', 'Reset failed'));
        }
      } catch { showAlert('Errore', t('Errore di rete', 'Network error')); }
      finally { setActionUserId(null); }
    };
    showAlert(t('Reset password', 'Reset password'), msg, [
      { text: t('Annulla', 'Cancel'), style: 'cancel' },
      { text: t('Reimposta', 'Reset'), style: 'destructive', onPress: doReset },
    ]);
  };

  const changeRole = (u: any, role: 'admin' | 'coach') => userAction(u, () => fetch(`/api/admin/users/${u.id}/role`, {
    method: 'PUT', headers: authHeaders(), body: JSON.stringify({ role }),
  }));

  const promoteByEmail = async () => {
    const email = promoteEmail.trim().toLowerCase();
    if (!email) return;
    setPromoting(true);
    try {
      const res = await fetch('/api/admin/users/promote', {
        method: 'POST', headers: authHeaders(), body: JSON.stringify({ email }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) { setPromoteEmail(''); loadUsers(); showAlert('Fatto', `${email} è ora admin.`); }
      else showAlert('Errore', data.error ?? 'Promozione fallita');
    } catch { showAlert('Errore', 'Errore di rete'); }
    finally { setPromoting(false); }
  };

  const loadInviteCodes = async () => {
    try {
      const res = await fetch('/api/admin/invite-codes', { headers: authHeaders() });
      if (res.ok) setExistingCodes(await res.json());
    } catch {}
  };

  useEffect(() => {
    if (visible) {
      setSection(initialSection ?? 'menu');
      setFirstName(coach.firstName);
      setLastName(coach.lastName);
      setNickname(coach.nickname);
      setCustomPrimaryInput(customPrimary);
      setCustomAccentInput(customAccent);
      setEmailMessage(null);
      setEmailError(null);
      setEmailPasswordInput('');
      setShowEmailPassword(false);
      if (Platform.OS === 'web' && userEmail) loadAccountEmail();
    }
  }, [visible]);

  // ── Helpers ─────────────────────────────────────────────────────────────────

  const openNewTeam = () => { setEditingTeamId(null); setTeamName(''); setTeamSeason(''); setTeamLogoUri(null); setSection('team-edit'); };
  const openEditTeam = (team: TeamProfile) => { setEditingTeamId(team.id); setTeamName(team.name); setTeamSeason(team.season); setTeamLogoUri(team.logoUri); setSection('team-edit'); };
  const fileInputRef = useRef<any>(null);

  const pickLogo = async () => {
    if (Platform.OS === 'web') { fileInputRef.current?.click(); return; }
    try {
      const IP = await import('expo-image-picker');
      const result = await IP.launchImageLibraryAsync({ mediaTypes: IP.MediaTypeOptions.Images, allowsEditing: true, aspect: [1, 1], quality: 0.8 });
      if (!result.canceled && result.assets[0]) setTeamLogoUri(result.assets[0].uri);
    } catch (_) {}
  };

  const onWebFileChange = (e: any) => {
    const file = e.target?.files?.[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => setTeamLogoUri(ev.target?.result as string);
    reader.readAsDataURL(file);
  };

  const [savingProfile, setSavingProfile] = useState(false);
  const saveProfile = async () => {
    if (savingProfile) return;
    setSavingProfile(true);
    const ok = await setCoach({ firstName: firstName.trim(), lastName: lastName.trim(), nickname: nickname.trim() });
    setSavingProfile(false);
    if (ok) { setSection('menu'); showToast(t('Salvato ✓', 'Saved ✓')); }
    else showToast(t('Salvataggio non riuscito: controlla la connessione e riprova', 'Save failed: check connection and retry'));
  };
  const saveTeam = () => {
    if (!teamName.trim()) return;
    if (editingTeamId) { updateTeam(editingTeamId, { name: teamName.trim(), season: teamSeason.trim(), logoUri: teamLogoUri }); }
    else { const id = Date.now().toString(); addTeam({ id, name: teamName.trim(), season: teamSeason.trim(), logoUri: teamLogoUri }); }
    setSection('team');
  };
  const confirmDeleteTeam = (id: string) => {
    showAlert(t('Elimina squadra', 'Delete team'), t('Sei sicuro?', 'Are you sure?'), [
      { text: t('Annulla', 'Cancel'), style: 'cancel' },
      { text: t('Elimina', 'Delete'), style: 'destructive', onPress: () => removeTeam(id) },
    ]);
  };

  const themeLabel = () => {
    switch (themeId) {
      case 'green': return t('Verde MisterProLab', 'MisterProLab green');
      case 'dark': return t('Scuro', 'Dark');
      case 'light': return t('Chiaro', 'Light');
      case 'custom': return t('Personalizzato', 'Custom');
      default: return '';
    }
  };

  // Colore squadra (personalizzazione)
  const activeTeamProfile = teams.find((tm) => tm.id === activeTeamId) ?? teams[0] ?? null;
  const [teamColorInput, setTeamColorInput] = useState<string>(activeTeamProfile?.color ?? '#0E5A3C');
  useEffect(() => { setTeamColorInput(activeTeamProfile?.color ?? '#0E5A3C'); }, [activeTeamProfile?.id, activeTeamProfile?.color]);
  const TEAM_COLOR_PALETTE = [
    '#0E5A3C', '#1a8a4a', '#14532d', '#b91c1c', '#dc2626', '#ea580c',
    '#d97706', '#ca8a04', '#1d4ed8', '#2563eb', '#0369a1', '#0f766e',
    '#7c3aed', '#a21caf', '#be185d', '#111827', '#374151', '#78350f',
  ];
  const applyTeamColor = (hex: string) => {
    setTeamColorInput(hex);
    if (activeTeamProfile && /^#[0-9a-fA-F]{6}$/.test(hex)) {
      updateTeam(activeTeamProfile.id, { color: hex });
    }
  };

  // ── Render ───────────────────────────────────────────────────────────────────

  const renderMenu = () => (
    <ScrollView
      style={s.menuScroll}
      contentContainerStyle={s.menuList}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      <TouchableOpacity style={s.menuItem} onPress={() => setSection('profile')}>
        <View style={s.menuIcon}><User color={c.primary} size={20} weight="fill" /></View>
        <View style={s.menuText}>
          <Text style={s.menuTitle}>{t('Profilo', 'Profile')}</Text>
          <Text style={s.menuSub}>{t('Nome e dati allenatore', 'Coach info')}</Text>
        </View>
        <CaretRight color={c.textDim} size={16} />
      </TouchableOpacity>

      <TouchableOpacity style={s.menuItem} onPress={() => setSection('team')}>
        <View style={s.menuIcon}><UsersThree color={c.accent} size={20} weight="fill" /></View>
        <View style={s.menuText}>
          <Text style={s.menuTitle}>{t('Squadra', 'Team')}</Text>
          <Text style={s.menuSub}>{t('Logo, nome e stagione', 'Logo, name & season')}</Text>
        </View>
        <CaretRight color={c.textDim} size={16} />
      </TouchableOpacity>

      <TouchableOpacity style={s.menuItem} onPress={() => setSection('language')}>
        <View style={s.menuIcon}><Translate color="#3498db" size={20} weight="bold" /></View>
        <View style={s.menuText}>
          <Text style={s.menuTitle}>{t('Lingua', 'Language')}</Text>
          <Text style={s.menuSub}>{lang === 'it' ? 'Italiano' : 'English'}</Text>
        </View>
        <CaretRight color={c.textDim} size={16} />
      </TouchableOpacity>

      <TouchableOpacity style={s.menuItem} onPress={() => setSection('personalize')} accessibilityLabel={t('Tema e personalizzazione', 'Theme & personalization')}>
        <View style={s.menuIcon}><Palette color="#9b59b6" size={20} weight="fill" /></View>
        <View style={s.menuText}>
          <Text style={s.menuTitle}>{t('Tema e personalizzazione', 'Theme & personalization')}</Text>
          <Text style={s.menuSub}>{t('Tema app, logo e colori della squadra', 'App theme, team logo & colors')} · {themeLabel()}</Text>
        </View>
        <CaretRight color={c.textDim} size={16} />
      </TouchableOpacity>

      <TouchableOpacity style={s.menuItem} onPress={() => setSection('info')}>
        <View style={s.menuIcon}><Info color="#3498db" size={20} weight="fill" /></View>
        <View style={s.menuText}>
          <Text style={s.menuTitle}>{t('Informazioni', 'About')}</Text>
          <Text style={s.menuSub}>{t('Versione, privacy, contatti', 'Version, privacy, contact')}</Text>
        </View>
        <CaretRight color={c.textDim} size={16} />
      </TouchableOpacity>

      <TouchableOpacity
        style={s.menuItem}
        onPress={() => { onClose(); useTutorialStore.getState().openReplay(); }}
        accessibilityLabel={t('Rivedi il tutorial', 'Replay tutorial')}
      >
        <View style={s.menuIcon}><Sparkle color="#f1c40f" size={20} weight="fill" /></View>
        <View style={s.menuText}>
          <Text style={s.menuTitle}>{t('Rivedi il tutorial', 'Replay tutorial')}</Text>
          <Text style={s.menuSub}>{t('Tour guidato delle funzionalità', 'Guided tour of all features')}</Text>
        </View>
        <CaretRight color={c.textDim} size={16} />
      </TouchableOpacity>

      {Platform.OS === 'web' && isAdmin && (
        <TouchableOpacity style={s.menuItem} onPress={() => { setGeneratedCode(null); setGeneratedCodes([]); loadInviteCodes(); loadUsers(); setSection('invite'); }}>
          <View style={s.menuIcon}><Key color="#f39c12" size={20} weight="fill" /></View>
          <View style={s.menuText}>
            <Text style={s.menuTitle}>{t('Codici Invito', 'Invite Codes')}</Text>
            <Text style={s.menuSub}>{t('Genera codici per nuovi utenti', 'Generate codes for new users')}</Text>
          </View>
          <CaretRight color={c.textDim} size={16} />
        </TouchableOpacity>
      )}

      {Platform.OS === 'web' && isAdmin && (
        <TouchableOpacity style={s.menuItem} onPress={() => { loadUsers(); setEditingUserId(null); setSection('users'); }}>
          <View style={s.menuIcon}><Crown color="#9b59b6" size={20} weight="fill" /></View>
          <View style={s.menuText}>
            <Text style={s.menuTitle}>{t('Pannello Admin', 'Admin Panel')}</Text>
            <Text style={s.menuSub}>{isSuperAdmin ? t('Super Admin · utenti, ruoli e licenze', 'Super Admin · users, roles & licenses') : t('Utenti, licenze e blocchi', 'Users, licenses & blocks')}</Text>
          </View>
          <CaretRight color={c.textDim} size={16} />
        </TouchableOpacity>
      )}

      {Platform.OS === 'web' && userEmail && (
        <TouchableOpacity style={[s.menuItem, { marginTop: 8, borderTopWidth: 1, borderTopColor: c.border }]} onPress={() => { loadAccountEmail(); setSection('email'); }}>
          <View style={s.menuIcon}><EnvelopeSimple color="#1a8a4a" size={20} weight="fill" /></View>
          <View style={s.menuText}>
            <Text style={s.menuTitle}>{t('Email e recupero password', 'Email and password recovery')}</Text>
            <Text style={s.menuSub}>{accountHasEmail
              ? (accountEmail ?? userEmail)
              : accountHasEmail === false
                ? t('Aggiungi un\'email: account e dati restano gli stessi', 'Add an email: account and data stay the same')
                : t('Collega un\'email al tuo account', 'Link an email to your account')}</Text>
          </View>
          <CaretRight color={c.textDim} size={16} />
        </TouchableOpacity>
      )}

      {Platform.OS === 'web' && userEmail && (
        <TouchableOpacity style={[s.menuItem, { borderTopWidth: 1, borderTopColor: c.border }]} onPress={() => { onClose(); router.push('/change-password' as any); }}>
          <View style={s.menuIcon}><Key color="#2980b9" size={20} weight="fill" /></View>
          <View style={s.menuText}>
            <Text style={s.menuTitle}>{t('Cambia password', 'Change password')}</Text>
            <Text style={s.menuSub}>{t('Aggiorna la password del tuo account', 'Update your account password')}</Text>
          </View>
          <CaretRight color={c.textDim} size={16} />
        </TouchableOpacity>
      )}

      {Platform.OS === 'web' && userEmail && (
        <TouchableOpacity
          style={[s.menuItem, { borderTopWidth: 1, borderTopColor: c.border, opacity: resetLoading ? 0.5 : 1 }]}
          onPress={handleResetSeason}
          disabled={resetLoading}
        >
          <View style={s.menuIcon}><Trash color="#e67e22" size={20} weight="fill" /></View>
          <View style={s.menuText}>
            <Text style={[s.menuTitle, { color: '#e67e22' }]}>{t('Nuova stagione', 'New season')}</Text>
            <Text style={s.menuSub}>{t('Azzera partite, rosa e sedute', 'Reset matches, squad & sessions')}</Text>
          </View>
        </TouchableOpacity>
      )}

      {Platform.OS === 'web' && userEmail && (
        <TouchableOpacity style={[s.menuItem, { borderTopWidth: 1, borderTopColor: c.border }]} onPress={handleLogout}>
          <View style={s.menuIcon}><SignOut color="#e74c3c" size={20} weight="fill" /></View>
          <View style={s.menuText}>
            <Text style={[s.menuTitle, { color: '#e74c3c' }]}>{t('Esci', 'Log out')}</Text>
            <Text style={s.menuSub}>{userEmail}</Text>
          </View>
        </TouchableOpacity>
      )}

    </ScrollView>
  );

  const renderProfile = () => (
    <ScrollView style={s.form} keyboardShouldPersistTaps="handled">
      <Text style={s.fieldLabel}>{t('Nome', 'First name')}</Text>
      <TextInput style={s.input} value={firstName} onChangeText={setFirstName} placeholder={t('Mario', 'Mario')} placeholderTextColor={c.textDim} />
      <Text style={s.fieldLabel}>{t('Cognome', 'Last name')}</Text>
      <TextInput style={s.input} value={lastName} onChangeText={setLastName} placeholder={t('Rossi', 'Rossi')} placeholderTextColor={c.textDim} />
      <Text style={s.fieldLabel}>{t('Soprannome (facoltativo)', 'Nickname (optional)')}</Text>
      <TextInput style={s.input} value={nickname} onChangeText={setNickname} placeholder={t('Il Mister', 'The Coach')} placeholderTextColor={c.textDim} />
      <TouchableOpacity
        style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 44, borderRadius: 12, borderWidth: 1, borderColor: c.primary + '66', backgroundColor: c.primary + '12', marginBottom: 12 }}
        onPress={() => { const f = firstName; setFirstName(lastName); setLastName(f); }}
        activeOpacity={0.8}
        accessibilityLabel={t('Inverti nome e cognome', 'Swap first and last name')}
      >
        <ArrowsLeftRight color={c.primary} size={17} weight="bold" />
        <Text style={{ color: c.primary, fontWeight: '800', fontSize: 13 }}>{t('Inverti nome/cognome', 'Swap first/last name')}</Text>
      </TouchableOpacity>
      {(firstName.trim() || lastName.trim() || nickname.trim()) ? (
        <Text style={s.hint}>
          {t('Si vedrà così:', 'Shown as:')}{' '}
          <Text style={{ fontWeight: '800', color: c.text }}>{nickname.trim() || [firstName.trim(), lastName.trim()].filter(Boolean).join(' ')}</Text>
        </Text>
      ) : null}
      <Text style={s.hint}>{t('Se inserito, il soprannome viene mostrato al posto di nome e cognome.', 'If set, nickname is shown instead of full name.')}</Text>
      <TouchableOpacity style={[s.saveBtn, savingProfile && { opacity: 0.6 }]} onPress={saveProfile} disabled={savingProfile}>
        <Check color={c.bg} size={18} weight="bold" />
        <Text style={s.saveBtnText}>{savingProfile ? t('Salvo…', 'Saving…') : t('Salva', 'Save')}</Text>
      </TouchableOpacity>
    </ScrollView>
  );

  const renderTeams = () => (
    <ScrollView style={s.form}>
      {teams.length === 0 && <Text style={s.emptyText}>{t('Nessuna squadra aggiunta', 'No teams added yet')}</Text>}
      {teams.map((team) => (
        <View key={team.id} style={s.teamRow}>
          {team.logoUri ? (
            <Image source={{ uri: team.logoUri }} style={s.teamLogo} />
          ) : (
            <View style={[s.teamLogo, s.teamLogoEmpty]}>
              <UsersThree color={c.textDim} size={18} />
            </View>
          )}
          <View style={s.teamInfo}>
            <Text style={s.teamName}>{team.name}</Text>
            <Text style={s.teamSeason}>{team.season || '—'}</Text>
          </View>
          <View style={s.teamActions}>
            {activeTeamId !== team.id && (
              <TouchableOpacity style={s.teamActionBtn} onPress={() => setActiveTeam(team.id)}>
                <Check color={c.primary} size={16} />
              </TouchableOpacity>
            )}
            {activeTeamId === team.id && (
              <View style={s.activeIndicator}><Text style={s.activeText}>{t('Attiva', 'Active')}</Text></View>
            )}
            <TouchableOpacity style={s.teamActionBtn} onPress={() => openEditTeam(team)}>
              <PencilSimple color={c.textMuted} size={16} />
            </TouchableOpacity>
            <TouchableOpacity style={s.teamActionBtn} onPress={() => confirmDeleteTeam(team.id)}>
              <Trash color={c.danger} size={16} />
            </TouchableOpacity>
          </View>
        </View>
      ))}
      <TouchableOpacity style={s.addBtn} onPress={openNewTeam}>
        <Plus color={c.bg} size={18} weight="bold" />
        <Text style={s.addBtnText}>{t('Aggiungi squadra', 'Add team')}</Text>
      </TouchableOpacity>
    </ScrollView>
  );

  const renderTeamEdit = () => (
    <ScrollView style={s.form} keyboardShouldPersistTaps="handled">
      <Text style={s.fieldLabel}>{t('Nome squadra', 'Team name')}</Text>
      <TextInput style={s.input} value={teamName} onChangeText={setTeamName} placeholder="FC Juventus" placeholderTextColor={c.textDim} />
      <Text style={s.fieldLabel}>{t('Stagione', 'Season')}</Text>
      <TextInput style={s.input} value={teamSeason} onChangeText={setTeamSeason} placeholder="2024/25" placeholderTextColor={c.textDim} />
      <Text style={s.fieldLabel}>{t('Logo squadra (facoltativo)', 'Team logo (optional)')}</Text>
      {Platform.OS === 'web' && <input ref={fileInputRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={onWebFileChange} />}
      <TouchableOpacity style={s.logoPicker} onPress={pickLogo}>
        {teamLogoUri ? (
          <Image source={{ uri: teamLogoUri }} style={s.logoPreview} />
        ) : (
          <View style={s.logoEmpty}><Plus color={c.textDim} size={24} /><Text style={s.logoEmptyText}>{t('Carica logo', 'Upload logo')}</Text></View>
        )}
      </TouchableOpacity>
      {teamLogoUri && <TouchableOpacity onPress={() => setTeamLogoUri(null)} style={s.removeLogoBtn}><Text style={s.removeLogoText}>{t('Rimuovi logo', 'Remove logo')}</Text></TouchableOpacity>}
      <TouchableOpacity style={[s.saveBtn, !teamName.trim() && s.saveBtnDisabled]} onPress={saveTeam} disabled={!teamName.trim()}>
        <Check color={c.bg} size={18} weight="bold" />
        <Text style={s.saveBtnText}>{t('Salva squadra', 'Save team')}</Text>
      </TouchableOpacity>
    </ScrollView>
  );

  const renderLanguage = () => (
    <View style={s.langList}>
      <TouchableOpacity style={[s.langOption, lang === 'it' && s.langActive]} onPress={() => setLang('it')}>
        <Text style={s.langFlag}>🇮🇹</Text>
        <Text style={[s.langLabel, lang === 'it' && s.langLabelActive]}>Italiano</Text>
        {lang === 'it' && <Check color={c.primary} size={18} weight="bold" />}
      </TouchableOpacity>
      <TouchableOpacity style={[s.langOption, lang === 'en' && s.langActive]} onPress={() => setLang('en')}>
        <Text style={s.langFlag}>🇬🇧</Text>
        <Text style={[s.langLabel, lang === 'en' && s.langLabelActive]}>English</Text>
        {lang === 'en' && <Check color={c.primary} size={18} weight="bold" />}
      </TouchableOpacity>
    </View>
  );

  // Preset theme definitions with real colors
  const PRESETS: { id: ThemeId; labelIt: string; labelEn: string; bg: string; primary: string; accent: string }[] = [
    { id: 'light',  labelIt: 'Chiaro',      labelEn: 'Light',      bg: PRESET_LIGHT.bg,   primary: PRESET_LIGHT.primary,   accent: PRESET_LIGHT.accent },
    { id: 'green',  labelIt: 'Verde MisterProLab', labelEn: 'MisterProLab green', bg: PRESET_GREEN.bg,   primary: PRESET_GREEN.primary,   accent: PRESET_GREEN.accent },
    { id: 'dark',   labelIt: 'Scuro',       labelEn: 'Dark',       bg: PRESET_DARK.bg,    primary: PRESET_DARK.primary,    accent: PRESET_DARK.accent },
    { id: 'custom', labelIt: 'Personalizzato', labelEn: 'Custom',  bg: '#1a1a2e',         primary: customPrimaryInput,     accent: customAccentInput },
  ];

  // Palette for custom color picking
  const PRIMARY_PALETTE = [
    '#e63946', '#e74c3c', '#e67e22', '#f39c12',
    '#f1c40f', '#2ecc71', '#1abc9c', '#3498db',
    '#2980b9', '#9b59b6', '#8e44ad', '#e91e63',
    '#ff5722', '#00bcd4', '#4caf50', '#ffffff',
  ];
  const ACCENT_PALETTE = [
    '#f1c40f', '#ffd700', '#ff9800', '#ff5722',
    '#e91e63', '#9c27b0', '#3f51b5', '#2196f3',
    '#00bcd4', '#4caf50', '#8bc34a', '#cddc39',
    '#ff6b6b', '#a29bfe', '#fd79a8', '#ffffff',
  ];

  const renderTheme = () => (
    <ScrollView style={s.form} keyboardShouldPersistTaps="handled">
      <Text style={s.sectionLabel}>{t('Tema dell\'app', 'App theme')}</Text>
      <Text style={s.hint}>{t('Cambia i colori di tutta l\'app, subito e su tutti i dispositivi. Chiaro è il tema predefinito.', 'Changes the colors of the whole app, instantly and on all your devices. Light is the default.')}</Text>

      <View style={s.themeGrid}>
        {PRESETS.map(preset => {
          const active = themeId === preset.id;
          return (
            <TouchableOpacity
              key={preset.id}
              style={[s.themeCard, active && s.themeCardActive]}
              onPress={() => {
                setTheme(preset.id);
                if (preset.id === 'custom') {
                  setCustomPrimaryInput(customPrimary);
                  setCustomAccentInput(customAccent);
                }
              }}
              activeOpacity={0.8}
            >
              {/* Mini preview: bg + two color dots */}
              <View style={[s.themePreviewBox, { backgroundColor: preset.bg }]}>
                <View style={[s.themePreviewDot, { backgroundColor: preset.primary }]} />
                <View style={[s.themePreviewDot, { backgroundColor: preset.accent }]} />
              </View>
              <Text style={[s.themeCardLabel, active && { color: c.text, fontWeight: '700' }]}>
                {lang === 'it' ? preset.labelIt : preset.labelEn}
              </Text>
              {active && <Check color={c.primary} size={16} weight="bold" />}
            </TouchableOpacity>
          );
        })}
      </View>

      {themeId === 'custom' && (
        <View style={s.customSection}>
          <Text style={s.sectionLabel}>{t('Colore primario', 'Primary color')}</Text>
          <View style={s.paletteGrid}>
            {PRIMARY_PALETTE.map(color => (
              <TouchableOpacity
                key={color}
                style={[s.paletteCell, { backgroundColor: color }, customPrimaryInput === color && s.paletteCellActive]}
                onPress={() => { setCustomPrimaryInput(color); setCustomColors(color, customAccentInput); }}
                activeOpacity={0.75}
              >
                {customPrimaryInput === color && <Check color={color === '#ffffff' ? '#000' : '#fff'} size={14} weight="bold" />}
              </TouchableOpacity>
            ))}
          </View>

          <Text style={[s.sectionLabel, { marginTop: 20 }]}>{t('Colore accento', 'Accent color')}</Text>
          <View style={s.paletteGrid}>
            {ACCENT_PALETTE.map(color => (
              <TouchableOpacity
                key={color}
                style={[s.paletteCell, { backgroundColor: color }, customAccentInput === color && s.paletteCellActive]}
                onPress={() => { setCustomAccentInput(color); setCustomColors(customPrimaryInput, color); }}
                activeOpacity={0.75}
              >
                {customAccentInput === color && <Check color={color === '#ffffff' ? '#000' : '#fff'} size={14} weight="bold" />}
              </TouchableOpacity>
            ))}
          </View>

          {/* Live preview strip */}
          <View style={[s.previewStrip, { backgroundColor: customPrimaryInput }]}>
            <View style={[s.previewStripAccent, { backgroundColor: customAccentInput }]} />
            <Text style={[s.previewStripText, { color: '#fff' }]}>{t('Anteprima', 'Preview')}</Text>
          </View>
        </View>
      )}

      {/* ── Colore squadra ── */}
      <Text style={[s.sectionLabel, { marginTop: 26 }]}>{t('Colore della squadra', 'Team color')}</Text>
      <Text style={s.hint}>{t('È il colore di accento della tua squadra: lo vedi nell\'app e nelle intestazioni dei PDF (Foglio Partita, Comandi, convocazioni).', 'Your team accent color: shown in the app and in PDF headers (match sheet, commands, call-ups).')}</Text>
      {activeTeamProfile ? (
        <View>
          <View style={s.paletteGrid}>
            {TEAM_COLOR_PALETTE.map(color => (
              <TouchableOpacity
                key={color}
                style={[s.paletteCell, { backgroundColor: color }, teamColorInput.toLowerCase() === color.toLowerCase() && s.paletteCellActive]}
                onPress={() => applyTeamColor(color)}
                activeOpacity={0.75}
                accessibilityLabel={`${t('Colore squadra', 'Team color')} ${color}`}
              >
                {teamColorInput.toLowerCase() === color.toLowerCase() && <Check color="#fff" size={14} weight="bold" />}
              </TouchableOpacity>
            ))}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12 }}>
            <Text style={{ color: c.textMuted, fontSize: 13, fontWeight: '700' }}>{t('Oppure codice colore:', 'Or a color code:')}</Text>
            <TextInput
              style={[s.input, { flex: 1, marginBottom: 0, textTransform: 'uppercase' }]}
              value={teamColorInput}
              onChangeText={(v) => { setTeamColorInput(v); if (/^#[0-9a-fA-F]{6}$/.test(v.trim())) applyTeamColor(v.trim()); }}
              placeholder="#0E5A3C"
              placeholderTextColor={c.textDim}
              autoCapitalize="characters"
              maxLength={7}
            />
          </View>

          {/* Anteprima: intestazione app + intestazione PDF */}
          <Text style={[s.sectionLabel, { marginTop: 18 }]}>{t('Anteprima', 'Preview')}</Text>
          <View style={{ backgroundColor: c.bgCard, borderWidth: 1, borderColor: c.border, borderRadius: 12, padding: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              {activeTeamProfile.logoUri ? (
                <Image source={{ uri: activeTeamProfile.logoUri }} style={{ width: 34, height: 34, borderRadius: 8 }} resizeMode="contain" />
              ) : (
                <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: teamColorInput, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ color: '#fff', fontWeight: '900', fontSize: 15 }}>{(activeTeamProfile.name || '?').charAt(0).toUpperCase()}</Text>
                </View>
              )}
              <View>
                <Text style={{ color: c.text, fontWeight: '800', fontSize: 15 }}>{activeTeamProfile.name}</Text>
                <Text style={{ color: c.textMuted, fontSize: 12 }}>{t('Intestazione app', 'App header')}</Text>
              </View>
              <View style={{ marginLeft: 'auto', backgroundColor: teamColorInput, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5 }}>
                <Text style={{ color: '#fff', fontSize: 11, fontWeight: '800' }}>{t('SQUADRA', 'TEAM')}</Text>
              </View>
            </View>
            <View style={{ height: 3, backgroundColor: teamColorInput, borderRadius: 2, marginVertical: 12 }} />
            <Text style={{ color: '#111', fontWeight: '900', fontSize: 14 }}>{activeTeamProfile.name}</Text>
            <Text style={{ color: '#666', fontSize: 11.5 }}>{t('Foglio Partita · intestazione PDF con il tuo colore', 'Match sheet · PDF header in your color')}</Text>
          </View>

          <TouchableOpacity style={[s.saveBtn, { marginTop: 16 }]} onPress={() => openEditTeam(activeTeamProfile)}>
            <PencilSimple color={c.bg} size={16} weight="bold" />
            <Text style={s.saveBtnText}>{t('Logo e nome squadra', 'Team logo & name')}</Text>
          </TouchableOpacity>
          <Text style={s.hint}>{t('Il logo compare nell\'app e in tutti i PDF: puoi caricarlo, sostituirlo o rimuoverlo.', 'The logo appears in the app and in every PDF: upload, replace or remove it.')}</Text>
        </View>
      ) : (
        <View>
          <Text style={s.emptyText}>{t('Aggiungi prima una squadra per scegliere logo e colori.', 'Add a team first to choose its logo and colors.')}</Text>
          <TouchableOpacity style={s.addBtn} onPress={openNewTeam}>
            <Plus color={c.bg} size={18} weight="bold" />
            <Text style={s.addBtnText}>{t('Aggiungi squadra', 'Add team')}</Text>
          </TouchableOpacity>
        </View>
      )}
    </ScrollView>
  );

  const renderEmail = () => (
    <ScrollView style={s.form} keyboardShouldPersistTaps="handled">
      <View style={s.infoBlock}>
        <Text style={s.infoLabel}>{t('Account', 'Account')}</Text>
        {accountUsername && (
          <View style={s.infoRow}>
            <Text style={s.infoKey}>Username</Text>
            <Text style={s.infoValue}>{accountUsername}</Text>
          </View>
        )}
        <View style={s.infoRow}>
          <Text style={s.infoKey}>Email</Text>
          <Text style={s.infoValue}>{accountHasEmail ? (accountEmail ?? '—') : t('Non collegata', 'Not linked')}</Text>
        </View>
        {pendingEmail && (
          <View style={s.infoRow}>
            <Text style={s.infoKey}>{t('In attesa di verifica', 'Awaiting verification')}</Text>
            <Text style={s.infoValue}>{pendingEmail}</Text>
          </View>
        )}
      </View>

      <Text style={s.hint}>
        {accountHasEmail
          ? t('Questa email serve per recuperare la password da solo e per le comunicazioni sull\'abbonamento. Puoi cambiarla: ti mandiamo un link di verifica alla nuova casella e l\'account resta lo stesso, con tutti i tuoi dati.', 'This email is used to reset your password yourself and for subscription messages. You can change it: we send a verification link to the new inbox and your account stays the same, with all your data.')
          : t('Il tuo account è nato con solo username. Aggiungi un\'email per recuperare la password da solo, senza scrivere all\'assistenza: account, rosa, sedute, partite e licenza restano gli stessi, e potrai accedere anche con il tuo username.', 'Your account started with a username only. Add an email to reset your password yourself, without contacting support: account, squad, sessions, matches and license stay the same, and you can still sign in with your username.')}
      </Text>
      {pendingEmail && !emailMessage && (
        <Text style={[s.hint, { color: c.primary, fontWeight: '700' }]}>
          {t(`Link già inviato a ${pendingEmail}: aprilo entro 60 minuti e conferma. Controlla anche spam e promozioni. Se non arriva, richiedilo di nuovo qui sotto.`, `Link already sent to ${pendingEmail}: open it within 60 minutes and confirm. Check spam and promotions too. If it does not arrive, request it again below.`)}
        </Text>
      )}

      <Text style={s.fieldLabel}>{accountHasEmail ? t('Nuova email', 'New email') : t('La tua email', 'Your email')}</Text>
      <TextInput
        style={s.input}
        value={newEmailInput}
        onChangeText={setNewEmailInput}
        placeholder="nome@email.it"
        placeholderTextColor={c.textDim}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="email-address"
        autoComplete="email"
        textContentType="emailAddress"
      />
      <Text style={s.fieldLabel}>{t('Password attuale', 'Current password')}</Text>
      <View style={{ position: 'relative', justifyContent: 'center' }}>
        <TextInput
          style={[s.input, { paddingRight: 52 }]}
          value={emailPasswordInput}
          onChangeText={setEmailPasswordInput}
          placeholder="••••••••"
          placeholderTextColor={c.textDim}
          secureTextEntry={!showEmailPassword}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="current-password"
          textContentType="password"
        />
        <TouchableOpacity
          style={{ position: 'absolute', right: 4, width: 44, height: 44, alignItems: 'center', justifyContent: 'center', zIndex: 1 }}
          onPress={() => setShowEmailPassword((visible) => !visible)}
          accessibilityRole="button"
          accessibilityLabel={showEmailPassword ? t('Nascondi password', 'Hide password') : t('Mostra password', 'Show password')}
          accessibilityState={{ selected: showEmailPassword }}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          {showEmailPassword
            ? <EyeSlash color={c.textDim} size={22} weight="bold" />
            : <Eye color={c.textDim} size={22} weight="bold" />}
        </TouchableOpacity>
      </View>
      <Text style={s.hint}>{t('La password serve a confermare che sei tu: l\'email si collega solo dopo il clic sul link che ti mandiamo.', 'Your password confirms it is you: the email is linked only after you click the link we send you.')}</Text>
      {emailError && <Text style={{ color: '#e74c3c', fontSize: 13, lineHeight: 18, marginTop: 14 }}>{emailError}</Text>}
      {emailMessage && <Text style={{ color: c.primary, fontSize: 13.5, lineHeight: 19, fontWeight: '700', marginTop: 14 }}>{emailMessage}</Text>}
      <TouchableOpacity
        style={[s.saveBtn, { opacity: emailLoading ? 0.6 : 1 }]}
        onPress={submitEmailRequest}
        disabled={emailLoading}
      >
        <EnvelopeSimple color={c.bg} size={18} weight="bold" />
        <Text style={s.saveBtnText}>{emailLoading
          ? t('Invio in corso...', 'Sending...')
          : pendingEmail
            ? t('Mandami di nuovo il link', 'Send me the link again')
            : t('Mandami il link di verifica', 'Send me the verification link')}</Text>
      </TouchableOpacity>
    </ScrollView>
  );

  const appVersion = Constants.expoConfig?.version ?? '1.0.0';

  const renderInfo = () => {
    const sub = subscriptionInfo();
    const subLabel = sub.isStaff
      ? t('Account staff MisterProLab', 'MisterProLab staff account')
      : sub.expired
        ? t('SCADUTO — sola lettura', 'EXPIRED — read-only')
        : sub.status === 'trial'
          ? t('PROVA GRATUITA', 'FREE TRIAL')
          : t('ATTIVO', 'ACTIVE');
    const subColor = sub.isStaff ? c.primary : sub.expired ? '#e74c3c' : sub.status === 'trial' ? '#f39c12' : c.primary;
    return (
    <ScrollView style={s.form}>
      {/* Abbonamento */}
      <View style={s.infoBlock}>
        <Text style={s.infoLabel}>{t('Abbonamento CoachBoard', 'CoachBoard subscription')}</Text>
        <View style={s.infoRow}>
          <Text style={s.infoKey}>{t('Stato', 'Status')}</Text>
          <View style={{ backgroundColor: subColor + '22', borderRadius: 8, paddingHorizontal: 9, paddingVertical: 3 }}>
            <Text style={{ color: subColor, fontSize: 11.5, fontWeight: '800' }}>{subLabel}</Text>
          </View>
        </View>
        {!sub.isStaff && sub.expiry != null && (
          <View style={s.infoRow}>
            <Text style={s.infoKey}>{sub.expired ? t('Scaduto il', 'Expired on') : t('Attivo fino al', 'Active until')}</Text>
            <Text style={s.infoValue}>{formatTsIt(sub.expiry)}{!sub.expired && sub.daysLeft != null ? ` · ${sub.daysLeft} ${t('giorni rimasti', 'days left')}` : ''}</Text>
          </View>
        )}
        {!sub.isStaff && (sub.expired || (sub.daysLeft != null && sub.daysLeft <= 7)) && (
          <Text style={{ color: c.textMuted, fontSize: 12.5, lineHeight: 18, marginTop: 6 }}>
            {sub.expired
              ? t('Puoi consultare i tuoi dati in sola lettura. Rinnova con Stripe oppure contatta MisterProLab.', 'Read-only access. Renew with Stripe or contact MisterProLab.')
              : t('Per continuare senza interruzioni, attiva il rinnovo automatico con Stripe.', 'Activate automatic renewal with Stripe.')}
          </Text>
        )}
        {!sub.isStaff && isBillingEnabled() && (
          <TouchableOpacity style={s.billingBtn} onPress={openStripeBilling} activeOpacity={0.85}>
            <Text style={s.billingBtnTitle}>{t('Abbonamento e pagamenti', 'Subscription and payments')}</Text>
            <Text style={s.billingBtnPrice}>{billingPriceLabel()}</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* App info */}
      <View style={s.infoBlock}>
        <Text style={s.infoLabel}>{t('Applicazione', 'Application')}</Text>
        <View style={s.infoRow}>
          <Text style={s.infoKey}>{t('Nome', 'Name')}</Text>
          <Text style={s.infoValue}>CoachBoard</Text>
        </View>
        <View style={s.infoRow}>
          <Text style={s.infoKey}>{t('Versione', 'Version')}</Text>
          <Text style={s.infoValue}>{appVersion}</Text>
        </View>
        <View style={s.infoRow}>
          <Text style={s.infoKey}>{t('Sviluppatore', 'Developer')}</Text>
          <Text style={s.infoValue}>MisterProLab</Text>
        </View>
      </View>

      {/* Contact */}
      <View style={s.infoBlock}>
        <Text style={s.infoLabel}>{t('Contatti', 'Contact')}</Text>
        <TouchableOpacity style={s.infoLinkRow} onPress={() => Linking.openURL('mailto:Info@misterprolab.it')}>
          <Text style={s.infoLink}>Info@misterprolab.it</Text>
        </TouchableOpacity>
      </View>

      {/* Legal */}
      <View style={s.infoBlock}>
        <Text style={s.infoLabel}>{t('Legale', 'Legal')}</Text>
        <TouchableOpacity style={s.infoLinkRow} onPress={() => Linking.openURL('https://misterprolab.github.io/legal/')}>
          <Text style={s.infoLink}>{t('Privacy Policy', 'Privacy Policy')}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={s.infoLinkRow} onPress={() => Linking.openURL('https://misterprolab.github.io/legal/#terms')}>
          <Text style={s.infoLink}>{t('Termini di servizio', 'Terms of Service')}</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
    );
  };

  const copyText = async (txt: string, doneMsg?: string) => {
    try {
      if (Platform.OS === 'web' && (navigator as any)?.clipboard?.writeText) {
        await (navigator as any).clipboard.writeText(txt);
      } else {
        (Clipboard as any).setString(txt);
      }
      showToast(doneMsg ?? t('Copiato ✓', 'Copied ✓'));
    } catch {
      try { (Clipboard as any).setString(txt); showToast(doneMsg ?? t('Copiato ✓', 'Copied ✓')); } catch {}
    }
  };
  const shareInviteCode = async (code: string) => {
    const message = t(
      `Ti invito su CoachBoard, l'app per allenatori di MisterProLab. Registrati su app.misterprolab.it con il codice invito: ${code} (vale una sola volta). Prova gratuita di 15 giorni.`,
      `Join CoachBoard by MisterProLab. Register at app.misterprolab.it with invite code: ${code} (single use). 15-day free trial.`
    );
    try {
      const nav = (typeof navigator !== 'undefined' ? navigator : null) as any;
      if (Platform.OS === 'web' && nav?.share) {
        await nav.share({ title: 'CoachBoard — MisterProLab', text: message });
        return;
      }
    } catch (e: any) {
      if (e?.name === 'AbortError') return;
    }
    await copyText(message, t('Messaggio di invito copiato ✓', 'Invite message copied ✓'));
  };

  const renderInvite = () => {
    const emailById: Record<string, string> = {};
    usersList.forEach((u: any) => { emailById[u.id] = u.email; });
    const available = existingCodes.filter((co: any) => !co.usedBy);
    return (
    <ScrollView style={s.form}>
      <Text style={s.hint}>{t('Genera codici monouso per invitare nuovi utenti. Ogni codice può essere usato una sola volta.', 'Generate one-time codes to invite new users. Each code can be used once.')}</Text>
      <Text style={{ color: c.textDim, fontSize: 12, marginTop: 10 }}>
        {t('Codici disponibili', 'Available codes')}: <Text style={{ color: c.primary, fontWeight: '800' }}>{available.length}</Text>
      </Text>
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 14 }}>
        {([
          { value: 'standard', label: t('Standard · 19,99 €/anno', 'Standard') },
          { value: 'aiac', label: t('AIAC · primo anno 9,99 €', 'AIAC first year') },
          { value: 'telegram', label: t('Telegram · 9,99 € fino 30/06/2027', 'Telegram until 30/06/2027') },
        ] as const).map((option) => (
          <TouchableOpacity
            key={option.value}
            onPress={() => setInviteOffer(option.value)}
            style={{
              flex: 1, minHeight: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center',
              borderWidth: 1, borderColor: inviteOffer === option.value ? c.primary : c.border,
              backgroundColor: inviteOffer === option.value ? c.primary + '22' : c.bgCard,
              paddingHorizontal: 8,
            }}
          >
            <Text style={{ color: inviteOffer === option.value ? c.primary : c.textMuted, fontSize: 12.5, fontWeight: '800', textAlign: 'center' }}>{option.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
        {[1, 5, 10].map(n => (
          <TouchableOpacity key={n} style={[s.saveBtn, { flex: 1, marginTop: 0 }]} onPress={() => generateInviteCode(n)} disabled={generatingCode}>
            <Key color={c.bg} size={16} weight="bold" />
            <Text style={s.saveBtnText}>{generatingCode ? '…' : `+${n}`}</Text>
          </TouchableOpacity>
        ))}
      </View>
      {generatedCodes.length > 0 && (
        <View style={{ backgroundColor: c.bgCard, borderRadius: 10, padding: 16, marginTop: 16 }}>
          <Text style={{ color: c.textDim, fontSize: 12, marginBottom: 8 }}>{t('Nuovi codici generati:', 'New codes generated:')}</Text>
          {generatedCodes.map(code => (
            <View key={code} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 5 }}>
              <Text style={{ color: c.primary, fontSize: 20, fontWeight: '800', letterSpacing: 3, flex: 1 }}>{code}</Text>
              <TouchableOpacity onPress={() => copyText(code, t('Codice copiato ✓', 'Code copied ✓'))} style={{ flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderColor: c.primary, borderRadius: 8, paddingHorizontal: 10, minHeight: 38 }}>
                <Copy color={c.primary} size={14} weight="bold" />
                <Text style={{ color: c.primary, fontSize: 12, fontWeight: '800' }}>{t('Copia', 'Copy')}</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => shareInviteCode(code)} style={{ flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: c.primary, borderRadius: 8, paddingHorizontal: 10, minHeight: 38 }}>
                <ShareNetwork color="#fff" size={14} weight="bold" />
                <Text style={{ color: '#fff', fontSize: 12, fontWeight: '800' }}>{t('Condividi', 'Share')}</Text>
              </TouchableOpacity>
            </View>
          ))}
          <Text style={{ color: c.textDim, fontSize: 12, marginTop: 6 }}>{t('Condividi invia il messaggio con codice e istruzioni; in alternativa copia il solo codice.', 'Share sends the invite message; or copy just the code.')}</Text>
        </View>
      )}
      {existingCodes.length > 0 && (
        <View style={{ marginTop: 20 }}>
          <Text style={s.sectionLabel}>{t('Tutti i codici', 'All codes')}</Text>
          {existingCodes.map((code: any) => (
            <View key={code.id} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: c.border }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: code.usedBy ? c.textDim : c.text, fontWeight: '700', fontFamily: 'monospace' }}>{code.code}</Text>
                <Text style={{ color: code.usedBy ? '#e74c3c' : c.primary, fontSize: 11 }}>
                  {code.usedBy ? `${t('Usato da', 'Used by')} ${emailById[code.usedBy] ?? ''}` : t('Disponibile', 'Available')} · {code.offer === 'aiac' ? 'AIAC 9,99 €' : code.offer === 'telegram' ? 'Telegram 9,99 € fino 30/06/2027' : 'Standard'}
                </Text>
              </View>
              {!code.usedBy && (
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <TouchableOpacity onPress={() => copyText(code.code, t('Codice copiato ✓', 'Code copied ✓'))} style={{ borderWidth: 1, borderColor: c.primary, borderRadius: 8, padding: 8 }} accessibilityLabel={t('Copia codice', 'Copy code')}>
                    <Copy color={c.primary} size={15} weight="bold" />
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => shareInviteCode(code.code)} style={{ backgroundColor: c.primary, borderRadius: 8, padding: 8 }} accessibilityLabel={t('Condividi codice', 'Share code')}>
                    <ShareNetwork color="#fff" size={15} weight="bold" />
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => revokeInviteCode(code)} style={{ backgroundColor: '#e74c3c18', borderRadius: 8, padding: 8 }} accessibilityLabel={t('Revoca codice', 'Revoke code')}>
                    <Trash color="#e74c3c" size={15} weight="bold" />
                  </TouchableOpacity>
                </View>
              )}
            </View>
          ))}
        </View>
      )}
    </ScrollView>
    );
  };

  const renderUsers = () => {
    const now = Date.now();
    const THIRTY_DAYS = 30 * 24 * 60 * 60 * 1000;
    const expiringSoon = usersList.filter((u: any) =>
      u.role === 'coach' &&
      !u.subscriptionExpired &&
      u.subscriptionExpiry != null &&
      (u.subscriptionExpiry - now) > 0 &&
      (u.subscriptionExpiry - now) < THIRTY_DAYS
    );
    const roleLabel = (r: string) => r === 'superadmin' ? 'SUPER ADMIN' : r === 'admin' ? 'ADMIN' : 'COACH';
    const roleColor = (r: string) => r === 'superadmin' ? '#f1c40f' : r === 'admin' ? '#9b59b6' : c.textDim;
    const actionBtn = (label: string, color: string, onPress: () => void, disabled = false) => (
      <TouchableOpacity onPress={onPress} disabled={disabled}
        style={{ backgroundColor: color + '22', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 7, opacity: disabled ? 0.5 : 1 }}>
        <Text style={{ color, fontSize: 12, fontWeight: '700' }}>{label}</Text>
      </TouchableOpacity>
    );
    return (
    <ScrollView style={s.form}>
      <Text style={s.hint}>
        {isSuperAdmin
          ? t('Sei il Super Admin: puoi gestire utenti, licenze, blocchi e ruoli admin.', 'You are the Super Admin: manage users, licenses, blocks and admin roles.')
          : t('Gestisci licenze e blocchi degli account coach.', 'Manage coach licenses and blocks.')}
      </Text>
      {expiringSoon.length > 0 && (
        <View style={{ backgroundColor: '#f39c1222', borderRadius: 12, padding: 12, marginBottom: 14, borderWidth: 1, borderColor: '#f39c12' }}>
          <Text style={{ color: '#f39c12', fontWeight: '700', fontSize: 13, marginBottom: 6 }}>
            {t('Licenze in scadenza entro 30 giorni', 'Licenses expiring within 30 days')} ({expiringSoon.length})
          </Text>
          {expiringSoon.map((u: any) => {
            const daysLeft = Math.ceil((u.subscriptionExpiry - now) / (24 * 60 * 60 * 1000));
            return (
              <Text key={u.id} style={{ color: '#f39c12', fontSize: 12, marginTop: 2 }}>
                • {u.name || u.email} — {t('scade in', 'expires in')} {daysLeft} {t('giorni', 'days')}
              </Text>
            );
          })}
        </View>
      )}
      {isSuperAdmin && (
        <View style={{ backgroundColor: c.bgCard, borderRadius: 12, padding: 14, marginBottom: 14, borderWidth: 1, borderColor: '#f1c40f55' }}>
          <Text style={s.sectionLabel}>{t('Promuovi ad admin (per email)', 'Promote to admin (by email)')}</Text>
          <TextInput style={[s.input, { marginBottom: 10 }]} value={promoteEmail} onChangeText={setPromoteEmail}
            placeholder="falco@misterprolab.it" placeholderTextColor={c.textDim} autoCapitalize="none" keyboardType="email-address" />
          <TouchableOpacity style={[s.saveBtn, { marginTop: 0, opacity: promoting || !promoteEmail.trim() ? 0.6 : 1 }]}
            onPress={promoteByEmail} disabled={promoting || !promoteEmail.trim()}>
            <Crown color={c.bg} size={16} weight="bold" />
            <Text style={s.saveBtnText}>{promoting ? t('Promozione...', 'Promoting...') : t('Promuovi ad Admin', 'Promote to Admin')}</Text>
          </TouchableOpacity>
          <Text style={s.hint}>{t('L\'utente deve essersi già registrato con un codice invito.', 'The user must already be registered with an invite code.')}</Text>
        </View>
      )}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: c.bgCard, borderWidth: 1, borderColor: c.border, borderRadius: 10, paddingHorizontal: 12, minHeight: 46, marginBottom: 12 }}>
        <MagnifyingGlass color={c.textDim} size={18} />
        <TextInput
          style={{ flex: 1, fontSize: 14, color: c.text, paddingVertical: 10 }}
          value={userSearch}
          onChangeText={setUserSearch}
          placeholder={t('Cerca utente per nome, email o squadra…', 'Search user by name, email or team…')}
          placeholderTextColor={c.textDim}
          autoCapitalize="none"
        />
        {userSearch ? (
          <TouchableOpacity onPress={() => setUserSearch('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <X color={c.textDim} size={16} weight="bold" />
          </TouchableOpacity>
        ) : null}
      </View>
      {usersLoading && <Text style={{ color: c.textDim, textAlign: 'center', marginTop: 20 }}>{t('Caricamento...', 'Loading...')}</Text>}
      {usersList.filter((u: any) => {
        const q = userSearch.trim().toLowerCase();
        if (!q) return true;
        return `${u.name ?? ''} ${u.email ?? ''} ${u.teamName ?? ''}`.toLowerCase().includes(q);
      }).map((u: any) => {
        const isEditing = editingUserId === u.id;
        const expired = u.subscriptionExpired;
        const isSelf = !!userEmail && u.email === userEmail;
        const manageable = canManageUser(u) && !isSelf;
        const busy = actionUserId === u.id;
        const expiryDate = formatTsIt(u.subscriptionExpiry);
        const tpInfo = tempPasswordInfo?.userId === u.id ? tempPasswordInfo : null;
        const statusColor = u.blocked ? '#e74c3c' : u.subscriptionStatus === 'active' ? c.primary : u.subscriptionStatus === 'trial' ? '#f39c12' : '#e74c3c';
        return (
          <View key={u.id} style={{ backgroundColor: c.bgCard, borderRadius: 12, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: u.blocked ? '#e74c3c66' : expired ? '#e74c3c44' : c.border }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: c.text, fontWeight: '700', fontSize: 14 }}>{u.name || u.email}{isSelf ? ` (${t('tu', 'you')})` : ''}</Text>
                {u.name && <Text style={{ color: c.textDim, fontSize: 11, marginTop: 1 }}>{u.email}</Text>}
                {u.teamName && <Text style={{ color: c.textDim, fontSize: 11 }}>{u.teamName}</Text>}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
                  <View style={{ backgroundColor: roleColor(u.role) + '22', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 }}>
                    <Text style={{ color: roleColor(u.role), fontSize: 11, fontWeight: '800' }}>{roleLabel(u.role)}</Text>
                  </View>
                  <View style={{ backgroundColor: statusColor + '22', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 }}>
                    <Text style={{ color: statusColor, fontSize: 11, fontWeight: '800', textTransform: 'uppercase' }}>{u.blocked ? t('BLOCCATO', 'BLOCKED') : expired ? t('SCADUTO', 'EXPIRED') : u.subscriptionStatus === 'trial' ? t('PROVA', 'TRIAL') : t('ATTIVO', 'ACTIVE')}</Text>
                  </View>
                  {u.role === 'coach' && (
                    <Text style={{ color: expired ? '#e74c3c' : c.textDim, fontSize: 11 }}>
                      {t('Scade', 'Expires')}: {expiryDate}
                    </Text>
                  )}
                  {u.mustChangePassword && (
                    <View style={{ backgroundColor: '#2980b922', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 }}>
                      <Text style={{ color: '#2980b9', fontSize: 11, fontWeight: '700' }}>{t('Password da cambiare', 'Password to change')}</Text>
                    </View>
                  )}
                </View>
              </View>
            </View>
            {manageable && (
              <View style={{ flexDirection: 'row', gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
                {actionBtn(isEditing ? t('Annulla', 'Cancel') : t('Licenza', 'License'), c.primary, () => {
                  if (isEditing) { setEditingUserId(null); return; }
                  setEditingUserId(u.id);
                  setEditStatusInput(u.subscriptionStatus ?? 'active');
                  if (u.subscriptionExpiry) {
                    const d = new Date(u.subscriptionExpiry);
                    setEditExpiryInput(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
                  } else setEditExpiryInput('');
                })}
                {u.role === 'coach' && actionBtn(t('+12 mesi', '+12 months'), c.primary, () => extendSubscription(u), busy)}
                {actionBtn(u.blocked ? t('Sblocca', 'Unblock') : t('Blocca', 'Block'), '#e67e22', () => toggleBlock(u), busy)}
                {actionBtn(t('Reset password', 'Reset password'), '#2980b9', () => resetPassword(u), busy)}
                {isSuperAdmin && u.role === 'coach' && actionBtn(t('Promuovi Admin', 'Make Admin'), '#9b59b6', () => changeRole(u, 'admin'), busy)}
                {isSuperAdmin && u.role === 'admin' && actionBtn(t('Declassa Coach', 'Demote to Coach'), '#9b59b6', () => changeRole(u, 'coach'), busy)}
                {isSuperAdmin && (
                  <TouchableOpacity onPress={() => confirmDeleteUser(u)} disabled={deletingUserId === u.id}
                    style={{ backgroundColor: '#e74c3c18', borderRadius: 8, padding: 8, opacity: deletingUserId === u.id ? 0.5 : 1 }}>
                    <Trash color="#e74c3c" size={16} weight="bold" />
                  </TouchableOpacity>
                )}
              </View>
            )}

            {tpInfo && (
              <View style={{ marginTop: 12, backgroundColor: '#2980b914', borderRadius: 10, padding: 14, borderWidth: 1, borderColor: '#2980b955' }}>
                <Text style={{ color: c.textDim, fontSize: 12, marginBottom: 6 }}>
                  {t('Password temporanea per', 'Temporary password for')} {tpInfo.email}:
                </Text>
                <TouchableOpacity onPress={() => { try { (Clipboard as any).setString(tpInfo.password); setTempCopied(true); } catch {} }} style={{ paddingVertical: 4 }}>
                  <Text style={{ color: '#2980b9', fontSize: 22, fontWeight: '800', letterSpacing: 2 }}>{tpInfo.password}</Text>
                </TouchableOpacity>
                <Text style={{ color: c.textDim, fontSize: 12, marginTop: 4 }}>
                  {tempCopied ? t('Copiata. ', 'Copied. ') : t('Tocca per copiarla. ', 'Tap to copy. ')}
                  {t('Comunicarla all\'utente: dovrà cambiarla al primo accesso. Questa password non verrà mostrata di nuovo.', 'Share it with the user: they will have to change it at first sign-in. This password will not be shown again.')}
                </Text>
                <TouchableOpacity onPress={() => setTempPasswordInfo(null)} style={{ marginTop: 10, alignSelf: 'flex-start', backgroundColor: c.bgCard, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 7, borderWidth: 1, borderColor: c.border }}>
                  <Text style={{ color: c.text, fontSize: 12, fontWeight: '700' }}>{t('Ho capito, chiudi', 'Got it, close')}</Text>
                </TouchableOpacity>
              </View>
            )}

            {isEditing && manageable && (
              <View style={{ marginTop: 12, borderTopWidth: 1, borderTopColor: c.border, paddingTop: 12 }}>
                <Text style={s.sectionLabel}>{t('Stato licenza', 'License status')}</Text>
                <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
                  {(['trial', 'active', 'expired'] as const).map(st => (
                    <TouchableOpacity
                      key={st}
                      onPress={() => setEditStatusInput(st)}
                      style={{
                        flex: 1, paddingVertical: 8, borderRadius: 8, alignItems: 'center',
                        backgroundColor: editStatusInput === st ? (st === 'active' ? c.primary : st === 'trial' ? '#f39c12' : '#e74c3c') : c.bgCard,
                        borderWidth: 1, borderColor: editStatusInput === st ? 'transparent' : c.border,
                      }}
                    >
                      <Text style={{ color: editStatusInput === st ? '#000' : c.textDim, fontSize: 12, fontWeight: '700', textTransform: 'uppercase' }}>{st === 'trial' ? t('PROVA', 'TRIAL') : st === 'active' ? t('ATTIVO', 'ACTIVE') : t('SCADUTO', 'EXPIRED')}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <Text style={s.sectionLabel}>{t('Data di scadenza', 'Expiry date')}</Text>
                <View style={{ marginBottom: 12 }}>
                  <DateField value={editExpiryInput} onChange={setEditExpiryInput} placeholder={t('Scegli la scadenza', 'Pick expiry')} allowClear />
                </View>
                <TouchableOpacity
                  style={[s.saveBtn, { opacity: savingLicense ? 0.6 : 1 }]}
                  onPress={() => saveLicense(u.id)}
                  disabled={savingLicense}
                >
                  <Check color={c.bg} size={16} weight="bold" />
                  <Text style={s.saveBtnText}>{savingLicense ? t('Salvataggio...', 'Saving...') : t('Salva licenza', 'Save license')}</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        );
      })}
      {!usersLoading && usersList.length === 0 && (
        <Text style={{ color: c.textDim, textAlign: 'center', marginTop: 32 }}>{t('Nessun utente registrato', 'No users registered')}</Text>
      )}
      {!usersLoading && usersList.length > 0 && userSearch.trim() && usersList.filter((u: any) => `${u.name ?? ''} ${u.email ?? ''} ${u.teamName ?? ''}`.toLowerCase().includes(userSearch.trim().toLowerCase())).length === 0 && (
        <Text style={{ color: c.textDim, textAlign: 'center', marginTop: 24 }}>{t('Nessun utente corrisponde alla ricerca', 'No user matches the search')}</Text>
      )}
    </ScrollView>
    );
  };

  const sectionTitle = () => {
    switch (section) {
      case 'profile':   return t('Profilo', 'Profile');
      case 'team':      return t('Squadra', 'Team');
      case 'team-edit': return editingTeamId ? t('Modifica squadra', 'Edit team') : t('Nuova squadra', 'New team');
      case 'language':  return t('Lingua', 'Language');
      case 'theme':     return t('Tema e personalizzazione', 'Theme & personalization');
      case 'personalize': return t('Tema e personalizzazione', 'Theme & personalization');
      case 'info':      return t('Informazioni', 'About');
      case 'invite':    return t('Codici Invito', 'Invite Codes');
      case 'users':     return t('Pannello Admin', 'Admin Panel');
      case 'email':     return t('Email e recupero password', 'Email and password recovery');
      default:          return t('Impostazioni', 'Settings');
    }
  };

  const canGoBack = section !== 'menu';
  const goBack = () => { if (section === 'team-edit') setSection('team'); else setSection('menu'); };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={s.safe} edges={['top', 'left', 'right']}>
        <View style={s.header}>
          {canGoBack ? (
            <TouchableOpacity style={s.backBtn} onPress={goBack}>
              <Text style={s.backText}>← {t('Indietro', 'Back')}</Text>
            </TouchableOpacity>
          ) : <View style={{ width: 80 }} />}
          <Text style={s.title}>{sectionTitle()}</Text>
          <TouchableOpacity style={s.closeBtn} onPress={onClose}>
            <X color={c.textMuted} size={20} weight="bold" />
          </TouchableOpacity>
        </View>

        <View style={s.body}>
          {section === 'menu'      && renderMenu()}
          {section === 'profile'   && renderProfile()}
          {section === 'team'      && renderTeams()}
          {section === 'team-edit' && renderTeamEdit()}
          {section === 'language'  && renderLanguage()}
          {section === 'theme'     && renderTheme()}
          {section === 'personalize' && renderTheme()}
          {section === 'info'      && renderInfo()}
          {section === 'invite'    && renderInvite()}
          {section === 'users'     && renderUsers()}
          {section === 'email'     && renderEmail()}
        </View>
      </SafeAreaView>

      {/* Reset Season confirm overlay */}
      {showResetConfirm && (
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center', zIndex: 999 }}>
          <View style={{ backgroundColor: c.bgCard, borderRadius: 16, padding: 24, margin: 24, maxWidth: 360, width: '90%' }}>
            <Text style={{ color: c.text, fontSize: 18, fontWeight: '700', marginBottom: 10 }}>
              {t('Nuova stagione', 'New season')}
            </Text>
            <Text style={{ color: c.textDim, fontSize: 14, lineHeight: 20, marginBottom: 24 }}>
              {t(
                'Questa operazione eliminerà definitivamente tutte le partite, i giocatori e le sedute. Le esercitazioni di default rimarranno. Continuare?',
                'This will permanently delete all matches, players and sessions. Default exercises will remain. Continue?'
              )}
            </Text>
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <TouchableOpacity
                style={{ flex: 1, paddingVertical: 12, borderRadius: 8, backgroundColor: c.bgInput, alignItems: 'center' }}
                onPress={() => setShowResetConfirm(false)}
                disabled={resetLoading}
              >
                <Text style={{ color: c.text, fontWeight: '600' }}>{t('Annulla', 'Cancel')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={{ flex: 1, paddingVertical: 12, borderRadius: 8, backgroundColor: '#e74c3c', alignItems: 'center', opacity: resetLoading ? 0.6 : 1 }}
                onPress={doResetSeason}
                disabled={resetLoading}
              >
                <Text style={{ color: '#fff', fontWeight: '700' }}>
                  {resetLoading ? t('Attendi...', 'Wait...') : t('Reimposta', 'Reset')}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}

      {/* Reset done overlay */}
      {resetDone && (
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center', zIndex: 999 }}>
          <View style={{ backgroundColor: c.bgCard, borderRadius: 16, padding: 24, margin: 24, maxWidth: 360, width: '90%', alignItems: 'center' }}>
            <CheckCircle color={c.primary} size={44} weight="fill" style={{ marginBottom: 12 }} />
            <Text style={{ color: c.text, fontSize: 18, fontWeight: '700', marginBottom: 8, textAlign: 'center' }}>
              {t('Stagione reimpostata', 'Season reset')}
            </Text>
            <Text style={{ color: c.textDim, fontSize: 14, textAlign: 'center', marginBottom: 24 }}>
              {t('Puoi ricominciare da capo con una nuova stagione.', 'You can start fresh with a new season.')}
            </Text>
            <TouchableOpacity
              style={{ paddingVertical: 12, paddingHorizontal: 32, borderRadius: 8, backgroundColor: c.primary }}
              onPress={() => { setResetDone(false); onClose(); router.replace('/'); }}
            >
              <Text style={{ color: '#fff', fontWeight: '700' }}>{t('Ok', 'Ok')}</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}
    </Modal>
  );
}

function mkStyles(c: ThemeColors) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: c.bg },
    header: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      paddingHorizontal: 20, paddingVertical: 14,
      borderBottomWidth: 1, borderBottomColor: c.border,
    },
    title: { fontSize: 17, fontWeight: '700', color: c.text },
    backBtn: { minWidth: 80 },
    backText: { color: c.primary, fontSize: 14, fontWeight: '600' },
    closeBtn: { minWidth: 80, alignItems: 'flex-end' },
    body: { flex: 1, minHeight: 0 },

    menuScroll: { flex: 1, minHeight: 0 },
    menuList: { paddingTop: 8, paddingBottom: 40 },
    menuItem: {
      flexDirection: 'row', alignItems: 'center',
      paddingHorizontal: 20, paddingVertical: 18,
      borderBottomWidth: 1, borderBottomColor: c.border,
    },
    menuIcon: { width: 38, height: 38, borderRadius: 10, backgroundColor: c.bgCard, alignItems: 'center', justifyContent: 'center', marginRight: 14 },
    menuText: { flex: 1 },
    menuTitle: { fontSize: 15, fontWeight: '600', color: c.text },
    menuSub: { fontSize: 12, color: c.textMuted, marginTop: 2 },

    form: { flex: 1, padding: 20 },
    sectionLabel: { fontSize: 11, fontWeight: '800', color: c.textDim, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 12, marginTop: 4 },
    fieldLabel: { fontSize: 12, fontWeight: '600', color: c.textMuted, marginBottom: 6, marginTop: 16, textTransform: 'uppercase', letterSpacing: 0.5 },
    input: { backgroundColor: c.bgCard, borderWidth: 1, borderColor: c.border, borderRadius: 12, padding: 14, color: c.text, fontSize: 16 },
    hint: { fontSize: 12, color: c.textDim, marginTop: 8, lineHeight: 17 },
    saveBtn: { marginTop: 28, backgroundColor: c.primary, borderRadius: 14, paddingVertical: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
    saveBtnDisabled: { opacity: 0.4 },
    saveBtnText: { color: c.bg, fontWeight: '700', fontSize: 16 },
    billingBtn: {
      marginTop: 14, backgroundColor: c.primary, borderRadius: 14,
      paddingHorizontal: 20, paddingVertical: 14,
      alignItems: 'center', justifyContent: 'center',
    },
    billingBtnTitle: { color: c.bg, fontWeight: '800', fontSize: 16, lineHeight: 20, textAlign: 'center' },
    billingBtnPrice: { color: c.bg, fontWeight: '700', fontSize: 13.5, lineHeight: 18, textAlign: 'center', marginTop: 3, opacity: 0.92 },
    emptyText: { color: c.textMuted, textAlign: 'center', marginTop: 30, fontSize: 14 },

    teamRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: c.bgCard, borderRadius: 14, padding: 12, marginBottom: 10, borderWidth: 1, borderColor: c.border },
    teamLogo: { width: 44, height: 44, borderRadius: 10, marginRight: 12 },
    teamLogoEmpty: { backgroundColor: c.bgCardAlt, alignItems: 'center', justifyContent: 'center' },
    teamInfo: { flex: 1 },
    teamName: { fontSize: 14, fontWeight: '700', color: c.text },
    teamSeason: { fontSize: 12, color: c.textMuted, marginTop: 2 },
    teamActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    teamActionBtn: { padding: 6 },
    activeIndicator: { backgroundColor: c.primary + '20', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 },
    activeText: { color: c.primary, fontSize: 11, fontWeight: '700' },
    addBtn: { marginTop: 4, backgroundColor: c.primaryDark, borderRadius: 14, paddingVertical: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
    addBtnText: { color: c.bg, fontWeight: '700', fontSize: 16 },

    logoPicker: { marginTop: 4, height: 100, backgroundColor: c.bgCard, borderRadius: 14, borderWidth: 1, borderColor: c.border, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' },
    logoPreview: { width: 80, height: 80, borderRadius: 10 },
    logoEmpty: { alignItems: 'center', gap: 6 },
    logoEmptyText: { color: c.textDim, fontSize: 13 },
    removeLogoBtn: { marginTop: 8, alignSelf: 'center' },
    removeLogoText: { color: c.danger, fontSize: 13 },

    langList: { padding: 20, gap: 10 },
    langOption: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: c.bgCard, borderRadius: 14, padding: 16, borderWidth: 1, borderColor: c.border },
    langActive: { borderColor: c.primary },
    langFlag: { fontSize: 24 },
    langLabel: { flex: 1, fontSize: 15, fontWeight: '600', color: c.textMuted },
    langLabelActive: { color: c.text },

    // Theme section
    themeGrid: { gap: 10 },
    themeCard: {
      flexDirection: 'row', alignItems: 'center', gap: 14,
      backgroundColor: c.bgCard, borderRadius: 14, padding: 14,
      borderWidth: 1.5, borderColor: c.border,
    },
    themeCardActive: { borderColor: c.primary, backgroundColor: c.primary + '18' },
    themePreviewBox: {
      width: 44, height: 28, borderRadius: 8,
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
      gap: 4, paddingHorizontal: 6,
      borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)',
    },
    themePreviewDot: { width: 10, height: 10, borderRadius: 5, borderWidth: 1, borderColor: 'rgba(0,0,0,0.2)' },
    themeCardLabel: { flex: 1, fontSize: 15, fontWeight: '600', color: c.textMuted },
    customSection: { marginTop: 24 },
    paletteGrid: {
      flexDirection: 'row', flexWrap: 'wrap', gap: 10,
    },
    paletteCell: {
      width: 38, height: 38, borderRadius: 10,
      alignItems: 'center', justifyContent: 'center',
      borderWidth: 2, borderColor: 'transparent',
    },
    paletteCellActive: { borderColor: c.text, transform: [{ scale: 1.15 }] },
    previewStrip: {
      marginTop: 20, borderRadius: 12, height: 48,
      flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, gap: 12,
      overflow: 'hidden',
    },
    previewStripAccent: { width: 20, height: 20, borderRadius: 10, borderWidth: 1, borderColor: 'rgba(0,0,0,0.2)' },
    previewStripText: { fontSize: 14, fontWeight: '700' },

    // Info section
    infoBlock: { marginBottom: 24 },
    infoLabel: { fontSize: 11, fontWeight: '800', color: c.textDim, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 10 },
    infoRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: c.border },
    infoKey: { fontSize: 14, color: c.textMuted },
    infoValue: { fontSize: 14, fontWeight: '600', color: c.text },
    infoLinkRow: { paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: c.border },
    infoLink: { fontSize: 14, color: '#3498db', fontWeight: '600' },
  });
}
