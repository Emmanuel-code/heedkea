import React, { useState } from "react";
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  ScrollView,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useColors } from "@/hooks/useColors";
import * as Haptics from "expo-haptics";

export default function LogHydrationScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [glasses, setGlasses] = useState(1);

  const handleSave = () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    router.back();
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={24} color={colors.foreground} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.foreground }]}>Log Hydration</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.center}>
          <Ionicons name="water" size={120} color="#06B6D4" />
          <Text style={[styles.amount, { color: colors.foreground }]}>{glasses * 250} ml</Text>
          <Text style={[styles.sub, { color: colors.mutedForeground }]}>Approx. {glasses} glass{glasses > 1 ? "es" : ""}</Text>
        </View>

        <View style={styles.adjuster}>
          <TouchableOpacity 
            style={[styles.adjustBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
              setGlasses(Math.max(1, glasses - 1));
            }}
          >
            <Ionicons name="remove" size={32} color={colors.foreground} />
          </TouchableOpacity>
          
          <TouchableOpacity 
            style={[styles.adjustBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
              setGlasses(glasses + 1);
            }}
          >
            <Ionicons name="add" size={32} color={colors.foreground} />
          </TouchableOpacity>
        </View>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + 16 }]}>
        <TouchableOpacity
          style={[styles.saveBtn, { backgroundColor: "#06B6D4" }]}
          onPress={handleSave}
        >
          <Text style={styles.saveBtnText}>Log Hydration</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingBottom: 12 },
  backBtn: { width: 40, height: 40, justifyContent: "center" },
  headerTitle: { fontSize: 18, fontFamily: "Inter_700Bold" },
  scroll: { padding: 20, gap: 40 },
  center: { alignItems: "center", marginTop: 40, gap: 10 },
  amount: { fontSize: 48, fontFamily: "Inter_800ExtraBold" },
  sub: { fontSize: 18, fontFamily: "Inter_500Medium" },
  adjuster: { flexDirection: "row", justifyContent: "center", gap: 30 },
  adjustBtn: { width: 80, height: 80, borderRadius: 40, alignItems: "center", justifyContent: "center", borderWidth: 2 },
  footer: { paddingHorizontal: 20 },
  saveBtn: { height: 56, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  saveBtnText: { color: "#fff", fontSize: 16, fontFamily: "Inter_700Bold" },
});
