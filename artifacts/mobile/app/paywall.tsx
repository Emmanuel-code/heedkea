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
import { getOfferings } from "@/lib/purchases";

export default function PaywallScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { isPro, purchasePro, restorePro } = useApp();
  const [offerings, setOfferings] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [purchasing, setPurchasing] = useState(false);

  useEffect(() => {
    async function loadOfferings() {
      try {
        const offs = await getOfferings();
        setOfferings(offs);
      } catch (e) {
        console.error("Failed to load offerings", e);
      } finally {
        setLoading(false);
      }
    }
    loadOfferings();
  }, []);

  const handlePurchase = async (pack: any) => {
    setPurchasing(true);
    try {
      const success = await purchasePro(pack);
      if (success) {
        Alert.alert("Success", "Welcome to HEEDKEA PRO!");
        router.back();
      } else {
        Alert.alert("Purchase Failed", "Could not complete the purchase.");
      }
    } catch (e) {
      Alert.alert("Error", "An error occurred during purchase.");
    } finally {
      setPurchasing(false);
    }
  };

  const handleRestore = async () => {
    setPurchasing(true);
    try {
      const success = await restorePro();
      if (success) {
        Alert.alert("Success", "Your purchases have been restored.");
        router.back();
      } else {
        Alert.alert("Restore Failed", "No previous purchases found.");
      }
    } catch (e) {
      Alert.alert("Error", "Could not restore purchases.");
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
          <Ionicons name="checkmark-circle" size={80} color="#10B981" />
          <Text style={styles.title}>You are a PRO User!</Text>
          <Text style={styles.subtitle}>Thank you for supporting HEEDKEA.</Text>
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
          <Ionicons name="star" size={60} color="#F59E0B" />
          <Text style={styles.title}>HEEDKEA PRO</Text>
          <Text style={styles.subtitle}>
            Unlock advanced AI insights, cloud backup, and professional health reports.
          </Text>
        </View>

        <View style={styles.features}>
          <FeatureItem text="AI Voice Logging & Food Recognition" />
          <FeatureItem text="Unlimited Care Circle / Family Guardians" />
          <FeatureItem text="Doctor-Ready Clinical PDF & CSV Summaries" />
          <FeatureItem text="Digital Twin pattern insights from your own readings" />
        </View>

        {/* Social Proof Banner */}
        <View style={styles.socialProof}>
          <Ionicons name="shield-checkmark" size={18} color="#10B981" />
          <Text style={styles.socialProofText}>Built for people managing diabetes & hypertension</Text>
        </View>

        {loading ? (
          <ActivityIndicator size="large" color="#6366F1" style={{ marginVertical: 30 }} />
        ) : (
          <View style={styles.plans}>
            <TouchableOpacity
              style={[styles.planCard, styles.planCardPrimary]}
              onPress={() => offerings?.annual ? handlePurchase(offerings.annual) : Alert.alert("Plans unavailable", "Subscription plans could not be loaded. Check your connection and try again.")}
              disabled={purchasing}
            >
              <View style={styles.popularBadge}>
                <Text style={styles.popularText}>MOST POPULAR</Text>
              </View>
              <Text style={styles.planTitle}>Annual VIP Plan</Text>
              <Text style={styles.planPrice}>{offerings?.annual?.product?.priceString || "$49.99"} / year</Text>
              <Text style={styles.planTrial}>Includes 7-Day Free Trial (Just $4.16/mo)</Text>
            </TouchableOpacity>
            
            <TouchableOpacity
              style={styles.planCard}
              onPress={() => offerings?.monthly ? handlePurchase(offerings.monthly) : Alert.alert("Plans unavailable", "Subscription plans could not be loaded. Check your connection and try again.")}
              disabled={purchasing}
            >
              <Text style={styles.planTitle}>Monthly Flexibility</Text>
              <Text style={styles.planPrice}>{offerings?.monthly?.product?.priceString || "$8.99"} / month</Text>
              <Text style={styles.cancelAnytime}>Cancel anytime</Text>
            </TouchableOpacity>
          </View>
        )}

        <TouchableOpacity onPress={handleRestore} disabled={purchasing} style={styles.restoreBtn}>
          <Text style={styles.restoreText}>Restore Purchases</Text>
        </TouchableOpacity>

        {/* Mandatory Apple 3.1.2 & Google Subscriptions Disclosure & Legal Links */}
        <View style={styles.legalFooter}>
          <Text style={styles.legalDisclosure}>
            Payment will be charged to your Apple ID / Google Play account at confirmation of purchase. Subscription automatically renews unless cancelled at least 24 hours before the end of the current period. Manage or cancel your subscription anytime in your account settings.
          </Text>
          <View style={styles.legalLinksRow}>
            <TouchableOpacity onPress={() => router.push("/terms" as any)} accessibilityRole="link">
              <Text style={styles.legalLink}>Terms of Use (EULA)</Text>
            </TouchableOpacity>
            <Text style={styles.legalDivider}>•</Text>
            <TouchableOpacity onPress={() => router.push("/privacy" as any)} accessibilityRole="link">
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
      <Ionicons name="checkmark-circle" size={24} color="#10B981" />
      <Text style={styles.featureText}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#0A0F1E" },
  scrollContent: { paddingBottom: 40 },
  header: { padding: 20, alignItems: "flex-end", paddingTop: 40 },
  closeBtn: { padding: 8 },
  hero: { alignItems: "center", paddingHorizontal: 20, marginBottom: 30 },
  title: { fontSize: 28, fontFamily: "Inter_700Bold", color: "#FFF", marginTop: 15, marginBottom: 10 },
  subtitle: { fontSize: 16, fontFamily: "Inter_400Regular", color: "rgba(255,255,255,0.7)", textAlign: "center", lineHeight: 24 },
  features: { paddingHorizontal: 30, marginBottom: 40 },
  featureItem: { flexDirection: "row", alignItems: "center", marginBottom: 15 },
  featureText: { fontSize: 16, fontFamily: "Inter_500Medium", color: "#FFF", marginLeft: 15 },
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
  planTrial: { fontSize: 14, fontFamily: "Inter_500Medium", color: "#10B981", marginTop: 5 },
  restoreBtn: { marginTop: 20, alignItems: "center" },
  restoreText: { fontSize: 16, fontFamily: "Inter_500Medium", color: "rgba(255,255,255,0.5)", textDecorationLine: "underline" },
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
    color: "#10B981",
    fontSize: 12,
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
    fontSize: 10,
    fontFamily: "Inter_800ExtraBold",
    letterSpacing: 0.5,
  },
  cancelAnytime: {
    color: "rgba(255,255,255,0.5)",
    fontSize: 12,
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
    color: "rgba(255,255,255,0.4)",
    fontSize: 11,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    lineHeight: 16,
  },
  legalLinksRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    marginBottom: 10,
  },
  legalLink: {
    color: "#818CF8",
    fontSize: 12,
    fontFamily: "Inter_500Medium",
    textDecorationLine: "underline",
  },
  legalDivider: {
    color: "rgba(255,255,255,0.3)",
    fontSize: 12,
  },
});
