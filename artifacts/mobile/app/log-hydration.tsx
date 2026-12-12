import React, { useEffect, useState } from "react";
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
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useColors } from "@/hooks/useColors";
import * as Haptics from "expo-haptics";

/**
 * Hydration entries persist to AsyncStorage key "hydrationEntries"
 * (array of { id, timestamp, ml, glasses }, newest first, capped at 500).
 * AppContext exposes no hydration state, so this screen owns the key;
 * Home/History can read the same key to surface today's total.
 */
export const HYDRATION_STORAGE_KEY = "hydrationEntries";
const ML_PER_GLASS = 250;
const MAX_GLASSES = 20;

interface HydrationEntry {
  id: string;
  timestamp: number;
  ml: number;
  glasses: number;
}

async function loadEntries(): Promise<HydrationEntry[]> {
  try {
    const raw = await AsyncStorage.getItem(HYDRATION_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function todayTotalMl(entries: HydrationEntry[]): number {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  return entries
    .filter((e) => e.timestamp >= start.getTime())
    .reduce((sum, e) => sum + (e.ml || 0), 0);
}

export default function LogHydrationScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [glasses, setGlasses] = useState(1);
  const [todayMl, setTodayMl] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadEntries().then((entries) => {
      if (!cancelled) setTodayMl(todayTotalMl(entries));
    });
    return () => { cancelled = true; };
  }, []);

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    const entry: HydrationEntry = {
      id: Date.now().toString(),
      timestamp: Date.now(),
      ml: glasses * ML_PER_GLASS,
      glasses,
    };
    try {
      const existing = await loadEntries();
      const updated = [entry, ...existing].slice(0, 500);
      await AsyncStorage.setItem(HYDRATION_STORAGE_KEY, JSON.stringify(updated));
      // Only claim success after the write actually completed.
      setTodayMl(todayTotalMl(updated));
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Alert.alert("Saved", `${entry.ml} ml logged. Today's total is ${todayTotalMl(updated)} ml.`, [
        { text: "Done", onPress: () => router.back() },
      ]);
    } catch {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      Alert.alert("Not saved", "Your hydration could not be saved on this device. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={styles.backBtn}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Ionicons name="arrow-back" size={24} color={colors.foreground} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.foreground }]}>Log Hydration</Text>
        <View style={{ width: 48 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.center}>
          <Ionicons name="water" size={100} color="#0284C7" />
          <Text style={[styles.amount, { color: colors.foreground }]} accessibilityLiveRegion="polite">
            {glasses * ML_PER_GLASS} ml
          </Text>
          <Text style={[styles.sub, { color: colors.mutedForeground }]}>
            Approx. {glasses} glass{glasses > 1 ? "es" : ""} (250 ml each)
          </Text>
          <Text style={[styles.today, { color: colors.mutedForeground }]}>
            {todayMl === null ? "Loading today's total..." : `Logged today so far: ${todayMl} ml`}
          </Text>
        </View>

        <View style={styles.adjuster}>
          <TouchableOpacity
            style={[styles.adjustBtn, { backgroundColor: colors.card, borderColor: colors.border, opacity: glasses <= 1 ? 0.4 : 1 }]}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
              setGlasses(Math.max(1, glasses - 1));
            }}
            disabled={glasses <= 1}
            accessibilityRole="button"
            accessibilityLabel="Remove one glass"
            accessibilityState={{ disabled: glasses <= 1 }}
          >
            <Ionicons name="remove" size={32} color={colors.foreground} />
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.adjustBtn, { backgroundColor: colors.card, borderColor: colors.border, opacity: glasses >= MAX_GLASSES ? 0.4 : 1 }]}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
              setGlasses(Math.min(MAX_GLASSES, glasses + 1));
            }}
            disabled={glasses >= MAX_GLASSES}
            accessibilityRole="button"
            accessibilityLabel="Add one glass"
            accessibilityState={{ disabled: glasses >= MAX_GLASSES }}
          >
            <Ionicons name="add" size={32} color={colors.foreground} />
          </TouchableOpacity>
        </View>

        <Text style={[styles.note, { color: colors.mutedForeground }]}>
          Saved on this device. If your clinician gave you a fluid limit, follow that limit — more water is not always better.
        </Text>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + 16 }]}>
        <TouchableOpacity
          style={[styles.saveBtn, { backgroundColor: "#0369A1", opacity: saving ? 0.6 : 1 }]}
          onPress={handleSave}
          disabled={saving}
          accessibilityRole="button"
          accessibilityLabel={`Save ${glasses * ML_PER_GLASS} millilitres of hydration`}
          accessibilityState={{ disabled: saving }}
        >
          {saving ? (
            <ActivityIndicator color="#fff" accessibilityLabel="Saving" />
          ) : (
            <Text style={styles.saveBtnText}>Save Hydration</Text>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingBottom: 12 },
  backBtn: { width: 48, height: 48, justifyContent: "center", alignItems: "center" },
  headerTitle: { fontSize: 18, fontFamily: "Inter_700Bold" },
  scroll: { padding: 20, gap: 32 },
  center: { alignItems: "center", marginTop: 32, gap: 10 },
  amount: { fontSize: 48, fontFamily: "Inter_800ExtraBold" },
  sub: { fontSize: 17, fontFamily: "Inter_500Medium", textAlign: "center" },
  today: { fontSize: 15, fontFamily: "Inter_500Medium", textAlign: "center" },
  adjuster: { flexDirection: "row", justifyContent: "center", gap: 30 },
  adjustBtn: { width: 80, height: 80, borderRadius: 40, alignItems: "center", justifyContent: "center", borderWidth: 2 },
  note: { fontSize: 13, fontFamily: "Inter_400Regular", lineHeight: 19, textAlign: "center", paddingHorizontal: 12 },
  footer: { paddingHorizontal: 20 },
  saveBtn: { minHeight: 56, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  saveBtnText: { color: "#fff", fontSize: 16, fontFamily: "Inter_700Bold" },
});
