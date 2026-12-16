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
  SOSResult,
} from "@/services/emergencyService";
import { formatGlucose } from "@/lib/units";

type SOSPhase = "ready" | "confirming" | "locating" | "broadcasting" | "speaking" | "complete";

export default function SOSScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { profile, condition, getLatestGlucose, getLatestBP, automaticAlertsWarning, emergencyNumber, broadcastEmergency, authMode, cloudUserId } = useApp();

  const [phase, setPhase] = useState<SOSPhase>("ready");
  const [locationAddress, setLocationAddress] = useState<string | null>(null);
  const [result, setResult] = useState<SOSResult | null>(null);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [countdown, setCountdown] = useState(5);

  const sendingRef = useRef(false);
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const countdownRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const latestGlucose = getLatestGlucose?.();
  const latestBP = getLatestBP?.();

  // Label stale readings with when they were logged — caregivers must not
  // mistake a 3-day-old value for the current state.
  const staleNote = (ts: number) =>
    Date.now() - ts > 60 * 60 * 1000
      ? ` (logged ${new Date(ts).toLocaleString()} — may not be current)`
      : ` (logged ${new Date(ts).toLocaleTimeString()})`;
  // Headline the crisis-relevant reading: BP conditions headline BP,
  // diabetes headlines glucose; otherwise whichever is most recent.
  // (Glucose-first always mislabelled a BP crisis with an old glucose.)
  const preferBP =
    condition === "hypertension" || condition === "hypotension" ||
    (!!latestBP && (!latestGlucose || latestBP.timestamp > latestGlucose.timestamp) &&
      condition !== "type1_diabetes" && condition !== "type2_diabetes");
  const readingValue =
    preferBP && latestBP
      ? `BP: ${latestBP.systolic}/${latestBP.diastolic} mmHg${staleNote(latestBP.timestamp)}`
      : latestGlucose
      ? `Glucose: ${formatGlucose(latestGlucose.value, profile.glucoseUnit || "mmol/L")}${staleNote(latestGlucose.timestamp)}`
      : latestBP
      ? `BP: ${latestBP.systolic}/${latestBP.diastolic} mmHg${staleNote(latestBP.timestamp)}`
      : "SOS pressed by patient (no recent reading)";

  // Primary caregiver is always included, plus the whole circle (not PRO-gated).
  const contacts = (() => {
    const list: { name: string; phone: string; email?: string }[] = [];
    const seen = new Set<string>();
    const push = (name: string, phone?: string, email?: string) => {
      const key = `${phone ?? ""}|${email ?? ""}`;
      if ((!phone && !email) || seen.has(key)) return;
      seen.add(key);
      list.push({ name, phone: phone ?? "", email });
    };
    push(profile.caregiverName || "Primary Caregiver", profile.caregiverPhone, profile.caregiverEmail);
    (profile.caregivers ?? []).forEach((cg) => push(cg.name, cg.phone, cg.email));
    return list;
  })();
  const [linkedCount, setLinkedCount] = useState(0);
  useEffect(() => {
    if (authMode !== "account" || !cloudUserId) return;
    import("@/lib/caregiverLinks")
      .then((m) => m.fetchMyCaregiverLinks(cloudUserId))
      .then((links) => setLinkedCount(links.filter((l) => l.status === "accepted").length))
      .catch(() => {});
  }, [authMode, cloudUserId]);
  const hasCaregivers = contacts.length > 0 || linkedCount > 0;

  // Pulsing animation (stopped on phase change/unmount — no stacked loops)
  useEffect(() => {
    if (phase !== "ready") {
      pulseAnim.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1.08, duration: 1000, useNativeDriver: true }),
        Animated.timing(pulseAnim, { toValue: 1, duration: 1000, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [phase]);

  useEffect(() => () => {
    stopSpeaking();
    if (countdownRef.current) clearInterval(countdownRef.current);
  }, []);

  // Accidental-tap guard: 5s countdown with cancel before anything is sent.
  const startSOSConfirm = () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    setPhase("confirming");
    setCountdown(5);
    if (countdownRef.current) clearInterval(countdownRef.current);
    countdownRef.current = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          if (countdownRef.current) clearInterval(countdownRef.current);
          countdownRef.current = null;
          handleSOS();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  };

  const cancelSOSConfirm = () => {
    if (countdownRef.current) clearInterval(countdownRef.current);
    countdownRef.current = null;
    setPhase("ready");
    setCountdown(5);
  };

  const handleSOS = async () => {
    if (sendingRef.current) return; // double-tap / countdown+send-now race
    sendingRef.current = true;
    try {
      setPhase("locating");
      // Location must never block the alert: no permission prompt (service
      // only uses an existing grant) and a hard 2.5s cap, then send without.
      const address = await Promise.race([
        getCurrentLocationAddress().then((r) => r.address).catch(() => "Location unavailable"),
        new Promise<string>((r) => setTimeout(() => r("Location unavailable (sent without waiting)"), 2500)),
      ]);
      setLocationAddress(address);

      setPhase("broadcasting");
      const message = `SOS pressed by patient. ${condition ? `Patient condition: ${condition.replace(/_/g, " ")}.` : ""} Immediate attention required.`;
      // Context broadcast merges accepted in-app caregiver links too.
      const broadcastResult = await broadcastEmergency(message, readingValue, {
        force: true, eventKey: `sos:${Date.now()}`, locationAddress: address,
      });
      setResult(broadcastResult);

      setPhase("speaking");
      const script = getEmergencyCallScript(profile.name || "the patient", readingValue, condition ?? undefined, emergencyNumber);
      setIsSpeaking(true);
      speakEmergencyScript(script);
      setTimeout(() => setIsSpeaking(false), 8000);
      setPhase("complete");
    } catch {
      setResult(null);
      setPhase("complete");
      Alert.alert("SOS problem", `Something went wrong and no alert was confirmed. Call ${emergencyNumber} now.`);
    } finally {
      sendingRef.current = false;
    }
  };

  // Send-now: skip the accidental-tap countdown when it is a real emergency.
  const sendSOSNow = () => {
    if (countdownRef.current) clearInterval(countdownRef.current);
    countdownRef.current = null;
    void handleSOS();
  };

  const handleRepeatScript = () => {
    const script = getEmergencyCallScript(profile.name || "the patient", readingValue, condition ?? undefined, emergencyNumber);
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
          <Ionicons name="warning" size={18} color="#B45309" />
          <Text style={styles.disclaimerText}>
            <Text style={{ fontFamily: "Inter_700Bold", color: "#B45309" }}>NOT A {emergencyNumber} REPLACEMENT: </Text>
            HEEDKEA SOS notifies your personal Care Circle contacts only. For life-threatening emergencies, tap below to contact official emergency dispatch directly.
          </Text>
        </View>

        {automaticAlertsWarning ? (
          <View style={styles.disclaimerBanner}>
            <Ionicons name="information-circle" size={18} color="#B45309" />
            <Text style={styles.disclaimerText}>{automaticAlertsWarning}</Text>
          </View>
        ) : null}

        {/* Direct One-Tap Emergency Services Call */}
        <TouchableOpacity
          style={styles.directEmergencyBtn}
          onPress={() => {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
            Linking.openURL(`tel:${emergencyNumber}`).catch(() => Alert.alert("Could not dial", `Please dial ${emergencyNumber} on your phone.`));
          }}
          accessibilityRole="button"
          accessibilityLabel={`Call ${emergencyNumber} Emergency Services`}
        >
          <Ionicons name="call" size={18} color="#fff" />
          <Text style={styles.directEmergencyText}>Call Emergency Services ({emergencyNumber})</Text>
        </TouchableOpacity>

        {/* Main SOS Button */}
        <View style={styles.sosCenter}>
          {phase === "ready" ? (
            <>
              <Animated.View style={[styles.pulseRing2, { transform: [{ scale: pulseAnim }] }]} />
              <Animated.View style={[styles.pulseRing1, { transform: [{ scale: pulseAnim }] }]} />
              <TouchableOpacity
                style={styles.sosBtn}
                onPress={startSOSConfirm}
                accessibilityLabel="Activate SOS Emergency Mode"
                accessibilityRole="button"
              >
                <LinearGradient colors={["#B91C1C", "#DC2626"]} style={styles.sosBtnInner} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}>
                  <Ionicons name="alert-circle" size={48} color="#fff" />
                  <Text style={styles.sosBtnText}>SOS</Text>
                  <Text style={styles.sosBtnSub}>{hasCaregivers ? "Tap, then confirm" : "Tap for options"}</Text>
                </LinearGradient>
              </TouchableOpacity>
            </>
          ) : (
            <View style={styles.statusCircle}>
              {phase === "locating" && <Ionicons name="location" size={48} color="#B45309" />}
              {phase === "broadcasting" && <Ionicons name="radio" size={48} color="#B91C1C" />}
              {phase === "speaking" && <Ionicons name="volume-high" size={48} color="#6366F1" />}
              {phase === "complete" && (
                <Ionicons
                  name={result?.status === "server_dispatched" ? "checkmark-circle" : "warning"}
                  size={48}
                  color={result?.status === "server_dispatched" ? "#047857" : "#B45309"}
                />
              )}
              <Text style={styles.phaseText}>
                {phase === "confirming" && `Sending SOS in ${countdown}s — tap Cancel if this was a mistake`}
                {phase === "locating" && "Getting your location..."}
                {phase === "broadcasting" && "Alerting caregivers..."}
                {phase === "speaking" && "Playing emergency script..."}
                {phase === "complete" && (result?.status === "server_dispatched"
                  ? result.partialDelivery
                    ? "Alert sent to some caregivers"
                    : "Emergency alert sent"
                  : result?.status === "compose_opened"
                    ? "Message prepared — press Send"
                    : result?.status === "unknown"
                      ? "Sending not confirmed"
                      : result?.status === "cooldown"
                        ? "Caregivers already alerted"
                        : "Nobody was alerted")}
              </Text>
              {phase === "confirming" && (
                <>
                  <TouchableOpacity
                    style={[styles.cancelBtn, { backgroundColor: "#DC2626" }]}
                    onPress={sendSOSNow}
                    accessibilityLabel="Send SOS now"
                    accessibilityRole="button"
                  >
                    <Text style={[styles.cancelBtnText, { color: "#fff" }]}>Send SOS now</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.cancelBtn}
                    onPress={cancelSOSConfirm}
                    accessibilityLabel="Cancel SOS"
                    accessibilityRole="button"
                  >
                    <Text style={styles.cancelBtnText}>Cancel SOS</Text>
                  </TouchableOpacity>
                </>
              )}
            </View>
          )}
        </View>

        {/* Patient Medical ID Card */}
        <View style={[styles.medCard, { backgroundColor: "#1A1A2E", borderColor: "#B91C1C" + "40" }]}>
          <View style={styles.medCardHeader}>
            <Ionicons name="id-card" size={18} color="#B91C1C" />
            <Text style={styles.medCardTitle}>Medical ID</Text>
          </View>
          <View style={styles.medRow}>
            <Text style={styles.medKey}>Name</Text>
            <Text style={styles.medVal}>{profile.name || "Not set"}</Text>
          </View>
          <View style={styles.medRow}>
            <Text style={styles.medKey}>Condition</Text>
            <Text style={styles.medVal}>{condition ? condition.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) : "Not set"}</Text>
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
        {phase === "complete" && result && (
          <View style={[styles.resultCard, { backgroundColor: (result.status === "server_dispatched" ? "#047857" : "#B45309") + "10", borderColor: (result.status === "server_dispatched" ? "#047857" : "#B45309") + "30" }]}>
            <View style={styles.resultRow}>
              <Ionicons name={result.status === "server_dispatched" ? "checkmark-circle" : "warning"} size={20} color={result.status === "server_dispatched" ? "#047857" : "#B45309"} />
              <Text style={styles.resultText}>{result.message}</Text>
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
            onPress={isSpeaking ? () => { stopSpeaking(); setIsSpeaking(false); } : handleRepeatScript}
            accessibilityLabel={isSpeaking ? "Stop emergency script" : "Repeat emergency script"}
            accessibilityRole="button"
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
            After you confirm, this screen tries to alert your caregivers with your location. If the server cannot send it, a message is prepared for you to press Send yourself — it is not sent automatically. For life-threatening emergencies call {emergencyNumber}.
          </Text>
        </View>

        {!hasCaregivers && (
          <TouchableOpacity
            style={[styles.addCaregiverBtn, { borderColor: "#B45309" }]}
            onPress={() => router.push("/caregivers" as any)}
            accessibilityLabel="Add a caregiver to receive alerts"
            accessibilityRole="button"
          >
            <Ionicons name="people" size={18} color="#B45309" />
            <Text style={[styles.addCaregiverText, { color: "#B45309" }]}>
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
  backBtn: { width: 48, height: 48, borderRadius: 24, backgroundColor: "rgba(255,255,255,0.1)", alignItems: "center", justifyContent: "center" },
  headerTitle: { color: "#fff", fontSize: 20, fontFamily: "Inter_700Bold" },
  disclaimerBanner: { flexDirection: "row", alignItems: "flex-start", gap: 10, padding: 12, borderRadius: 12, backgroundColor: "rgba(245, 158, 11, 0.12)", borderWidth: 1, borderColor: "rgba(245, 158, 11, 0.3)" },
  disclaimerText: { flex: 1, color: "#E2E8F0", fontSize: 12, fontFamily: "Inter_400Regular", lineHeight: 17 },
  directEmergencyBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, backgroundColor: "#DC2626", paddingVertical: 14, borderRadius: 14, shadowColor: "#DC2626", shadowOpacity: 0.4, shadowRadius: 10, elevation: 6 },
  directEmergencyText: { color: "#fff", fontSize: 15, fontFamily: "Inter_700Bold", letterSpacing: 0.3 },
  sosCenter: { alignItems: "center", justifyContent: "center", paddingVertical: 24, position: "relative" },
  pulseRing1: { position: "absolute", width: 180, height: 180, borderRadius: 90, backgroundColor: "rgba(239,68,68,0.15)" },
  pulseRing2: { position: "absolute", width: 220, height: 220, borderRadius: 110, backgroundColor: "rgba(239,68,68,0.08)" },
  sosBtn: { width: 150, height: 150, borderRadius: 75, overflow: "hidden", elevation: 12, shadowColor: "#B91C1C", shadowOpacity: 0.5, shadowRadius: 20 },
  sosBtnInner: { flex: 1, alignItems: "center", justifyContent: "center", gap: 4 },
  sosBtnText: { color: "#fff", fontSize: 28, fontFamily: "Inter_800ExtraBold" },
  sosBtnSub: { color: "rgba(255,255,255,0.85)", fontSize: 12, fontFamily: "Inter_500Medium", textAlign: "center", paddingHorizontal: 16 },
  statusCircle: { alignItems: "center", gap: 12, padding: 24 },
  phaseText: { color: "#fff", fontSize: 18, fontFamily: "Inter_600SemiBold", textAlign: "center" },
  medCard: { borderRadius: 16, padding: 16, borderWidth: 1, gap: 10 },
  medCardHeader: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 4 },
  medCardTitle: { color: "#B91C1C", fontSize: 14, fontFamily: "Inter_700Bold", letterSpacing: 0.5 },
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
  cancelBtn: { marginTop: 16, paddingVertical: 14, paddingHorizontal: 28, borderRadius: 14, backgroundColor: "#fff" },
  cancelBtnText: { color: "#B91C1C", fontSize: 16, fontFamily: "Inter_700Bold" },
});
