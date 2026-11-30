import React from "react";
import { ScrollView, StyleSheet, Text, View, TouchableOpacity, Linking } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useColors } from "@/hooks/useColors";

export default function PrivacyPolicyScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();

  const sections = [
    {
      title: "1. Information We Collect",
      body: "HEEDKEA collects health data you manually enter, including glucose readings, blood pressure readings, medication schedules, and symptom logs. This data is stored locally on your device and optionally synced to our secure Supabase cloud database if you create an account.",
    },
    {
      title: "2. How We Use Your Data",
      body: "Your health data is used solely to provide you with personalized insights, trend analysis, and caregiver alerts within HEEDKEA. We do not sell, share, or market your personal or health data to any third party.",
    },
    {
      title: "3. Caregiver Alerts",
      body: "If you configure a caregiver email address, HEEDKEA may send automated alert emails to that address during critical health events. No health data is shared beyond what you explicitly configure. You can disable caregiver alerts at any time in Settings.",
    },
    {
      title: "4. Data Security",
      body: "Sensitive data such as your security PIN is stored using platform-level encrypted storage (Apple Keychain on iOS, Android Keystore on Android). Cloud sync uses Supabase with Row Level Security — your data is only accessible by you.",
    },
    {
      title: "5. Data Retention",
      body: "You can delete your account and all associated data at any time from the Settings screen. Local data is deleted when you uninstall the app. Cloud data is deleted within 30 days of an account deletion request.",
    },
    {
      title: "6. Medical Disclaimer",
      body: "HEEDKEA is a personal health tracking tool and is NOT a substitute for professional medical advice, diagnosis, or treatment. Always consult a qualified healthcare provider before making any medical decisions. In an emergency, call your local emergency services immediately.",
    },
    {
      title: "7. Children's Privacy",
      body: "HEEDKEA is not intended for use by individuals under the age of 13. We do not knowingly collect data from children.",
    },
    {
      title: "8. Changes to This Policy",
      body: "We may update this privacy policy from time to time. Significant changes will be communicated via an in-app notification. Continued use of HEEDKEA after changes constitutes your acceptance of the updated policy.",
    },
    {
      title: "8. Changes to This Policy",
      body: "We may update this privacy policy from time to time. Significant changes will be communicated via an in-app notification. Continued use of HEEDKEA after changes constitutes your acceptance of the updated policy.",
    },
    {
      title: "9. Your Privacy Rights (CCPA / GDPR)",
      body: "Depending on your jurisdiction, you may have the right to: (a) access the personal data we hold about you; (b) correct inaccurate data; (c) request deletion of your data; (d) opt out of any data sharing. To exercise any of these rights, contact us at heedkea@gmail.com or use the 'Delete Account' option in Settings. We will respond within 30 days.",
    },
    {
      title: "10. HIPAA Notice",
      body: "HEEDKEA is a personal wellness journal and is not a HIPAA Covered Entity. However, we apply HIPAA-equivalent security standards to all health data you store: data is encrypted at rest (AES-256) and in transit (TLS 1.3), and is only accessible by you. We do not share your health data with any third-party advertisers or data brokers.",
    },
    {
      title: "11. Contact Us",
      body: "For privacy-related questions or data deletion requests, contact us at heedkea@gmail.com.",
    },
  ];

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Header */}
      <View style={[styles.header, { paddingTop: insets.top + 8, backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={22} color={colors.foreground} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.foreground }]}>Privacy Policy</Text>
        <View style={styles.backBtn} />
      </View>

      <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 32 }]} showsVerticalScrollIndicator={false}>
        <View style={[styles.topCard, { backgroundColor: colors.accent + "12", borderColor: colors.accent + "30" }]}>
          <Ionicons name="shield-checkmark" size={32} color={colors.accent} />
          <Text style={[styles.topTitle, { color: colors.foreground }]}>Your Health Data is Private</Text>
          <Text style={[styles.topSub, { color: colors.mutedForeground }]}>
            HEEDKEA is built on a foundation of data privacy. We never sell your health data.
          </Text>
          <Text style={[styles.lastUpdated, { color: colors.mutedForeground }]}>Last updated: September 2026</Text>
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
          <Text style={styles.contactBtnText}>Contact Privacy Team</Text>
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
  backBtn: { width: 40, height: 40, justifyContent: "center", alignItems: "center" },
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
