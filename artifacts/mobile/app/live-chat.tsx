import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { Stack, router } from "expo-router";
import React, { useRef, useState } from "react";
import {
  FlatList,
  KeyboardAvoidingView,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  Alert,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useApp } from "@/context/AppContext";
import { useColors } from "@/hooks/useColors";

/**
 * HEEDKEA AI Companion chat.
 *
 * Honesty rules (audit 2026-12-11, fake-success / invented people):
 * - There are NO human clinicians, coaches, or nurses in this chat and
 *   nobody is "online". Replies are automated (AI service or on-device
 *   companion responses, depending on configuration).
 * - No human follow-up is promised, because no code performs one.
 * - Reporting a reply opens the user's email app addressed to the support
 *   address published in the privacy policy; nothing is sent until the
 *   user presses Send there.
 */
interface ChatMsg {
  id: string;
  text: string;
  fromAI: boolean;
  timestamp: number;
}

const SUPPORT_EMAIL = "heedkea@gmail.com";
const SUGGESTIONS = [
  "Analyze my recent glucose trend",
  "What should I do for critical symptoms?",
  "Review my wellness care plan",
  "How do I log a reading?",
];

export default function LiveChatScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { profile, askAI, apiMode, isPro, emergencyNumber } = useApp();
  const [messages, setMessages] = useState<ChatMsg[]>([
    {
      id: "greet",
      text: `Hi${profile.name ? " " + profile.name : ""}! I'm the HEEDKEA AI companion — an automated assistant, not a doctor, nurse, or coach, and no human is reading this chat. I can explain trends and general health information. For medical decisions, talk to your own clinician. In an emergency, call ${emergencyNumber}.`,
      fromAI: true,
      timestamp: Date.now(),
    },
  ]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const listRef = useRef<FlatList>(null);

  const scrollToEnd = () => setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 60);

  const send = async (override?: string) => {
    const trimmed = (override ?? input).trim();
    if (!trimmed || sending || !isPro) return; // AI companion chat is PRO (see lib/purchases PRO_FEATURES)
    // Emergency intercept: never send a possible emergency to the AI.
    if (/critical symptoms|chest pain|can'?t breathe|cannot breathe|faint|unconscious|severe bleeding|stroke|heart attack/i.test(trimmed)) {
      setMessages((p) => [...p,
        { id: "u_" + Date.now(), text: trimmed, fromAI: false, timestamp: Date.now() },
        { id: "a_" + Date.now(), text: `This could be an emergency — do not wait for an AI reply. Call ${emergencyNumber} now, or press SOS on the Home screen to alert your caregivers. If someone is with you, tell them what you feel.`, fromAI: true, timestamp: Date.now() },
      ]);
      setInput("");
      scrollToEnd();
      return;
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setMessages((p) => [...p, { id: "u_" + Date.now(), text: trimmed, fromAI: false, timestamp: Date.now() }]);
    setInput("");
    setSending(true);
    scrollToEnd();
    try {
      const res = await askAI(trimmed);
      setMessages((p) => [...p, { id: "a_" + Date.now(), text: res.text, fromAI: true, timestamp: Date.now() }]);
    } catch {
      setMessages((p) => [
        ...p,
        {
          id: "a_" + Date.now(),
          text: "I couldn't reach the AI service just now, so I have no reply for that. Please check your connection and try again.",
          fromAI: true,
          timestamp: Date.now(),
        },
      ]);
    } finally {
      setSending(false);
      scrollToEnd();
    }
  };

  const reportReply = (text: string) => {
    Alert.alert(
      "Report this AI reply?",
      "HEEDKEA has no in-app review team watching this chat. Reporting opens your email app addressed to HEEDKEA support with this reply quoted — nothing is sent until you press Send there.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Open email app",
          onPress: async () => {
            const subject = encodeURIComponent("HEEDKEA AI reply report");
            const body = encodeURIComponent(
              `I am reporting this automated AI reply as inaccurate, misleading, or inappropriate:\n\n"${text}"\n\nWhat was wrong:\n`
            );
            const url = `mailto:${SUPPORT_EMAIL}?subject=${subject}&body=${body}`;
            try {
              if (!(await Linking.canOpenURL(url))) throw new Error("no-mail-app");
              await Linking.openURL(url);
            } catch {
              Alert.alert("Could not open email", `No email app could be opened, so nothing was sent. You can email ${SUPPORT_EMAIL} yourself.`);
            }
          },
        },
      ]
    );
  };

  if (!isPro) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background, paddingTop: insets.top + 8, paddingHorizontal: 24 }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <TouchableOpacity
          onPress={() => router.back()}
          style={[styles.headerBtn, { backgroundColor: colors.muted }]}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Ionicons name="chevron-back" size={20} color={colors.foreground} />
        </TouchableOpacity>
        <View style={{ flex: 1, justifyContent: "center", alignItems: "center", gap: 14 }}>
          <Ionicons name="chatbubbles-outline" size={56} color={colors.mutedForeground} />
          <Text style={{ fontSize: 20, fontFamily: "Inter_700Bold", color: colors.foreground, textAlign: "center" }}>
            AI Companion is a HEEDKEA PRO feature
          </Text>
          <Text style={{ fontSize: 15, fontFamily: "Inter_400Regular", color: colors.mutedForeground, textAlign: "center", lineHeight: 22 }}>
            Chatting with the automated AI companion (not a clinician) is included with PRO. Core tracking, your free on-device Home summary, 1 caregiver with alerts, CSV export, and SOS stay free.
          </Text>
          <TouchableOpacity
            onPress={() => router.push("/paywall" as any)}
            accessibilityRole="button"
            accessibilityLabel="View HEEDKEA PRO plans"
            style={{ minHeight: 52, paddingHorizontal: 28, borderRadius: 14, backgroundColor: "#0369A1", alignItems: "center", justifyContent: "center" }}
          >
            <Text style={{ color: "#fff", fontSize: 16, fontFamily: "Inter_700Bold" }}>View PRO Plans</Text>
          </TouchableOpacity>
          <Text style={{ fontSize: 13, fontFamily: "Inter_400Regular", color: colors.mutedForeground, textAlign: "center" }}>
            Already subscribed? On a new phone, sign in with the same Google Play account and tap Restore Purchases on the plans screen.
          </Text>
        </View>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      style={[styles.container, { backgroundColor: colors.background }]}
    >
      <Stack.Screen options={{ headerShown: false }} />
      <View style={[styles.chatHeader, { paddingTop: insets.top + 8, borderBottomColor: colors.border, backgroundColor: colors.card }]}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={[styles.headerBtn, { backgroundColor: colors.muted }]}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Ionicons name="chevron-back" size={20} color={colors.foreground} />
        </TouchableOpacity>
        <View style={[styles.smallAvatar, { backgroundColor: "#0F766E" }]}>
          <Ionicons name="sparkles" size={18} color="#fff" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.chatName, { color: colors.foreground }]}>HEEDKEA AI Companion</Text>
          <Text style={[styles.chatStatusText, { color: colors.mutedForeground }]}>
            Automated AI — not a clinician{apiMode === "live" ? "" : " · on-device responses"}
          </Text>
        </View>
      </View>

      <View style={[styles.disclaimerRow, { backgroundColor: colors.warning + "22", borderBottomColor: colors.border }]}>
        <Ionicons name="information-circle" size={16} color={colors.mutedForeground} />
        <Text style={[styles.disclaimerText, { color: colors.foreground }]}>
          Automated responses only. No doctor, nurse, or coach is in this chat and no human will follow up here. In an emergency, call {emergencyNumber}.
        </Text>
        <TouchableOpacity
          onPress={() => Linking.openURL(`tel:${emergencyNumber}`).catch(() => Alert.alert("Could not dial", `Please dial ${emergencyNumber} on your phone.`))}
          accessibilityRole="button"
          accessibilityLabel={`Call emergency number ${emergencyNumber}`}
          style={styles.callBtn}
        >
          <Text style={styles.callBtnText}>Call {emergencyNumber}</Text>
        </TouchableOpacity>
      </View>

      <FlatList
        ref={listRef}
        data={messages}
        keyExtractor={(m) => m.id}
        contentContainerStyle={{ padding: 16, gap: 10 }}
        renderItem={({ item }) => (
          <View>
            <View
              style={[
                styles.msgBubble,
                item.fromAI
                  ? [styles.agentBubble, { backgroundColor: colors.muted }]
                  : [styles.userBubble, { backgroundColor: "#0369A1" }],
              ]}
            >
              <Text style={[styles.msgText, { color: item.fromAI ? colors.foreground : "#fff" }]}>{item.text}</Text>
            </View>
            {item.fromAI && item.id !== "greet" && (
              <TouchableOpacity
                onPress={() => reportReply(item.text)}
                style={styles.reportBtn}
                accessibilityRole="button"
                accessibilityLabel="Report this AI reply by email"
              >
                <Ionicons name="flag-outline" size={13} color={colors.mutedForeground} />
                <Text style={{ fontSize: 12, color: colors.mutedForeground }}>Report by email</Text>
              </TouchableOpacity>
            )}
          </View>
        )}
        ListFooterComponent={
          sending ? (
            <Text style={[styles.typing, { color: colors.mutedForeground }]} accessibilityLiveRegion="polite">
              AI companion is replying...
            </Text>
          ) : null
        }
      />

      <View style={{ backgroundColor: colors.card, borderTopWidth: 1, borderTopColor: colors.border, paddingVertical: 6 }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 12, alignItems: "center" }}>
          {SUGGESTIONS.map((chip) => (
            <TouchableOpacity
              key={chip}
              onPress={() => send(chip)}
              disabled={sending}
              accessibilityRole="button"
              accessibilityLabel={`Ask: ${chip}`}
              style={[styles.chip, { backgroundColor: colors.muted, borderColor: colors.border }]}
            >
              <Text style={{ fontSize: 13, fontFamily: "Inter_600SemiBold", color: colors.foreground }}>{chip}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      <View style={[styles.inputRow, { borderTopColor: colors.border, backgroundColor: colors.card, paddingBottom: insets.bottom + 8 }]}>
        <TextInput
          value={input}
          onChangeText={setInput}
          placeholder="Ask the AI companion..."
          placeholderTextColor={colors.mutedForeground}
          style={[styles.input, { backgroundColor: colors.muted, color: colors.foreground }]}
          multiline
          maxLength={500}
          accessibilityLabel="Message to the AI companion"
        />
        <TouchableOpacity
          onPress={() => send()}
          disabled={!input.trim() || sending}
          style={[styles.sendBtn, { backgroundColor: !input.trim() || sending ? colors.muted : "#0369A1" }]}
          accessibilityRole="button"
          accessibilityLabel="Send message"
          accessibilityState={{ disabled: !input.trim() || sending }}
        >
          <Ionicons name="send" size={18} color={!input.trim() || sending ? colors.mutedForeground : "#fff"} />
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  headerBtn: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  disclaimerRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 1 },
  disclaimerText: { flex: 1, fontSize: 13, fontFamily: "Inter_400Regular", lineHeight: 18 },
  callBtn: { minHeight: 48, paddingHorizontal: 14, borderRadius: 12, backgroundColor: "#B91C1C", alignItems: "center", justifyContent: "center" },
  callBtnText: { color: "#fff", fontSize: 14, fontFamily: "Inter_700Bold" },
  chatHeader: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingBottom: 12, borderBottomWidth: 1 },
  smallAvatar: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  chatName: { fontSize: 16, fontFamily: "Inter_600SemiBold" },
  chatStatusText: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 2 },
  msgBubble: { maxWidth: "85%", paddingHorizontal: 14, paddingVertical: 10, borderRadius: 18 },
  agentBubble: { alignSelf: "flex-start", borderBottomLeftRadius: 4 },
  userBubble: { alignSelf: "flex-end", borderBottomRightRadius: 4 },
  msgText: { fontSize: 15, fontFamily: "Inter_400Regular", lineHeight: 21 },
  reportBtn: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 6, minHeight: 48, alignSelf: "flex-start" },
  typing: { fontSize: 13, fontFamily: "Inter_400Regular", paddingVertical: 4 },
  chip: { paddingHorizontal: 14, minHeight: 48, justifyContent: "center", borderRadius: 24, borderWidth: 1 },
  inputRow: { flexDirection: "row", alignItems: "flex-end", gap: 10, padding: 12, borderTopWidth: 1 },
  input: { flex: 1, borderRadius: 22, paddingHorizontal: 16, paddingVertical: 12, fontSize: 15, fontFamily: "Inter_400Regular", maxHeight: 100, minHeight: 48 },
  sendBtn: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
});
