import React from "react";
import { ScrollView, StyleSheet, Text, View, TouchableOpacity, Linking } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import Constants from "expo-constants";
import { useColors } from "@/hooks/useColors";

const APP_VERSION = Constants.expoConfig?.version ?? "1.0.1";

export default function AboutScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();

  const sections = [
    {
      title: "What HEEDKEA Is",
      body: "HEEDKEA helps people living with diabetes and high blood pressure track their readings, notice dangerous changes early, and stay prepared — with medication reminders, caregiver alerts, and an SOS that shares your location in an emergency. Track. Notice. Stay Prepared.",
    },
    {
      title: "Meet the Maker",
      body: "HEEDKEA is built by Emmanuel Jimah Bakeri — a software developer and an enrolled nurse with the Ghana Health Service at War Memorial Hospital. He spends his days caring for patients, including people living with diabetes and hypertension, and his nights building tools for them. HEEDKEA comes from both sides of that life: the ward, where a missed reading or a late alert can cost everything, and the code, where a phone already in your pocket can help prevent it.",
    },
    {
      title: "Why He Built It",
      body: "Too many people only find out their sugar or pressure is dangerously high or low when it is already an emergency — and too often, nobody who loves them knows in time. HEEDKEA exists so the reading is recorded, the danger is noticed, and a caregiver hears about it fast. Safety is never paywalled: tracking, alerts to your caregiver, and SOS work on the free plan.",
    },
    {
      title: "Honest Limits",
      body: "HEEDKEA is a personal health tracking tool. It does not diagnose, predict, or treat any condition, and its AI features can be wrong. It is not a substitute for professional medical advice — always consult a qualified healthcare provider before making medical decisions, and call your local emergency number in an emergency.",
    },
  ];

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { paddingTop: insets.top + 8, backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} accessibilityRole="button" accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={22} color={colors.foreground} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.foreground }]}>About HEEDKEA</Text>
        <View style={styles.backBtn} />
      </View>

      <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 32 }]} showsVerticalScrollIndicator={false}>
        <View style={[styles.topCard, { backgroundColor: colors.accent + "12", borderColor: colors.accent + "30" }]}>
          <Ionicons name="heart" size={32} color={colors.accent} />
          <Text style={[styles.topTitle, { color: colors.foreground }]}>HEEDKEA</Text>
          <Text style={[styles.topSub, { color: colors.mutedForeground }]}>
            Track. Notice. Stay Prepared.
          </Text>
          <Text style={[styles.lastUpdated, { color: colors.mutedForeground }]}>Version {APP_VERSION}</Text>
        </View>

        {sections.map((section, i) => (
          <View key={i} style={styles.section}>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>{section.title}</Text>
            <Text style={[styles.sectionBody, { color: colors.mutedForeground }]}>{section.body}</Text>
          </View>
        ))}

        <View style={[styles.makerCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Ionicons name="person" size={22} color={colors.accent} />
          <View style={styles.makerText}>
            <Text style={[styles.makerName, { color: colors.foreground }]}>Emmanuel Jimah Bakeri</Text>
            <Text style={[styles.makerRole, { color: colors.mutedForeground }]}>
              Developer · Enrolled Nurse, Ghana Health Service — War Memorial Hospital
            </Text>
          </View>
        </View>

        <TouchableOpacity
          style={[styles.contactBtn, { backgroundColor: colors.accent }]}
          onPress={() => Linking.openURL("mailto:heedkea@gmail.com")}
          accessibilityRole="button"
          accessibilityLabel="Email HEEDKEA support"
        >
          <Ionicons name="mail" size={18} color="#fff" />
          <Text style={styles.contactBtnText}>Contact HEEDKEA</Text>
        </TouchableOpacity>
        <Text style={[styles.footer, { color: colors.mutedForeground }]}>
          Made with care in Ghana, for people everywhere managing diabetes and blood pressure.
        </Text>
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
  topTitle: { fontSize: 20, fontWeight: "800", marginTop: 12, textAlign: "center" },
  topSub: { fontSize: 14, textAlign: "center", marginTop: 6, lineHeight: 20 },
  lastUpdated: { fontSize: 11, marginTop: 10, fontStyle: "italic" },
  section: { marginBottom: 20 },
  sectionTitle: { fontSize: 15, fontWeight: "700", marginBottom: 6 },
  sectionBody: { fontSize: 14, lineHeight: 22 },
  makerCard: {
    flexDirection: "row", alignItems: "center", gap: 12,
    borderRadius: 16, borderWidth: 1, padding: 16, marginBottom: 16,
  },
  makerText: { flex: 1 },
  makerName: { fontSize: 15, fontWeight: "700" },
  makerRole: { fontSize: 13, lineHeight: 18, marginTop: 2 },
  contactBtn: {
    flexDirection: "row", alignItems: "center", justifyContent: "center",
    gap: 8, padding: 16, borderRadius: 16, marginTop: 8,
  },
  contactBtnText: { color: "#fff", fontWeight: "700", fontSize: 15 },
  footer: { fontSize: 12, textAlign: "center", marginTop: 16, lineHeight: 18 },
});
