import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import React, { useEffect, useRef, useState } from "react";
import {
  Animated,
  KeyboardAvoidingView,
  Modal,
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
import { useColors } from "@/hooks/useColors";
import { aiBubbleBottom } from "@/constants/layout";
import { useApp } from "@/context/AppContext";
import { SUGGESTED_PROMPTS } from "@/services/aiService";
import { PremiumModal } from "./PremiumModal";

interface Message {
  id: string;
  text: string;
  isUser: boolean;
  timestamp: number;
  suggestions?: string[];
}

export function AIChatBubble() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { askAI, apiMode, profile, isPro, emergencyNumber } = useApp();
  const [isOpen, setIsOpen] = useState(false);
  const [showPremium, setShowPremium] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [thinking, setThinking] = useState(false);
  const [pulseAnim] = useState(new Animated.Value(1));
  const scrollRef = useRef<ScrollView>(null);

  useEffect(() => {
    // A few pulses to draw the eye, then stop — no perpetual animation.
    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1.1, duration: 1200, useNativeDriver: true }),
        Animated.timing(pulseAnim, { toValue: 1, duration: 1200, useNativeDriver: true }),
      ]),
      { iterations: 3 }
    );
    pulse.start();
    return () => pulse.stop();
  }, [pulseAnim]);

  const openChat = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (!isPro) {
      setShowPremium(true);
      return;
    }
    if (messages.length === 0) {
      setMessages([
        {
          id: "ai_welcome",
          text: `Hi${profile.name ? " " + profile.name : ""}! I'm the HEEDKEA AI companion — an automated assistant, not a clinician, and no human reads this chat. I can explain trends and general health information. In an emergency, call ${emergencyNumber}. What's on your mind?`,
          isUser: false,
          timestamp: Date.now(),
          suggestions: SUGGESTED_PROMPTS.slice(0, 4),
        },
      ]);
    }
    setIsOpen(true);
  };

  const send = async (overrideText?: string) => {
    const text = (overrideText ?? input).trim();
    if (!text || thinking) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const userMsg: Message = {
      id: "u_" + Date.now(),
      text,
      isUser: true,
      timestamp: Date.now(),
    };
    setMessages((p) => [...p, userMsg]);
    setInput("");
    setThinking(true);
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 50);

    try {
      const res = await askAI(text);
      const aiMsg: Message = {
        id: "a_" + Date.now(),
        text: res.text,
        isUser: false,
        timestamp: Date.now(),
        suggestions: res.suggestions,
      };
      setMessages((p) => [...p, aiMsg]);
    } catch {
      setMessages((p) => [
        ...p,
        {
          id: "err_" + Date.now(),
          text: "Sorry, I had trouble responding. Try again in a moment.",
          isUser: false,
          timestamp: Date.now(),
        },
      ]);
    } finally {
      setThinking(false);
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
    }
  };

  return (
    <>
      <Animated.View
        style={[
          styles.bubble,
          {
            backgroundColor: colors.accent,
            bottom: aiBubbleBottom(insets.bottom),
            transform: [{ scale: pulseAnim }],
          },
        ]}
      >
        <TouchableOpacity
          onPress={openChat}
          style={styles.bubbleInner}
          accessibilityRole="button"
          accessibilityLabel={isPro ? "Open HEEDKEA AI companion chat" : "AI companion chat is a HEEDKEA PRO feature. View PRO plans"}
        >
          <Ionicons name="sparkles" size={22} color={colors.accentForeground} />
        </TouchableOpacity>
      </Animated.View>

      <Modal visible={isOpen} animationType="slide" transparent presentationStyle="overFullScreen" onRequestClose={() => setIsOpen(false)}>
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={styles.modalOverlay}
        >
          <View
            style={[
              styles.chatContainer,
              { backgroundColor: colors.card, paddingBottom: insets.bottom + 8 },
            ]}
          >
            <View style={[styles.chatHeader, { borderBottomColor: colors.border }]}>
              <View style={styles.chatHeaderLeft}>
                <View style={[styles.aiAvatar, { backgroundColor: colors.accent }]}>
                  <Ionicons name="sparkles" size={16} color={colors.accentForeground} />
                </View>
                <View>
                  <Text style={[styles.chatTitle, { color: colors.foreground }]}>HEEDKEA AI Companion</Text>
                  <View style={styles.subRow}>
                    <View style={[styles.modeDot, { backgroundColor: apiMode === "live" ? "#047857" : "#B45309" }]} />
                    <Text style={[styles.chatSubtitle, { color: colors.mutedForeground }]}>
                      {apiMode === "live" ? "Automated AI — not a clinician" : "On-device responses — not a clinician"}
                    </Text>
                  </View>
                </View>
              </View>
              <TouchableOpacity
                onPress={() => setIsOpen(false)}
                style={[styles.closeBtn, { backgroundColor: colors.muted }]}
                accessibilityRole="button"
                accessibilityLabel="Close AI companion chat"
              >
                <Ionicons name="close" size={18} color={colors.foreground} />
              </TouchableOpacity>
            </View>

            <ScrollView
              ref={scrollRef}
              style={styles.messageList}
              contentContainerStyle={{ gap: 10, paddingVertical: 16 }}
            >
              {messages.map((msg) => (
                <View key={msg.id}>
                  <View
                    style={[
                      styles.messageBubble,
                      msg.isUser
                        ? [styles.userBubble, { backgroundColor: colors.primary }]
                        : [styles.aiBubble, { backgroundColor: colors.muted }],
                    ]}
                  >
                    <Text
                      style={[
                        styles.messageText,
                        { color: msg.isUser ? colors.primaryForeground : colors.foreground },
                      ]}
                    >
                      {msg.text}
                    </Text>
                  </View>
                  {!msg.isUser && (
                    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 12, marginTop: 4, paddingHorizontal: 4 }}>
                      <TouchableOpacity
                        onPress={() => {
                          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                          Alert.alert(
                            "Report this AI reply?",
                            "HEEDKEA has no in-app review team watching this chat. Reporting opens your email app addressed to HEEDKEA support with this reply quoted — nothing is sent until you press Send there.",
                            [
                              { text: "Cancel", style: "cancel" },
                              {
                                text: "Open email app",
                                onPress: async () => {
                                  const { Linking } = require("react-native");
                                  const url = `mailto:heedkea@gmail.com?subject=${encodeURIComponent("HEEDKEA AI reply report")}&body=${encodeURIComponent(`I am reporting this automated AI reply as inaccurate, misleading, or inappropriate:\n\n"${msg.text}"\n\nWhat was wrong:\n`)}`;
                                  try {
                                    if (!(await Linking.canOpenURL(url))) throw new Error("no-mail-app");
                                    await Linking.openURL(url);
                                  } catch {
                                    Alert.alert("Could not open email", "No email app could be opened, so nothing was sent. You can email heedkea@gmail.com yourself.");
                                  }
                                },
                              },
                            ]
                          );
                        }}
                        style={{ flexDirection: "row", alignItems: "center", gap: 4, minHeight: 48, paddingHorizontal: 6 }}
                        accessibilityRole="button"
                        accessibilityLabel="Report this AI reply by email"
                      >
                        <Ionicons name="flag-outline" size={13} color={colors.mutedForeground} />
                        <Text style={{ fontSize: 12, color: colors.mutedForeground }}>Report by email</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                  {!msg.isUser && msg.suggestions && msg.suggestions.length > 0 && (
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.suggRow}
                      style={{ marginTop: 6 }}
                    >
                      {msg.suggestions.map((s, i) => (
                        <TouchableOpacity
                          key={i}
                          style={[styles.suggChip, { backgroundColor: colors.accent + "15", borderColor: colors.accent + "40" }]}
                          onPress={() => send(s)}
                          accessibilityRole="button"
                          accessibilityLabel={`Ask: ${s}`}
                        >
                          <Text style={[styles.suggText, { color: colors.accent }]}>{s}</Text>
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  )}
                </View>
              ))}

              {thinking && (
                <View style={[styles.messageBubble, styles.aiBubble, { backgroundColor: colors.muted }]}>
                  <View style={styles.typingRow}>
                    <View style={[styles.typingDot, { backgroundColor: colors.mutedForeground }]} />
                    <View style={[styles.typingDot, { backgroundColor: colors.mutedForeground }]} />
                    <View style={[styles.typingDot, { backgroundColor: colors.mutedForeground }]} />
                  </View>
                </View>
              )}
            </ScrollView>

            <View style={[styles.inputRow, { borderTopColor: colors.border }]}>
              <TextInput
                value={input}
                onChangeText={setInput}
                placeholder="Ask the AI companion..."
                accessibilityLabel="Message to the AI companion"
                placeholderTextColor={colors.mutedForeground}
                style={[styles.input, { backgroundColor: colors.muted, color: colors.foreground }]}
                multiline
                maxLength={400}
                returnKeyType="send"
                onSubmitEditing={() => send()}
              />
              <TouchableOpacity
                onPress={() => send()}
                disabled={!input.trim() || thinking}
                style={[
                  styles.sendBtn,
                  { backgroundColor: !input.trim() || thinking ? colors.muted : "#0F766E" },
                ]}
                accessibilityRole="button"
                accessibilityLabel="Send message"
                accessibilityState={{ disabled: !input.trim() || thinking }}
              >
                <Ionicons name="send" size={18} color={!input.trim() || thinking ? colors.mutedForeground : "#fff"} />
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
      <PremiumModal visible={showPremium} onClose={() => setShowPremium(false)} />
    </>
  );
}

const styles = StyleSheet.create({
  bubble: {
    position: "absolute",
    right: 20,
    width: 52,
    height: 52,
    borderRadius: 26,
    shadowColor: "#0F766E",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4,
    shadowRadius: 12,
    elevation: 8,
    zIndex: 999,
  },
  bubbleInner: {
    width: "100%", height: "100%", alignItems: "center", justifyContent: "center",
  },
  modalOverlay: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.5)" },
  chatContainer: {
    borderTopLeftRadius: 24, borderTopRightRadius: 24,
    maxHeight: "85%", minHeight: "60%",
  },
  chatHeader: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: 1,
  },
  chatHeaderLeft: { flexDirection: "row", alignItems: "center", gap: 12 },
  aiAvatar: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  chatTitle: { fontSize: 16, fontFamily: "Inter_600SemiBold" },
  subRow: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 2 },
  modeDot: { width: 6, height: 6, borderRadius: 3 },
  chatSubtitle: { fontSize: 12, fontFamily: "Inter_500Medium" },
  closeBtn: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  messageList: { flex: 1, paddingHorizontal: 16 },
  messageBubble: { maxWidth: "82%", paddingHorizontal: 14, paddingVertical: 10, borderRadius: 16 },
  userBubble: { alignSelf: "flex-end", borderBottomRightRadius: 4 },
  aiBubble: { alignSelf: "flex-start", borderBottomLeftRadius: 4 },
  messageText: { fontSize: 14, fontFamily: "Inter_400Regular", lineHeight: 20 },
  suggRow: { gap: 8, paddingHorizontal: 4 },
  suggChip: { paddingHorizontal: 14, minHeight: 48, justifyContent: "center", borderRadius: 24, borderWidth: 1 },
  suggText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  typingRow: { flexDirection: "row", gap: 4, paddingVertical: 4 },
  typingDot: { width: 7, height: 7, borderRadius: 4, opacity: 0.6 },
  inputRow: {
    flexDirection: "row", alignItems: "flex-end", gap: 10,
    padding: 12, borderTopWidth: 1,
  },
  input: {
    flex: 1, borderRadius: 22, paddingHorizontal: 16, paddingVertical: 12, minHeight: 48,
    fontSize: 15, fontFamily: "Inter_400Regular", maxHeight: 100,
  },
  sendBtn: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
});
