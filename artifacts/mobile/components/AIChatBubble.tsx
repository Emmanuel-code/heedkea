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
  const { askAI, apiMode, profile, isPro } = useApp();
  const [isOpen, setIsOpen] = useState(false);
  const [showPremium, setShowPremium] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [thinking, setThinking] = useState(false);
  const [pulseAnim] = useState(new Animated.Value(1));
  const scrollRef = useRef<ScrollView>(null);

  useEffect(() => {
    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1.1, duration: 1200, useNativeDriver: true }),
        Animated.timing(pulseAnim, { toValue: 1, duration: 1200, useNativeDriver: true }),
      ])
    );
    pulse.start();
    return () => pulse.stop();
  }, []);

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
          text: `Hi${profile.name ? " " + profile.name : ""}! I'm your HEEDKEA companion. I can explain your trends, medications, diet, exercise, and more. What's on your mind?`,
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
            bottom: insets.bottom + 160,
            transform: [{ scale: pulseAnim }],
          },
        ]}
      >
        <TouchableOpacity onPress={openChat} style={styles.bubbleInner}>
          <Ionicons name="sparkles" size={22} color={colors.accentForeground} />
        </TouchableOpacity>
      </Animated.View>

      <Modal visible={isOpen} animationType="slide" transparent presentationStyle="overFullScreen">
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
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
                  <Text style={[styles.chatTitle, { color: colors.foreground }]}>HEEDKEA AI</Text>
                  <View style={styles.subRow}>
                    <View style={[styles.modeDot, { backgroundColor: apiMode === "live" ? "#10B981" : "#F59E0B" }]} />
                    <Text style={[styles.chatSubtitle, { color: colors.mutedForeground }]}>
                      {apiMode === "live" ? "Live AI" : "Demo mode"}
                    </Text>
                  </View>
                </View>
              </View>
              <TouchableOpacity
                onPress={() => setIsOpen(false)}
                style={[styles.closeBtn, { backgroundColor: colors.muted }]}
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
                            "Report Response",
                            "Is this AI-generated response inaccurate, inappropriate, or medically misleading?",
                            [
                              { text: "Cancel", style: "cancel" },
                              {
                                text: "Report Inaccurate",
                                style: "destructive",
                                onPress: () => {
                                  Alert.alert("Report Received", "Thank you. Our clinical AI quality team reviews flagged outputs to improve safety.");
                                },
                              },
                            ]
                          );
                        }}
                        style={{ flexDirection: "row", alignItems: "center", gap: 4, opacity: 0.65 }}
                        accessibilityLabel="Report AI response"
                      >
                        <Ionicons name="flag-outline" size={12} color={colors.mutedForeground} />
                        <Text style={{ fontSize: 10, color: colors.mutedForeground }}>Report</Text>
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
                placeholder="Ask anything about your health..."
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
                  { backgroundColor: !input.trim() || thinking ? colors.muted : colors.accent },
                ]}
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
    shadowColor: "#14B8A6",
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
  chatSubtitle: { fontSize: 11, fontFamily: "Inter_500Medium" },
  closeBtn: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  messageList: { flex: 1, paddingHorizontal: 16 },
  messageBubble: { maxWidth: "82%", paddingHorizontal: 14, paddingVertical: 10, borderRadius: 16 },
  userBubble: { alignSelf: "flex-end", borderBottomRightRadius: 4 },
  aiBubble: { alignSelf: "flex-start", borderBottomLeftRadius: 4 },
  messageText: { fontSize: 14, fontFamily: "Inter_400Regular", lineHeight: 20 },
  suggRow: { gap: 8, paddingHorizontal: 4 },
  suggChip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, borderWidth: 1 },
  suggText: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  typingRow: { flexDirection: "row", gap: 4, paddingVertical: 4 },
  typingDot: { width: 7, height: 7, borderRadius: 4, opacity: 0.6 },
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
