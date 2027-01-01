/**
 * Stato abbonamento visibile: banner quando restano ≤3 giorni o è scaduto.
 * In scadenza/scaduto l'app resta consultabile in sola lettura (il server
 * blocca le scritture); il rinnovo avviene contattando MisterProLab.
 */
import React, { useMemo } from "react";
import { View, Text, StyleSheet, TouchableOpacity } from "react-native";
import { Warning, LockSimple } from "phosphor-react-native";
import { useTheme } from "../lib/themeStore";
import type { ThemeColors } from "../lib/themeStore";
import { useI18n } from "../lib/i18n";
import { getSubscriptionExpiry, getSubscriptionStatus, getSubscriptionExpiredKind, isSubscriptionExpired, isStaffRole, getRole, isBillingEnabled } from "../lib/authStore";
import { formatTsIt, daysUntil } from "../lib/dateUtils";
import { billingPriceLabel, openStripeBilling } from "../lib/billing";

export function subscriptionInfo() {
  const status = getSubscriptionStatus();
  const expiry = getSubscriptionExpiry();
  // Solo il verdetto del server (sincronizzato da /auth/me): stato locale o
  // orologio del telefono non devono dichiarare scaduta una licenza attiva.
  const expired = isSubscriptionExpired();
  const daysLeft = daysUntil(expiry);
  return { status, expiry, expired, daysLeft, expiredKind: getSubscriptionExpiredKind(), isStaff: isStaffRole(getRole()) };
}

function mkStyles(c: ThemeColors) {
  return StyleSheet.create({
    banner: { flexDirection: "row", gap: 11, borderWidth: 1, borderRadius: 14, padding: 14, marginBottom: 16, alignItems: "flex-start" },
    title: { fontSize: 14, fontWeight: "900" },
    sub: { fontSize: 12.5, lineHeight: 17, marginTop: 2 },
    billingBtn: {
      alignSelf: "stretch", backgroundColor: c.primary, borderRadius: 12,
      paddingHorizontal: 16, paddingVertical: 12, marginTop: 12,
      alignItems: "center", justifyContent: "center",
    },
    billingBtnTitle: { color: c.bg, fontWeight: "900", fontSize: 14, lineHeight: 18, textAlign: "center" },
    billingBtnPrice: { color: c.bg, fontWeight: "700", fontSize: 12.5, lineHeight: 17, textAlign: "center", marginTop: 2, opacity: 0.92 },
  });
}

export default function SubscriptionBanner() {
  const c = useTheme((s) => s.colors);
  const s = useMemo(() => mkStyles(c), [c]);
  const { t } = useI18n();
  const info = subscriptionInfo();
  if (info.isStaff) return null;
  if (!info.expired && (info.daysLeft == null || info.daysLeft > 3)) return null;

  if (info.expired) {
    return (
      <View style={[s.banner, { backgroundColor: c.danger + "14", borderColor: c.danger + "66" }]}>
        <LockSimple color={c.danger} size={22} weight="fill" />
        <View style={{ flex: 1 }}>
          <Text style={[s.title, { color: c.danger }]}>{info.expiredKind === "trial" ? t("Trial scaduto — sola lettura", "Trial expired — read-only") : t("Abbonamento scaduto — sola lettura", "Subscription expired — read-only")}</Text>
          <Text style={[s.sub, { color: c.textMuted }]}>
            {t(
              `Puoi consultare tutti i tuoi dati, ma non salvarne di nuovi. Rinnova con Stripe oppure contatta MisterProLab${info.expiry ? ` · scaduto il ${formatTsIt(info.expiry)}` : ""}.`,
              "You can view your data but not save changes. Contact MisterProLab to renew."
            )}
          </Text>
          {isBillingEnabled() && (
            <TouchableOpacity onPress={openStripeBilling} style={s.billingBtn} activeOpacity={0.85}>
              <Text style={s.billingBtnTitle}>{t("Rinnova ora", "Renew now")}</Text>
              <Text style={s.billingBtnPrice}>{billingPriceLabel()}</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    );
  }

  return (
    <View style={[s.banner, { backgroundColor: c.accent + "14", borderColor: c.accent + "66" }]}>
      <Warning color={c.accent} size={22} weight="fill" />
      <View style={{ flex: 1 }}>
        <Text style={[s.title, { color: c.accent }]}>
          {info.status === "trial"
            ? t(`Prova gratuita: ${info.daysLeft} ${info.daysLeft === 1 ? "giorno rimasto" : "giorni rimasti"}`, `Free trial: ${info.daysLeft} days left`)
            : t(`Abbonamento in scadenza: ${info.daysLeft} ${info.daysLeft === 1 ? "giorno rimasto" : "giorni rimasti"}`, `Subscription expiring: ${info.daysLeft} days left`)}
        </Text>
        <Text style={[s.sub, { color: c.textMuted }]}>
          {t(
            info.status === "trial"
              ? `Scade il ${formatTsIt(info.expiry)}. Attiva ora il rinnovo automatico con Stripe: il primo addebito parte solo a fine prova.`
              : `Scade il ${formatTsIt(info.expiry)}. Attiva ora il rinnovo automatico con Stripe: l'addebito parte subito e copre i prossimi 12 mesi.`,
            `Expires ${formatTsIt(info.expiry)}. Contact MisterProLab to renew.`
          )}
        </Text>
        {isBillingEnabled() && (
          <TouchableOpacity onPress={openStripeBilling} style={s.billingBtn} activeOpacity={0.85}>
            <Text style={s.billingBtnTitle}>{t("Attiva ora", "Activate now")}</Text>
            <Text style={s.billingBtnPrice}>{billingPriceLabel()}</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}
