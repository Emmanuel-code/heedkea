import React, { useState, useEffect, useRef } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Animated,
  ScrollView,
  Alert,
  Platform,
  Linking,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import { useApp } from "@/context/AppContext";
import { useColors } from "@/hooks/useColors";
import {
  getCurrentLocationAddress,
  broadcastEmergencyAlert,
  speakEmergencyScript,
  stopSpeaking,
  getEmergencyCallScript,
} from "@/services/emergencyService";

type SOSPhase = "ready" | "locating" | "broadcasting" | "speaking" | "complete";

export default function SOSScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { profile, condition, getLatestGlucose, getLatestBP } = useApp();

  const [phase, setPhase] = useState<SOSPhase>("ready");
  const [locationAddress, setLocationAddress] = useState<string | null>(null);
  const [contactsNotified, setContactsNotified] = useState(0);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [countdown, setCountdown] = useState(5);
  const [autoTriggered, setAutoTriggered] = useState(false);

  const pulseAnim = useRef(new Animated.Value(1)).current;
  const countdownRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const latestGlucose = getLatestGlucose?.();
  const latestBP = getLatestBP?.();

  const readingValue =
    latestGlucose
      ? `Glucose: ${latestGlucose.value} mg/dL`
      : latestBP
      ? `BP: ${latestBP.systolic}/${latestBP.diastolic} mmHg`
      : "Critical vital detected";

  const caregivers = profile.caregivers ?? [];
  const hasCaregivers = caregivers.length > 0 || !!profile.caregiverPhone;
  const contacts = caregivers.length > 0
    ? caregivers.map((c) => ({ name: c.name, phone: c.phone }))
    : profile.caregiverPhone
    ? [{ name: profile.caregiverName || "Caregiver", phone: profile.caregiverPhone }]
    : [];

  // Pulsing animation
  useEffect(() => {
    if (phase === "ready") {
      Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, { toValue: 1.08, duration: 1000, useNativeDriver: true }),
          Animated.timing(pulseAnim, { toValue: 1, duration: 1000, useNativeDriver: true }),
        ])
      ).start();
    } else {
      pulseAnim.setValue(1);
    }
    return () => stopSpeaking();
  }, [phase]);

  const handleSOS = async () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    setPhase("locating");

    // Step 1: Get GPS
    const { address } = await getCurrentLocationAddress();
    setLocationAddress(address);

    // Step 2: Broadcast
    setPhase("broadcasting");
    const message = `Critical health reading detected. ${condition ? `Patient condition: ${condition.replace("_", " ")}.` : ""} Immediate attention required.`;

    const result = await broadcastEmergencyAlert(
      profile.name || "Patient",
      contacts,
      message,
      readingValue,
      address
    );
    setContactsNotified(result.contactsNotified);

    // Step 3: TTS
    setPhase("speaking");
    const script = getEmergencyCallScript(profile.name || "the patient", readingValue, condition ?? undefined);
    setIsSpeaking(true);
    speakEmergencyScript(script);
    setTimeout(() => setIsSpeaking(false), 8000);

    setPhase("complete");
  };

  const handleRepeatScript = () => {
    const script = getEmergencyCallScript(profile.name || "the patient", readingValue, condition ?? undefined);
    speakEmergencyScript(script);
    setIsSpeaking(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setTimeout(() => setIsSpeaking(false), 8000);
  };

  return (
    <View style={[styles.container, { backgroundColor: "#0F0F0F" }]}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 40 }]}
        showsVerticalScrollIndicator={false}
      >
        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity
            onPress={() => { stopSpeaking(); router.back(); }}
            style={styles.backBtn}
            accessibilityLabel="Exit SOS Emergency Mode"
            accessibilityRole="button"
          >
            <Ionicons name="arrow-back" size={22} color="#fff" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>SOS Emergency Mode</Text>
        </View>

        {/* Apple 1.4.5 & Google Public Safety Regulatory Disclaimer */}
        <View style={styles.disclaimerBanner}>
          <Ionicons name="warning" size={18} color="#F59E0B" />
          <Text style={styles.disclaimerText}>
            <Text style={{ fontFamily: "Inter_700Bold", color: "#F59E0B" }}>NOT A 911 REPLACEMENT: </Text>
            HEEDKEA SOS notifies your personal Care Circle contacts only. For life-threatening emergencies, tap below to contact official emergency dispatch directly.
          </Text>
        </View>

        {/* Direct One-Tap Emergency Services Call */}
        <TouchableOpacity
          style={styles.directEmergencyBtn}
          onPress={() => {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
            Linking.openURL("tel:911");
          }}
          accessibilityRole="button"
          accessibilityLabel="Call 911 Emergency Services"
        >
          <Ionicons name="call" size={18} color="#fff" />
          <Text style={styles.directEmergencyText}>Call Emergency Services (911)</Text>
        </TouchableOpacity>

        {/* Main SOS Button */}
        <View style={styles.sosCenter}>
          {phase === "ready" ? (
            <>
              <Animated.View style={[styles.pulseRing2, { transform: [{ scale: pulseAnim }] }]} />
              <Animated.View style={[styles.pulseRing1, { transform: [{ scale: pulseAnim }] }]} />
              <TouchableOpacity
                style={styles.sosBtn}
                onPress={handleSOS}
                accessibilityLabel="Activate SOS Emergency Mode"
                accessibilityRole="button"
              >
                <LinearGradient colors={["#EF4444", "#DC2626"]} style={styles.sosBtnInner} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}>
                  <Ionicons name="alert-circle" size={48} color="#fff" />
                  <Text style={styles.sosBtnText}>SOS</Text>
                  <Text style={styles.sosBtnSub}>Tap to Activate</Text>
                </LinearGradient>
              </TouchableOpacity>
            </>
          ) : (
            <View style={styles.statusCircle}>
              {phase === "locating" && <Ionicons name="location" size={48} color="#F59E0B" />}
              {phase === "broadcasting" && <Ionicons name="radio" size={48} color="#EF4444" />}
              {phase === "speaking" && <Ionicons name="volume-high" size={48} color="#6366F1" />}
              {phase === "complete" && <Ionicons name="checkmark-circle" size={48} color="#10B981" />}
              <Text style={styles.phaseText}>
                {phase === "locating" && "Getting your location..."}
                {phase === "broadcasting" && "Alerting caregivers..."}
                {phase === "speaking" && "Playing emergency script..."}
                {phase === "complete" && "Emergency broadcast sent"}
              </Text>
            </View>
          )}
        </View>

        {/* Patient Medical ID Card */}
        <View style={[styles.medCard, { backgroundColor: "#1A1A2E", borderColor: "#EF4444" + "40" }]}>
          <View style={styles.medCardHeader}>
            <Ionicons name="id-card" size={18} color="#EF4444" />
            <Text style={styles.medCardTitle}>Medical ID</Text>
          </View>
          <View style={styles.medRow}>
            <Text style={styles.medKey}>Name</Text>
            <Text style={styles.medVal}>{profile.name || "Not set"}</Text>
          </View>
          <View style={styles.medRow}>
            <Text style={styles.medKey}>Condition</Text>
            <Text style={styles.medVal}>{condition?.replace("_", " ") ?? "Not set"}</Text>
          </View>
          <View style={styles.medRow}>
            <Text style={styles.medKey}>Last Reading</Text>
            <Text style={styles.medVal}>{readingValue}</Text>
          </View>
          {profile.doctorName && (
            <View style={styles.medRow}>
              <Text style={styles.medKey}>Doctor</Text>
              <Text style={styles.medVal}>{profile.doctorName}</Text>
            </View>
          )}
          <View style={styles.medRow}>
            <Text style={styles.medKey}>Emergency Contact</Text>
            <Text style={styles.medVal}>{profile.caregiverName || contacts[0]?.name || "None set"}</Text>
          </View>
          {profile.caregiverPhone && (
            <View style={styles.medRow}>
              <Text style={styles.medKey}>Contact Phone</Text>
              <Text style={styles.medVal}>{profile.caregiverPhone}</Text>
            </View>
          )}
        </View>

        {/* Status Result */}
        {phase === "complete" && (
          <View style={[styles.resultCard, { backgroundColor: "#10B981" + "10", borderColor: "#10B981" + "30" }]}>
            <View style={styles.resultRow}>
              <Ionicons name="checkmark-circle" size={20} color="#10B981" />
              <Text style={styles.resultText}>{contactsNotified} caregiver(s) notified</Text>
            </View>
            {locationAddress && (
              <View style={styles.resultRow}>
                <Ionicons name="location" size={20} color="#6366F1" />
                <Text style={styles.resultText} numberOfLines={2}>{locationAddress}</Text>
              </View>
            )}
          </View>
        )}

        {/* TTS Repeat Button */}
        {(phase === "speaking" || phase === "complete") && (
          <TouchableOpacity
            style={[styles.ttsBtn, { backgroundColor: isSpeaking ? "#6366F1" + "20" : "#6366F1", borderColor: "#6366F1" }]}
            onPress={isSpeaking ? stopSpeaking : handleRepeatScript}
          >
            <Ionicons name={isSpeaking ? "stop" : "volume-high"} size={20} color={isSpeaking ? "#6366F1" : "#fff"} />
            <Text style={[styles.ttsBtnText, { color: isSpeaking ? "#6366F1" : "#fff" }]}>
              {isSpeaking ? "Stop Audio" : "Repeat Emergency Script"}
            </Text>
          </TouchableOpacity>
        )}

        {/* Info */}
        <View style={[styles.infoBox, { backgroundColor: "#1A1A1A", borderColor: "#333" }]}>
          <Ionicons name="information-circle" size={16} color="#888" />
          <Text style={styles.infoText}>
            This screen sends your GPS location and a medical emergency message to your caregivers. The emergency script can be played aloud so nearby bystanders can help.
          </Text>
        </View>

        {!hasCaregivers && (
          <TouchableOpacity
            style={[styles.addCaregiverBtn, { borderColor: "#F59E0B" }]}
            onPress={() => router.push("/caregivers" as any)}
          >
            <Ionicons name="people" size={18} color="#F59E0B" />
            <Text style={[styles.addCaregiverText, { color: "#F59E0B" }]}>
              Add a caregiver to receive alerts
            </Text>
          </TouchableOpacity>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { paddingHorizontal: 20, gap: 20 },
  header: { flexDirection: "row", alignItems: "center", gap: 14 },
  backBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: "rgba(255,255,255,0.1)", alignItems: "center", justifyContent: "center" },
  headerTitle: { color: "#fff", fontSize: 20, fontFamily: "Inter_700Bold" },
  disclaimerBanner: { flexDirection: "row", alignItems: "flex-start", gap: 10, padding: 12, borderRadius: 12, backgroundColor: "rgba(245, 158, 11, 0.12)", borderWidth: 1, borderColor: "rgba(245, 158, 11, 0.3)" },
  disclaimerText: { flex: 1, color: "#E2E8F0", fontSize: 12, fontFamily: "Inter_400Regular", lineHeight: 17 },
  directEmergencyBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, backgroundColor: "#DC2626", paddingVertical: 14, borderRadius: 14, shadowColor: "#DC2626", shadowOpacity: 0.4, shadowRadius: 10, elevation: 6 },
  directEmergencyText: { color: "#fff", fontSize: 15, fontFamily: "Inter_700Bold", letterSpacing: 0.3 },
  sosCenter: { alignItems: "center", justifyContent: "center", paddingVertical: 24, position: "relative" },
  pulseRing1: { position: "absolute", width: 180, height: 180, borderRadius: 90, backgroundColor: "rgba(239,68,68,0.15)" },
  pulseRing2: { position: "absolute", width: 220, height: 220, borderRadius: 110, backgroundColor: "rgba(239,68,68,0.08)" },
  sosBtn: { width: 150, height: 150, borderRadius: 75, overflow: "hidden", elevation: 12, shadowColor: "#EF4444", shadowOpacity: 0.5, shadowRadius: 20 },
  sosBtnInner: { flex: 1, alignItems: "center", justifyContent: "center", gap: 4 },
  sosBtnText: { color: "#fff", fontSize: 28, fontFamily: "Inter_800ExtraBold" },
  sosBtnSub: { color: "rgba(255,255,255,0.7)", fontSize: 12, fontFamily: "Inter_500Medium" },
  statusCircle: { alignItems: "center", gap: 12, padding: 24 },
  phaseText: { color: "#fff", fontSize: 18, fontFamily: "Inter_600SemiBold", textAlign: "center" },
  medCard: { borderRadius: 16, padding: 16, borderWidth: 1, gap: 10 },
  medCardHeader: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 4 },
  medCardTitle: { color: "#EF4444", fontSize: 14, fontFamily: "Inter_700Bold", letterSpacing: 0.5 },
  medRow: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
  medKey: { color: "#888", fontSize: 12, fontFamily: "Inter_400Regular", flex: 1 },
  medVal: { color: "#fff", fontSize: 13, fontFamily: "Inter_600SemiBold", flex: 2, textAlign: "right" },
  resultCard: { borderRadius: 16, padding: 16, borderWidth: 1, gap: 10 },
  resultRow: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  resultText: { flex: 1, color: "#fff", fontSize: 14, fontFamily: "Inter_400Regular" },
  ttsBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, paddingVertical: 14, borderRadius: 14, borderWidth: 1.5 },
  ttsBtnText: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  infoBox: { flexDirection: "row", gap: 10, padding: 14, borderRadius: 12, borderWidth: 1, alignItems: "flex-start" },
  infoText: { flex: 1, color: "#888", fontSize: 12, fontFamily: "Inter_400Regular", lineHeight: 18 },
  addCaregiverBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, padding: 14, borderRadius: 14, borderWidth: 1.5 },
  addCaregiverText: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
});
