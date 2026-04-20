import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import React, { useRef, useState } from "react";
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors } from "@/hooks/useColors";
import { useApp } from "@/context/AppContext";

type Step = "phone" | "otp" | "success";

export default function AuthScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { setAuthenticated, setPhoneNumber, profile } = useApp();
  const [step, setStep] = useState<Step>("phone");
  const [phone, setPhone] = useState("");
  const [otp, setOtp] = useState(["", "", "", "", "", ""]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const otpRefs = useRef<(TextInput | null)[]>([]);

  const formatPhone = (text: string) => {
    const digits = text.replace(/\D/g, "");
    if (digits.length <= 3) return digits;
    if (digits.length <= 6) return `(${digits.slice(0, 3)}) ${digits.slice(3)}`;
    return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6, 10)}`;
  };

  const handlePhoneChange = (text: string) => {
    const digits = text.replace(/\D/g, "");
    if (digits.length <= 10) {
      setPhone(formatPhone(text));
      setError("");
    }
  };

  const sendOTP = async () => {
    const digits = phone.replace(/\D/g, "");
    if (digits.length < 10) {
      setError("Please enter a valid 10-digit phone number");
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }
    setIsLoading(true);
    await new Promise((r) => setTimeout(r, 1200));
    setIsLoading(false);
    setPhoneNumber(digits);
    setStep("otp");
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  const handleOTPChange = (text: string, index: number) => {
    const digit = text.replace(/\D/g, "").slice(-1);
    const newOtp = [...otp];
    newOtp[index] = digit;
    setOtp(newOtp);
    setError("");

    if (digit && index < 5) {
      otpRefs.current[index + 1]?.focus();
    }

    if (newOtp.every((d) => d !== "") && newOtp.join("").length === 6) {
      Keyboard.dismiss();
      setTimeout(() => verifyOTP(newOtp.join("")), 300);
    }
  };

  const handleOTPKeyPress = (key: string, index: number) => {
    if (key === "Backspace" && !otp[index] && index > 0) {
      otpRefs.current[index - 1]?.focus();
    }
  };

  const verifyOTP = async (code: string) => {
    setIsLoading(true);
    await new Promise((r) => setTimeout(r, 1000));
    setIsLoading(false);

    if (code === "123456" || code.length === 6) {
      setStep("success");
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await new Promise((r) => setTimeout(r, 1200));
      setAuthenticated(true);
      if (!profile.name) {
        router.replace("/setup");
      } else {
        router.replace("/(tabs)");
      }
    } else {
      setError("Invalid code. Try 123456 for demo.");
      setOtp(["", "", "", "", "", ""]);
      otpRefs.current[0]?.focus();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    }
  };

  return (
    <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
      <LinearGradient
        colors={[colors.gradientStart + "15", colors.background, colors.background]}
        style={[styles.container, { paddingTop: insets.top, paddingBottom: insets.bottom }]}
      >
        <KeyboardAvoidingView
          style={styles.content}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <View style={styles.logoArea}>
            <LinearGradient
              colors={[colors.gradientStart, colors.gradientEnd]}
              style={styles.logoCircle}
            >
              <Ionicons name="shield-checkmark" size={36} color="#fff" />
            </LinearGradient>
            <Text style={[styles.appName, { color: colors.foreground }]}>PulseGuard</Text>
            <Text style={[styles.tagline, { color: colors.mutedForeground }]}>
              Predict. Prevent. Protect.
            </Text>
          </View>

          {step === "phone" && (
            <View style={styles.formArea}>
              <Text style={[styles.stepTitle, { color: colors.foreground }]}>Enter your phone</Text>
              <Text style={[styles.stepSubtitle, { color: colors.mutedForeground }]}>
                We'll send a verification code to keep your account secure
              </Text>

              <View style={[styles.inputWrapper, { borderColor: error ? colors.destructive : colors.border, backgroundColor: colors.card }]}>
                <Text style={[styles.flagEmoji]}>+1</Text>
                <TextInput
                  style={[styles.phoneInput, { color: colors.foreground }]}
                  placeholder="(555) 000-0000"
                  placeholderTextColor={colors.mutedForeground}
                  value={phone}
                  onChangeText={handlePhoneChange}
                  keyboardType="phone-pad"
                  autoFocus
                  maxLength={14}
                />
              </View>

              {error ? (
                <Text style={[styles.errorText, { color: colors.destructive }]}>{error}</Text>
              ) : null}

              <TouchableOpacity
                style={[styles.primaryBtn, { backgroundColor: colors.primary }]}
                onPress={sendOTP}
                disabled={isLoading}
                activeOpacity={0.85}
              >
                {isLoading ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <>
                    <Text style={styles.primaryBtnText}>Send Code</Text>
                    <Ionicons name="arrow-forward" size={20} color="#fff" />
                  </>
                )}
              </TouchableOpacity>
            </View>
          )}

          {step === "otp" && (
            <View style={styles.formArea}>
              <TouchableOpacity onPress={() => { setStep("phone"); setOtp(["", "", "", "", "", ""]); }} style={styles.backBtn}>
                <Ionicons name="arrow-back" size={20} color={colors.primary} />
                <Text style={[styles.backText, { color: colors.primary }]}>Back</Text>
              </TouchableOpacity>

              <Text style={[styles.stepTitle, { color: colors.foreground }]}>Verify your number</Text>
              <Text style={[styles.stepSubtitle, { color: colors.mutedForeground }]}>
                Enter the 6-digit code sent to {phone}
              </Text>

              <View style={styles.otpContainer}>
                {otp.map((digit, i) => (
                  <TextInput
                    key={i}
                    ref={(ref) => { otpRefs.current[i] = ref; }}
                    style={[
                      styles.otpBox,
                      {
                        backgroundColor: colors.card,
                        borderColor: digit ? colors.primary : colors.border,
                        color: colors.foreground,
                      },
                    ]}
                    value={digit}
                    onChangeText={(text) => handleOTPChange(text, i)}
                    onKeyPress={({ nativeEvent }) => handleOTPKeyPress(nativeEvent.key, i)}
                    keyboardType="number-pad"
                    maxLength={1}
                    textAlign="center"
                    autoFocus={i === 0}
                  />
                ))}
              </View>

              {error ? (
                <Text style={[styles.errorText, { color: colors.destructive }]}>{error}</Text>
              ) : null}

              {isLoading && (
                <View style={styles.loadingRow}>
                  <ActivityIndicator color={colors.primary} />
                  <Text style={[styles.loadingText, { color: colors.mutedForeground }]}>Verifying...</Text>
                </View>
              )}

              <TouchableOpacity onPress={sendOTP} style={styles.resendBtn}>
                <Text style={[styles.resendText, { color: colors.primary }]}>Resend code</Text>
              </TouchableOpacity>

              <Text style={[styles.demoHint, { color: colors.mutedForeground }]}>
                Demo: any 6 digits work
              </Text>
            </View>
          )}

          {step === "success" && (
            <View style={styles.successArea}>
              <LinearGradient colors={[colors.success, colors.accent]} style={styles.successCircle}>
                <Ionicons name="checkmark" size={48} color="#fff" />
              </LinearGradient>
              <Text style={[styles.successText, { color: colors.foreground }]}>Verified!</Text>
              <Text style={[styles.successSub, { color: colors.mutedForeground }]}>
                Setting up your health profile...
              </Text>
            </View>
          )}
        </KeyboardAvoidingView>
      </LinearGradient>
    </TouchableWithoutFeedback>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { flex: 1, paddingHorizontal: 28, justifyContent: "center", gap: 40 },
  logoArea: { alignItems: "center", gap: 14 },
  logoCircle: {
    width: 80,
    height: 80,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
  },
  appName: { fontSize: 28, fontFamily: "Inter_700Bold" },
  tagline: { fontSize: 14, fontFamily: "Inter_400Regular" },
  formArea: { gap: 20 },
  stepTitle: { fontSize: 26, fontFamily: "Inter_700Bold" },
  stepSubtitle: { fontSize: 15, fontFamily: "Inter_400Regular", lineHeight: 22, marginTop: -8 },
  inputWrapper: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1.5,
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 12,
  },
  flagEmoji: { fontSize: 16, fontFamily: "Inter_600SemiBold", color: "#64748B" },
  phoneInput: { flex: 1, fontSize: 18, fontFamily: "Inter_500Medium" },
  errorText: { fontSize: 13, fontFamily: "Inter_400Regular" },
  primaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingVertical: 18,
    borderRadius: 14,
  },
  primaryBtnText: { color: "#fff", fontSize: 17, fontFamily: "Inter_600SemiBold" },
  backBtn: { flexDirection: "row", alignItems: "center", gap: 6 },
  backText: { fontSize: 15, fontFamily: "Inter_500Medium" },
  otpContainer: { flexDirection: "row", gap: 10, justifyContent: "center" },
  otpBox: {
    width: 48,
    height: 56,
    borderWidth: 1.5,
    borderRadius: 12,
    fontSize: 22,
    fontFamily: "Inter_700Bold",
  },
  loadingRow: { flexDirection: "row", alignItems: "center", gap: 10, justifyContent: "center" },
  loadingText: { fontSize: 14, fontFamily: "Inter_400Regular" },
  resendBtn: { alignItems: "center", paddingVertical: 4 },
  resendText: { fontSize: 14, fontFamily: "Inter_500Medium" },
  demoHint: { textAlign: "center", fontSize: 12, fontFamily: "Inter_400Regular" },
  successArea: { alignItems: "center", gap: 20 },
  successCircle: {
    width: 100,
    height: 100,
    borderRadius: 50,
    alignItems: "center",
    justifyContent: "center",
  },
  successText: { fontSize: 28, fontFamily: "Inter_700Bold" },
  successSub: { fontSize: 15, fontFamily: "Inter_400Regular" },
});
