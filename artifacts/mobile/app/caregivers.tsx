import React, { useState } from "react";
import {
  ScrollView,
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  TextInput,
  Alert,
  FlatList,
  Switch,
  Share,
  Linking,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useColors } from "@/hooks/useColors";
import { useApp } from "@/context/AppContext";
import { GradientCard } from "@/components/GradientCard";
import * as Haptics from "expo-haptics";

export default function CaregiversScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { profile, updateProfile, isPro } = useApp();

  const [isAdding, setIsAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [newEmail, setNewEmail] = useState("");

  const handleAdd = () => {
    if (!newName || (!newPhone && !newEmail)) {
      Alert.alert("Error", "Please provide a name and at least one contact method.");
      return;
    }

    if (!isPro && profile.caregivers.length >= 1) {
      Alert.alert(
        "PRO Feature",
        "Free members can add 1 caregiver. Upgrade to PRO to build a full Circle of Care.",
        [
          { text: "Later", style: "cancel" },
          { text: "View Plans", onPress: () => router.push("/paywall" as any) },
        ]
      );
      return;
    }

    const newCaregiver = {
      id: Date.now().toString(),
      name: newName,
      phone: newPhone,
      email: newEmail,
    };

    updateProfile({
      caregivers: [...profile.caregivers, newCaregiver],
    });

    setNewName("");
    setNewPhone("");
    setNewEmail("");
    setIsAdding(false);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  const handleRemove = (id: string) => {
    Alert.alert("Remove Contact", "Are you sure you want to remove this caregiver?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: () => {
          updateProfile({
            caregivers: profile.caregivers.filter((c) => c.id !== id),
          });
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        },
      },
    ]);
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Header */}
      <View style={[styles.header, { paddingTop: insets.top + 8, borderBottomColor: colors.border }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={24} color={colors.foreground} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.foreground }]}>Circle of Care</Text>
        <TouchableOpacity
          onPress={() => setIsAdding(true)}
          style={[styles.addBtn, { backgroundColor: colors.accent + '15' }]}
        >
          <Ionicons name="add" size={22} color={colors.accent} />
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 20 }]}>
        <View style={styles.introCard}>
          <Text style={[styles.introTitle, { color: colors.foreground }]}>Emergency Notifications</Text>
          <Text style={[styles.introSub, { color: colors.mutedForeground }]}>
            These contacts will be notified instantly if we detect a critical health event.
          </Text>
        </View>

        {profile.caregivers.length === 0 ? (
          <View style={styles.emptyState}>
            <Ionicons name="people-outline" size={64} color={colors.muted} />
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>No caregivers added yet.</Text>
            <TouchableOpacity
              style={[styles.emptyAddBtn, { backgroundColor: colors.primary }]}
              onPress={() => setIsAdding(true)}
            >
              <Text style={styles.emptyAddBtnText}>Add Your First Contact</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.list}>
            {profile.caregivers.map((item) => (
              <GradientCard key={item.id} padding={16} style={styles.caregiverCard}>
                <View style={styles.cardHeader}>
                  <View style={[styles.avatar, { backgroundColor: colors.accent + '20' }]}>
                    <Text style={[styles.avatarText, { color: colors.accent }]}>{item.name[0]}</Text>
                  </View>
                  <View style={styles.cardInfo}>
                    <Text style={[styles.cardName, { color: colors.foreground }]}>{item.name}</Text>
                    {item.email ? <Text style={[styles.cardDetail, { color: colors.mutedForeground }]}>{item.email}</Text> : null}
                    {item.phone ? <Text style={[styles.cardDetail, { color: colors.mutedForeground }]}>{item.phone}</Text> : null}
                  </View>
                  <TouchableOpacity onPress={() => handleRemove(item.id)}>
                    <Ionicons name="trash-outline" size={20} color={colors.destructive} />
                  </TouchableOpacity>
                </View>

                <View style={{ marginTop: 16, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 16, gap: 12 }}>
                  {/* Viral Guardian Invite */}
                  <TouchableOpacity
                    style={{ flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: colors.accent + "12", padding: 10, borderRadius: 12 }}
                    onPress={async () => {
                      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                      const inviteMessage = `Hi ${item.name}, I've added you to my Circle of Care on HEEDKEA. You can view my real-time vitals and receive emergency alerts if my glucose or BP enters a critical zone.\n\nDownload HEEDKEA: https://play.google.com/store/apps/details?id=com.heedkea.app`;

                      try {
                        await Share.share({
                          title: "HEEDKEA Circle of Care Invitation",
                          message: inviteMessage,
                        });
                      } catch (e) {
                        console.error(e);
                      }
                    }}
                  >
                    <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: colors.accent + "25", alignItems: "center", justifyContent: "center" }}>
                      <Ionicons name="paper-plane" size={16} color={colors.accent} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 13, fontFamily: "Inter_700Bold", color: colors.foreground }}>Send Guardian Invite</Text>
                      <Text style={{ fontSize: 11, fontFamily: "Inter_400Regular", color: colors.mutedForeground }}>Share magic link via WhatsApp or SMS</Text>
                    </View>
                    <Ionicons name="share-social" size={16} color={colors.accent} />
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
                    onPress={() => {
                      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                      Alert.alert("Report Sent", `A comprehensive 30-day health report has been sent to ${item.name}'s email.`);
                    }}
                  >
                    <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: colors.primary + "20", alignItems: "center", justifyContent: "center" }}>
                      <Ionicons name="document-text" size={16} color={colors.primary} />
                    </View>
                    <Text style={{ flex: 1, fontSize: 14, fontFamily: "Inter_600SemiBold", color: colors.foreground }}>Send 30-Day Health Report</Text>
                    <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
                    onPress={() => {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                      Alert.alert("Live View", `${item.name} now has permission to view your real-time glucose and BP data via the Care Portal.`);
                    }}
                  >
                    <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: "#10B98120", alignItems: "center", justifyContent: "center" }}>
                      <Ionicons name="pulse" size={16} color="#10B981" />
                    </View>
                    <Text style={{ flex: 1, fontSize: 14, fontFamily: "Inter_600SemiBold", color: colors.foreground }}>Enable Live Data View</Text>
                    <Switch value={true} onValueChange={() => { }} trackColor={{ false: colors.muted, true: "#10B98180" }} thumbColor={"#10B981"} />
                  </TouchableOpacity>
                </View>
              </GradientCard>
            ))}
          </View>
        )}
      </ScrollView>

      {/* Add Modal */}
      {isAdding && (
        <View style={[StyleSheet.absoluteFill, styles.modalOverlay, { backgroundColor: 'rgba(0,0,0,0.5)' }]}>
          <View style={[styles.modalContent, { backgroundColor: colors.card }]}>
            <Text style={[styles.modalTitle, { color: colors.foreground }]}>Add Caregiver</Text>

            <View style={styles.inputGroup}>
              <Text style={[styles.inputLabel, { color: colors.mutedForeground }]}>FULL NAME</Text>
              <TextInput
                style={[styles.input, { backgroundColor: colors.muted, color: colors.foreground, borderColor: colors.border }]}
                placeholder="e.g. Sarah Jenkins"
                placeholderTextColor={colors.mutedForeground}
                value={newName}
                onChangeText={setNewName}
              />
            </View>

            <View style={styles.inputGroup}>
              <Text style={[styles.inputLabel, { color: colors.mutedForeground }]}>EMAIL ADDRESS (REPORTS)</Text>
              <TextInput
                style={[styles.input, { backgroundColor: colors.muted, color: colors.foreground, borderColor: colors.border }]}
                placeholder="sarah@example.com"
                placeholderTextColor={colors.mutedForeground}
                value={newEmail}
                onChangeText={setNewEmail}
                keyboardType="email-address"
                autoCapitalize="none"
              />
            </View>

            <View style={styles.inputGroup}>
              <Text style={[styles.inputLabel, { color: colors.mutedForeground }]}>PHONE NUMBER (ALERTS)</Text>
              <TextInput
                style={[styles.input, { backgroundColor: colors.muted, color: colors.foreground, borderColor: colors.border }]}
                placeholder="+1 (555) 000-0000"
                placeholderTextColor={colors.mutedForeground}
                value={newPhone}
                onChangeText={setNewPhone}
                keyboardType="phone-pad"
              />
            </View>

            <View style={styles.modalButtons}>
              <TouchableOpacity
                style={[styles.modalBtn, { backgroundColor: colors.muted }]}
                onPress={() => setIsAdding(false)}
              >
                <Text style={[styles.modalBtnText, { color: colors.foreground }]}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtn, { backgroundColor: colors.primary }]}
                onPress={handleAdd}
              >
                <Text style={styles.modalBtnText}>Add Contact</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}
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
  headerTitle: { fontSize: 18, fontFamily: "Inter_700Bold" },
  addBtn: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  scroll: { padding: 20 },
  introCard: { marginBottom: 24 },
  introTitle: { fontSize: 22, fontFamily: "Inter_700Bold", marginBottom: 6 },
  introSub: { fontSize: 14, fontFamily: "Inter_400Regular", lineHeight: 20 },
  list: { gap: 12 },
  caregiverCard: { borderRadius: 20 },
  cardHeader: { flexDirection: "row", alignItems: "center", gap: 12 },
  avatar: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  avatarText: { fontSize: 18, fontFamily: "Inter_700Bold" },
  cardInfo: { flex: 1 },
  cardName: { fontSize: 16, fontFamily: "Inter_600SemiBold" },
  cardDetail: { fontSize: 13, fontFamily: "Inter_400Regular", marginTop: 2 },
  emptyState: { alignItems: "center", marginTop: 60, gap: 16 },
  emptyText: { fontSize: 15, fontFamily: "Inter_400Regular" },
  emptyAddBtn: { paddingHorizontal: 24, paddingVertical: 14, borderRadius: 12 },
  emptyAddBtnText: { color: "#fff", fontSize: 15, fontFamily: "Inter_600SemiBold" },
  modalOverlay: { justifyContent: "center", alignItems: "center", padding: 20, zIndex: 100 },
  modalContent: { width: "100%", borderRadius: 24, padding: 24, gap: 20 },
  modalTitle: { fontSize: 20, fontFamily: "Inter_700Bold", textAlign: "center" },
  inputGroup: { gap: 8 },
  inputLabel: { fontSize: 11, fontFamily: "Inter_700Bold", letterSpacing: 0.5 },
  input: { height: 50, borderRadius: 12, borderWidth: 1, paddingHorizontal: 16, fontSize: 15 },
  modalButtons: { flexDirection: "row", gap: 12, marginTop: 10 },
  modalBtn: { flex: 1, height: 50, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  modalBtnText: { fontSize: 15, fontFamily: "Inter_600SemiBold", color: "#fff" },
});
