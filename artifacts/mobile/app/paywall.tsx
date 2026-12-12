import React, { useEffect, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  ScrollView,
  Alert,
} from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useApp } from "@/context/AppContext";
import {
  getOfferings,
  getPurchasesUnavailableReason,
  PRO_FEATURES,
  PRO_PRICE_ANNUAL,
  PRO_PRICE_ANNUAL_PER_MONTH,
  PRO_PRICE_MONTHLY,
} from "@/lib/purchases";

export default function PaywallScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { isPro, purchasePro, restorePro } = useApp();
  const [offerings, setOfferings] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [purchasing, setPurchasing] = useState(false);
  const [unavailable, setUnavailable] = useState<string | null>(null);

  const loadOfferings = async () => {
    setLoading(true);
    try {
      const offs = await getOfferings();
      setOfferings(offs);
      setUnavailable(offs ? null : getPurchasesUnavailableReason() ?? "Subscription plans could not be loaded. Check your connection and try again.");
    } catch (e) {
      console.error("Failed to load offerings", e);
      setUnavailable("Subscription plans could not be loaded. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOfferings();
  }, []);

  const handlePurchase = async (pack: any) => {
    setPurchasing(true);
    try {
      const success = await purchasePro(pack);
      if (success) {
        Alert.alert("Success", "Welcome to HEEDKEA PRO! Your subscription is active.");
        router.back();
      } else {
        Alert.alert(
          "Purchase not completed",
          "HEEDKEA PRO was not activated. You may have cancelled, or the store could not complete it. If you were charged, tap Restore Purchases before paying again."
        );
      }
    } catch (e) {
      Alert.alert("Purchase not completed", "Something went wrong and HEEDKEA PRO was not activated. If you were charged, tap Restore Purchases.");
    } finally {
      setPurchasing(false);
    }
  };

  const handleRestore = async () => {
    setPurchasing(true);
    try {
      const success = await restorePro();
      if (success) {
        Alert.alert("Restored", "Your HEEDKEA PRO subscription is active again.");
        router.back();
      } else {
        Alert.alert(
          "Nothing to restore",
          "No active HEEDKEA PRO subscription was found for this store account. On a new phone, sign in with the same Google Play (or Apple ID) account you subscribed with, then tap Restore Purchases again."
        );
      }
    } catch (e) {
      Alert.alert("Restore failed", "Purchases could not be restored. Check your connection and try again.");
    } finally {
      setPurchasing(false);
    }
  };

  if (isPro) {
    return (
      <View style={[styles.container, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <View style={styles.header}>
          <TouchableOpacity
            onPress={() => router.back()}
            style={styles.closeBtn}
            accessibilityLabel="Close paywall"
            accessibilityRole="button"
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          >
            <Ionicons name="close" size={28} color="#FFF" />
          </TouchableOpacity>
        </View>
        <View style={styles.content}>
          <Ionicons name="checkmark-circle" size={80} color="#047857" />
          <Text style={styles.title}>You are a PRO User!</Text>
          <Text style={styles.subtitle}>Thank you for supporting HEEDKEA. On a new phone, sign in with the same Google Play (or Apple ID) account and tap Restore Purchases in Settings to bring PRO with you.</Text>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <ScrollView contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 24 }]}>
        <View style={styles.header}>
          <TouchableOpacity
            onPress={() => router.back()}
            style={styles.closeBtn}
            accessibilityLabel="Close paywall"
            accessibilityRole="button"
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          >
            <Ionicons name="close" size={28} color="#FFF" />
          </TouchableOpacity>
        </View>
        
        <View style={styles.hero}>
          <Ionicons name="star" size={60} color="#B45309" />
          <Text style={styles.title}>HEEDKEA PRO</Text>
          <Text style={styles.subtitle}>
            The features below are included with HEEDKEA PRO. Core tracking, 1 caregiver with critical-reading alerts, CSV export, glucometer/BP screen scanning, the on-device Home summary, pharmacy browsing, and SOS stay free.
          </Text>
        </View>

        <View style={styles.features}>
          {PRO_FEATURES.map((f) => (
            <FeatureItem key={f.title} text={`${f.title} — ${f.desc}`} />
          ))}
        </View>

        {/* Social Proof Banner */}
        <View style={styles.socialProof}>
          <Ionicons name="shield-checkmark" size={18} color="#047857" />
          <Text style={styles.socialProofText}>Built for people managing diabetes & hypertension</Text>
        </View>

        {loading ? (
          <ActivityIndicator size="large" color="#A5B4FC" style={{ marginVertical: 30 }} accessibilityLabel="Loading subscription plans" />
        ) : unavailable ? (
          <View style={styles.unavailableCard} accessibilityRole="alert">
            <Ionicons name="cloud-offline-outline" size={28} color="#FBBF24" />
            <Text style={styles.unavailableTitle}>Plans unavailable</Text>
            <Text style={styles.unavailableText}>{unavailable}</Text>
            <Text style={styles.unavailableText}>
              HEEDKEA PRO is {PRO_PRICE_MONTHLY}/month or {PRO_PRICE_ANNUAL}/year ({PRO_PRICE_ANNUAL_PER_MONTH}/month, billed yearly) when plans load.
            </Text>
            <TouchableOpacity style={styles.retryBtn} onPress={loadOfferings} accessibilityRole="button" accessibilityLabel="Retry loading subscription plans">
              <Text style={styles.retryBtnText}>Try again</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.plans}>
            <TouchableOpacity
              style={[styles.planCard, styles.planCardPrimary]}
              onPress={() => offerings?.annual ? handlePurchase(offerings.annual) : Alert.alert("Plans unavailable", unavailable ?? "Subscription plans could not be loaded. Check your connection and try again.")}
              disabled={purchasing}
              accessibilityRole="button"
              accessibilityLabel={`Subscribe annually, ${offerings?.annual?.product?.priceString || PRO_PRICE_ANNUAL} per year`}
            >
              <View style={styles.popularBadge}>
                <Text style={styles.popularText}>MOST POPULAR</Text>
              </View>
              <Text style={styles.planTitle}>Annual Plan</Text>
              <Text style={styles.planPrice}>{offerings?.annual?.product?.priceString || PRO_PRICE_ANNUAL} / year</Text>
              <Text style={styles.planTrial}>{PRO_PRICE_ANNUAL_PER_MONTH}/month, billed yearly. Cancel anytime.</Text>
            </TouchableOpacity>
            
            <TouchableOpacity
              style={styles.planCard}
              onPress={() => offerings?.monthly ? handlePurchase(offerings.monthly) : Alert.alert("Plans unavailable", unavailable ?? "Subscription plans could not be loaded. Check your connection and try again.")}
              disabled={purchasing}
              accessibilityRole="button"
              accessibilityLabel={`Subscribe monthly, ${offerings?.monthly?.product?.priceString || PRO_PRICE_MONTHLY} per month`}
            >
              <Text style={styles.planTitle}>Monthly Plan</Text>
              <Text style={styles.planPrice}>{offerings?.monthly?.product?.priceString || PRO_PRICE_MONTHLY} / month</Text>
              <Text style={styles.cancelAnytime}>Cancel anytime</Text>
            </TouchableOpacity>
          </View>
        )}

        <TouchableOpacity onPress={handleRestore} disabled={purchasing} style={styles.restoreBtn} accessibilityRole="button" accessibilityLabel="Restore previous purchases">
          <Text style={styles.restoreText}>Restore Purchases</Text>
        </TouchableOpacity>
        <Text style={styles.restoreHint}>
          New phone? Sign in with the same Google Play (or Apple ID) account you subscribed with, then tap Restore Purchases to get PRO back — no need to pay again.
        </Text>

        {/* Mandatory Apple 3.1.2 & Google Subscriptions Disclosure & Legal Links */}
        <View style={styles.legalFooter}>
          <Text style={styles.legalDisclosure}>
            Payment will be charged to your Apple ID / Google Play account at confirmation of purchase. Subscription automatically renews unless cancelled at least 24 hours before the end of the current period. Manage or cancel your subscription anytime in your account settings.
          </Text>
          <View style={styles.legalLinksRow}>
            <TouchableOpacity onPress={() => router.push("/terms" as any)} accessibilityRole="link" accessibilityLabel="Terms of Use" style={styles.legalLinkBtn}>
              <Text style={styles.legalLink}>Terms of Use (EULA)</Text>
            </TouchableOpacity>
            <Text style={styles.legalDivider}>•</Text>
            <TouchableOpacity onPress={() => router.push("/privacy" as any)} accessibilityRole="link" accessibilityLabel="Privacy Policy" style={styles.legalLinkBtn}>
              <Text style={styles.legalLink}>Privacy Policy</Text>
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>
      
      {purchasing && (
        <View style={styles.loadingOverlay}>
          <ActivityIndicator size="large" color="#FFF" />
        </View>
      )}
    </View>
  );
}

function FeatureItem({ text }: { text: string }) {
  return (
    <View style={styles.featureItem}>
      <Ionicons name="checkmark-circle" size={24} color="#047857" />
      <Text style={styles.featureText}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#0A0F1E" },
  scrollContent: { paddingBottom: 40 },
  header: { padding: 20, alignItems: "flex-end", paddingTop: 40 },
  closeBtn: { padding: 8, minWidth: 48, minHeight: 48, alignItems: "center", justifyContent: "center" },
  hero: { alignItems: "center", paddingHorizontal: 20, marginBottom: 30 },
  title: { fontSize: 28, fontFamily: "Inter_700Bold", color: "#FFF", marginTop: 15, marginBottom: 10 },
  subtitle: { fontSize: 16, fontFamily: "Inter_400Regular", color: "rgba(255,255,255,0.88)", textAlign: "center", lineHeight: 24 },
  features: { paddingHorizontal: 30, marginBottom: 40 },
  featureItem: { flexDirection: "row", alignItems: "center", marginBottom: 15 },
  featureText: { flex: 1, fontSize: 15, fontFamily: "Inter_500Medium", color: "#FFF", marginLeft: 15, lineHeight: 21 },
  plans: { paddingHorizontal: 20 },
  planCard: {
    backgroundColor: "rgba(255,255,255,0.05)",
    padding: 20,
    borderRadius: 16,
    marginBottom: 15,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.1)",
    alignItems: "center",
  },
  planCardPrimary: {
    borderColor: "#6366F1",
    backgroundColor: "rgba(99, 102, 241, 0.1)",
  },
  planTitle: { fontSize: 18, fontFamily: "Inter_600SemiBold", color: "#FFF", marginBottom: 5 },
  planPrice: { fontSize: 22, fontFamily: "Inter_700Bold", color: "#FFF" },
  planTrial: { fontSize: 14, fontFamily: "Inter_500Medium", color: "#6EE7B7", marginTop: 5, textAlign: "center" },
  restoreBtn: { marginTop: 12, alignItems: "center", minHeight: 48, justifyContent: "center", paddingHorizontal: 16 },
  restoreText: { fontSize: 16, fontFamily: "Inter_500Medium", color: "rgba(255,255,255,0.88)", textDecorationLine: "underline" },
  restoreHint: { fontSize: 13, fontFamily: "Inter_400Regular", color: "rgba(255,255,255,0.75)", textAlign: "center", lineHeight: 19, paddingHorizontal: 32, marginTop: 2 },
  content: { flex: 1, justifyContent: "center", alignItems: "center", paddingHorizontal: 20 },
  socialProof: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "rgba(16, 185, 129, 0.1)",
    marginHorizontal: 20,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 12,
    marginBottom: 24,
    borderWidth: 1,
    borderColor: "rgba(16, 185, 129, 0.2)",
  },
  socialProofText: {
    color: "#6EE7B7",
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    flex: 1,
    textAlign: "center",
  },
  popularBadge: {
    position: "absolute",
    top: -12,
    backgroundColor: "#6366F1",
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 10,
  },
  popularText: {
    color: "#fff",
    fontSize: 11,
    fontFamily: "Inter_800ExtraBold",
    letterSpacing: 0.5,
  },
  cancelAnytime: {
    color: "rgba(255,255,255,0.85)",
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    marginTop: 4,
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0,0,0,0.7)",
    justifyContent: "center",
    alignItems: "center",
  },
  legalFooter: {
    marginTop: 24,
    paddingHorizontal: 24,
    alignItems: "center",
    gap: 12,
  },
  legalDisclosure: {
    color: "rgba(255,255,255,0.88)",
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    lineHeight: 19,
  },
  legalLinkBtn: { minHeight: 48, justifyContent: "center", paddingHorizontal: 8 },
  unavailableCard: {
    marginHorizontal: 20, padding: 20, borderRadius: 16, alignItems: "center", gap: 8,
    backgroundColor: "rgba(251,191,36,0.12)", borderWidth: 1, borderColor: "rgba(251,191,36,0.45)",
  },
  unavailableTitle: { fontSize: 17, fontFamily: "Inter_700Bold", color: "#FFF" },
  unavailableText: { fontSize: 14, fontFamily: "Inter_400Regular", color: "rgba(255,255,255,0.9)", textAlign: "center", lineHeight: 20 },
  retryBtn: { marginTop: 8, minHeight: 48, paddingHorizontal: 24, borderRadius: 12, backgroundColor: "#4F46E5", alignItems: "center", justifyContent: "center" },
  retryBtnText: { color: "#FFF", fontSize: 15, fontFamily: "Inter_600SemiBold" },
  legalLinksRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    marginBottom: 10,
  },
  legalLink: {
    color: "#C7D2FE",
    fontSize: 14,
    fontFamily: "Inter_500Medium",
    textDecorationLine: "underline",
  },
  legalDivider: {
    color: "rgba(255,255,255,0.7)",
    fontSize: 14,
  },
});
