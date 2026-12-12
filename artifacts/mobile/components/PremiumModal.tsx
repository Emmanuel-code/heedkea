import React from 'react';
import { StyleSheet, Text, View, Modal, TouchableOpacity, ScrollView, Platform, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { useColors } from '@/hooks/useColors';
import { useApp } from '@/context/AppContext';
import { router } from 'expo-router';
import {
  getPurchasesUnavailableReason,
  PRO_FEATURES,
  PRO_PRICE_ANNUAL,
  PRO_PRICE_ANNUAL_PER_MONTH,
  PRO_PRICE_MONTHLY,
} from '@/lib/purchases';

export function PremiumModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const colors = useColors();
  const { isPro, purchasePro, restorePro } = useApp();
  const [selectedPlan, setSelectedPlan] = React.useState<"monthly" | "annual">("annual");
  const [offerings, setOfferings] = React.useState<any>(null);
  const [loading, setLoading] = React.useState(false);
  const [unavailable, setUnavailable] = React.useState<string | null>(null);
  const fetchedRef = React.useRef(false);

  const loadOfferings = React.useCallback(async () => {
    const m = await import("@/lib/purchases");
    const o = await m.getOfferings();
    setOfferings(o);
    setUnavailable(o ? null : getPurchasesUnavailableReason() ?? "Subscription plans could not be loaded. Check your connection and try again.");
    fetchedRef.current = !!o;
  }, []);

  React.useEffect(() => {
    // Fetch once per successful load, not on every open.
    if (visible && !fetchedRef.current) {
      loadOfferings();
    }
  }, [visible, loadOfferings]);

  const handleSubscribe = async () => {
    if (!offerings) {
      Alert.alert("Plans unavailable", unavailable ?? "Subscription plans could not be loaded. Check your connection and try again.");
      return;
    }
    const pack = selectedPlan === "monthly" ? offerings.monthly : offerings.annual;
    if (!pack) {
      Alert.alert("Plan unavailable", "That plan is not available right now. Please try the other plan or try again later.");
      return;
    }
    setLoading(true);
    try {
      const success = await purchasePro(pack);
      if (success) {
        Alert.alert("Success", "Welcome to HEEDKEA PRO! Your subscription is active.");
        onClose();
      } else {
        Alert.alert(
          "Purchase not completed",
          "HEEDKEA PRO was not activated. You may have cancelled, or the store could not complete it. If you were charged, tap Restore Purchases before paying again."
        );
      }
    } finally {
      setLoading(false);
    }
  };

  const handleRestore = async () => {
    setLoading(true);
    try {
      const success = await restorePro();
      if (success) {
        Alert.alert("Restored", "Your HEEDKEA PRO subscription is active again.");
        onClose();
      } else {
        Alert.alert(
          "Nothing to restore",
          "No active HEEDKEA PRO subscription was found for this store account. On a new phone, sign in with the same Google Play (or Apple ID) account you subscribed with, then tap Restore Purchases again."
        );
      }
    } finally {
      setLoading(false);
    }
  };

  // Same truthful list as app/paywall.tsx (single source in lib/purchases).
  const features = PRO_FEATURES;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <BlurView intensity={30} style={StyleSheet.absoluteFill} tint="dark" />
        
        <View style={[styles.content, { backgroundColor: colors.background }]}>
          <LinearGradient
            colors={['#6D28D9', '#1D4ED8']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.header}
          >
            <TouchableOpacity style={styles.closeBtn} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close HEEDKEA PRO offer">
              <Ionicons name="close" size={24} color="#fff" />
            </TouchableOpacity>
            <Ionicons name="sparkles" size={48} color="#fff" style={styles.headerIcon} />
            <Text style={styles.headerTitle}>HEEDKEA PRO</Text>
            <Text style={styles.headerSub}>These features are included with PRO. Core tracking, 1 caregiver with alerts, CSV export, device-screen scanning, and SOS stay free.</Text>
          </LinearGradient>

          <ScrollView style={styles.featureList} showsVerticalScrollIndicator={false}>
            {features.map((f, i) => (
              <View key={i} style={styles.featureItem}>
                <View style={[styles.iconBox, { backgroundColor: colors.accent + '15' }]}>
                  <Ionicons name={f.icon as any} size={22} color={colors.accent} />
                </View>
                <View style={styles.featureText}>
                  <View style={styles.featureHeaderRow}>
                    <Text style={[styles.featureTitle, { color: colors.foreground }]}>{f.title}</Text>
                  </View>
                  <Text style={[styles.featureDesc, { color: colors.mutedForeground }]}>{f.desc}</Text>
                </View>
              </View>
            ))}
          </ScrollView>

          <View style={styles.footer}>
            <TouchableOpacity
              style={[styles.planBtn, { borderColor: selectedPlan === "monthly" ? colors.accent : colors.border, backgroundColor: selectedPlan === "monthly" ? colors.accent + '05' : 'transparent' }]}
              onPress={() => setSelectedPlan("monthly")}
              accessibilityRole="radio"
              accessibilityState={{ selected: selectedPlan === "monthly" }}
              accessibilityLabel={`Monthly plan, ${offerings?.monthly?.product?.priceString || PRO_PRICE_MONTHLY} per month`}
            >
              <View>
                <Text style={[styles.planTitle, { color: colors.foreground }]}>Monthly Plan</Text>
                <Text style={[styles.planPrice, { color: colors.mutedForeground }]}>{offerings?.monthly?.product?.priceString || PRO_PRICE_MONTHLY} / month</Text>
              </View>
              <Ionicons name={selectedPlan === "monthly" ? "radio-button-on" : "radio-button-off"} size={24} color={selectedPlan === "monthly" ? colors.accent : colors.border} />
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.planBtn, { borderColor: selectedPlan === "annual" ? colors.accent : colors.border, backgroundColor: selectedPlan === "annual" ? colors.accent + '05' : 'transparent' }]}
              onPress={() => setSelectedPlan("annual")}
              accessibilityRole="radio"
              accessibilityState={{ selected: selectedPlan === "annual" }}
              accessibilityLabel={`Annual plan, ${offerings?.annual?.product?.priceString || PRO_PRICE_ANNUAL} per year`}
            >
              <View>
                <View style={styles.bestValueRow}>
                  <Text style={[styles.planTitle, { color: colors.foreground }]}>Annual Plan</Text>
                  <View style={styles.bestValueBadge}><Text style={styles.bestValueText}>BEST VALUE</Text></View>
                </View>
                <Text style={[styles.planPrice, { color: colors.mutedForeground }]}>{offerings?.annual?.product?.priceString || PRO_PRICE_ANNUAL} / year ({PRO_PRICE_ANNUAL_PER_MONTH}/month, billed yearly)</Text>
              </View>
              <Ionicons name={selectedPlan === "annual" ? "radio-button-on" : "radio-button-off"} size={24} color={selectedPlan === "annual" ? colors.accent : colors.border} />
            </TouchableOpacity>

            {!isPro && unavailable && (
              <View style={[styles.unavailableBox, { borderColor: colors.border }]} accessibilityRole="alert">
                <Text style={[styles.unavailableText, { color: colors.foreground }]}>Plans unavailable. {unavailable}</Text>
                <TouchableOpacity onPress={loadOfferings} accessibilityRole="button" accessibilityLabel="Retry loading subscription plans" style={styles.retryBtn}>
                  <Text style={[styles.retryText, { color: colors.accent }]}>Try again</Text>
                </TouchableOpacity>
              </View>
            )}

            <TouchableOpacity
              style={[styles.subscribeBtn, { backgroundColor: isPro ? '#047857' : '#0F766E', opacity: loading ? 0.6 : 1 }]}
              accessibilityRole="button"
              accessibilityLabel={isPro ? "You are a HEEDKEA PRO member" : `Subscribe to HEEDKEA PRO, ${selectedPlan} plan`}
              onPress={() => {
                if (!isPro) {
                  handleSubscribe();
                } else {
                  onClose();
                }
              }}
              disabled={loading}
            >
              <Text style={styles.subscribeText}>
                {loading ? "Processing..." : isPro ? "You are PRO" : unavailable ? "Plans Unavailable" : "Subscribe to HEEDKEA PRO"}
              </Text>
            </TouchableOpacity>

            {!isPro && (
              <TouchableOpacity onPress={handleRestore} disabled={loading} style={styles.restoreBtn} accessibilityRole="button" accessibilityLabel="Restore previous purchases">
                <Text style={[styles.restoreText, { color: colors.mutedForeground }]}>Restore Purchases</Text>
              </TouchableOpacity>
            )}
            {!isPro && (
              <Text style={[styles.disclaimer, { color: colors.mutedForeground }]}>
                New phone? Sign in with the same Google Play (or Apple ID) account you subscribed with, then tap Restore Purchases — no need to pay again.
              </Text>
            )}
            
            <Text style={[styles.disclaimer, { color: colors.mutedForeground }]}>
              Cancel anytime in your {Platform.OS === 'ios' ? 'App Store' : 'Google Play'} account settings.{"\n"}
              Payment charged at confirmation. Subscription auto-renews unless cancelled at least 24 hours before period end.
            </Text>
            
            <View style={styles.legalLinksRow}>
              <TouchableOpacity onPress={() => { onClose(); router.push("/terms" as any); }} accessibilityRole="link" accessibilityLabel="Terms of Use" style={styles.legalLinkBtn}>
                <Text style={styles.legalLink}>Terms of Use</Text>
              </TouchableOpacity>
              <Text style={styles.legalDivider}>•</Text>
              <TouchableOpacity onPress={() => { onClose(); router.push("/privacy" as any); }} accessibilityRole="link" accessibilityLabel="Privacy Policy" style={styles.legalLinkBtn}>
                <Text style={styles.legalLink}>Privacy Policy</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  content: {
    height: '90%',
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    overflow: 'hidden',
  },
  header: {
    padding: 32,
    alignItems: 'center',
  },
  closeBtn: {
    position: 'absolute',
    top: 12,
    right: 12,
    padding: 8,
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1,
  },
  headerIcon: {
    marginBottom: 12,
  },
  headerTitle: {
    fontSize: 28,
    fontWeight: '900',
    color: '#fff',
    letterSpacing: 2,
  },
  headerSub: {
    fontSize: 16,
    color: 'rgba(255,255,255,0.95)',
    marginTop: 4,
    textAlign: 'center',
    paddingHorizontal: 12,
  },
  featureList: {
    padding: 24,
  },
  featureItem: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 20,
  },
  iconBox: {
    width: 48,
    height: 48,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 16,
  },
  featureText: {
    flex: 1,
  },
  featureTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  featureHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  featureDesc: {
    fontSize: 14,
    marginTop: 2,
    lineHeight: 18,
  },
  footer: {
    padding: 24,
    paddingTop: 0,
    borderTopWidth: 1,
    borderTopColor: 'rgba(0,0,0,0.05)',
  },
  planBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    borderRadius: 16,
    borderWidth: 1.5,
    marginBottom: 12,
  },
  bestValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  bestValueBadge: {
    backgroundColor: '#047857',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    marginLeft: 8,
  },
  bestValueText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '800',
  },
  planTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  planPrice: {
    fontSize: 13,
    marginTop: 2,
  },
  subscribeBtn: {
    height: 60,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 4,
  },
  subscribeText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '700',
  },
  disclaimer: {
    textAlign: 'center',
    fontSize: 13,
    lineHeight: 18,
    marginTop: 12,
  },
  unavailableBox: { borderWidth: 1, borderRadius: 12, padding: 12, marginTop: 4, gap: 4 },
  unavailableText: { fontSize: 13, lineHeight: 18 },
  retryBtn: { minHeight: 48, justifyContent: 'center', alignSelf: 'flex-start', paddingHorizontal: 8 },
  retryText: { fontSize: 14, fontWeight: '700', textDecorationLine: 'underline' },
  legalLinkBtn: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 8 },
  restoreBtn: {
    marginTop: 8,
    alignItems: 'center',
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  restoreText: {
    fontSize: 14,
    fontFamily: 'Inter_500Medium',
    textDecorationLine: 'underline',
  },
  legalLinksRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    marginTop: 10,
  },
  legalLink: {
    fontSize: 14,
    fontFamily: 'Inter_500Medium',
    color: '#4338CA',
    textDecorationLine: 'underline',
  },
  legalDivider: {
    fontSize: 14,
    color: '#64748B',
  },
});
