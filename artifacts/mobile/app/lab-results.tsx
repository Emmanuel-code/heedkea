import React, { useEffect, useRef, useState } from "react";
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  ScrollView,
  Alert,
  ActivityIndicator,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useColors } from "@/hooks/useColors";
import { useApp } from "@/context/AppContext";
import { GradientCard } from "@/components/GradientCard";
import * as Haptics from "expo-haptics";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { assertDocumentSizeOk, resizeScanImage, ImagePrepError } from "@/lib/imagePrep";

const LAB_RESULTS_KEY = "labResultsHistory";

export default function LabResultsScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { isPro, analyzeDocument } = useApp();
  
  const [analyzing, setAnalyzing] = useState(false);
  const [phase, setPhase] = useState("");
  const [results, setResults] = useState<any>(null);
  const [history, setHistory] = useState<any[]>([]);
  const [lastAsset, setLastAsset] = useState<any>(null);
  const [failed, setFailed] = useState(false);
  const [failMessage, setFailMessage] = useState("");
  const runToken = useRef(0);

  // Show the most recently saved analysis instead of losing it on exit.
  useEffect(() => {
    AsyncStorage.getItem(LAB_RESULTS_KEY)
      .then((raw) => {
        if (!raw) return;
        const list = JSON.parse(raw);
        if (Array.isArray(list)) { setHistory(list); if (list[0]) setResults(list[0]); }
      })
      .catch(() => {});
  }, []);

  const analyzeAsset = async (asset: any) => {
    const token = ++runToken.current;
    setAnalyzing(true);
    setFailed(false);
    setFailMessage("");
    setPhase("Reading your document…");
    try {
      // Fail fast on oversize/HEIC before loading the file into memory or
      // uploading it (server would 413/400). JPG/PNG/PDF only.
      const mime = String(asset.mimeType || "").toLowerCase();
      const isImage = mime.startsWith("image/");
      // Images are resized/re-encoded on-device (HEIC -> JPEG, longest
      // edge capped, lab text kept readable); PDFs go as-is with the
      // pre-read size check.
      let base64: string;
      let sendMime = asset.mimeType || "image/jpeg";
      const resized = isImage ? await resizeScanImage(asset.uri, "lab") : null;
      if (resized) {
        base64 = resized.base64;
        sendMime = resized.mimeType;
      } else {
        assertDocumentSizeOk(asset.size);
        if (mime === "image/heic" || mime === "image/heif") {
          throw new ImagePrepError(
            "This photo is in HEIC format, which the scanner cannot read. Please convert it to JPG or PNG (for example, share/export it as JPG, or take a screenshot of it) and try again.",
            "heic",
          );
        }
        base64 = await FileSystem.readAsStringAsync(asset.uri, {
          encoding: FileSystem.EncodingType.Base64,
        });
      }
      if (runToken.current !== token) return; // cancelled
      setPhase("Sending to the AI provider (Google Gemini) for analysis…");
      const analysis = await analyzeDocument(base64, sendMime);
      if (runToken.current !== token) return; // cancelled while waiting
      if (!analysis?.success) {
        setFailMessage(analysis?.errorMessage || "");
        setFailed(true);
        return;
      }
      const markers = Array.isArray(analysis.markers) ? analysis.markers : [];
      const marker = (name: string) =>
        markers.find((m: any) => String(m.name).toLowerCase().includes(name));
      const hba1c = marker("a1c");
      const glucose = marker("glucose");
      const result = {
        date: new Date().toLocaleDateString([], { month: "long", day: "numeric", year: "numeric" }),
        savedAt: Date.now(),
        hba1c: hba1c ? `${hba1c.value}${hba1c.unit ? " " + hba1c.unit : ""}` : "—",
        glucose_fasting: glucose ? `${glucose.value}${glucose.unit ? " " + glucose.unit : ""}` : "—",
        markers: markers.map((m: any) => ({
          name: String(m.name ?? "Marker"),
          value: String(m.value ?? "—"),
          unit: m.unit ? String(m.unit) : "",
          status: m.flag ? String(m.flag) : m.status ? String(m.status) : "",
        })),
        summary: analysis.summary,
        recommendations: [analysis.recommendation, analysis.physicianNote].filter(Boolean),
      };
      setResults(result);
      // Persist (newest first, capped) so results survive leaving the screen.
      try {
        const raw = await AsyncStorage.getItem(LAB_RESULTS_KEY);
        const list = raw ? JSON.parse(raw) : [];
        const next = [result, ...(Array.isArray(list) ? list : [])].slice(0, 20);
        setHistory(next);
        await AsyncStorage.setItem(LAB_RESULTS_KEY, JSON.stringify(next));
      } catch {
        // Saving is best-effort; the result is still shown.
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (err) {
      if (runToken.current === token) {
        setFailMessage(err instanceof ImagePrepError ? err.message : "");
        setFailed(true);
      }
    } finally {
      if (runToken.current === token) {
        setAnalyzing(false);
        setPhase("");
      }
    }
  };

  const showProGate = () => {
    Alert.alert("PRO Feature", "Lab Result AI analysis is a PRO feature. Would you like to upgrade?", [
      { text: "Later", style: "cancel" },
      { text: "View Plans", onPress: () => router.push("/paywall" as any) },
    ]);
  };

  const handleRetry = () => {
    // Retry re-runs the same PRO analysis, so it is gated exactly
    // like a fresh upload (a lapsed subscription must not keep
    // analysing through the retry button).
    if (!isPro) {
      showProGate();
      return;
    }
    if (lastAsset) analyzeAsset(lastAsset);
  };

  const handleUpload = async () => {
    if (!isPro) {
      showProGate();
      return;
    }
    // Just-in-time disclosure before any document leaves the device.
    Alert.alert(
      "Send document for AI analysis?",
      "The PDF or photo you pick will be sent to Google Gemini to extract and summarise your lab markers. Only continue if you are comfortable sharing this document with that provider.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Choose document",
          onPress: async () => {
            const doc = await DocumentPicker.getDocumentAsync({
              type: ["application/pdf", "image/*"],
              copyToCacheDirectory: true,
            });
            if (doc.canceled || !doc.assets?.[0]) return;
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            setLastAsset(doc.assets[0]);
            analyzeAsset(doc.assets[0]);
          },
        },
      ]
    );
  };

  const handleCancel = () => {
    runToken.current++; // in-flight result will be ignored
    setAnalyzing(false);
    setPhase("");
    Alert.alert("Analysis cancelled",
      "HEEDKEA will ignore the result. If the document was already sent to Google Gemini, cancelling here cannot unsend it.");
  };

  const deleteHistoryItem = (item: any) => {
    Alert.alert("Delete this lab analysis?", "It will be removed from this phone.", [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: async () => {
        const next = history.filter((h) => h !== item);
        setHistory(next);
        if (results === item) setResults(next[0] ?? null);
        await AsyncStorage.setItem(LAB_RESULTS_KEY, JSON.stringify(next)).catch(() => {});
      } },
    ]);
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} accessibilityLabel="Go back" accessibilityRole="button">
          <Ionicons name="arrow-back" size={24} color={colors.foreground} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.foreground }]}>Lab Results AI</Text>
        <View style={{ width: 48 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        {!results && !analyzing && !failed && (
          <View style={styles.emptyState}>
            <View style={[styles.iconCircle, { backgroundColor: colors.primary + '15' }]}>
              <Ionicons name="document-text" size={48} color={colors.primary} />
            </View>
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>Upload Your Reports</Text>
            <Text style={[styles.emptyDesc, { color: colors.mutedForeground }]}>
              Upload a PDF or photo of your blood work. With your permission, it is sent to Google Gemini, which extracts your markers and writes a summary. Always confirm results with your doctor.
            </Text>
            
            <TouchableOpacity style={[styles.uploadBtn, { backgroundColor: colors.primary }]} onPress={handleUpload} accessibilityLabel={isPro ? "Upload lab document for AI analysis" : "Lab Result AI analysis is a HEEDKEA PRO feature. View PRO plans"} accessibilityRole="button">
              <Ionicons name="cloud-upload" size={20} color={colors.primaryForeground} />
              <Text style={[styles.uploadBtnText, { color: colors.primaryForeground }]}>{isPro ? "Upload Document" : "Upload Document · PRO"}</Text>
            </TouchableOpacity>
          </View>
        )}

        {analyzing && (
          <View style={styles.analyzingState}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={[styles.analyzingTitle, { color: colors.foreground }]}>Analyzing Report...</Text>
            <Text style={[styles.analyzingDesc, { color: colors.mutedForeground }]}>
              {phase || "Analyzing…"} This usually takes a few seconds.
            </Text>
            <TouchableOpacity
              style={[styles.reUploadBtn, { borderColor: colors.border, paddingHorizontal: 24 }]}
              onPress={handleCancel}
              accessibilityRole="button"
              accessibilityLabel="Cancel analysis"
            >
              <Text style={[styles.reUploadText, { color: colors.foreground }]}>Cancel</Text>
            </TouchableOpacity>
          </View>
        )}

        {failed && !analyzing && (
          <View style={styles.analyzingState}>
            <Ionicons name="alert-circle" size={44} color={colors.critical} />
            <Text style={[styles.analyzingTitle, { color: colors.foreground }]}>Analysis failed</Text>
            <Text style={[styles.analyzingDesc, { color: colors.mutedForeground }]}>
              {failMessage || "HEEDKEA could not analyze this document. Check your connection and that the photo or PDF is clear (JPG, PNG or PDF), then try again."}
            </Text>
            {lastAsset && (
              <TouchableOpacity
                style={[styles.uploadBtn, { backgroundColor: colors.primary }]}
                onPress={handleRetry}
                accessibilityRole="button"
                accessibilityLabel="Retry analysis with the same document"
              >
                <Ionicons name="refresh" size={20} color={colors.primaryForeground} />
                <Text style={[styles.uploadBtnText, { color: colors.primaryForeground }]}>Retry</Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {results && !analyzing && (
          <View style={styles.resultsContainer}>
            <GradientCard padding={20}>
              <View style={styles.resultHeader}>
                <Text style={[styles.resultDate, { color: colors.foreground }]}>Analysed {results.date}</Text>
                <View style={[styles.aiBadge, { backgroundColor: colors.accent + "20" }]}><Text style={[styles.aiBadgeText, { color: colors.accent }]}>AI ANALYZED</Text></View>
              </View>
              
              <View style={styles.metricsGrid}>
                <View style={[styles.metricItem, { backgroundColor: colors.muted }]}>
                  <Text style={[styles.metricLabel, { color: colors.mutedForeground }]}>HbA1c</Text>
                  <Text style={[styles.metricValue, { color: colors.foreground }]}>{results.hba1c}</Text>
                </View>
                <View style={[styles.metricItem, { backgroundColor: colors.muted }]}>
                  <Text style={[styles.metricLabel, { color: colors.mutedForeground }]}>Glucose (as labelled on report)</Text>
                  <Text style={[styles.metricValue, { color: colors.foreground }]}>{results.glucose_fasting}</Text>
                </View>
              </View>

              {Array.isArray(results.markers) && results.markers.length > 0 && (
                <View style={styles.recSection}>
                  <Text style={[styles.sectionTitle, { color: colors.mutedForeground }]}>ALL MARKERS FOUND</Text>
                  {results.markers.map((m: any, i: number) => (
                    <View key={i} style={[styles.markerRow, { borderBottomColor: colors.border }]}>
                      <Text style={[styles.markerName, { color: colors.foreground }]}>{m.name}</Text>
                      <Text style={[styles.markerValue, { color: colors.foreground }]}>
                        {m.value}{m.unit ? ` ${m.unit}` : ""}{m.status ? ` · ${m.status}` : ""}
                      </Text>
                    </View>
                  ))}
                </View>
              )}

              {true && (
                <View style={[styles.disclaimerBanner, { backgroundColor: "rgba(251,191,36,0.15)", borderColor: "rgba(251,191,36,0.4)" }]}>
                  <Ionicons name="information-circle" size={16} color={colors.warning} />
                  <Text style={[styles.disclaimerText, { color: colors.warning }]}>
                    AI-generated summary of your document. This is not a substitute for professional medical advice — confirm with your doctor.
                  </Text>
                </View>
              )}

              {results.summary ? (
              <View style={styles.summarySection}>
                <Text style={[styles.sectionTitle, { color: colors.mutedForeground }]}>AI SUMMARY</Text>
                <Text style={[styles.summaryText, { color: colors.foreground }]}>{results.summary}</Text>
              </View>
              ) : null}

              {Array.isArray(results.recommendations) && results.recommendations.length > 0 && (
              <View style={styles.recSection}>
                <Text style={[styles.sectionTitle, { color: colors.mutedForeground }]}>RECOMMENDATIONS</Text>
                {results.recommendations.map((rec: string, i: number) => (
                  <View key={i} style={styles.recRow}>
                    <Ionicons name="checkmark-circle" size={16} color={colors.success} />
                    <Text style={[styles.recText, { color: colors.foreground, flex: 1 }]}>{rec}</Text>
                  </View>
                ))}
              </View>
              )}
            </GradientCard>

            <TouchableOpacity
              style={[styles.reUploadBtn, { borderColor: colors.border }]}
              onPress={handleUpload}
              accessibilityLabel="Upload another lab report"
              accessibilityRole="button"
            >
              <Text style={[styles.reUploadText, { color: colors.mutedForeground }]}>Upload Another Report</Text>
            </TouchableOpacity>

            {history.length > 1 && (
              <View style={{ gap: 8 }}>
                <Text style={[styles.sectionTitle, { color: colors.mutedForeground }]}>PAST ANALYSES ON THIS PHONE</Text>
                {history.map((h, i) => (
                  <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <TouchableOpacity
                      style={{ flex: 1, minHeight: 48, justifyContent: "center" }}
                      onPress={() => setResults(h)}
                      accessibilityRole="button"
                      accessibilityLabel={`View lab analysis from ${h.date}`}
                    >
                      <Text style={{ color: h === results ? colors.primary : colors.foreground, fontSize: 14, fontFamily: "Inter_600SemiBold" }}>
                        {h.date} · HbA1c {h.hba1c} · Glucose {h.glucose_fasting}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={{ minWidth: 48, minHeight: 48, alignItems: "center", justifyContent: "center" }}
                      onPress={() => deleteHistoryItem(h)}
                      accessibilityRole="button"
                      accessibilityLabel={`Delete lab analysis from ${h.date}`}
                    >
                      <Ionicons name="trash-outline" size={20} color={colors.destructive} />
                    </TouchableOpacity>
                  </View>
                ))}
              </View>
            )}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingBottom: 12 },
  backBtn: { width: 48, height: 48, justifyContent: "center", alignItems: "center" },
  headerTitle: { fontSize: 18, fontFamily: "Inter_700Bold" },
  scroll: { padding: 20, flexGrow: 1 },
  emptyState: { flex: 1, alignItems: "center", justifyContent: "center", gap: 20, marginTop: 40 },
  iconCircle: { width: 100, height: 100, borderRadius: 50, alignItems: "center", justifyContent: "center" },
  emptyTitle: { fontSize: 24, fontFamily: "Inter_700Bold" },
  emptyDesc: { fontSize: 16, textAlign: "center", fontFamily: "Inter_400Regular", lineHeight: 24, paddingHorizontal: 20 },
  uploadBtn: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 30, paddingVertical: 18, borderRadius: 20, marginTop: 20 },
  uploadBtnText: { color: "#fff", fontSize: 17, fontFamily: "Inter_600SemiBold" },
  analyzingState: { flex: 1, alignItems: "center", justifyContent: "center", gap: 16, marginTop: 100 },
  analyzingTitle: { fontSize: 20, fontFamily: "Inter_700Bold" },
  analyzingDesc: { fontSize: 15, textAlign: "center", fontFamily: "Inter_400Regular", paddingHorizontal: 40 },
  resultsContainer: { gap: 20 },
  resultHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 16 },
  resultDate: { color: "#0d1b2a", fontSize: 16, fontFamily: "Inter_700Bold" },
  aiBadge: { backgroundColor: "rgba(20,184,166,0.15)", paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 },
  aiBadgeText: { color: "#0d1b2a", fontSize: 12, fontFamily: "Inter_800ExtraBold" },
  metricsGrid: { flexDirection: "row", gap: 12, marginBottom: 24 },
  metricItem: { flex: 1, backgroundColor: "rgba(100,116,139,0.12)", borderRadius: 16, padding: 16, gap: 4 },
  metricLabel: { color: "rgba(100,116,139,1)", fontSize: 12, fontFamily: "Inter_500Medium" },
  metricValue: { color: "#0d1b2a", fontSize: 20, fontFamily: "Inter_700Bold" },
  summarySection: { marginBottom: 24 },
  sectionTitle: { color: "rgba(71,85,105,1)", fontSize: 12, fontFamily: "Inter_800ExtraBold", letterSpacing: 1, marginBottom: 10 },
  summaryText: { color: "#0d1b2a", fontSize: 15, fontFamily: "Inter_400Regular", lineHeight: 22 },
  recSection: { gap: 12 },
  recRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  recText: { color: "#0d1b2a", fontSize: 14, fontFamily: "Inter_500Medium" },
  reUploadBtn: { marginTop: 20, paddingVertical: 16, alignItems: "center", borderWidth: 1.5, borderRadius: 16, borderStyle: "dashed" },
  reUploadText: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  // ISSUE-020: disclaimer styles
  disclaimerBanner: { flexDirection: "row", alignItems: "flex-start", gap: 8, borderWidth: 1, borderRadius: 10, padding: 12, marginBottom: 16 },
  disclaimerText: { flex: 1, fontSize: 12, fontFamily: "Inter_400Regular", lineHeight: 18 },
  markerRow: { flexDirection: "row", justifyContent: "space-between", gap: 12, paddingVertical: 8, borderBottomWidth: 1 },
  markerName: { flex: 1, fontSize: 14, fontFamily: "Inter_500Medium" },
  markerValue: { fontSize: 14, fontFamily: "Inter_600SemiBold", textAlign: "right", flexShrink: 1, maxWidth: "45%" },
});
