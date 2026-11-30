import React from 'react';
import { StyleSheet, Text, View, Modal, TouchableOpacity, ScrollView, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { useColors } from '@/hooks/useColors';
import { useApp } from '@/context/AppContext';
import { router } from 'expo-router';

export function PremiumModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const colors = useColors();
  const { isPro, setIsPro, purchasePro, restorePro } = useApp();
  const [selectedPlan, setSelectedPlan] = React.useState<"monthly" | "annual">("annual");
  const [offerings, setOfferings] = React.useState<any>(null);
  const [loading, setLoading] = React.useState(false);

  React.useEffect(() => {
    if (visible) {
      import("@/lib/purchases").then(m => m.getOfferings()).then(o => setOfferings(o));
    }
  }, [visible]);

  const handleSubscribe = async () => {
    if (!offerings) return;
    const pack = selectedPlan === "monthly" ? offerings.monthly : offerings.annual;
    if (!pack) return;
    
    setLoading(true);
    const success = await purchasePro(pack);
    setLoading(false);
    if (success) onClose();
  };

  const features = [
    { icon: 'camera', title: 'AI Meal Scanner', desc: 'Scan any meal to estimate carbs & sodium.', comingSoon: true },
    { icon: 'document-text', title: 'Doctor PDF Reports', desc: 'Export professional 30-day trend reports.', comingSoon: true },
    { icon: 'people', title: 'Family Sync', desc: 'Real-time monitoring for your loved ones.', comingSoon: true },
    { icon: 'flash', title: 'Risk Forecasts', desc: 'Get warned of spikes 60 minutes in advance.', comingSoon: false },
    { icon: 'cloud-upload', title: 'Unlimited Cloud Sync', desc: 'Access your data on any device, anytime.', comingSoon: false },
  ];

  return (
    <Modal visible={visible} transparent animationType="slide">
      <View style={styles.overlay}>
        <BlurView intensity={30} style={StyleSheet.absoluteFill} tint="dark" />
        
        <View style={[styles.content, { backgroundColor: colors.background }]}>
          <LinearGradient
            colors={['#8B5CF6', '#3B82F6']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.header}
          >
            <TouchableOpacity style={styles.closeBtn} onPress={onClose}>
              <Ionicons name="close" size={24} color="#fff" />
            </TouchableOpacity>
            <Ionicons name="sparkles" size={48} color="#fff" style={styles.headerIcon} />
            <Text style={styles.headerTitle}>HEEDKEA PRO</Text>
            <Text style={styles.headerSub}>Unlock your full health intelligence</Text>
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
                    {f.comingSoon && (
                      <View style={[styles.comingSoonBadge, { backgroundColor: colors.primary + '20' }]}>
                        <Text style={[styles.comingSoonText, { color: colors.primary }]}>SOON</Text>
                      </View>
                    )}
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
            >
              <View>
                <Text style={[styles.planTitle, { color: colors.foreground }]}>Monthly Plan</Text>
                <Text style={[styles.planPrice, { color: colors.mutedForeground }]}>$9.99 / month</Text>
              </View>
              <Ionicons name={selectedPlan === "monthly" ? "radio-button-on" : "radio-button-off"} size={24} color={selectedPlan === "monthly" ? colors.accent : colors.border} />
            </TouchableOpacity>

            <TouchableOpacity 
              style={[styles.planBtn, { borderColor: selectedPlan === "annual" ? colors.accent : colors.border, backgroundColor: selectedPlan === "annual" ? colors.accent + '05' : 'transparent' }]}
              onPress={() => setSelectedPlan("annual")}
            >
              <View>
                <View style={styles.bestValueRow}>
                  <Text style={[styles.planTitle, { color: colors.foreground }]}>Annual Plan</Text>
                  <View style={styles.bestValueBadge}><Text style={styles.bestValueText}>BEST VALUE</Text></View>
                </View>
                <Text style={[styles.planPrice, { color: colors.mutedForeground }]}>$79.99 / year ($6.66/mo)</Text>
              </View>
              <Ionicons name={selectedPlan === "annual" ? "radio-button-on" : "radio-button-off"} size={24} color={selectedPlan === "annual" ? colors.accent : colors.border} />
            </TouchableOpacity>

            <TouchableOpacity 
              style={[styles.subscribeBtn, { backgroundColor: isPro ? colors.success : colors.accent, opacity: (loading || !offerings) ? 0.6 : 1 }]}
              onPress={() => {
                if (!isPro) {
                  handleSubscribe();
                } else {
                  onClose();
                }
              }}
              disabled={loading || (!isPro && !offerings)}
            >
              <Text style={styles.subscribeText}>
                {loading ? "Processing..." : isPro ? "You are PRO" : "Start 7-Day Free Trial"}
              </Text>
            </TouchableOpacity>

            {!isPro && (
              <TouchableOpacity onPress={restorePro} style={styles.restoreBtn}>
                <Text style={[styles.restoreText, { color: colors.mutedForeground }]}>Restore Purchases</Text>
              </TouchableOpacity>
            )}
            
            <Text style={[styles.disclaimer, { color: colors.mutedForeground }]}>
              Cancel anytime in your {Platform.OS === 'ios' ? 'App Store' : 'Google Play'} account settings.{"\n"}
              Payment charged at confirmation. Subscription auto-renews unless cancelled at least 24 hours before period end.
            </Text>
            
            <View style={styles.legalLinksRow}>
              <TouchableOpacity onPress={() => { onClose(); router.push("/terms" as any); }}>
                <Text style={styles.legalLink}>Terms of Use</Text>
              </TouchableOpacity>
              <Text style={styles.legalDivider}>•</Text>
              <TouchableOpacity onPress={() => { onClose(); router.push("/privacy" as any); }}>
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
    top: 20,
    right: 20,
    padding: 8,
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
    color: 'rgba(255,255,255,0.8)',
    marginTop: 4,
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
  comingSoonBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  comingSoonText: {
    fontSize: 9,
    fontWeight: '800',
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
    backgroundColor: '#10B981',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    marginLeft: 8,
  },
  bestValueText: {
    color: '#fff',
    fontSize: 9,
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
    fontSize: 11,
    color: 'rgba(0,0,0,0.4)',
    marginTop: 12,
  },
  restoreBtn: {
    marginTop: 16,
    alignItems: 'center',
  },
  restoreText: {
    fontSize: 12,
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
    fontSize: 11,
    fontFamily: 'Inter_500Medium',
    color: '#6366F1',
    textDecorationLine: 'underline',
  },
  legalDivider: {
    fontSize: 11,
    color: 'rgba(0,0,0,0.3)',
  },
});
