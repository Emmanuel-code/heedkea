import React from "react";
import { ScrollView, StyleSheet, Text, View, TouchableOpacity, Linking } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useColors } from "@/hooks/useColors";
import { useApp } from "@/context/AppContext";

export default function TermsOfServiceScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { emergencyNumber, emergencyCountry } = useApp();

  const sections = [
    {
      title: "1. Acceptance of Terms",
      body: "By downloading, accessing, or using the HEEDKEA mobile application, you agree to be bound by these Terms of Service. HEEDKEA is for adults aged 18 and over; by using it you confirm you are at least 18. If you do not agree to these terms, do not use the application.",
    },
    {
      title: "2. Medical Disclaimer (CRITICAL)",
      body: "HEEDKEA IS NOT A MEDICAL SERVICE. THE CONTENT, AI INSIGHTS, AND TREND ANALYSES PROVIDED ARE FOR INFORMATIONAL PURPOSES ONLY. THEY ARE NOT A SUBSTITUTE FOR PROFESSIONAL MEDICAL ADVICE, DIAGNOSIS, OR TREATMENT. ALWAYS SEEK THE ADVICE OF YOUR PHYSICIAN OR OTHER QUALIFIED HEALTH PROVIDER WITH ANY QUESTIONS REGARDING A MEDICAL CONDITION. NEVER DISREGARD PROFESSIONAL MEDICAL ADVICE OR DELAY IN SEEKING IT BECAUSE OF SOMETHING YOU HAVE READ ON HEEDKEA.",
    },
    {
      title: "3. User Responsibilities",
      body: "You are responsible for the accuracy of the data you enter. HEEDKEA relies on user-provided data to generate insights. You agree to use the application in accordance with all applicable laws and regulations.",
    },
    {
      title: "4. Subscription, Auto-Renewal & Payments",
      body: "HEEDKEA offers optional 'Pro' subscriptions via the Apple App Store and Google Play Store. Payment is charged to your Apple ID or Google Play account at confirmation of purchase. Subscriptions automatically renew unless cancelled at least 24 hours before the end of the current billing period. You can manage or cancel your subscription at any time through your device's App Store or Google Play account settings. We do not process payments or store payment information directly. A free trial applies only if the store offer shown to you at purchase includes one; if it does, it converts to a paid subscription at the end of the trial unless cancelled before the trial ends. On a new phone, sign in with the same Google Play (or Apple ID) account you subscribed with and tap Restore Purchases in Settings or on the PRO screen to restore PRO without paying again. PRO includes: adding more than one caregiver (alerting itself is free), AI companion chat, voice logging, AI Vision meal scan, lab result AI analysis, pharmacy ordering, and Apple HealthKit import on iOS. Core tracking, 1 caregiver with alerts, CSV export, glucometer/BP screen scanning, the on-device Home summary, pharmacy browsing, and SOS are free.",
    },
    {
      title: "5. Governing Law",
      body: "These Terms are governed by the laws of the Republic of Ghana. Any disputes arising under these Terms shall be resolved by the courts of Ghana, unless the consumer-protection law of your country of residence gives you the right to bring a claim there.",
    },
    {
      title: "6. Limitation of Liability",
      body: "To the maximum extent permitted by law, HEEDKEA and its developers shall not be liable for any direct, indirect, incidental, or consequential damages resulting from the use or inability to use the application, including but not limited to health complications or data loss.",
    },
    {
      title: "7. Data Privacy",
      body: "Your use of the application is also governed by our Privacy Policy, which details how we collect, use, and protect your personal and health information. The Privacy Policy is available within the app under Settings → Privacy Policy.",
    },
    {
      title: "8. Termination",
      body: "We reserve the right to terminate or suspend your access to HEEDKEA at our sole discretion, without notice, for conduct that we believe violates these Terms or is harmful to other users or our business interests.",
    },
    {
      title: "9. AI Features and Third-Party Services",
      body: "AI features send the text, audio, or images you submit to third-party AI providers (Groq and Google Gemini, relayed through our API server hosted with a cloud hosting provider) to generate a response. AI output can be inaccurate and must be checked before you act on it. Cloud sync and sign-in use Supabase; alert SMS uses Arkesel as the primary provider with Twilio as fallback; alert email uses Resend; subscriptions use RevenueCat and the app stores; Apple HealthKit import (iOS, only with your permission) reads glucose and blood pressure samples; marketplace ordering messages a listed pharmacy on WhatsApp, and that pharmacy receives whatever you send it. See the Privacy Policy for the full list.",
    },
    {
      title: "10. Emergency Features",
      body: `Caregiver alerts and SOS depend on your device, network, and the messaging services involved, and HEEDKEA cannot guarantee that any alert is delivered or received. Automatic SMS/email alerts require a cloud account; in local mode (no account) HEEDKEA opens WhatsApp, SMS, or email for you to confirm sending, and logging a critical reading does not automatically message your caregiver. HEEDKEA is not an emergency service: in an emergency, call ${emergencyNumber} (the emergency number for your selected country${emergencyCountry === "OTHER" ? " — 112 is a fallback and may not be your local number; set your country in Settings" : ""}).`,
    },
    {
      title: "11. Changing Phones and Your Data",
      body: "With no account, your data exists only on that phone and does not move to a new phone by itself — export a backup or create a cloud account before changing phones. With a cloud account, signing in on the new phone restores your synced records. Your PIN is per-device and must be set again. Demo/sample data does not transfer. Restore HEEDKEA PRO with the same Google Play (or Apple ID) account you subscribed with.",
    },
    {
      title: "12. Changes to Terms",
      body: "We may update these Terms from time to time. Your continued use of the application following the posting of changes constitutes your acceptance of the new Terms.",
    },
  ];

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Header */}
      <View style={[styles.header, { paddingTop: insets.top + 8, backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} accessibilityRole="button" accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={22} color={colors.foreground} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.foreground }]}>Terms of Service</Text>
        <View style={styles.backBtn} />
      </View>

      <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 32 }]} showsVerticalScrollIndicator={false}>
        <View style={[styles.topCard, { backgroundColor: colors.accent + "12", borderColor: colors.accent + "30" }]}>
          <Ionicons name="document-text" size={32} color={colors.accent} />
          <Text style={[styles.topTitle, { color: colors.foreground }]}>Terms of Service</Text>
          <Text style={[styles.topSub, { color: colors.mutedForeground }]}>
            Please read these terms carefully before using HEEDKEA.
          </Text>
          <Text style={[styles.lastUpdated, { color: colors.mutedForeground }]}>Last updated: December 2026</Text>
        </View>

        {sections.map((section, i) => (
          <View key={i} style={styles.section}>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>{section.title}</Text>
            <Text style={[styles.sectionBody, { color: colors.mutedForeground }]}>{section.body}</Text>
          </View>
        ))}

        <TouchableOpacity
          style={[styles.contactBtn, { backgroundColor: colors.accent }]}
          onPress={() => Linking.openURL("mailto:heedkea@gmail.com")}
        >
          <Ionicons name="mail" size={18} color="#fff" />
          <Text style={styles.contactBtnText}>Contact Legal Team</Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingHorizontal: 16, paddingBottom: 12, borderBottomWidth: 1,
  },
  backBtn: { width: 48, height: 48, justifyContent: "center", alignItems: "center" },
  headerTitle: { fontSize: 17, fontWeight: "700" },
  scroll: { padding: 20 },
  topCard: {
    borderRadius: 20, borderWidth: 1, padding: 24,
    alignItems: "center", marginBottom: 24,
  },
  topTitle: { fontSize: 18, fontWeight: "800", marginTop: 12, textAlign: "center" },
  topSub: { fontSize: 14, textAlign: "center", marginTop: 6, lineHeight: 20 },
  lastUpdated: { fontSize: 11, marginTop: 10, fontStyle: "italic" },
  section: { marginBottom: 20 },
  sectionTitle: { fontSize: 15, fontWeight: "700", marginBottom: 6 },
  sectionBody: { fontSize: 14, lineHeight: 22 },
  contactBtn: {
    flexDirection: "row", alignItems: "center", justifyContent: "center",
    gap: 8, padding: 16, borderRadius: 16, marginTop: 8,
  },
  contactBtnText: { color: "#fff", fontWeight: "700", fontSize: 15 },
});
