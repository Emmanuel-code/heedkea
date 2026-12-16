import React from "react";
import { ScrollView, StyleSheet, Text, View, TouchableOpacity, Linking } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useColors } from "@/hooks/useColors";
import { useApp } from "@/context/AppContext";

export default function PrivacyPolicyScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { emergencyNumber, emergencyCountry } = useApp();

  const sections = [
    {
      title: "1. Information We Collect",
      body: "HEEDKEA is provided by its developer (the data controller for account and cloud data), contactable at heedkea@gmail.com. HEEDKEA stores health data you enter or scan: glucose and blood pressure readings, medication schedules, symptoms, lab documents and photos you upload, voice recordings you make for voice logging, and profile details such as your name, age, condition, and caregiver contact details. If you use SOS, HEEDKEA accesses your device location at that moment to include it in the emergency message. HEEDKEA is for adults aged 18 and over.",
    },
    {
      title: "2. Where Your Data Goes (Third Parties)",
      body: "Core tracking works on your device with no account. When you use connected features, data is shared with the service providers that power them, only for that feature: Supabase (account sign-in and optional cloud sync of your health records); our API server, hosted with a cloud hosting provider (it relays the AI, SMS, and email requests below so provider keys never live in the app); Groq (AI companion chat text — which can include context from your recent readings, medications and thresholds — and voice-logging and voice-journal audio for transcription; journal transcripts stay on your device); Google Gemini (meal, glucometer, and lab-document images you submit for AI analysis); Expo push notifications (in-app caregiver alerts to caregivers who accepted an invite); Resend (caregiver invite, alert and account emails); Arkesel, only if SMS alerts are enabled later (caregiver alert SMS); RevenueCat and the Apple App Store / Google Play (subscription purchases, entitlement checks, and restoring PRO on a new phone with the same store account); Apple HealthKit on iPhone (only if you enable it: HEEDKEA imports glucose and blood pressure samples you allow, and treats them like readings you entered — including cloud sync if you have an account with sync on); listed marketplace pharmacies (browsing the directory sends them nothing; if you order, you message the pharmacy on WhatsApp and they receive whatever you choose to send); and WhatsApp or your SMS/email app (emergency and summary messages you choose to send to caregivers — these open in that app for you to send). We do not sell your health data, and we do not share it with advertisers or data brokers.",
    },
    {
      title: "3. Caregiver Alerts",
      body: "If you add a caregiver, HEEDKEA may send them alert messages that can include your name, the reading that triggered the alert, and — during SOS — your location. Automatic in-app push/email alerts (via Expo push and Resend; SMS via Arkesel only if enabled later) require a cloud account, because they are sent by our server. In local mode (no account), HEEDKEA cannot send alerts for you: SOS and summaries open a WhatsApp/SMS/email message for you to send yourself, and logging a critical reading does not automatically message your caregiver. Alerting is free on every plan; HEEDKEA PRO only lets you add more than one caregiver (free includes 1). Only add caregivers who have agreed to receive these alerts, and tell them what they will receive. You can remove caregivers at any time in Circle of Care, and a caregiver can leave at any time. We keep a delivery history (channel, status, time) and caregivers' push-notification tokens so alerts can be sent and shown honestly.",
    },
    {
      title: "4. Photos, Audio, and Location",
      body: "Photos and documents are accessed only when you pick or scan them, and are sent to the AI provider named above to produce the analysis you asked for. Microphone audio is recorded only while you use voice logging or the voice journal, and is sent for transcription; the audio file is then deleted from your device. Location is accessed only during an SOS emergency. HEEDKEA does not track your location in the background.",
    },
    {
      title: "5. Data Security",
      body: "Your PIN is stored using platform secure storage (Apple Keychain on iOS, Android Keystore-backed storage on Android). Data sent to our providers travels over encrypted connections (TLS). Cloud sync uses Supabase with Row Level Security so each account can access only its own rows. No system is perfectly secure: health data stored on your device is protected by your device lock and, if you enable it, your HEEDKEA PIN. HEEDKEA is a personal tracking tool, not a HIPAA covered entity, and we do not claim HIPAA compliance.",
    },
    {
      title: "6. Data Retention and Deletion",
      body: "Local data stays on your device until you delete it in Settings or uninstall the app. No account means your data exists only on that phone: it does not move to a new phone by itself, so export a backup or create a cloud account before changing phones. If you have a cloud account, signing in on a new phone restores your synced records; your PIN is per-device and must be set again on the new phone. HEEDKEA PRO is restored separately: sign in with the same Google Play (or Apple ID) account you subscribed with and tap Restore Purchases. Cloud records are kept until you delete your account or ask us to delete them; caregiver push-notification tokens and alert delivery history are kept while the caregiver link exists and are deleted with the account. AI providers (Groq, Google Gemini) process the text, audio, or images you submit to produce the response you asked for, under their own retention policies; HEEDKEA does not keep copies of submitted audio or images on its server. Subscription and purchase records are kept by Google Play / the App Store and RevenueCat as required for billing and tax, even after account deletion — deleting your HEEDKEA account does not cancel a store subscription, so cancel it in the store first if you no longer want it. Backups you export are under your control. Deleting your account in Settings deletes your cloud health records and local data; if any part of deletion fails, the app will tell you. You can also request deletion without the app via the Delete Account web page linked from the store listing, or by emailing heedkea@gmail.com from your account email; we will complete verified requests within 30 days.",
    },
    {
      title: "7. Medical Disclaimer",
      body: `HEEDKEA is a personal health tracking tool. It does not diagnose, predict, or treat any condition, and its AI features can be wrong. It is NOT a substitute for professional medical advice. Always consult a qualified healthcare provider before making medical decisions. In an emergency, call ${emergencyNumber} (the emergency number for your selected country${emergencyCountry === "OTHER" ? " — 112 is a fallback and may not be your local number; set your country in Settings" : ""}).`,
    },
    {
      title: "8. Age Requirement",
      body: "HEEDKEA is intended only for people aged 18 or older. We do not knowingly collect data from anyone under 18. If you believe a minor has provided data, contact us and we will delete it.",
    },
    {
      title: "9. Changes to This Policy",
      body: "We may update this privacy policy from time to time. Significant changes will be communicated via an in-app notification. Continued use of HEEDKEA after changes constitutes your acceptance of the updated policy.",
    },
    {
      title: "10. Your Privacy Rights",
      body: "Depending on your jurisdiction (including Ghana's Data Protection Act, 2012 (Act 843), the GDPR, and the CCPA), you may have the right to: (a) access the personal data we hold about you; (b) correct inaccurate data; (c) request deletion of your data; (d) export your data — CSV export of your own readings is free in History and Settings; (e) object to or restrict certain processing. To exercise any of these rights, contact us at heedkea@gmail.com or use the 'Delete Account' option in Settings. We will respond within 30 days.",
    },
    {
      title: "11. Contact Us",
      body: "Data controller: the HEEDKEA developer. For privacy-related questions, data access, or deletion requests, contact heedkea@gmail.com. We respond within 30 days.",
    },
  ];

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Header */}
      <View style={[styles.header, { paddingTop: insets.top + 8, backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} accessibilityRole="button" accessibilityLabel="Go back">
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
