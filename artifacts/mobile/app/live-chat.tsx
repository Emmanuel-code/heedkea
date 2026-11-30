import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { Stack, router } from "expo-router";
import React, { useRef, useState } from "react";
import {
  FlatList,
  KeyboardAvoidingView,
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
import { SupportAgent, useApp } from "@/context/AppContext";
import { useColors } from "@/hooks/useColors";

interface ChatMsg {
  id: string;
  text: string;
  fromAgent: boolean;
  timestamp: number;
}

const AGENT_REPLIES = [
  "Thanks for reaching out — I'm reviewing your recent readings now.",
  "That's a great question. Based on what you're describing, here's what I'd suggest...",
  "I see your trend over the past 3 days. Let's talk about a small adjustment.",
  "You're not alone — many people in your situation feel the same way. Let's work through this.",
  "If those symptoms continue or worsen, please contact your prescriber today.",
  "Have you noticed any patterns around meals or stress? That could help us narrow this down.",
];

export default function LiveChatScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { agents, condition, profile } = useApp();
  const [selectedAgent, setSelectedAgent] = useState<SupportAgent | null>(null);
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState("");
  const listRef = useRef<FlatList>(null);

  const matchingAgents = agents.filter(
    (a) => !condition || a.conditions.length === 0 || a.conditions.includes(condition)
  );

  const startChat = (agent: SupportAgent) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setSelectedAgent(agent);
    setMessages([
      {
        id: "greet_" + Date.now(),
        text: `Hi${profile.name ? " " + profile.name : ""}! I'm ${agent.name}, ${agent.role.replace("_", " ")}. ${agent.bio} How can I help today?`,
        fromAgent: true,
        timestamp: Date.now(),
      },
    ]);
  };

  const send = () => {
    const trimmed = input.trim();
    if (!trimmed || !selectedAgent) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const userMsg: ChatMsg = { id: "u_" + Date.now(), text: trimmed, fromAgent: false, timestamp: Date.now() };
    setMessages((p) => [...p, userMsg]);
    setInput("");
    setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 50);

    // Simulated agent typing + reply
    setTimeout(() => {
      const reply: ChatMsg = {
        id: "a_" + Date.now(),
        text: AGENT_REPLIES[Math.floor(Math.random() * AGENT_REPLIES.length)],
        fromAgent: true,
        timestamp: Date.now(),
      };
      setMessages((p) => [...p, reply]);
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 50);
    }, 1200 + Math.random() * 1200);
  };

  if (!selectedAgent) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background, paddingTop: insets.top + 12 }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={styles.headerRow}>
          <TouchableOpacity onPress={() => router.back()} style={[styles.headerBtn, { backgroundColor: colors.muted }]}>
            <Ionicons name="chevron-back" size={20} color={colors.foreground} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={[styles.title, { color: colors.foreground }]}>Talk to a coach</Text>
            <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>AI-simulated coaching (demo mode)</Text>
          </View>
        </View>

        <FlatList
          data={matchingAgents}
          keyExtractor={(a) => a.id}
          contentContainerStyle={{ padding: 16, gap: 10 }}
          renderItem={({ item }) => (
            <TouchableOpacity
              onPress={() => startChat(item)}
              style={[styles.agentCard, { backgroundColor: colors.card, borderColor: colors.border }]}
            >
              <View style={[styles.avatar, { backgroundColor: item.avatarColor }]}>
                <Text style={styles.avatarText}>{item.name.charAt(0)}</Text>
                {item.online && <View style={styles.onlineDot} />}
              </View>
              <View style={{ flex: 1 }}>
                <View style={styles.nameRow}>
                  <Text style={[styles.agentName, { color: colors.foreground }]}>{item.name}</Text>
                  <View style={[styles.roleBadge, { backgroundColor: colors.muted }]}>
                    <Text style={[styles.roleBadgeText, { color: colors.mutedForeground }]}>
                      {item.role.replace("_", " ")}
                    </Text>
                  </View>
                </View>
                <Text style={[styles.agentBio, { color: colors.mutedForeground }]} numberOfLines={2}>
                  {item.bio}
                </Text>
                <View style={styles.metaRow}>
                  <View style={styles.metaItem}>
                    <View style={[styles.statusDot, { backgroundColor: item.online ? "#10B981" : "#9CA3AF" }]} />
                    <Text style={[styles.metaText, { color: colors.mutedForeground }]}>
                      {item.online ? "Online now" : "Offline"}
                    </Text>
                  </View>
                  <Text style={[styles.metaText, { color: colors.mutedForeground }]}>
                    ~{item.responseTimeMin}m reply
                  </Text>
                </View>
              </View>
              <Ionicons name="chatbubble-ellipses" size={22} color={colors.primary} />
            </TouchableOpacity>
          )}
          ListEmptyComponent={
            <Text style={[styles.empty, { color: colors.mutedForeground }]}>
              No coaches available right now. Try again soon.
            </Text>
          }
        />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={[styles.container, { backgroundColor: colors.background }]}
    >
      <Stack.Screen options={{ headerShown: false }} />
      <View style={[styles.chatHeader, { paddingTop: insets.top + 8, borderBottomColor: colors.border, backgroundColor: colors.card }]}>
        <TouchableOpacity onPress={() => setSelectedAgent(null)} style={[styles.headerBtn, { backgroundColor: colors.muted }]}>
          <Ionicons name="chevron-back" size={20} color={colors.foreground} />
        </TouchableOpacity>
        <View style={[styles.smallAvatar, { backgroundColor: selectedAgent.avatarColor }]}>
          <Text style={styles.smallAvatarText}>{selectedAgent.name.charAt(0)}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.chatName, { color: colors.foreground }]}>{selectedAgent.name}</Text>
          <View style={styles.chatStatusRow}>
            <View style={[styles.statusDot, { backgroundColor: selectedAgent.online ? "#10B981" : "#9CA3AF" }]} />
            <Text style={[styles.chatStatusText, { color: colors.mutedForeground }]}>
              {selectedAgent.online ? "Online" : "Offline"} • {selectedAgent.role.replace("_", " ")}
            </Text>
          </View>
        </View>
      </View>

      {/* ISSUE-018: Automated response disclaimer */}
      <View style={[styles.disclaimerRow, { backgroundColor: colors.warning + "18", borderBottomColor: colors.border }]}>
        <Ionicons name="information-circle" size={13} color={colors.warning} />
        <Text style={[styles.disclaimerText, { color: colors.mutedForeground }]}>
          Automated coaching responses — not a licensed medical professional. A real coach may follow up within 24 hrs.
        </Text>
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
                item.fromAgent
                  ? [styles.agentBubble, { backgroundColor: colors.muted }]
                  : [styles.userBubble, { backgroundColor: colors.primary }],
              ]}
            >
              <Text
                style={[
                  styles.msgText,
                  { color: item.fromAgent ? colors.foreground : colors.primaryForeground },
                ]}
              >
                {item.text}
              </Text>
            </View>
            {item.fromAgent && (
              <View style={{ flexDirection: "row", justifyContent: "flex-start", paddingLeft: 6, marginTop: 3 }}>
                <TouchableOpacity
                  onPress={() => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    Alert.alert(
                      "Report AI Response",
                      "Is this automated coaching response inaccurate, misleading, or inappropriate?",
                      [
                        { text: "Cancel", style: "cancel" },
                        {
                          text: "Report Inaccurate",
                          style: "destructive",
                          onPress: () => {
                            Alert.alert("Report Submitted", "Thank you. Our medical safety team investigates all reported outputs.");
                          },
                        },
                      ]
                    );
                  }}
                  style={{ flexDirection: "row", alignItems: "center", gap: 3, opacity: 0.6 }}
                  accessibilityLabel="Report response"
                >
                  <Ionicons name="flag-outline" size={11} color={colors.mutedForeground} />
                  <Text style={{ fontSize: 10, color: colors.mutedForeground }}>Report</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        )}
      />

      {selectedAgent && (
        <View style={{ backgroundColor: colors.card, borderTopWidth: 1, borderTopColor: colors.border, paddingVertical: 6 }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 12, alignItems: "center" }}>
            {[
              "📊 Analyze my recent glucose trend",
              "💊 Check interactions for my medications",
              "⚠️ What should I do for critical symptoms?",
              "📅 Review my wellness care plan"
            ].map((chip) => (
              <TouchableOpacity
                key={chip}
                onPress={() => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  setInput(chip.replace(/[\uE000-\uF8FF]|\uD83C[\uDC00-\uDFFF]|\uD83D[\uDC00-\uDFFF]|[\u2011-\u26FF]|\uD83E[\uDC00-\uDFFF]/g, "").trim());
                }}
                style={{
                  paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20,
                  backgroundColor: colors.muted, borderWidth: 1, borderColor: colors.border,
                }}
              >
                <Text style={{ fontSize: 12, fontFamily: "Inter_600SemiBold", color: colors.foreground }}>{chip}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      )}

      <View style={[styles.inputRow, { borderTopColor: colors.border, backgroundColor: colors.card, paddingBottom: insets.bottom + 8 }]}>
        <TextInput
          value={input}
          onChangeText={setInput}
          placeholder="Type a message..."
          placeholderTextColor={colors.mutedForeground}
          style={[styles.input, { backgroundColor: colors.muted, color: colors.foreground }]}
          multiline
          maxLength={500}
        />
        <TouchableOpacity onPress={send} style={[styles.sendBtn, { backgroundColor: colors.primary }]}>
          <Ionicons name="send" size={18} color={colors.primaryForeground} />
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  headerRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingBottom: 12 },
  headerBtn: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 22, fontFamily: "Inter_700Bold" },
  subtitle: { fontSize: 13, fontFamily: "Inter_400Regular", marginTop: 2 },
  // ISSUE-018: disclaimer styles
  disclaimerRow: { flexDirection: "row", alignItems: "flex-start", gap: 6, paddingHorizontal: 14, paddingVertical: 8, borderBottomWidth: 1 },
  disclaimerText: { flex: 1, fontSize: 11.5, fontFamily: "Inter_400Regular", lineHeight: 16 },
  agentCard: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: 16, borderWidth: 1 },
  avatar: { width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center", position: "relative" },
  avatarText: { color: "#fff", fontSize: 20, fontFamily: "Inter_700Bold" },
  onlineDot: {
    position: "absolute", bottom: 0, right: 0, width: 14, height: 14, borderRadius: 7,
    backgroundColor: "#10B981", borderWidth: 2, borderColor: "#fff",
  },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  agentName: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  roleBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10 },
  roleBadgeText: { fontSize: 10, fontFamily: "Inter_600SemiBold", textTransform: "uppercase" },
  agentBio: { fontSize: 13, fontFamily: "Inter_400Regular", marginTop: 4, lineHeight: 18 },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 6 },
  metaItem: { flexDirection: "row", alignItems: "center", gap: 5 },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  metaText: { fontSize: 11, fontFamily: "Inter_500Medium" },
  empty: { textAlign: "center", marginTop: 40, fontSize: 14, fontFamily: "Inter_400Regular" },
  chatHeader: {
    flexDirection: "row", alignItems: "center", gap: 12,
    paddingHorizontal: 16, paddingBottom: 12, borderBottomWidth: 1,
  },
  smallAvatar: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  smallAvatarText: { color: "#fff", fontSize: 14, fontFamily: "Inter_700Bold" },
  chatName: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  chatStatusRow: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 2 },
  chatStatusText: { fontSize: 11, fontFamily: "Inter_400Regular" },
  msgBubble: { maxWidth: "82%", paddingHorizontal: 14, paddingVertical: 10, borderRadius: 18 },
  agentBubble: { alignSelf: "flex-start", borderBottomLeftRadius: 4 },
  userBubble: { alignSelf: "flex-end", borderBottomRightRadius: 4 },
  msgText: { fontSize: 14, fontFamily: "Inter_400Regular", lineHeight: 20 },
  inputRow: {
    flexDirection: "row", alignItems: "flex-end", gap: 10,
    padding: 12, borderTopWidth: 1,
  },
  input: {
    flex: 1, borderRadius: 22, paddingHorizontal: 16, paddingVertical: 10,
    fontSize: 14, fontFamily: "Inter_400Regular", maxHeight: 100,
  },
  sendBtn: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
});
