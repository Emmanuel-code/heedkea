import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import React, { useEffect, useRef, useState } from "react";
import {
  Animated,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors } from "@/hooks/useColors";
import { useApp } from "@/context/AppContext";

const NUDGES = [
  "Your glucose has been stable for 3 hours — great job staying on track!",
  "Based on your pattern, glucose tends to rise after 2pm. Consider a light snack.",
  "Your medication adherence this week is excellent. Keep it up!",
  "Remember to log your glucose before your next meal for better insights.",
  "Your readings show improvement compared to last week. Progress!",
  "Stay hydrated — dehydration can affect glucose levels.",
  "Your evening readings tend to be higher. Try a short walk after dinner.",
];

interface Message {
  id: string;
  text: string;
  isUser: boolean;
  timestamp: number;
}

export function AIChatBubble() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { glucoseReadings, bpReadings, condition, getMedicationAdherence, getPrimaryRiskLevel, getConditionConfig } = useApp();
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [pulseAnim] = useState(new Animated.Value(1));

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
    const risk = getPrimaryRiskLevel();
    const adherence = getMedicationAdherence();
    const condConfig = getConditionConfig();
    const isBP = condition === "hypertension" || condition === "hypotension";
    const nudge = risk > 60
      ? isBP
        ? "Your blood pressure risk is elevated. Sit quietly, take a deep breath, and consider logging a new reading."
        : "Your glucose risk is elevated. Consider checking your levels and staying hydrated."
      : adherence < 70
      ? "Your medication adherence is lower than usual. Set a reminder to stay on track."
      : NUDGES[Math.floor(Math.random() * NUDGES.length)];

    setMessages([
      {
        id: "ai_1",
        text: `Hello! I'm your PulseGuard assistant. ${nudge}`,
        isUser: false,
        timestamp: Date.now(),
      },
    ]);
    setIsOpen(true);
  };

  const sendQuickQuestion = (question: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const userMsg: Message = {
      id: Date.now().toString(),
      text: question,
      isUser: true,
      timestamp: Date.now(),
    };

    const isBP = condition === "hypertension" || condition === "hypotension";
    let response = "";

    if (question.includes("trend")) {
      if (isBP) {
        const recent = bpReadings.slice(0, 3);
        const avgSys = recent.length ? Math.round(recent.reduce((s, r) => s + r.systolic, 0) / recent.length) : 0;
        const avgDia = recent.length ? Math.round(recent.reduce((s, r) => s + r.diastolic, 0) / recent.length) : 0;
        response = avgSys > 0
          ? `Your recent average BP is ${avgSys}/${avgDia} mmHg. ${avgSys > 140 ? "This is elevated — discuss with your doctor if it stays high." : "This is within a manageable range. Keep monitoring consistently."}`
          : "Log your first reading to start tracking your BP trends.";
      } else {
        const recent = glucoseReadings.slice(0, 3);
        const avg = recent.length ? recent.reduce((s, r) => s + r.value, 0) / recent.length : 120;
        response = `Your recent average glucose is ${Math.round(avg)} mg/dL. ${avg > 140 ? "This is slightly elevated. Try to limit high-carb foods." : "This looks within a manageable range. Keep monitoring."}`;
      }
    } else if (question.includes("medication")) {
      const adherence = getMedicationAdherence();
      response = `Your medication adherence today is ${adherence}%. ${adherence >= 80 ? "Excellent work! Consistency is key to managing your condition." : "Try to take your medications at consistent times each day for best results."}`;
    } else if (question.includes("risk")) {
      const risk = getPrimaryRiskLevel();
      const metric = isBP ? "BP spike" : "glucose spike";
      response = `Your current ${metric} risk is ${risk}%. ${risk < 30 ? "Low risk — keep up the good habits!" : risk < 60 ? "Moderate risk — stay hydrated and follow your plan." : "Elevated risk — consider measuring now and contacting your doctor if concerned."}`;
    } else {
      response = isBP
        ? "I'm here to help you manage your blood pressure. Ask me about your readings, trends, medication adherence, or risk level!"
        : "I'm here to help you understand your glucose patterns. Ask me about your trends, medication, or risk levels!";
    }

    setMessages((prev) => [
      ...prev,
      userMsg,
      {
        id: (Date.now() + 1).toString(),
        text: response,
        isUser: false,
        timestamp: Date.now() + 100,
      },
    ]);
  };

  return (
    <>
      <Animated.View
        style={[
          styles.bubble,
          {
            backgroundColor: colors.accent,
            bottom: insets.bottom + 90,
            transform: [{ scale: pulseAnim }],
          },
        ]}
      >
        <TouchableOpacity onPress={openChat} style={styles.bubbleInner}>
          <Ionicons name="sparkles" size={22} color={colors.accentForeground} />
        </TouchableOpacity>
      </Animated.View>

      <Modal visible={isOpen} animationType="slide" transparent presentationStyle="overFullScreen">
        <View style={styles.modalOverlay}>
          <View
            style={[
              styles.chatContainer,
              { backgroundColor: colors.card, paddingBottom: insets.bottom + 16 },
            ]}
          >
            <View style={[styles.chatHeader, { borderBottomColor: colors.border }]}>
              <View style={styles.chatHeaderLeft}>
                <View style={[styles.aiAvatar, { backgroundColor: colors.accent }]}>
                  <Ionicons name="sparkles" size={16} color={colors.accentForeground} />
                </View>
                <View>
                  <Text style={[styles.chatTitle, { color: colors.foreground }]}>PulseGuard AI</Text>
                  <Text style={[styles.chatSubtitle, { color: colors.mutedForeground }]}>
                    Your health companion
                  </Text>
                </View>
              </View>
              <TouchableOpacity
                onPress={() => setIsOpen(false)}
                style={[styles.closeBtn, { backgroundColor: colors.muted }]}
              >
                <Ionicons name="close" size={18} color={colors.foreground} />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.messageList} contentContainerStyle={{ gap: 12, paddingVertical: 16 }}>
              {messages.map((msg) => (
                <View
                  key={msg.id}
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
              ))}
            </ScrollView>

            <View style={[styles.quickActions, { borderTopColor: colors.border }]}>
              <Text style={[styles.quickLabel, { color: colors.mutedForeground }]}>Quick questions:</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {["How's my trend?", "Check medication", "What's my risk?", "Any tips?"].map((q) => (
                  <TouchableOpacity
                    key={q}
                    style={[styles.quickChip, { backgroundColor: colors.secondary, borderColor: colors.border }]}
                    onPress={() => sendQuickQuestion(q.toLowerCase())}
                  >
                    <Text style={[styles.quickChipText, { color: colors.foreground }]}>{q}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          </View>
        </View>
      </Modal>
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
    width: "100%",
    height: "100%",
    alignItems: "center",
    justifyContent: "center",
  },
  modalOverlay: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0,0,0,0.5)",
  },
  chatContainer: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: "70%",
    minHeight: "50%",
  },
  chatHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: 1,
  },
  chatHeaderLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  aiAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  chatTitle: {
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
  },
  chatSubtitle: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  messageList: {
    flex: 1,
    paddingHorizontal: 16,
  },
  messageBubble: {
    maxWidth: "80%",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 16,
  },
  userBubble: {
    alignSelf: "flex-end",
    borderBottomRightRadius: 4,
  },
  aiBubble: {
    alignSelf: "flex-start",
    borderBottomLeftRadius: 4,
  },
  messageText: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    lineHeight: 20,
  },
  quickActions: {
    paddingHorizontal: 16,
    paddingTop: 12,
    gap: 10,
    borderTopWidth: 1,
  },
  quickLabel: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  quickChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
  },
  quickChipText: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
  },
});
