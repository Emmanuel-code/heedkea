import { Ionicons } from "@expo/vector-icons";
import { router, useLocalSearchParams } from "expo-router";
import AsyncStorage from "@react-native-async-storage/async-storage";
import React, { useEffect, useState } from "react";
import { Alert, Linking, ScrollView, Share, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import QRCode from "react-native-qrcode-svg";
import { useColors } from "@/hooks/useColors";
import { useApp } from "@/context/AppContext";
import {
  HELPER_PERMISSIONS, HelperPermission, buildDoctorSummary, doctorSummaryText, PENDING_HELPER_CODE_KEY, isHelperCode,
} from "@/lib/smartConnect";
import { createHelperInvite, acceptHelperCode, createDoctorShare } from "@/lib/smartConnectApi";

/**
 * My Helper + Doctor share. Plain words, big taps.
 * Helper: patient picks what helper may see, gets QR + 6-digit code,
 * shares by WhatsApp; helper accepts in their app; remove any time
 * from Circle of Care. Doctor: 7-day view-only link/QR, no account.
 */
export default function MyHelperScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { profile, glucoseReadings, bpReadings, medications, healthEvents, setUserRole, setCondition, setOnboarded } = useApp();
  const params = useLocalSearchParams<{ code?: string }>();
  const [permission, setPermission] = useState<HelperPermission>("danger_only");
  const [invite, setInvite] = useState<{ code: string; link: string } | null>(null);
  const [acceptCode, setAcceptCode] = useState("");
  const [doctor, setDoctor] = useState<{ link: string; expiresAt: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Deferred deep link: code from QR/link is kept until accepted,
  // so installing the app first does not lose the connection.
  useEffect(() => {
    (async () => {
      if (isHelperCode(params.code)) {
        setAcceptCode(String(params.code));
        await AsyncStorage.setItem(PENDING_HELPER_CODE_KEY, String(params.code)).catch(() => {});
      } else {
        const pending = await AsyncStorage.getItem(PENDING_HELPER_CODE_KEY).catch(() => null);
        if (isHelperCode(pending)) setAcceptCode(String(pending));
      }
    })();
  }, [params.code]);

  const summary = buildDoctorSummary({
    name: profile.name || "Patient",
    now: Date.now(),
    glucose: glucoseReadings,
    bp: bpReadings,
    medicines: medications.map((m) => m.name),
    insulinDoses: healthEvents.filter((e: any) => e.kind === "insulin").length,
  });

  const makeInvite = async () => {
    setBusy(true);
    const r: any = await createHelperInvite(permission, profile.name || "Patient");
    setBusy(false);
    if (r.ok) setInvite({ code: r.code, link: r.link });
    else Alert.alert("My Helper", r.message);
  };

  const shareWhatsApp = (text: string) => {
    Linking.openURL(`https://wa.me/?text=${encodeURIComponent(text)}`).catch(() =>
      Share.share({ message: text })
    );
  };

  const accept = async () => {
    setBusy(true);
    const r: any = await acceptHelperCode(acceptCode.trim());
    setBusy(false);
    Alert.alert("My Helper", r.message);
    if (r.ok) {
      setAcceptCode("");
      await AsyncStorage.removeItem(PENDING_HELPER_CODE_KEY).catch(() => {});
      // Helper mode: Wellness home, not patient onboarding.
      setUserRole("helper");
      setCondition("other");
      setOnboarded(true);
    }
  };

  const makeDoctor = async () => {
    setBusy(true);
    const r: any = await createDoctorShare(summary);
    setBusy(false);
    if (r.ok) setDoctor({ link: r.link, expiresAt: r.expiresAt });
    else Alert.alert("Doctor share", r.message);
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ padding: 20, paddingTop: insets.top + 12, paddingBottom: insets.bottom + 40, gap: 16 }}
    >
      <TouchableOpacity onPress={() => router.back()} accessibilityRole="button" style={{ minHeight: 48, flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Ionicons name="arrow-back" size={24} color={colors.foreground} />
        <Text style={{ fontSize: 17, fontFamily: "Inter_600SemiBold", color: colors.foreground }}>Back</Text>
      </TouchableOpacity>

      <Text style={[styles.h1, { color: colors.foreground }]}>My Helper</Text>
      <Text style={[styles.body, { color: colors.mutedForeground }]}>
        Choose one person you trust — family or friend. You choose what they can see.
        You can remove them any time in Circle of Care.
      </Text>

      {HELPER_PERMISSIONS.map((p) => {
        const sel = permission === p.value;
        return (
          <TouchableOpacity
            key={p.value}
            onPress={() => setPermission(p.value)}
            accessibilityRole="radio"
            accessibilityState={{ selected: sel }}
            style={[styles.card, {
              backgroundColor: sel ? colors.primary + "14" : colors.card,
              borderColor: sel ? colors.primary : colors.border, borderWidth: sel ? 2 : 1,
            }]}
          >
            <Text style={[styles.cardTitle, { color: colors.foreground }]}>{p.label}</Text>
            <Text style={[styles.body, { color: colors.mutedForeground }]}>{p.help}</Text>
          </TouchableOpacity>
        );
      })}

      <TouchableOpacity style={[styles.bigBtn, { backgroundColor: colors.primary, opacity: busy ? 0.6 : 1 }]} onPress={makeInvite} disabled={busy} accessibilityRole="button">
        <Text style={styles.bigBtnText}>Make my helper code</Text>
      </TouchableOpacity>

      {invite && (
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border, alignItems: "center", gap: 12 }]}>
          <Text style={[styles.body, { color: colors.mutedForeground, textAlign: "center" }]}>
            Show this to your helper, or send it on WhatsApp. The code stops working in 7 days.
          </Text>
          <QRCode value={invite.link} size={190} />
          <Text style={{ fontSize: 44, fontFamily: "Inter_800ExtraBold", letterSpacing: 6, color: colors.foreground }}>{invite.code}</Text>
          <TouchableOpacity
            style={[styles.bigBtn, { backgroundColor: "#128C4B", alignSelf: "stretch" }]}
            onPress={() => shareWhatsApp(
              `Hello, please be my HEEDKEA helper. Open HEEDKEA, tap My Helper, and type this code: ${invite.code}. Or open: ${invite.link}`
            )}
            accessibilityRole="button"
          >
            <Text style={styles.bigBtnText}>Send on WhatsApp</Text>
          </TouchableOpacity>
        </View>
      )}

      <Text style={[styles.h2, { color: colors.foreground }]}>Someone gave you a code?</Text>
      <TextInput
        style={[styles.input, { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground }]}
        value={acceptCode}
        onChangeText={(v) => setAcceptCode(v.replace(/\D/g, "").slice(0, 6))}
        placeholder="Type the 6 numbers"
        placeholderTextColor={colors.mutedForeground}
        keyboardType="number-pad"
        accessibilityLabel="Helper code, 6 numbers"
      />
      <TouchableOpacity style={[styles.bigBtn, { backgroundColor: colors.primary, opacity: busy || acceptCode.length !== 6 ? 0.6 : 1 }]} onPress={accept} disabled={busy || acceptCode.length !== 6} accessibilityRole="button">
        <Text style={styles.bigBtnText}>Yes, I will help</Text>
      </TouchableOpacity>

      <Text style={[styles.h1, { color: colors.foreground, marginTop: 12 }]}>Share with my doctor</Text>
      <Text style={[styles.body, { color: colors.mutedForeground }]}>
        One page: sugar, blood pressure, medicines, insulin, danger days.
        The doctor only looks — they cannot change anything, and need no account.
        The link stops working after 7 days.
      </Text>
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Text style={{ fontSize: 16, lineHeight: 24, fontFamily: "Inter_400Regular", color: colors.foreground }}>
          {doctorSummaryText(summary)}
        </Text>
      </View>
      <TouchableOpacity style={[styles.bigBtn, { backgroundColor: colors.primary, opacity: busy ? 0.6 : 1 }]} onPress={makeDoctor} disabled={busy} accessibilityRole="button">
        <Text style={styles.bigBtnText}>Make doctor link (7 days)</Text>
      </TouchableOpacity>
      {doctor && (
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border, alignItems: "center", gap: 12 }]}>
          <QRCode value={doctor.link} size={190} />
          <Text style={[styles.body, { color: colors.mutedForeground, textAlign: "center" }]}>
            Show this to your doctor, or send the link. It stops on {new Date(doctor.expiresAt).toLocaleDateString()}.
          </Text>
          <TouchableOpacity
            style={[styles.bigBtn, { backgroundColor: "#128C4B", alignSelf: "stretch" }]}
            onPress={() => shareWhatsApp(`Doctor, here is my HEEDKEA summary (view only, 7 days): ${doctor.link}`)}
            accessibilityRole="button"
          >
            <Text style={styles.bigBtnText}>Send on WhatsApp</Text>
          </TouchableOpacity>
        </View>
      )}

      <Text style={[styles.h1, { color: colors.foreground, marginTop: 12 }]}>Talk to a Heedkea doctor</Text>
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border, gap: 6 }]}>
        <Text style={[styles.cardTitle, { color: colors.foreground }]}>Coming soon</Text>
        <Text style={[styles.body, { color: colors.mutedForeground }]}>
          Book an appointment with a Heedkea doctor — coming soon as part of the subscription.
          It is not open yet, so there is no booking or payment here today.
          For urgent help, press SOS or go to the nearest hospital.
        </Text>
      </View>

      <Text style={[styles.body, { color: colors.mutedForeground }]}>
        Danger readings: HEEDKEA first asks you “Are you okay?”. If you do not answer,
        or danger repeats, your helper gets a message. SOS calls your helper and the emergency number.
        Every Sunday your helper gets a short summary.
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  h1: { fontSize: 30, fontFamily: "Inter_800ExtraBold" },
  h2: { fontSize: 22, fontFamily: "Inter_700Bold", marginTop: 8 },
  body: { fontSize: 17, lineHeight: 25, fontFamily: "Inter_400Regular" },
  card: { borderRadius: 16, padding: 18, minHeight: 72, justifyContent: "center" },
  cardTitle: { fontSize: 19, fontFamily: "Inter_700Bold", marginBottom: 4 },
  bigBtn: { minHeight: 64, borderRadius: 16, alignItems: "center", justifyContent: "center", paddingHorizontal: 16 },
  bigBtnText: { color: "#fff", fontSize: 19, fontFamily: "Inter_700Bold" },
  input: { minHeight: 64, borderRadius: 14, borderWidth: 2, paddingHorizontal: 18, fontSize: 26, letterSpacing: 4, textAlign: "center" },
});
