import React, { useCallback, useEffect, useState } from "react";
import {
  ScrollView,
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  TextInput,
  Alert,
  Share,
  Linking,
  Modal,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useColors } from "@/hooks/useColors";
import { useApp } from "@/context/AppContext";
import { GradientCard } from "@/components/GradientCard";
import * as Haptics from "expo-haptics";
import { canAddCaregiver, distinctCaregiverCount, MAX_AUTOMATIC_ALERT_CONTACTS } from "@/lib/proGates";
import {
  CaregiverLink, AlertDelivery, fetchMyCaregiverLinks, fetchPendingInvitesForMe, fetchAcceptedLinksForMe,
  respondToInvite, revokeCaregiverLink, inviteCaregiverByEmail, fetchAlertDeliveries,
  linkStatusLabel, deliveryStatusLabel,
} from "@/lib/caregiverLinks";

export default function CaregiversScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { profile, updateProfile, isPro, glucoseReadings, bpReadings, authMode, cloudUserId, notifyCaregiver } = useApp();

  const [isAdding, setIsAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [links, setLinks] = useState<CaregiverLink[]>([]);
  const [pendingForMe, setPendingForMe] = useState<CaregiverLink[]>([]);
  const [caringFor, setCaringFor] = useState<CaregiverLink[]>([]);
  const [deliveries, setDeliveries] = useState<AlertDelivery[]>([]);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteName, setInviteName] = useState("");
  const [inviteBusy, setInviteBusy] = useState(false);
  const [linksError, setLinksError] = useState("");
  const [testBusy, setTestBusy] = useState(false);

  const refreshLinks = useCallback(async () => {
    if (authMode !== "account" || !cloudUserId) return;
    try {
      const [mine, forMe, hist, caring] = await Promise.all([
        fetchMyCaregiverLinks(cloudUserId),
        fetchPendingInvitesForMe(),
        fetchAlertDeliveries(cloudUserId).catch(() => [] as AlertDelivery[]),
        fetchAcceptedLinksForMe().catch(() => [] as CaregiverLink[]),
      ]);
      setLinks(mine); setPendingForMe(forMe); setDeliveries(hist); setCaringFor(caring); setLinksError("");
    } catch {
      setLinksError("Caregiver invites could not be loaded. Check your connection — if this keeps happening, the database update may not be applied yet.");
    }
  }, [authMode, cloudUserId]);

  useEffect(() => { refreshLinks(); }, [refreshLinks]);

  const handleInvite = async () => {
    const email = inviteEmail.trim().toLowerCase();
    if (!email) { Alert.alert("Missing email", "Enter your caregiver's email address."); return; }
    // Free-plan gate: inviting an already-saved caregiver is the same
    // person (allowed); a brand-new caregiver beyond 1 needs PRO.
    const alreadySaved =
      profile.caregiverEmail?.trim().toLowerCase() === email ||
      profile.caregivers.some((c) => c.email?.trim().toLowerCase() === email) ||
      links.some((l) => l.caregiver_email === email);
    const totalCaregivers = distinctCaregiverCount(profile) +
      links.filter((l) => l.caregiver_email !== profile.caregiverEmail?.trim().toLowerCase() &&
        !profile.caregivers.some((c) => c.email?.trim().toLowerCase() === l.caregiver_email)).length;
    if (!alreadySaved && !isPro && totalCaregivers >= 1) { showProGate(); return; }
    setInviteBusy(true);
    const result = await inviteCaregiverByEmail({
      email, name: inviteName, patientName: profile.name || "A HEEDKEA user",
    });
    setInviteBusy(false);
    Alert.alert(result.ok ? "Caregiver invite" : "Invite not sent", result.message);
    if (result.ok) { setInviteEmail(""); setInviteName(""); refreshLinks(); }
  };

  const handleRespond = async (link: CaregiverLink, accept: boolean) => {
    const result = await respondToInvite(link.id, accept);
    Alert.alert(accept ? "Caregiver invite" : "Invite declined", result.message);
    refreshLinks();
  };

  const handleRevoke = (link: CaregiverLink) => {
    Alert.alert("Remove caregiver link?", `${link.caregiver_name || link.caregiver_email} will stop receiving in-app alerts. Email alerts to saved contacts are separate.`, [
      { text: "Cancel", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: async () => {
        const result = await revokeCaregiverLink(link.id);
        Alert.alert("Caregiver link", result.message);
        refreshLinks();
      } },
    ]);
  };

  const caregiverCount = distinctCaregiverCount(profile);
  const hasPrimaryCaregiver = !!(profile.caregiverPhone?.trim() || profile.caregiverEmail?.trim());

  const showProGate = () => {
    Alert.alert(
      "PRO Feature",
      `Free members can have 1 caregiver in total${hasPrimaryCaregiver ? ", including the primary caregiver saved in Settings" : ""}, and alerts to that caregiver are free. HEEDKEA PRO only lifts the limit so you can add more than one caregiver. Automatic alerts go to up to ${MAX_AUTOMATIC_ALERT_CONTACTS} contacts per alert.`,
      [
        { text: "Later", style: "cancel" },
        {
          text: "View Plans",
          onPress: () => {
            // Close the Add Caregiver modal first, or the paywall
            // renders underneath it and the tap looks broken.
            setIsAdding(false);
            router.push("/paywall" as any);
          },
        },
      ]
    );
  };

  // Gate BEFORE the form: a free user already at the limit should not
  // fill in the whole form only to be stopped at save.
  const handleAddPress = () => {
    if (!canAddCaregiver(isPro, profile)) {
      showProGate();
      return;
    }
    setIsAdding(true);
  };

  const handleAdd = () => {
    if (!newName.trim() || (!newPhone.trim() && !newEmail.trim())) {
      Alert.alert("Missing details", "Please provide a name and at least one contact method (email or phone).");
      return;
    }
    if (newEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail.trim())) {
      Alert.alert("Check the email", "That email address does not look complete. Please check it and try again.");
      return;
    }
    if (newPhone.trim() && newPhone.replace(/[^0-9]/g, "").length < 7) {
      Alert.alert("Check the phone number", "That phone number looks too short. Include the country code, for example +233...");
      return;
    }

    if (!canAddCaregiver(isPro, profile)) {
      showProGate();
      return;
    }

    const newCaregiver = {
      id: Date.now().toString(),
      name: newName.trim(),
      phone: newPhone.trim(),
      email: newEmail.trim(),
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

  // Build a real 30-day summary from the user's own readings. Nothing is
  // sent by this function; it only produces the text the user then sends
  // themselves from their email/SMS app.
  const buildSummary = () => {
    const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
    const g = glucoseReadings.filter((r) => r.timestamp >= cutoff && r.value > 0);
    const b = bpReadings.filter((r) => r.timestamp >= cutoff);
    const lines = [
      `HEEDKEA 30-day health summary${profile.name ? ` for ${profile.name}` : ""}`,
      `Period: ${new Date(cutoff).toLocaleDateString()} - ${new Date().toLocaleDateString()}`,
      "",
    ];
    if (g.length) {
      const avg = Math.round(g.reduce((s, r) => s + r.value, 0) / g.length);
      lines.push(`Glucose: ${g.length} readings, average ${avg} mg/dL, lowest ${Math.min(...g.map((r) => r.value))}, highest ${Math.max(...g.map((r) => r.value))}.`);
    } else {
      lines.push("Glucose: no readings logged in the last 30 days.");
    }
    if (b.length) {
      const avgS = Math.round(b.reduce((s, r) => s + r.systolic, 0) / b.length);
      const avgD = Math.round(b.reduce((s, r) => s + r.diastolic, 0) / b.length);
      lines.push(`Blood pressure: ${b.length} readings, average ${avgS}/${avgD} mmHg.`);
    } else {
      lines.push("Blood pressure: no readings logged in the last 30 days.");
    }
    lines.push("", "Sent by the HEEDKEA user from their own device. This is a summary of self-logged readings, not a medical report.");
    return lines.join("\n");
  };

  const handleSendSummary = async (item: { name: string; email?: string; phone?: string }) => {
    const body = buildSummary();
    const subject = "HEEDKEA 30-day health summary";
    try {
      if (item.email) {
        const url = `mailto:${item.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
        if (!(await Linking.canOpenURL(url))) throw new Error("no-mail-app");
        await Linking.openURL(url);
        Alert.alert("Email app opened", `Your summary to ${item.name} is ready in your email app. Nothing has been sent yet — press Send there to send it.`);
      } else if (item.phone) {
        const url = `sms:${item.phone}${Platform.OS === "ios" ? "&" : "?"}body=${encodeURIComponent(body)}`;
        if (!(await Linking.canOpenURL(url))) throw new Error("no-sms-app");
        await Linking.openURL(url);
        Alert.alert("Messages app opened", `Your summary to ${item.name} is ready in your messages app. Nothing has been sent yet — press Send there to send it.`);
      } else {
        Alert.alert("No contact details", `${item.name} has no email or phone number saved, so a summary cannot be sent to them.`);
      }
    } catch {
      Alert.alert("Could not open sending app", "No email or messages app could be opened, so nothing was sent. You can copy your readings from History instead.");
    }
  };

  // Safe test: clearly-labelled TEST message through the same dispatch
  // path as real alerts. Confirm first, busy-guard against double taps,
  // unique event key so it never dedupes/suppresses a real alert.
  const handleTestAlert = () => {
    if (testBusy) return;
    if (!hasPrimaryCaregiver && profile.caregivers.length === 0 && links.filter((l) => l.status === "accepted").length === 0) {
      Alert.alert("No caregiver yet", "Add a caregiver first, then send a test alert.");
      return;
    }
    Alert.alert(
      "Send test alert?",
      authMode === "account"
        ? "Your caregivers will receive a message clearly marked TEST — not an emergency. This checks the alert path works."
        : "You are in local mode, so HEEDKEA will open a message for you to send yourself, clearly marked TEST — not an emergency.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Send test", onPress: async () => {
          if (testBusy) return;
          setTestBusy(true);
          try {
            const r = await notifyCaregiver(
              "TEST ALERT from HEEDKEA — this is only a test, not an emergency. No action needed.",
              "test",
              `test:${Date.now()}`,
            );
            Alert.alert("Test alert", r.message);
          } catch {
            Alert.alert("Test alert", "The test could not be sent. Check your connection and caregiver details, then try again.");
          } finally { setTestBusy(false); }
        } },
      ],
    );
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
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} accessibilityRole="button" accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={24} color={colors.foreground} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.foreground }]}>Circle of Care</Text>
        <TouchableOpacity
          onPress={() => router.push("/my-helper" as any)}
          accessibilityRole="button"
          style={{ marginTop: 14, minHeight: 68, borderRadius: 16, backgroundColor: colors.primary, alignItems: "center", justifyContent: "center", paddingHorizontal: 16 }}
        >
          <Text style={{ color: "#fff", fontSize: 19, fontFamily: "Inter_700Bold" }}>My Helper — QR code & doctor share</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={handleAddPress}
          style={[styles.addBtn, { backgroundColor: colors.accent + '15' }]}
          accessibilityRole="button"
          accessibilityLabel="Add a caregiver"
        >
          <Ionicons name="add" size={22} color={colors.accent} />
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 20 }]}>
        <View style={styles.introCard}>
          <Text style={[styles.introTitle, { color: colors.foreground }]}>Emergency Notifications</Text>
          <Text style={[styles.introSub, { color: colors.mutedForeground }]}>
            Critical readings and SOS can alert these contacts in-app and by email. Alerting is free — PRO only lifts the 1-caregiver limit (primary caregiver included). Automatic alerts go to the first {MAX_AUTOMATIC_ALERT_CONTACTS} contacts; delivery is not guaranteed or instant.
          </Text>
          {authMode !== "account" && (
            <View style={{ marginTop: 12, padding: 12, borderRadius: 12, backgroundColor: colors.warning + "22", borderWidth: 1, borderColor: colors.warning }}>
              <Text style={{ fontSize: 14, fontFamily: "Inter_700Bold", color: colors.foreground }}>
                You are in local mode — automatic alerts are off
              </Text>
              <Text style={{ fontSize: 13, fontFamily: "Inter_400Regular", color: colors.foreground, lineHeight: 19, marginTop: 4 }}>
                Automatic in-app/email caregiver alerts need a cloud account, because they are sent by HEEDKEA's server. In local mode HEEDKEA cannot send them for you: SOS and summaries open a WhatsApp/SMS/email message for you to send yourself, and a critical reading logged here will not automatically message your caregiver. Create a cloud account in Settings if you want automatic alerts.
              </Text>
            </View>
          )}
        </View>

        <TouchableOpacity
          onPress={handleTestAlert}
          disabled={testBusy}
          accessibilityRole="button"
          accessibilityLabel="Send a test alert to your caregivers"
          style={{ marginBottom: 16, minHeight: 52, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: "#0369A1", opacity: testBusy ? 0.7 : 1 }}
        >
          <Text style={{ color: "#fff", fontSize: 15, fontFamily: "Inter_600SemiBold" }}>
            {testBusy ? "Sending test…" : "Send test alert to caregivers"}
          </Text>
        </TouchableOpacity>

        {hasPrimaryCaregiver && (
          <View style={{ marginBottom: 16, padding: 12, borderRadius: 12, backgroundColor: colors.muted, borderWidth: 1, borderColor: colors.border }}>
            <Text style={{ fontSize: 14, fontFamily: "Inter_700Bold", color: colors.foreground }}>
              Primary caregiver (from Settings): {profile.caregiverName || "Emergency Contact"}
            </Text>
            <Text style={{ fontSize: 13, fontFamily: "Inter_400Regular", color: colors.mutedForeground, lineHeight: 19, marginTop: 4 }}>
              {[profile.caregiverPhone, profile.caregiverEmail].filter(Boolean).join(" · ")}
              {"\n"}This counts as your 1 free caregiver. Edit it in Settings, or add more caregivers with HEEDKEA PRO.
            </Text>
          </View>
        )}
        {caregiverCount > MAX_AUTOMATIC_ALERT_CONTACTS && (
          <View style={{ marginBottom: 16, padding: 12, borderRadius: 12, backgroundColor: colors.warning + "22", borderWidth: 1, borderColor: colors.warning }}>
            <Text style={{ fontSize: 13, fontFamily: "Inter_400Regular", color: colors.foreground, lineHeight: 19 }}>
              You have {caregiverCount} caregivers saved. Automatic alerts go to the first {MAX_AUTOMATIC_ALERT_CONTACTS} contacts only (primary caregiver first, then this list in order) — the rest will not receive automatic alerts.
            </Text>
          </View>
        )}

        {authMode === "account" && pendingForMe.length > 0 && (
          <View style={{ marginBottom: 16, padding: 16, borderRadius: 16, backgroundColor: colors.accent + "14", borderWidth: 1, borderColor: colors.accent }}>
            <Text style={{ fontSize: 16, fontFamily: "Inter_700Bold", color: colors.foreground, marginBottom: 6 }}>
              Caregiver invite{pendingForMe.length > 1 ? "s" : ""} for you
            </Text>
            {pendingForMe.map((link) => (
              <View key={link.id} style={{ marginTop: 10 }}>
                <Text style={{ fontSize: 14, fontFamily: "Inter_400Regular", color: colors.foreground, lineHeight: 20 }}>
                  {link.patient_name || "A HEEDKEA user"} invited you as their caregiver. If you accept, critical and SOS alerts reach you in this app and by email — they can include the reading and, during SOS, their location.
                </Text>
                <View style={{ flexDirection: "row", gap: 10, marginTop: 10 }}>
                  <TouchableOpacity
                    style={{ flex: 1, minHeight: 52, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: "#0369A1" }}
                    onPress={() => handleRespond(link, true)} accessibilityRole="button"
                    accessibilityLabel={`Accept caregiver invite from ${link.patient_name || "HEEDKEA user"}`}
                  >
                    <Text style={{ color: "#fff", fontSize: 15, fontFamily: "Inter_600SemiBold" }}>Accept</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={{ flex: 1, minHeight: 52, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: colors.muted }}
                    onPress={() => handleRespond(link, false)} accessibilityRole="button"
                    accessibilityLabel={`Decline caregiver invite from ${link.patient_name || "HEEDKEA user"}`}
                  >
                    <Text style={{ color: colors.foreground, fontSize: 15, fontFamily: "Inter_600SemiBold" }}>Decline</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))}
          </View>
        )}

        {authMode === "account" && caringFor.length > 0 && (
          <View style={{ marginBottom: 16, padding: 16, borderRadius: 16, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
            <Text style={{ fontSize: 16, fontFamily: "Inter_700Bold", color: colors.foreground }}>People you care for</Text>
            {caringFor.map((link) => (
              <View key={link.id} style={{ flexDirection: "row", alignItems: "center", gap: 10, marginTop: 12 }}>
                <Ionicons name="heart" size={20} color={colors.success} />
                <Text style={{ flex: 1, fontSize: 14, fontFamily: "Inter_600SemiBold", color: colors.foreground }}>
                  {link.patient_name || "A HEEDKEA user"}
                </Text>
                <TouchableOpacity
                  style={{ minHeight: 48, justifyContent: "center", paddingHorizontal: 8 }}
                  accessibilityRole="button"
                  accessibilityLabel={`Stop receiving alerts for ${link.patient_name || "this person"}`}
                  onPress={() => Alert.alert("Stop receiving their alerts?",
                    `You will no longer get critical or SOS alerts for ${link.patient_name || "this person"}.`,
                    [{ text: "Cancel", style: "cancel" },
                     { text: "Leave", style: "destructive", onPress: async () => {
                        const r = await revokeCaregiverLink(link.id);
                        Alert.alert("Caregiver link", r.ok ? "You left. Their alerts will no longer reach you." : r.message);
                        refreshLinks();
                     } }])}
                >
                  <Text style={{ color: colors.destructive, fontSize: 14, fontFamily: "Inter_600SemiBold" }}>Leave</Text>
                </TouchableOpacity>
              </View>
            ))}
          </View>
        )}

        {authMode === "account" && (
          <View style={{ marginBottom: 16, padding: 16, borderRadius: 16, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
            <Text style={{ fontSize: 16, fontFamily: "Inter_700Bold", color: colors.foreground }}>Invite caregiver by email</Text>
            <Text style={{ fontSize: 13, fontFamily: "Inter_400Regular", color: colors.mutedForeground, lineHeight: 19, marginTop: 4, marginBottom: 12 }}>
              They install HEEDKEA, sign in with that email, and accept here in Circle of Care. Then alerts reach them in-app and by email. Alerting is free — PRO only lifts the 1-caregiver limit.
            </Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.muted, color: colors.foreground, borderColor: colors.border, marginBottom: 10 }]}
              placeholder="Caregiver name (optional)"
              placeholderTextColor={colors.mutedForeground}
              value={inviteName} onChangeText={setInviteName}
              accessibilityLabel="Caregiver name for invite"
            />
            <TextInput
              style={[styles.input, { backgroundColor: colors.muted, color: colors.foreground, borderColor: colors.border, marginBottom: 12 }]}
              placeholder="caregiver@example.com"
              placeholderTextColor={colors.mutedForeground}
              value={inviteEmail} onChangeText={setInviteEmail}
              keyboardType="email-address" autoCapitalize="none" autoCorrect={false}
              accessibilityLabel="Caregiver email for invite"
            />
            <TouchableOpacity
              style={{ minHeight: 52, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: "#0369A1", opacity: inviteBusy ? 0.7 : 1 }}
              onPress={handleInvite} disabled={inviteBusy} accessibilityRole="button"
              accessibilityLabel="Send caregiver email invite"
            >
              <Text style={{ color: "#fff", fontSize: 15, fontFamily: "Inter_600SemiBold" }}>{inviteBusy ? "Sending invite…" : "Send invite"}</Text>
            </TouchableOpacity>
            {linksError ? (
              <Text style={{ fontSize: 13, fontFamily: "Inter_400Regular", color: colors.destructive, marginTop: 10, lineHeight: 19 }}>{linksError}</Text>
            ) : null}
            {links.map((link) => (
              <View key={link.id} style={{ flexDirection: "row", alignItems: "center", gap: 10, marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.border }}>
                <Ionicons name={link.status === "accepted" ? "notifications" : "mail-outline"} size={20} color={link.status === "accepted" ? colors.success : colors.mutedForeground} />
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 14, fontFamily: "Inter_600SemiBold", color: colors.foreground }}>
                    {link.caregiver_name || link.caregiver_email}
                  </Text>
                  <Text style={{ fontSize: 12, fontFamily: "Inter_400Regular", color: colors.mutedForeground }}>
                    {link.caregiver_email} · {linkStatusLabel(link.status)}
                  </Text>
                </View>
                {link.status === "pending" && (
                  <TouchableOpacity
                    style={{ minHeight: 48, justifyContent: "center", paddingHorizontal: 6 }}
                    accessibilityRole="button" accessibilityLabel={`Resend invite to ${link.caregiver_email}`}
                    onPress={async () => {
                      const r = await inviteCaregiverByEmail({ email: link.caregiver_email, name: link.caregiver_name, patientName: profile.name || "A HEEDKEA user" });
                      Alert.alert("Caregiver invite", r.message);
                    }}
                  >
                    <Text style={{ color: colors.accent, fontSize: 13, fontFamily: "Inter_600SemiBold" }}>Resend</Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity onPress={() => handleRevoke(link)} style={styles.iconBtn} accessibilityRole="button" accessibilityLabel={`Remove caregiver link for ${link.caregiver_email}`}>
                  <Ionicons name="trash-outline" size={20} color={colors.destructive} />
                </TouchableOpacity>
              </View>
            ))}
          </View>
        )}

        {authMode === "account" && deliveries.length > 0 && (
          <View style={{ marginBottom: 16, padding: 16, borderRadius: 16, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
            <Text style={{ fontSize: 16, fontFamily: "Inter_700Bold", color: colors.foreground, marginBottom: 8 }}>Recent alert deliveries</Text>
            {deliveries.slice(0, 10).map((d) => (
              <View key={d.id} style={{ paddingVertical: 6, borderTopWidth: 1, borderTopColor: colors.border }}>
                <Text style={{ fontSize: 13, fontFamily: "Inter_600SemiBold", color: colors.foreground }}>
                  {deliveryStatusLabel(d.channel, d.status)} — {d.caregiver_name || d.caregiver_email || "caregiver"}
                </Text>
                <Text style={{ fontSize: 12, fontFamily: "Inter_400Regular", color: colors.mutedForeground }}>
                  {new Date(d.created_at).toLocaleString()} · {d.level === "critical" ? "Critical/SOS" : d.level}{d.status !== "sent" && d.detail ? ` · ${d.detail.replace(/_/g, " ")}` : ""}
                </Text>
              </View>
            ))}
            <Text style={{ fontSize: 12, fontFamily: "Inter_400Regular", color: colors.mutedForeground, marginTop: 8, lineHeight: 17 }}>
              “Sent” means the channel accepted the alert — it does not prove your caregiver saw it.
            </Text>
          </View>
        )}

        {profile.caregivers.length === 0 ? (
          <View style={styles.emptyState}>
            <Ionicons name="people-outline" size={64} color={colors.muted} />
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>{hasPrimaryCaregiver ? "No extra caregivers in your Circle of Care yet." : "No caregivers added yet."}</Text>
            <TouchableOpacity
              style={[styles.emptyAddBtn, { backgroundColor: "#0369A1" }]}
              onPress={handleAddPress}
              accessibilityRole="button"
              accessibilityLabel="Add your first caregiver contact"
            >
              <Text style={styles.emptyAddBtnText}>{hasPrimaryCaregiver ? "Add Another Caregiver" : "Add Your First Contact"}</Text>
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
                    {!item.email ? <Text style={[styles.cardDetail, { color: colors.destructive }]}>No email — automatic alerts cannot reach them. Add an email or invite them above.</Text> : null}
                  </View>
                  <TouchableOpacity onPress={() => handleRemove(item.id)} accessibilityRole="button" accessibilityLabel={`Remove ${item.name} from your care circle`} style={styles.iconBtn}>
                    <Ionicons name="trash-outline" size={20} color={colors.destructive} />
                  </TouchableOpacity>
                </View>

                <View style={{ marginTop: 16, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 16, gap: 12 }}>
                  {/* Viral Guardian Invite */}
                  <TouchableOpacity
                    style={{ flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: colors.accent + "12", padding: 10, borderRadius: 12, minHeight: 56 }}
                    accessibilityRole="button"
                    accessibilityLabel={`Invite ${item.name} using your share sheet`}
                    onPress={async () => {
                      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                      const inviteMessage = `Hi ${item.name}, I've added you to my Circle of Care on HEEDKEA, the app I use to track my glucose and blood pressure. ${authMode === "account" ? "If I log a critical reading, HEEDKEA may alert you using the contact details I saved." : "I use HEEDKEA in local mode, so it cannot alert you automatically — I may message you myself in an emergency."}\n\nDownload HEEDKEA: https://play.google.com/store/apps/details?id=com.heedkea.app`;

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
                      <Text style={{ fontSize: 14, fontFamily: "Inter_700Bold", color: colors.foreground }}>Invite via Share Sheet</Text>
                      <Text style={{ fontSize: 12, fontFamily: "Inter_400Regular", color: colors.mutedForeground }}>Opens your share sheet — nothing is sent until you choose an app and send it</Text>
                    </View>
                    <Ionicons name="share-social" size={16} color={colors.accent} />
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 48 }}
                    onPress={() => handleSendSummary(item)}
                    accessibilityRole="button"
                    accessibilityLabel={`Send a 30-day health summary to ${item.name} using your email or messages app`}
                  >
                    <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: colors.primary + "20", alignItems: "center", justifyContent: "center" }}>
                      <Ionicons name="document-text" size={16} color={colors.primary} />
                    </View>
                    <Text style={{ flex: 1, fontSize: 14, fontFamily: "Inter_600SemiBold", color: colors.foreground }}>Send 30-Day Summary{item.email ? " by Email" : item.phone ? " by SMS" : ""}</Text>
                    <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
                  </TouchableOpacity>

                  <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
                    <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: colors.muted, alignItems: "center", justifyContent: "center" }}>
                      <Ionicons name="pulse-outline" size={16} color={colors.mutedForeground} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 14, fontFamily: "Inter_600SemiBold", color: colors.foreground }}>Live view is not available</Text>
                      <Text style={{ fontSize: 12, fontFamily: "Inter_400Regular", color: colors.mutedForeground, lineHeight: 17 }}>
                        {item.name} cannot watch your readings live. They can receive critical-reading alerts and summaries you send.
                      </Text>
                    </View>
                  </View>
                </View>
              </GradientCard>
            ))}
          </View>
        )}
      </ScrollView>

      {/* Add Modal */}
      <Modal visible={isAdding} transparent animationType="slide" onRequestClose={() => setIsAdding(false)}>
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={[styles.modalOverlay, { backgroundColor: 'rgba(0,0,0,0.5)' }]}
        >
          <ScrollView contentContainerStyle={styles.modalScroll} keyboardShouldPersistTaps="handled">
          <View style={[styles.modalContent, { backgroundColor: colors.card }]}>
            <Text style={[styles.modalTitle, { color: colors.foreground }]}>Add Caregiver</Text>

            <View style={styles.inputGroup}>
              <Text style={[styles.inputLabel, { color: colors.mutedForeground }]}>FULL NAME</Text>
              <TextInput
                style={[styles.input, { backgroundColor: colors.muted, color: colors.foreground, borderColor: colors.border }]}
                placeholder="e.g. Ama Mensah"
                accessibilityLabel="Caregiver full name"
                placeholderTextColor={colors.mutedForeground}
                value={newName}
                onChangeText={setNewName}
              />
            </View>

            <View style={styles.inputGroup}>
              <Text style={[styles.inputLabel, { color: colors.mutedForeground }]}>EMAIL ADDRESS (AUTOMATIC ALERTS + REPORTS)</Text>
              <TextInput
                style={[styles.input, { backgroundColor: colors.muted, color: colors.foreground, borderColor: colors.border }]}
                placeholder="ama@example.com"
                accessibilityLabel="Caregiver email address"
                placeholderTextColor={colors.mutedForeground}
                value={newEmail}
                onChangeText={setNewEmail}
                keyboardType="email-address"
                autoCapitalize="none"
              />
            </View>

            <View style={styles.inputGroup}>
              <Text style={[styles.inputLabel, { color: colors.mutedForeground }]}>PHONE NUMBER (SOS MESSAGE / SMS IF ENABLED)</Text>
              <TextInput
                style={[styles.input, { backgroundColor: colors.muted, color: colors.foreground, borderColor: colors.border }]}
                placeholder="+233 24 000 0000"
                accessibilityLabel="Caregiver phone number with country code"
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
                accessibilityRole="button"
                accessibilityLabel="Cancel adding caregiver"
              >
                <Text style={[styles.modalBtnText, { color: colors.foreground }]}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtn, { backgroundColor: "#0369A1" }]}
                onPress={handleAdd}
                accessibilityRole="button"
                accessibilityLabel="Save caregiver contact"
              >
                <Text style={styles.modalBtnText}>Add Contact</Text>
              </TouchableOpacity>
            </View>
          </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>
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
  iconBtn: { minWidth: 48, minHeight: 48, alignItems: "center", justifyContent: "center" },
  headerTitle: { fontSize: 18, fontFamily: "Inter_700Bold" },
  addBtn: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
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
  emptyAddBtn: { paddingHorizontal: 24, paddingVertical: 14, borderRadius: 12, minHeight: 52, justifyContent: "center" },
  emptyAddBtnText: { color: "#fff", fontSize: 15, fontFamily: "Inter_600SemiBold" },
  modalOverlay: { flex: 1, justifyContent: "center" },
  modalScroll: { flexGrow: 1, justifyContent: "center", padding: 20 },
  modalContent: { width: "100%", borderRadius: 24, padding: 24, gap: 20 },
  modalTitle: { fontSize: 20, fontFamily: "Inter_700Bold", textAlign: "center" },
  inputGroup: { gap: 8 },
  inputLabel: { fontSize: 12, fontFamily: "Inter_700Bold", letterSpacing: 0.5 },
  input: { minHeight: 52, borderRadius: 12, borderWidth: 1, paddingHorizontal: 16, fontSize: 16 },
  modalButtons: { flexDirection: "row", gap: 12, marginTop: 10 },
  modalBtn: { flex: 1, minHeight: 52, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  modalBtnText: { fontSize: 15, fontFamily: "Inter_600SemiBold", color: "#fff" },
});
