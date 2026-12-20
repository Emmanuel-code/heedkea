import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import React, { useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { GradientCard } from "@/components/GradientCard";
import { useApp } from "@/context/AppContext";
import { localDateKey } from "@/lib/clinical";
import { useColors } from "@/hooks/useColors";
import { tabScrollPaddingBottom } from "@/constants/layout";
import { TimeWheelPicker, formatTimePlain } from "@/components/TimeWheelPicker";
import { checkDrugInteractions, DrugInteractionResult, INTERACTION_DISCLAIMER } from "@/services/drugInteractionService";

export default function MedicationScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { medications, toggleMedicationTaken, getMedicationAdherence, addMedication, removeMedication, apiKey } = useApp();
  const [showAddModal, setShowAddModal] = useState(false);
  const [newMedName, setNewMedName] = useState("");
  const [newMedDosage, setNewMedDosage] = useState("");
  // ISSUE-014: Support multiple dose times
  const [newMedTimes, setNewMedTimes] = useState(["08:00"]);
  const [pickingTime, setPickingTime] = useState<number | null>(null);
  const [newMedFrequency, setNewMedFrequency] = useState("Once daily");
  const [interactionResult, setInteractionResult] = useState<DrugInteractionResult | null>(null);
  const [checkingInteractions, setCheckingInteractions] = useState(false);
  // A medication is only added after the interaction check, and if the
  // check flags something the user must explicitly confirm first.
  const [pendingMed, setPendingMed] = useState<{ name: string; dosage: string; frequency: string; times: string[] } | null>(null);

  const FREQUENCY_PRESETS = [
    { label: "Once daily", times: ["08:00"] },
    { label: "Twice daily", times: ["08:00", "20:00"] },
    { label: "Three times daily", times: ["07:00", "13:00", "19:00"] },
  ];

  const today = localDateKey();
  const adherence = getMedicationAdherence();

  const getAdherenceForDate = (dateStr: string) => {
    if (medications.length === 0) return 0;
    let totalDoses = 0;
    let takenDoses = 0;
    medications.forEach((med) => {
      const takenArray = med.taken[dateStr] ?? [];
      med.times.forEach((_, idx) => {
        totalDoses++;
        if (takenArray[idx] === true) takenDoses++;
      });
    });
    return totalDoses > 0 ? (takenDoses / totalDoses) * 100 : 0;
  };

  const past7Days = Array.from({ length: 7 }).map((_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const dateStr = localDateKey(d);
    const dayName = d.toLocaleDateString([], { weekday: "short" });
    const dayNum = d.getDate();
    const pct = getAdherenceForDate(dateStr);
    return { dateStr, dayName, dayNum, pct };
  }).reverse();

  const commitMedication = (medToAdd: { name: string; dosage: string; frequency: string; times: string[] }) => {
    addMedication(medToAdd);
    setPendingMed(null);
    setInteractionResult(null);
    setNewMedName("");
    setNewMedDosage("");
    setNewMedTimes(["08:00"]);
    setNewMedFrequency("Once daily");
    setShowAddModal(false);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  const handleAdd = async () => {
    if (!newMedName.trim()) {
      Alert.alert("Medication name needed", "Please enter the medication name exactly as written on its label.");
      return;
    }
    const isValidTime = (t: string) => {
      const m = /^(\d{1,2}):(\d{2})$/.exec(t.trim());
      if (!m) return false;
      const h = Number(m[1]); const min = Number(m[2]);
      return h >= 0 && h <= 23 && min >= 0 && min <= 59;
    };
    const invalid = newMedTimes.filter((t) => t.trim() && !isValidTime(t));
    if (invalid.length) {
      Alert.alert("Check dose times", `"${invalid[0]}" is not a valid time. Use 24-hour HH:MM, for example 08:00 or 20:30.`);
      return;
    }
    const validTimes = newMedTimes.filter(isValidTime).map((t) => {
      const [h, min] = t.trim().split(":");
      return `${h.padStart(2, "0")}:${min}`;
    });
    const medToAdd = {
      name: newMedName.trim(),
      dosage: newMedDosage.trim() || "As prescribed",
      frequency: newMedFrequency,
      times: validTimes.length ? validTimes : ["08:00"],
    };

    // Check for drug interactions BEFORE adding. If anything is flagged,
    // the medication is NOT added until the user confirms in the result
    // dialog; if the check itself fails, say so instead of implying the
    // combination was checked and found safe.
    setCheckingInteractions(true);
    const existingNames = medications.map((m) => m.name);
    try {
      const interactionCheck = await checkDrugInteractions(medToAdd.name, existingNames, apiKey);
      if (interactionCheck.interactions.length > 0 || interactionCheck.hasSeriousInteractions) {
        setPendingMed(medToAdd);
        setInteractionResult(interactionCheck);
        setShowAddModal(false);
        return;
      }
      commitMedication(medToAdd);
    } catch {
      Alert.alert(
        "Interaction check could not run",
        "HEEDKEA could not check this medication against your current list, so it has not been added. Check with your pharmacist or prescriber, then try again.",
        [
          { text: "Cancel", style: "cancel" },
          { text: "Add without check", onPress: () => commitMedication(medToAdd) },
        ]
      );
    } finally {
      setCheckingInteractions(false);
    }
  };

  const topPad = Platform.OS === "web" ? 67 : 0;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: tabScrollPaddingBottom(insets.bottom), paddingTop: topPad },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
          <Text style={[styles.screenTitle, { color: colors.foreground }]}>Medication</Text>
          <TouchableOpacity
            style={[styles.addBtn, { backgroundColor: "#0369A1" }]}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              setInteractionResult(null);
              setShowAddModal(true);
            }}
            accessibilityRole="button"
            accessibilityLabel="Add a medication"
          >
            <Ionicons name="add" size={20} color="#fff" />
          </TouchableOpacity>
        </View>

        <GradientCard gradient padding={20} style={styles.adherenceCard}>
          <Text style={styles.adherenceLabel}>Today's Adherence</Text>
          {adherence === null ? (
            <>
              <Text style={styles.adherenceValue}>—</Text>
              <Text style={styles.adherenceSub}>Add a medication below to start tracking doses.</Text>
            </>
          ) : (
            <>
              <Text style={styles.adherenceValue}>{adherence}%</Text>
              <View style={styles.adherenceBar}>
                <View style={[styles.adherenceFill, { width: `${Math.min(100, Math.max(0, adherence))}%` as any }]} />
              </View>
              <Text style={styles.adherenceSub}>
                {adherence >= 100
                  ? "All of today's doses marked taken."
                  : "Tap a dose below only after you have actually taken it."}
              </Text>
            </>
          )}
        </GradientCard>

        {/* Weekly Adherence History */}
        <GradientCard padding={16} style={{ marginBottom: 16 }}>
          <Text style={{ fontSize: 14, fontFamily: "Inter_700Bold", color: colors.foreground, marginBottom: 12 }}>
            Weekly Adherence History
          </Text>
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            {past7Days.map((day) => {
              const color = day.pct === 100 ? colors.success : day.pct > 0 ? "#B45309" : colors.muted;
              return (
                <View key={day.dateStr} style={{ alignItems: "center", gap: 6 }}>
                  <Text style={{ fontSize: 11, fontFamily: "Inter_600SemiBold", color: colors.mutedForeground }}>{day.dayName}</Text>
                  <View style={{
                    width: 32, height: 32, borderRadius: 16,
                    backgroundColor: day.pct === 100 ? colors.success + "15" : day.pct > 0 ? "#B45309" + "15" : colors.muted + "15",
                    alignItems: "center", justifyContent: "center",
                    borderWidth: 1.5, borderColor: color
                  }}>
                    <Text style={{ fontSize: 12, fontFamily: "Inter_700Bold", color: color }}>{day.dayNum}</Text>
                  </View>
                </View>
              );
            })}
          </View>
        </GradientCard>

        {medications.length === 0 ? (
          <View style={[styles.emptyState, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Ionicons name="medkit" size={48} color={colors.mutedForeground} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>No medications</Text>
            <Text style={[styles.emptySubtitle, { color: colors.mutedForeground }]}>
              Add your medications to track adherence
            </Text>
            <TouchableOpacity
              style={[styles.emptyAddBtn, { backgroundColor: "#0369A1" }]}
              onPress={() => setShowAddModal(true)}
              accessibilityRole="button"
              accessibilityLabel="Add your first medication"
            >
              <Text style={styles.emptyAddBtnText}>Add Medication</Text>
            </TouchableOpacity>
          </View>
        ) : (
          medications.map((med) => {
            const todayTaken = med.taken[today] ?? new Array(med.times.length).fill(false);
            const allTaken = todayTaken.every(Boolean);

            return (
              <GradientCard key={med.id} padding={18}>
                <View style={styles.medHeader}>
                  <View style={[styles.medIcon, { backgroundColor: allTaken ? colors.success + "20" : colors.primary + "20" }]}>
                    <Ionicons name="medkit" size={22} color={allTaken ? colors.success : colors.primary} />
                  </View>
                  <View style={styles.medInfo}>
                    <Text style={[styles.medName, { color: colors.foreground }]}>{med.name}</Text>
                    <Text style={[styles.medDosage, { color: colors.mutedForeground }]}>
                      {med.dosage} · {med.frequency}
                    </Text>
                  </View>
                  {allTaken && (
                    <View style={[styles.completedBadge, { backgroundColor: colors.success + "20" }]}>
                      <Ionicons name="checkmark-circle" size={18} color={colors.success} />
                      <Text style={[styles.completedText, { color: colors.success }]}>Done</Text>
                    </View>
                  )}
                  <TouchableOpacity
                    onPress={() => {
                      Alert.alert("Remove Medication", `Remove ${med.name}?`, [
                        { text: "Cancel", style: "cancel" },
                        {
                          text: "Remove", style: "destructive",
                          onPress: () => {
                            removeMedication(med.id);
                            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                          },
                        },
                      ]);
                    }}
                    style={{ padding: 6, minWidth: 48, minHeight: 48, alignItems: "center", justifyContent: "center" }}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${med.name}`}
                  >
                    <Ionicons name="trash-outline" size={18} color={colors.destructive} />
                  </TouchableOpacity>
                </View>

                <View style={styles.doseList}>
                  {med.times.map((time, idx) => {
                    const taken = todayTaken[idx] ?? false;
                    const now = new Date();
                    const [dh, dm] = time.split(":").map(Number);
                    const isFuture = Number.isFinite(dh) && (dh > now.getHours() || (dh === now.getHours() && (dm ?? 0) > now.getMinutes()));
                    return (
                      <TouchableOpacity
                        key={idx}
                        style={[
                          styles.doseRow,
                          {
                            backgroundColor: taken ? colors.success + "15" : colors.muted,
                            borderColor: taken ? colors.success : colors.border,
                          },
                        ]}
                        onPress={() => {
                          toggleMedicationTaken(med.id, today, idx);
                          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                        }}
                        activeOpacity={0.75}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: taken }}
                        accessibilityLabel={`${med.name} dose at ${time}, ${taken ? "marked taken" : isFuture ? "not yet due" : "not marked taken"}`}
                      >
                        <View style={[styles.doseCheckbox, { borderColor: taken ? colors.success : colors.border, backgroundColor: taken ? colors.success : "transparent" }]}>
                          {taken && <Ionicons name="checkmark" size={14} color="#fff" />}
                        </View>
                        <Ionicons name="time" size={16} color={colors.mutedForeground} />
                        <Text style={[styles.doseTime, { color: colors.foreground }]}>{formatTimePlain(time)}</Text>
                        <Text style={[styles.doseStatus, { color: taken ? colors.success : colors.mutedForeground }]}>
                          {taken ? "Taken" : isFuture ? "Not yet due" : "Due"}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </GradientCard>
            );
          })
        )}

        <GradientCard padding={18}>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Reminders</Text>
          <View style={styles.reminderInfo}>
            <Ionicons name="notifications" size={20} color={colors.primary} />
            <Text style={[styles.reminderText, { color: colors.mutedForeground }]}>
              Dose times you save here are used for reminders. Reminders only arrive if notifications are allowed for HEEDKEA in your phone settings, and they never replace your own routine or alarm.
            </Text>
          </View>
        </GradientCard>
      </ScrollView>

      <Modal visible={showAddModal} animationType="slide" transparent presentationStyle="overFullScreen" onRequestClose={() => setShowAddModal(false)}>
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: colors.card, paddingBottom: insets.bottom + 16 }]}>
            <View style={[styles.modalHeader, { borderBottomColor: colors.border }]}>
              <Text style={[styles.modalTitle, { color: colors.foreground }]}>Add Medication</Text>
              <TouchableOpacity onPress={() => setShowAddModal(false)} accessibilityRole="button" accessibilityLabel="Close add medication" style={styles.iconBtn}>
                <Ionicons name="close" size={22} color={colors.foreground} />
              </TouchableOpacity>
            </View>

            <ScrollView contentContainerStyle={styles.modalForm} keyboardShouldPersistTaps="handled">
              <View style={styles.formField}>
                <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Medication Name</Text>
                <TextInput
                  style={[styles.fieldInput, { backgroundColor: colors.muted, borderColor: colors.border, color: colors.foreground }]}
                  value={newMedName}
                  onChangeText={setNewMedName}
                  placeholder="e.g. Metformin"
                  accessibilityLabel="Medication name"
                  placeholderTextColor={colors.mutedForeground}
                  autoFocus
                />
              </View>
              <View style={styles.formField}>
                <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Dosage</Text>
                <TextInput
                  style={[styles.fieldInput, { backgroundColor: colors.muted, borderColor: colors.border, color: colors.foreground }]}
                  value={newMedDosage}
                  onChangeText={setNewMedDosage}
                  placeholder="e.g. 500mg"
                  accessibilityLabel="Medication dosage as written on the label"
                  placeholderTextColor={colors.mutedForeground}
                />
              </View>
              <View style={styles.formField}>
                <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Frequency</Text>
                {/* ISSUE-014: Frequency picker auto-populates times */}
                <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap", marginTop: 4 }}>
                  {FREQUENCY_PRESETS.map((fp) => (
                    <TouchableOpacity
                      key={fp.label}
                      style={[
                        styles.freqPill,
                        { backgroundColor: newMedFrequency === fp.label ? colors.primary : colors.muted,
                          borderColor: newMedFrequency === fp.label ? colors.primary : colors.border }
                      ]}
                      onPress={() => {
                        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                        setNewMedFrequency(fp.label);
                        setNewMedTimes([...fp.times]);
                      }}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: newMedFrequency === fp.label }}
                      accessibilityLabel={`Frequency ${fp.label}`}
                    >
                      <Text style={{ color: newMedFrequency === fp.label ? "#fff" : colors.foreground, fontSize: 13, fontFamily: "Inter_500Medium" }}>
                        {fp.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              {/* Dose times: big wheel picker, no typing */}
              <View style={styles.formField}>
                <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>What time do you take it?</Text>
                {newMedTimes.map((t, i) => (
                  <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 10 }}>
                    <TouchableOpacity
                      style={{ flex: 1, minHeight: 64, borderRadius: 14, borderWidth: 2, borderColor: colors.primary, backgroundColor: colors.muted, alignItems: "center", justifyContent: "center" }}
                      onPress={() => setPickingTime(i)}
                      accessibilityRole="button"
                      accessibilityLabel={`Dose time ${i + 1}: ${formatTimePlain(t)}. Tap to change.`}
                    >
                      <Text style={{ fontSize: 26, fontFamily: "Inter_800ExtraBold", color: colors.foreground }}>{formatTimePlain(t)}</Text>
                      <Text style={{ fontSize: 14, fontFamily: "Inter_400Regular", color: colors.mutedForeground }}>Tap to change time</Text>
                    </TouchableOpacity>
                    {newMedTimes.length > 1 && (
                      <TouchableOpacity
                        onPress={() => setNewMedTimes(newMedTimes.filter((_, j) => j !== i))}
                        accessibilityLabel={`Remove dose time ${i + 1}`}
                        style={{ minWidth: 48, minHeight: 48, alignItems: "center", justifyContent: "center" }}
                      >
                        <Ionicons name="remove-circle" size={28} color={colors.destructive} />
                      </TouchableOpacity>
                    )}
                  </View>
                ))}
                <TouchableOpacity
                  style={{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 52 }}
                  onPress={() => setNewMedTimes([...newMedTimes, "12:00"])}
                  accessibilityLabel="Add another dose time"
                >
                  <Ionicons name="add-circle-outline" size={24} color={colors.primary} />
                  <Text style={{ color: colors.primary, fontSize: 17, fontFamily: "Inter_600SemiBold" }}>Add another time</Text>
                </TouchableOpacity>
              </View>

              <TouchableOpacity
                style={[styles.saveBtn, { backgroundColor: "#0369A1", opacity: checkingInteractions ? 0.7 : 1 }]}
                onPress={handleAdd}
                disabled={checkingInteractions}
                accessibilityRole="button"
                accessibilityLabel="Check interactions and add medication"
                accessibilityState={{ disabled: checkingInteractions }}
              >
                <Text style={styles.saveBtnText}>{checkingInteractions ? "Checking interactions..." : "Add Medication"}</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        <TimeWheelPicker
        visible={pickingTime !== null}
        value={pickingTime !== null ? newMedTimes[pickingTime] : "08:00"}
        onCancel={() => setPickingTime(null)}
        onDone={(hhmm) => {
          if (pickingTime !== null) {
            const next = [...newMedTimes]; next[pickingTime] = hhmm; setNewMedTimes(next);
          }
          setPickingTime(null);
        }}
      />
      </KeyboardAvoidingView>
      </Modal>

      {/* Drug Interaction Result Modal */}
      <Modal visible={!!interactionResult} transparent animationType="slide" presentationStyle="overFullScreen" onRequestClose={() => { setInteractionResult(null); setPendingMed(null); }}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: colors.card, paddingBottom: insets.bottom + 16, maxHeight: "80%" }]}>
            <View style={[styles.modalHeader, { borderBottomColor: colors.border }]}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                <Ionicons
                  name={interactionResult?.hasSeriousInteractions ? "warning" : "checkmark-circle"}
                  size={22}
                  color={interactionResult?.hasSeriousInteractions ? "#B91C1C" : "#047857"}
                />
                <Text style={[styles.modalTitle, { color: colors.foreground }]}>
                  {interactionResult?.hasSeriousInteractions ? "⚠️ Interaction Found" : "Drug Interaction Check"}
                </Text>
              </View>
              <TouchableOpacity onPress={() => { setInteractionResult(null); setPendingMed(null); }} accessibilityRole="button" accessibilityLabel="Close interaction check without adding" style={styles.iconBtn}>
                <Ionicons name="close" size={22} color={colors.foreground} />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 400 }} contentContainerStyle={{ padding: 20, gap: 16 }}>
              <View style={[styles.interactionSummary, { backgroundColor: interactionResult?.hasSeriousInteractions ? "#B91C1C" + "10" : "#047857" + "10", borderColor: interactionResult?.hasSeriousInteractions ? "#B91C1C" + "30" : "#047857" + "30" }]}>
                <Text style={[styles.interactionSummaryText, { color: colors.foreground }]}>{interactionResult?.summary}</Text>
              </View>

              {(interactionResult?.interactions ?? []).map((interaction, i) => {
                const sevColor = interaction.severity === "major" || interaction.severity === "contraindicated" ? "#B91C1C" : interaction.severity === "moderate" ? "#B45309" : "#047857";
                return (
                  <View key={i} style={[styles.interactionCard, { backgroundColor: colors.muted, borderColor: sevColor + "40" }]}>
                    <View style={[styles.interactionBadge, { backgroundColor: sevColor + "20" }]}>
                      <Text style={[styles.interactionSeverity, { color: sevColor }]}>{interaction.severity.toUpperCase()}</Text>
                    </View>
                    <Text style={[styles.interactionDrugs, { color: colors.foreground }]}>
                      {interaction.drug1} + {interaction.drug2}
                    </Text>
                    <Text style={[styles.interactionDesc, { color: colors.mutedForeground }]}>{interaction.description}</Text>
                    <View style={[styles.interactionRec, { backgroundColor: sevColor + "10" }]}>
                      <Ionicons name="information-circle" size={14} color={sevColor} />
                      <Text style={[styles.interactionRecText, { color: sevColor }]}>{interaction.recommendation}</Text>
                    </View>
                  </View>
                );
              })}

              <Text style={[styles.interactionDisclaimer, { color: colors.mutedForeground }]}>{INTERACTION_DISCLAIMER}</Text>
            </ScrollView>

            {pendingMed ? (
              <View style={{ marginHorizontal: 20, marginTop: 8, gap: 10 }}>
                <Text style={{ fontSize: 14, fontFamily: "Inter_500Medium", color: colors.foreground, lineHeight: 20 }}>
                  {pendingMed.name} has NOT been added yet. If you are unsure, ask your pharmacist or prescriber before adding it.
                </Text>
                <TouchableOpacity
                  style={[styles.saveBtn, { backgroundColor: colors.muted }]}
                  onPress={() => { setInteractionResult(null); setPendingMed(null); }}
                  accessibilityRole="button"
                  accessibilityLabel={`Do not add ${pendingMed.name}`}
                >
                  <Text style={[styles.saveBtnText, { color: colors.foreground }]}>Don't Add It</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.saveBtn, { backgroundColor: "#B45309" }]}
                  onPress={() => commitMedication(pendingMed)}
                  accessibilityRole="button"
                  accessibilityLabel={`Add ${pendingMed.name} anyway`}
                >
                  <Text style={styles.saveBtnText}>Add Anyway</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <TouchableOpacity
                style={[styles.saveBtn, { backgroundColor: "#0369A1", marginHorizontal: 20, marginTop: 8 }]}
                onPress={() => setInteractionResult(null)}
                accessibilityRole="button"
                accessibilityLabel="Close interaction check"
              >
                <Text style={styles.saveBtnText}>Close</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { paddingHorizontal: 16, gap: 16 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  screenTitle: { fontSize: 28, fontFamily: "Inter_700Bold" },
  addBtn: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  iconBtn: { minWidth: 48, minHeight: 48, alignItems: "center", justifyContent: "center" },
  adherenceCard: {},
  adherenceLabel: { color: "#FFFFFF", fontSize: 13, fontFamily: "Inter_500Medium" },
  adherenceValue: { color: "#fff", fontSize: 52, fontFamily: "Inter_700Bold", marginTop: 4 },
  adherenceBar: { height: 6, backgroundColor: "rgba(255,255,255,0.3)", borderRadius: 3, overflow: "hidden", marginVertical: 12 },
  adherenceFill: { height: "100%", backgroundColor: "#fff", borderRadius: 3 },
  adherenceSub: { color: "#FFFFFF", fontSize: 13, fontFamily: "Inter_400Regular" },
  emptyState: {
    alignItems: "center",
    paddingVertical: 48,
    gap: 12,
    borderRadius: 20,
    borderWidth: 1,
  },
  emptyTitle: { fontSize: 18, fontFamily: "Inter_600SemiBold" },
  emptySubtitle: { fontSize: 14, fontFamily: "Inter_400Regular", textAlign: "center", paddingHorizontal: 32 },
  emptyAddBtn: { marginTop: 8, paddingHorizontal: 24, minHeight: 52, justifyContent: "center", borderRadius: 12 },
  emptyAddBtnText: { color: "#fff", fontSize: 15, fontFamily: "Inter_600SemiBold" },
  medHeader: { flexDirection: "row", alignItems: "center", gap: 14, marginBottom: 16 },
  medIcon: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  medInfo: { flex: 1 },
  medName: { fontSize: 16, fontFamily: "Inter_600SemiBold" },
  medDosage: { fontSize: 13, fontFamily: "Inter_400Regular" },
  completedBadge: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 20 },
  completedText: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  doseList: { gap: 10 },
  doseRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    minHeight: 56,
    borderRadius: 12,
    borderWidth: 1,
  },
  doseCheckbox: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  doseTime: { flex: 1, fontSize: 15, fontFamily: "Inter_500Medium" },
  doseStatus: { fontSize: 13, fontFamily: "Inter_500Medium" },
  sectionTitle: { fontSize: 16, fontFamily: "Inter_600SemiBold", marginBottom: 12 },
  reminderInfo: { flexDirection: "row", gap: 12, alignItems: "flex-start" },
  reminderText: { flex: 1, fontSize: 13, fontFamily: "Inter_400Regular", lineHeight: 20 },
  modalOverlay: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.5)" },
  modalContent: { borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: 20 },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingBottom: 16,
    borderBottomWidth: 1,
  },
  modalTitle: { fontSize: 18, fontFamily: "Inter_600SemiBold" },
  modalForm: { padding: 20, gap: 16 },
  formField: { gap: 6 },
  fieldLabel: { fontSize: 13, fontFamily: "Inter_500Medium" },
  fieldInput: {
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: 14,
    minHeight: 52,
    paddingVertical: 12,
    fontSize: 15,
    fontFamily: "Inter_400Regular",
  },
  saveBtn: { minHeight: 54, justifyContent: "center", borderRadius: 14, alignItems: "center", marginTop: 8, paddingHorizontal: 16 },
  saveBtnText: { color: "#fff", fontSize: 16, fontFamily: "Inter_600SemiBold" },
  freqPill: {
    paddingHorizontal: 14,
    minHeight: 48,
    justifyContent: "center",
    borderRadius: 20,
    borderWidth: 1.5,
  },
  interactionSummary: { padding: 14, borderRadius: 12, borderWidth: 1 },
  interactionSummaryText: { fontSize: 14, fontFamily: "Inter_500Medium", lineHeight: 20 },
  interactionCard: { borderRadius: 14, padding: 14, borderWidth: 1, gap: 8 },
  interactionBadge: { alignSelf: "flex-start", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20 },
  interactionSeverity: { fontSize: 11, fontFamily: "Inter_700Bold", letterSpacing: 0.5 },
  interactionDrugs: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  interactionDesc: { fontSize: 13, fontFamily: "Inter_400Regular", lineHeight: 18 },
  interactionRec: { flexDirection: "row", alignItems: "flex-start", gap: 6, padding: 10, borderRadius: 8 },
  interactionRecText: { flex: 1, fontSize: 12, fontFamily: "Inter_500Medium", lineHeight: 17 },
  interactionDisclaimer: { fontSize: 12, fontFamily: "Inter_400Regular", fontStyle: "italic", lineHeight: 17 },
});

