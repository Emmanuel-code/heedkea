import React, { useState, useRef, useEffect } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Animated,
  Alert,
  Linking,
  Modal,
  Platform,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import { router } from "expo-router";
import { Audio } from "expo-av";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useApp } from "@/context/AppContext";
import { useColors } from "@/hooks/useColors";
import * as Haptics from "expo-haptics";
import { analyzeBurnout, BurnoutEntry } from "@/services/burnoutService";
import { transcribeAudio } from "@/services/aiService";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as FileSystem from "expo-file-system";

const MAX_RECORDING_SECONDS = 120;

async function deleteAudioFile(uri: string | null | undefined) {
  if (!uri) return;
  try {
    await FileSystem.deleteAsync(uri, { idempotent: true });
  } catch {}
}

const SENTIMENT_CONFIG = {
  positive: { color: "#047857", icon: "happy", label: "Positive" },
  neutral: { color: "#6366F1", icon: "remove-circle", label: "Neutral" },
  negative: { color: "#B45309", icon: "sad", label: "Low" },
  distressed: { color: "#B91C1C", icon: "alert-circle", label: "Distressed" },
};

function BurnoutMeter({ score }: { score: number }) {
  const colors = useColors();
  const pct = (score / 10) * 100;
  const color = score <= 3 ? "#047857" : score <= 6 ? "#B45309" : "#B91C1C";
  const label = score <= 3 ? "Thriving" : score <= 6 ? "Managing" : score <= 8 ? "Struggling" : "Crisis";

  return (
    <View style={{ gap: 8 }}>
      <View style={styles.meterRow}>
        <Text style={[styles.meterLabel, { color: colors.foreground }]}>Burnout Score</Text>
        <Text style={[styles.meterScore, { color }]}>{score}/10 · {label}</Text>
      </View>
      <View style={[styles.meterTrack, { backgroundColor: colors.muted }]}>
        <View style={[styles.meterFill, { width: `${pct}%` as any, backgroundColor: color }]} />
      </View>
    </View>
  );
}

function JournalEntryCard({ entry, onDelete }: { entry: BurnoutEntry; onDelete: (id: string) => void }) {
  const colors = useColors();
  const config = SENTIMENT_CONFIG[entry.sentiment] ?? SENTIMENT_CONFIG.neutral;
  const date = new Date(entry.timestamp);
  const dateStr = `${date.toLocaleDateString()} ${date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;

  return (
    <View style={[styles.entryCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.entryHeader}>
        <View style={[styles.sentimentBadge, { backgroundColor: config.color + "15" }]}>
          <Ionicons name={config.icon as any} size={14} color={config.color} />
          <Text style={[styles.sentimentLabel, { color: config.color }]}>{config.label}</Text>
        </View>
        <View style={[styles.scorePill, { backgroundColor: colors.muted }]}>
          <Text style={[styles.scorePillText, { color: colors.foreground }]}>{entry.burnoutScore}/10</Text>
        </View>
      </View>
      <Text style={[styles.entryTranscript, { color: colors.foreground }]} numberOfLines={3}>
        "{entry.transcript}"
      </Text>
      <Text style={[styles.entryInsight, { color: colors.mutedForeground }]}>{entry.insight}</Text>
      {(entry.themes?.length ?? 0) > 0 && (
        <View style={styles.themeRow}>
          {entry.themes.map((t) => (
            <View key={t} style={[styles.themePill, { backgroundColor: colors.muted }]}>
              <Text style={[styles.themePillText, { color: colors.mutedForeground }]}>{t.replace("_", " ")}</Text>
            </View>
          ))}
        </View>
      )}
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Text style={[styles.entryDate, { color: colors.mutedForeground }]}>{dateStr}</Text>
        <TouchableOpacity
          onPress={() =>
            Alert.alert("Delete this entry?", "This journal entry will be removed from this device. This cannot be undone.", [
              { text: "Cancel", style: "cancel" },
              { text: "Delete", style: "destructive", onPress: () => onDelete(entry.id) },
            ])
          }
          accessibilityRole="button"
          accessibilityLabel="Delete this journal entry"
          style={{ minWidth: 48, minHeight: 48, alignItems: "center", justifyContent: "center" }}
        >
          <Ionicons name="trash-outline" size={19} color={colors.destructive} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

export default function VoiceJournalScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { apiKey, emergencyNumber } = useApp();

  const [status, setStatus] = useState<"idle" | "recording" | "processing" | "done" | "error">("idle");
  const [entries, setEntries] = useState<BurnoutEntry[]>([]);
  const [weeklyAvg, setWeeklyAvg] = useState(0);
  const [recording, setRecording] = useState<Audio.Recording | null>(null);
  const [statusMsg, setStatusMsg] = useState("Tap the mic to start your private journal entry");
  const [interventionModal, setInterventionModal] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const recordingRef = useRef<Audio.Recording | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const interventionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    loadEntries();
  }, []);

  useEffect(() => {
    if (status !== "recording") {
      pulseAnim.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1.25, duration: 700, useNativeDriver: true }),
        Animated.timing(pulseAnim, { toValue: 1, duration: 700, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [status, pulseAnim]);

  // Stop recording + timers if the screen unmounts mid-recording, and
  // delete the partial audio file.
  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (interventionTimerRef.current) clearTimeout(interventionTimerRef.current);
      const rec = recordingRef.current;
      if (rec) {
        rec.stopAndUnloadAsync()
          .then(() => deleteAudioFile(rec.getURI()))
          .catch(() => {});
        recordingRef.current = null;
      }
    };
  }, []);

  const loadEntries = async () => {
    try {
      const raw = await AsyncStorage.getItem("burnoutEntries");
      if (raw) {
        const parsed: BurnoutEntry[] = JSON.parse(raw);
        setEntries(parsed);
        if (parsed.length > 0) {
          const recent = parsed.slice(0, 7);
          const avg = recent.reduce((s, e) => s + e.burnoutScore, 0) / recent.length;
          setWeeklyAvg(Math.round(avg * 10) / 10);
        }
      }
    } catch {}
  };

  const recomputeAvg = (list: BurnoutEntry[]) => {
    if (!list.length) { setWeeklyAvg(0); return; }
    const recent = list.slice(0, 7);
    const avg = recent.reduce((s, e) => s + e.burnoutScore, 0) / recent.length;
    setWeeklyAvg(Math.round(avg * 10) / 10);
  };

  const saveEntry = async (newEntry: BurnoutEntry) => {
    const raw = await AsyncStorage.getItem("burnoutEntries");
    const existing: BurnoutEntry[] = raw ? JSON.parse(raw) : [];
    const updated = [newEntry, ...existing].slice(0, 60);
    await AsyncStorage.setItem("burnoutEntries", JSON.stringify(updated));
    setEntries(updated);
    recomputeAvg(updated);
  };

  const deleteEntry = async (id: string) => {
    try {
      const updated = entries.filter((e) => e.id !== id);
      await AsyncStorage.setItem("burnoutEntries", JSON.stringify(updated));
      setEntries(updated);
      recomputeAvg(updated);
    } catch {
      Alert.alert("Not deleted", "That entry could not be deleted. Please try again.");
    }
  };

  const handleRecord = async () => {
    if (!process.env.EXPO_PUBLIC_API_URL) {
      setStatus("error");
      setStatusMsg("Voice transcription is not configured in this build yet, so recording is off — nothing was recorded.");
      return;
    }
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      const { status: perm } = await Audio.requestPermissionsAsync();
      if (perm !== "granted") {
        Alert.alert("Permission needed", "Please allow microphone access to use voice journaling.", [
          { text: "Cancel", style: "cancel" },
          { text: "Open Settings", onPress: () => { void Linking.openSettings().catch(() => {}); } },
        ]);
        return;
      }
      await Audio.setAudioModeAsync({ allowsRecordingIOS: true, playsInSilentModeIOS: true });
      const { recording: rec } = await Audio.Recording.createAsync(Audio.RecordingOptionsPresets.HIGH_QUALITY);
      recordingRef.current = rec;
      setRecording(rec);
      setElapsed(0);
      setStatus("recording");
      setStatusMsg(`Recording... tap again to stop (max ${MAX_RECORDING_SECONDS / 60} minutes)`);
      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = setInterval(() => {
        setElapsed((prev) => {
          const next = prev + 1;
          if (next >= MAX_RECORDING_SECONDS) {
            // Auto-stop at the limit instead of recording forever.
            handleStopRef.current?.();
          }
          return Math.min(next, MAX_RECORDING_SECONDS);
        });
      }, 1000);
    } catch (err) {
      setStatus("error");
      setStatusMsg("Could not start recording");
    }
  };

  const handleStop = async () => {
    const rec = recordingRef.current ?? recording;
    if (!rec) return;
    if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
    setStatus("processing");
    setStatusMsg("Transcribing and analyzing your entry...");
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

    let uri: string | null = null;
    try {
      await rec.stopAndUnloadAsync();
      uri = rec.getURI();
      recordingRef.current = null;
      setRecording(null);

      if (!process.env.EXPO_PUBLIC_API_URL) {
        // Real transcription needs the AI key — never invent a transcript.
        setStatus("error");
        setStatusMsg("Voice transcription is not configured in this build, so this recording was deleted and no entry was created.");
        return;
      }
      if (!uri) throw new Error("no-audio-uri");
      const transcript = await transcribeAudio(uri, apiKey);
      if (!transcript || !transcript.trim()) {
        setStatus("error");
        setStatusMsg("Nothing could be heard in that recording, so no entry was created. Please try again closer to the microphone.");
        return;
      }

      const analysis = await analyzeBurnout(transcript, entries, apiKey);
      await saveEntry(analysis.entry);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setStatus("done");
      setStatusMsg(analysis.entry.insight);

      if (analysis.needsIntervention && analysis.interventionMessage) {
        // Self-harm / crisis entries surface immediately, not after a delay.
        const delay = analysis.entry.burnoutScore >= 10 ? 0 : 1000;
        interventionTimerRef.current = setTimeout(() => setInterventionModal(analysis.interventionMessage!), delay);
      }
    } catch (err) {
      setStatus("error");
      setStatusMsg("Processing failed, so no entry was created. Please try again.");
      recordingRef.current = null;
      setRecording(null);
    } finally {
      // The audio file never outlives transcription.
      await deleteAudioFile(uri);
    }
  };

  const handleStopRef = useRef<(() => void) | null>(null);
  handleStopRef.current = () => { void handleStop(); };

  const handleCancelRecording = async () => {
    const rec = recordingRef.current ?? recording;
    if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
    recordingRef.current = null;
    setRecording(null);
    setElapsed(0);
    setStatus("idle");
    setStatusMsg("Recording discarded. Nothing was saved.");
    if (rec) {
      try {
        await rec.stopAndUnloadAsync();
        await deleteAudioFile(rec.getURI());
      } catch {}
    }
  };

  const handleMicPress = () => {
    if (status === "idle" || status === "done" || status === "error") {
      handleRecord();
    } else if (status === "recording") {
      handleStop();
    }
  };

  const micColor = status === "recording" ? "#B91C1C" : status === "done" ? "#047857" : "#6366F1";
  const avgColor = weeklyAvg <= 3 ? "#047857" : weeklyAvg <= 6 ? "#B45309" : "#B91C1C";

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 100 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} style={[styles.backBtn, { backgroundColor: colors.card }]} accessibilityRole="button" accessibilityLabel="Go back">
            <Ionicons name="arrow-back" size={22} color={colors.foreground} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={[styles.title, { color: colors.foreground }]}>Voice Journal</Text>
            <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>Spoken entries, transcribed and summarized</Text>
          </View>
          <View style={[styles.headerBadge, { backgroundColor: "#EC4899" + "20" }]}>
            <Ionicons name="mic" size={20} color="#EC4899" />
          </View>
        </View>

        {/* Weekly Burnout Summary */}
        {entries.length > 0 && (
          <LinearGradient
            colors={weeklyAvg <= 4 ? ["#047857", "#059669"] : weeklyAvg <= 7 ? ["#B45309", "#D97706"] : ["#B91C1C", "#DC2626"]}
            style={styles.summaryCard}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
          >
            <Text style={styles.summaryLabel}>Burnout score — lower is better (average of last 7 entries)</Text>
            <Text style={styles.summaryScore}>{weeklyAvg}/10</Text>
            <Text style={styles.summaryNote}>
              {weeklyAvg <= 3 ? "🌟 Thriving — you're doing great" : weeklyAvg <= 6 ? "🌤 Managing — keep up your routines" : weeklyAvg <= 8 ? "⚠️ Struggling — consider talking to someone" : "🆘 In crisis — please reach out for support"}
            </Text>
          </LinearGradient>
        )}

        {/* Recording UI */}
        <View style={[styles.recordCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.recordTitle, { color: colors.foreground }]}>
            {status === "recording" ? "Listening..." : status === "processing" ? "Analyzing..." : "New Entry"}
          </Text>

          <View style={styles.micArea}>
            <Animated.View style={[styles.micOuter, { transform: [{ scale: pulseAnim }], backgroundColor: micColor + "15" }]}>
              <TouchableOpacity
                style={[styles.micBtn, { backgroundColor: micColor }]}
                onPress={handleMicPress}
                disabled={status === "processing"}
                accessibilityRole="button"
                accessibilityLabel={status === "recording" ? "Stop recording" : "Start recording"}
              >
                <Ionicons
                  name={status === "recording" ? "stop" : status === "processing" ? "sync" : "mic"}
                  size={36}
                  color="#fff"
                />
              </TouchableOpacity>
            </Animated.View>
          </View>

          <Text style={[styles.statusMsg, { color: colors.mutedForeground }]}>{statusMsg}</Text>
          {status === "recording" && (
            <>
              <Text style={[styles.elapsed, { color: "#B91C1C" }]} accessibilityLiveRegion="polite">
                {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, "0")} / {MAX_RECORDING_SECONDS / 60}:00
              </Text>
              <TouchableOpacity
                onPress={handleCancelRecording}
                accessibilityRole="button"
                accessibilityLabel="Cancel and discard this recording"
                style={styles.cancelBtn}
              >
                <Text style={styles.cancelBtnText}>Cancel & discard</Text>
              </TouchableOpacity>
            </>
          )}
          <Text style={[styles.privacyNote, { color: colors.mutedForeground }]}>
            Entries are stored on this device. Your recording is sent to Groq (via HEEDKEA's server) to transcribe it, then the audio file is deleted from this device. The transcript stays on this device.
          </Text>

          {status === "done" && (
            <TouchableOpacity
              onPress={() => { setStatus("idle"); setStatusMsg("Tap the mic to start your private journal entry"); }}
              accessibilityRole="button" accessibilityLabel="Start a new journal entry"
              style={{ minHeight: 48, justifyContent: "center", alignSelf: "center", paddingHorizontal: 16 }}
            >
              <Text style={[styles.resetBtn, { color: "#6366F1" }]}>+ New Entry</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Past Entries */}
        {entries.length > 0 && (
          <View style={{ gap: 12 }}>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Recent Entries</Text>
            {entries.slice(0, 30).map((e) => (
              <JournalEntryCard key={e.id} entry={e} onDelete={deleteEntry} />
            ))}
          </View>
        )}
      </ScrollView>

      {/* Intervention Modal */}
      <Modal visible={!!interventionModal} transparent animationType="fade" onRequestClose={() => setInterventionModal(null)}>
        <BlurView intensity={40} style={StyleSheet.absoluteFill} tint="dark" />
        <View style={styles.interventionOverlay}>
          <View style={[styles.interventionCard, { backgroundColor: colors.background }]}>
            <View style={[styles.interventionIcon, { backgroundColor: "#B91C1C" + "15" }]}>
              <Ionicons name="heart" size={36} color="#B91C1C" />
            </View>
            <Text style={[styles.interventionTitle, { color: colors.foreground }]}>A Gentle Check-In</Text>
            <Text style={[styles.interventionMsg, { color: colors.mutedForeground }]}>{interventionModal}</Text>
            <Text style={[styles.interventionMsg, { color: colors.foreground }]}>
              If you might act on thoughts of harming yourself, call {emergencyNumber} now or go to the nearest hospital. You can also tell a trusted person or your caregiver today.
            </Text>
            <TouchableOpacity
              style={[styles.interventionBtn, { backgroundColor: "#B91C1C" }]}
              onPress={() => Linking.openURL(`tel:${emergencyNumber}`).catch(() => Alert.alert("Could not dial", `Please dial ${emergencyNumber} on your phone.`))}
              accessibilityRole="button"
              accessibilityLabel={`Call emergency number ${emergencyNumber}`}
            >
              <Text style={styles.interventionBtnText}>Call {emergencyNumber}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.interventionBtn, { backgroundColor: "#4F46E5" }]}
              onPress={() => setInterventionModal(null)}
              accessibilityRole="button"
              accessibilityLabel="Close this check-in message"
            >
              <Text style={styles.interventionBtnText}>Thank you, I understand</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { paddingHorizontal: 16, gap: 16 },
  header: { flexDirection: "row", alignItems: "center", gap: 12 },
  backBtn: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  elapsed: { fontSize: 16, fontFamily: "Inter_700Bold" },
  cancelBtn: { minHeight: 48, paddingHorizontal: 20, borderRadius: 12, borderWidth: 1.5, borderColor: "#B91C1C", alignItems: "center", justifyContent: "center" },
  cancelBtnText: { color: "#B91C1C", fontSize: 15, fontFamily: "Inter_600SemiBold" },
  title: { fontSize: 24, fontFamily: "Inter_700Bold" },
  subtitle: { fontSize: 12, fontFamily: "Inter_400Regular" },
  headerBadge: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  summaryCard: { borderRadius: 20, padding: 20 },
  summaryLabel: { color: "#FFFFFF", fontSize: 13, fontFamily: "Inter_500Medium" },
  summaryScore: { color: "#fff", fontSize: 52, fontFamily: "Inter_800ExtraBold" },
  summaryNote: { color: "#FFFFFF", fontSize: 14, marginTop: 4, lineHeight: 20 },
  recordCard: { borderRadius: 20, padding: 24, borderWidth: 1, alignItems: "center", gap: 16 },
  recordTitle: { fontSize: 18, fontFamily: "Inter_700Bold" },
  micArea: { alignItems: "center", justifyContent: "center", padding: 16 },
  micOuter: { width: 120, height: 120, borderRadius: 60, alignItems: "center", justifyContent: "center" },
  micBtn: { width: 80, height: 80, borderRadius: 40, alignItems: "center", justifyContent: "center" },
  statusMsg: { fontSize: 14, fontFamily: "Inter_400Regular", textAlign: "center", lineHeight: 20 },
  privacyNote: { fontSize: 12, fontFamily: "Inter_400Regular", fontStyle: "italic", lineHeight: 17, textAlign: "center" },
  resetBtn: { fontSize: 14, fontFamily: "Inter_600SemiBold", marginTop: 4 },
  meterRow: { flexDirection: "row", justifyContent: "space-between" },
  meterLabel: { fontSize: 13, fontFamily: "Inter_500Medium" },
  meterScore: { fontSize: 13, fontFamily: "Inter_700Bold" },
  meterTrack: { height: 8, borderRadius: 4, overflow: "hidden" },
  meterFill: { height: "100%", borderRadius: 4 },
  sectionTitle: { fontSize: 18, fontFamily: "Inter_700Bold" },
  entryCard: { borderRadius: 16, padding: 16, borderWidth: 1, gap: 10 },
  entryHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  sentimentBadge: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 20 },
  sentimentLabel: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  scorePill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20 },
  scorePillText: { fontSize: 12, fontFamily: "Inter_700Bold" },
  entryTranscript: { fontSize: 14, fontFamily: "Inter_400Regular", lineHeight: 20, fontStyle: "italic" },
  entryInsight: { fontSize: 13, fontFamily: "Inter_400Regular", lineHeight: 18 },
  themeRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  themePill: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 12 },
  themePillText: { fontSize: 11, fontFamily: "Inter_400Regular" },
  entryDate: { fontSize: 11, fontFamily: "Inter_400Regular" },
  interventionOverlay: { flex: 1, justifyContent: "center", alignItems: "center", padding: 24 },
  interventionCard: { borderRadius: 24, padding: 28, alignItems: "center", gap: 16, width: "100%" },
  interventionIcon: { width: 80, height: 80, borderRadius: 40, alignItems: "center", justifyContent: "center" },
  interventionTitle: { fontSize: 20, fontFamily: "Inter_700Bold" },
  interventionMsg: { fontSize: 15, fontFamily: "Inter_400Regular", lineHeight: 22, textAlign: "center" },
  interventionBtn: { paddingHorizontal: 24, minHeight: 52, justifyContent: "center", borderRadius: 14, marginTop: 8, alignSelf: "stretch", alignItems: "center" },
  interventionBtnText: { color: "#fff", fontSize: 15, fontFamily: "Inter_600SemiBold" },
});
