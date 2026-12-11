import React, { useState } from "react";
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  ScrollView,
  Alert,
  Image,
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

export default function LabResultsScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { isPro, analyzeDocument } = useApp();
  
  const [analyzing, setAnalyzing] = useState(false);
  const [results, setResults] = useState<any>(null);

  const handleUpload = async () => {
    if (!isPro) {
      Alert.alert("PRO Feature", "Lab Result AI analysis is a PRO feature. Would you like to upgrade?", [
        { text: "Later", style: "cancel" },
        { text: "View Plans", onPress: () => router.push("/paywall" as any) }, // ISSUE-024: fix route
      ]);
      return;
    }

    try {
      const doc = await DocumentPicker.getDocumentAsync({
        type: ["application/pdf", "image/*"],
        copyToCacheDirectory: true,
      });

      if (doc.canceled) return;

      setAnalyzing(true);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

      // Real AI analysis of the actual uploaded document (Gemini via
      // labAnalysisService). No demo/fake results: failures show an error.
      const asset = doc.assets[0];
      const base64 = await FileSystem.readAsStringAsync(asset.uri, {
        encoding: FileSystem.EncodingType.Base64,
      });
      const analysis = await analyzeDocument(base64, asset.mimeType || "image/jpeg");
      setAnalyzing(false);
      if (!analysis.success) {
        Alert.alert(
          "Analysis failed",
          "HEEDKEA could not analyze this document. Check your connection and that the photo/PDF is clear, then try again."
        );
        return;
      }
      const marker = (name: string) =>
        analysis.markers.find((m) => m.name.toLowerCase().includes(name));
      const hba1c = marker("a1c");
      const glucose = marker("glucose");
      setResults({
        date: new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }),
        hba1c: hba1c ? `${hba1c.value}${hba1c.unit ? " " + hba1c.unit : ""}` : "—",
        glucose_fasting: glucose ? `${glucose.value}${glucose.unit ? " " + glucose.unit : ""}` : "—",
        summary: analysis.summary,
        recommendations: [analysis.recommendation, analysis.physicianNote].filter(Boolean),
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

    } catch (err) {
      setAnalyzing(false);
      Alert.alert("Error", "Failed to read or analyze the document. Please try again.");
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={24} color={colors.foreground} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.foreground }]}>Lab Results AI</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        {!results && !analyzing && (
          <View style={styles.emptyState}>
            <View style={[styles.iconCircle, { backgroundColor: colors.primary + '15' }]}>
              <Ionicons name="document-text" size={48} color={colors.primary} />
            </View>
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>Upload Your Reports</Text>
            <Text style={[styles.emptyDesc, { color: colors.mutedForeground }]}>
              Upload a PDF or photo of your blood work. HEEDKEA AI will analyze the trends and help you understand your metrics.
            </Text>
            
            <TouchableOpacity style={[styles.uploadBtn, { backgroundColor: colors.primary }]} onPress={handleUpload}>
              <Ionicons name="cloud-upload" size={20} color="#fff" />
              <Text style={styles.uploadBtnText}>Upload Document</Text>
            </TouchableOpacity>
          </View>
        )}

        {analyzing && (
          <View style={styles.analyzingState}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={[styles.analyzingTitle, { color: colors.foreground }]}>Analyzing Report...</Text>
            <Text style={[styles.analyzingDesc, { color: colors.mutedForeground }]}>
              Extracting clinical data and identifying trends. This usually takes a few seconds.
            </Text>
          </View>
        )}

        {results && (
          <View style={styles.resultsContainer}>
            <GradientCard padding={20}>
              <View style={styles.resultHeader}>
                <Text style={styles.resultDate}>{results.date}</Text>
                <View style={styles.aiBadge}><Text style={styles.aiBadgeText}>AI ANALYZED</Text></View>
              </View>
              
              <View style={styles.metricsGrid}>
                <View style={styles.metricItem}>
                  <Text style={styles.metricLabel}>HbA1c</Text>
                  <Text style={styles.metricValue}>{results.hba1c}</Text>
                </View>
                <View style={styles.metricItem}>
                  <Text style={styles.metricLabel}>Fasting Glucose</Text>
                  <Text style={styles.metricValue}>{results.glucose_fasting}</Text>
                </View>
              </View>

              {true && (
                <View style={[styles.disclaimerBanner, { backgroundColor: "rgba(251,191,36,0.15)", borderColor: "rgba(251,191,36,0.4)" }]}>
                  <Ionicons name="information-circle" size={16} color="#F59E0B" />
                  <Text style={[styles.disclaimerText, { color: "#F59E0B" }]}>
                    AI-generated summary of your document. This is not a substitute for professional medical advice — confirm with your doctor.
                  </Text>
                </View>
              )}

              <View style={styles.summarySection}>
                <Text style={styles.sectionTitle}>AI INSIGHTS</Text>
                <Text style={styles.summaryText}>{results.summary}</Text>
              </View>

              <View style={styles.recSection}>
                <Text style={styles.sectionTitle}>RECOMMENDATIONS</Text>
                {results.recommendations.map((rec: string, i: number) => (
                  <View key={i} style={styles.recRow}>
                    <Ionicons name="checkmark-circle" size={16} color="#10B981" />
                    <Text style={styles.recText}>{rec}</Text>
                  </View>
                ))}
              </View>
            </GradientCard>

            <TouchableOpacity 
              style={[styles.reUploadBtn, { borderColor: colors.border }]} 
              onPress={() => setResults(null)}
            >
              <Text style={[styles.reUploadText, { color: colors.mutedForeground }]}>Upload Another Report</Text>
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingBottom: 12 },
  backBtn: { width: 40, height: 40, justifyContent: "center" },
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
  resultDate: { color: "#fff", fontSize: 16, fontFamily: "Inter_700Bold" },
  aiBadge: { backgroundColor: "rgba(255,255,255,0.2)", paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 },
  aiBadgeText: { color: "#fff", fontSize: 9, fontFamily: "Inter_800ExtraBold" },
  metricsGrid: { flexDirection: "row", gap: 12, marginBottom: 24 },
  metricItem: { flex: 1, backgroundColor: "rgba(255,255,255,0.15)", borderRadius: 16, padding: 16, gap: 4 },
  metricLabel: { color: "rgba(255,255,255,0.7)", fontSize: 12, fontFamily: "Inter_500Medium" },
  metricValue: { color: "#fff", fontSize: 20, fontFamily: "Inter_700Bold" },
  summarySection: { marginBottom: 24 },
  sectionTitle: { color: "rgba(255,255,255,0.6)", fontSize: 11, fontFamily: "Inter_800ExtraBold", letterSpacing: 1, marginBottom: 10 },
  summaryText: { color: "#fff", fontSize: 15, fontFamily: "Inter_400Regular", lineHeight: 22 },
  recSection: { gap: 12 },
  recRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  recText: { color: "#fff", fontSize: 14, fontFamily: "Inter_500Medium" },
  reUploadBtn: { marginTop: 20, paddingVertical: 16, alignItems: "center", borderWidth: 1.5, borderRadius: 16, borderStyle: "dashed" },
  reUploadText: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  // ISSUE-020: disclaimer styles
  disclaimerBanner: { flexDirection: "row", alignItems: "flex-start", gap: 8, borderWidth: 1, borderRadius: 10, padding: 12, marginBottom: 16 },
  disclaimerText: { flex: 1, fontSize: 12, fontFamily: "Inter_400Regular", lineHeight: 18 },
});
