import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { LinearGradient } from "expo-linear-gradient";
import React, { useRef, useState } from "react";
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors } from "@/hooks/useColors";
import { useApp, AuthMode } from "@/context/AppContext";
import { supabase } from "@/lib/supabase";

type Step = "choose" | "pin_setup" | "pin_confirm" | "phone" | "otp" | "success";

export default function AuthScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { setAuthenticated, setPhoneNumber, setAuthMode, setPin, setCloudUserId, setSyncEnabled } = useApp();

  const [step, setStep] = useState<Step>("choose");
  const [chosenMode, setChosenMode] = useState<AuthMode>("local");
  const [phone, setPhone] = useState("");
  const [otp, setOtp] = useState(["", "", "", "", "", ""]);
  const [pin, setPinState] = useState("");
  const [pinConfirm, setPinConfirm] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const otpRefs = useRef<(TextInput | null)[]>([]);

  const formatPhone = (text: string) => {
    const digits = text.replace(/\D/g, "");
    if (digits.length <= 3) return digits;
    if (digits.length <= 6) return `(${digits.slice(0, 3)}) ${digits.slice(3)}`;
    return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6, 10)}`;
  };

  const chooseMode = (mode: AuthMode) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setChosenMode(mode);
    setAuthMode(mode);
    if (mode === "local") {
      setStep("pin_setup");
    } else {
      setStep("phone");
    }
  };

  /* ─── PIN flow ─── */
  const handlePinDigit = (digit: string, isConfirm: boolean) => {
    const cur = isConfirm ? pinConfirm : pin;
    const next = (cur + digit).slice(0, 6);
    if (isConfirm) {
      setPinConfirm(next);
      if (next.length === 6) confirmPin(next);
    } else {
      setPinState(next);
      if (next.length === 6) {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        setTimeout(() => setStep("pin_confirm"), 200);
      }
    }
  };

  const handlePinBackspace = (isConfirm: boolean) => {
    if (isConfirm) setPinConfirm((p) => p.slice(0, -1));
    else setPinState((p) => p.slice(0, -1));
  };

  const confirmPin = (confirmVal: string) => {
    if (confirmVal !== pin) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setError("PINs don't match. Try again.");
      setPinState(""); setPinConfirm("");
      setStep("pin_setup");
      return;
    }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setPin(pin);
    finishLocalAuth();
  };

  const skipPin = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    finishLocalAuth();
  };

  const finishLocalAuth = () => {
    setStep("success");
    setTimeout(() => setAuthenticated(true), 1000);
  };

  /* ─── Phone / OTP flow via Supabase ─── */
  const handlePhoneChange = (text: string) => {
    const digits = text.replace(/\D/g, "");
    if (digits.length <= 10) { setPhone(formatPhone(text)); setError(""); }
  };

  const sendOTP = async () => {
    const digits = phone.replace(/\D/g, "");
    if (digits.length < 10) {
      setError("Please enter a valid 10-digit phone number");
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }
    setIsLoading(true);
    setError("");
    try {
      const intlPhone = `+1${digits}`;
      const { error: authError } = await supabase.auth.signInWithOtp({ phone: intlPhone });
      if (authError) {
        // Supabase phone auth requires carrier config — fall back gracefully
        if (authError.message.includes("not enabled") || authError.message.includes("provider")) {
          setError("SMS auth not enabled in your Supabase project — enable Phone provider in Authentication → Providers.");
        } else {
          setError(authError.message);
        }
        setIsLoading(false);
        return;
      }
      setPhoneNumber(digits);
      setStep("otp");
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e: any) {
      setError("Failed to send code. Check your connection.");
    }
    setIsLoading(false);
  };

  const handleOTPChange = (text: string, index: number) => {
    const digit = text.replace(/\D/g, "").slice(-1);
    const newOtp = [...otp];
    newOtp[index] = digit;
    setOtp(newOtp);
    setError("");
    if (digit && index < 5) otpRefs.current[index + 1]?.focus();
    if (newOtp.every((d) => d !== "")) {
      Keyboard.dismiss();
      setTimeout(() => verifyOTP(newOtp.join("")), 300);
    }
  };

  const handleOTPKeyPress = (key: string, index: number) => {
    if (key === "Backspace" && !otp[index] && index > 0) otpRefs.current[index - 1]?.focus();
  };

  const verifyOTP = async (code: string) => {
    setIsLoading(true);
    setError("");
    try {
      const digits = phone.replace(/\D/g, "");
      const intlPhone = `+1${digits}`;
      const { data, error: verifyError } = await supabase.auth.verifyOtp({
        phone: intlPhone,
        token: code,
        type: "sms",
      });
      if (verifyError) {
        setError("Invalid code. Please try again.");
        setOtp(["", "", "", "", "", ""]);
        otpRefs.current[0]?.focus();
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        setIsLoading(false);
        return;
      }
      if (data.user?.id) {
        setCloudUserId(data.user.id);
        setSyncEnabled(true);
      }
      setStep("success");
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setTimeout(() => setAuthenticated(true), 1200);
    } catch {
      setError("Verification failed. Check your connection.");
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    }
    setIsLoading(false);
  };

  return (
    <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
      <LinearGradient
        colors={[colors.gradientStart + "15", colors.background, colors.background]}
        style={[styles.container, { paddingTop: insets.top, paddingBottom: insets.bottom }]}
      >
        <KeyboardAvoidingView style={styles.kav} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">

            {/* Logo */}
            <View style={styles.logoArea}>
              <LinearGradient colors={[colors.gradientStart, colors.gradientEnd]} style={styles.logoCircle}>
                <Ionicons name="shield-checkmark" size={36} color="#fff" />
              </LinearGradient>
              <Text style={[styles.appName, { color: colors.foreground }]}>PulseGuard</Text>
              <Text style={[styles.tagline, { color: colors.mutedForeground }]}>Predict. Prevent. Protect.</Text>
            </View>

            {/* ── Choose mode ── */}
            {step === "choose" && (
              <View style={styles.formArea}>
                <Text style={[styles.stepTitle, { color: colors.foreground }]}>How do you want to use PulseGuard?</Text>
                <Text style={[styles.stepSubtitle, { color: colors.mutedForeground }]}>
                  Your health data is private. Choose what works best for you.
                </Text>

                <TouchableOpacity
                  style={[styles.modeCard, { backgroundColor: colors.card, borderColor: colors.primary, borderWidth: 2 }]}
                  onPress={() => chooseMode("local")} activeOpacity={0.85}
                >
                  <LinearGradient colors={[colors.primary + "15", "transparent"]} style={styles.modeGrad}>
                    <View style={[styles.modeIcon, { backgroundColor: colors.primary + "20" }]}>
                      <Ionicons name="phone-portrait" size={28} color={colors.primary} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.modeTitle, { color: colors.foreground }]}>Keep it private</Text>
                      <Text style={[styles.modeSubtitle, { color: colors.mutedForeground }]}>
                        No account needed. Data stays only on this device. Protected by PIN or Face ID.
                      </Text>
                      <View style={styles.modeBullets}>
                        {["No sign-up required", "Works fully offline", "PIN / Face ID lock", "Upgrade to sync later"].map((b) => (
                          <View key={b} style={styles.modeBulletRow}>
                            <Ionicons name="checkmark-circle" size={14} color={colors.primary} />
                            <Text style={[styles.modeBulletText, { color: colors.mutedForeground }]}>{b}</Text>
                          </View>
                        ))}
                      </View>
                    </View>
                  </LinearGradient>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.modeCard, { backgroundColor: colors.card, borderColor: colors.accent, borderWidth: 2 }]}
                  onPress={() => chooseMode("account")} activeOpacity={0.85}
                >
                  <LinearGradient colors={[colors.accent + "15", "transparent"]} style={styles.modeGrad}>
                    <View style={[styles.modeIcon, { backgroundColor: colors.accent + "20" }]}>
                      <Ionicons name="cloud" size={28} color={colors.accent} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.modeTitle, { color: colors.foreground }]}>Sync across devices</Text>
                      <Text style={[styles.modeSubtitle, { color: colors.mutedForeground }]}>
                        Phone verification creates a secure account. Access your data anywhere.
                      </Text>
                      <View style={styles.modeBullets}>
                        {["Multi-device access", "Automatic cloud backup", "Caregiver portal access", "Doctor data sharing"].map((b) => (
                          <View key={b} style={styles.modeBulletRow}>
                            <Ionicons name="checkmark-circle" size={14} color={colors.accent} />
                            <Text style={[styles.modeBulletText, { color: colors.mutedForeground }]}>{b}</Text>
                          </View>
                        ))}
                      </View>
                    </View>
                  </LinearGradient>
                </TouchableOpacity>

                <Text style={[styles.privacyNote, { color: colors.mutedForeground }]}>
                  🔒 Your data is never sold or shared with advertisers.
                </Text>
              </View>
            )}

            {/* ── PIN setup ── */}
            {(step === "pin_setup" || step === "pin_confirm") && (
              <View style={styles.formArea}>
                <TouchableOpacity onPress={() => { setStep("choose"); setPinState(""); setPinConfirm(""); setError(""); }} style={styles.backBtn}>
                  <Ionicons name="arrow-back" size={20} color={colors.primary} />
                  <Text style={[styles.backText, { color: colors.primary }]}>Back</Text>
                </TouchableOpacity>
                <Text style={[styles.stepTitle, { color: colors.foreground }]}>
                  {step === "pin_setup" ? "Set your PIN" : "Confirm your PIN"}
                </Text>
                <Text style={[styles.stepSubtitle, { color: colors.mutedForeground }]}>
                  {step === "pin_setup"
                    ? "This 6-digit PIN locks your health data when you leave the app."
                    : "Enter the same PIN again to confirm."}
                </Text>
                <View style={styles.pinDots}>
                  {Array.from({ length: 6 }).map((_, i) => {
                    const cur = step === "pin_confirm" ? pinConfirm : pin;
                    return (
                      <View key={i} style={[styles.pinDot, {
                        backgroundColor: i < cur.length ? colors.primary : "transparent",
                        borderColor: i < cur.length ? colors.primary : colors.border,
                      }]} />
                    );
                  })}
                </View>
                {error ? <Text style={[styles.errorText, { color: colors.destructive }]}>{error}</Text> : null}
                <View style={styles.numPad}>
                  {["1","2","3","4","5","6","7","8","9","","0","⌫"].map((k) => {
                    const isConfirm = step === "pin_confirm";
                    if (k === "") return <View key="empty" style={styles.numKey} />;
                    return (
                      <TouchableOpacity
                        key={k}
                        style={[styles.numKey, { backgroundColor: colors.card, borderColor: colors.border }]}
                        onPress={() => {
                          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                          if (k === "⌫") handlePinBackspace(isConfirm);
                          else handlePinDigit(k, isConfirm);
                        }}
                        activeOpacity={0.7}
                      >
                        <Text style={[styles.numKeyText, { color: k === "⌫" ? colors.mutedForeground : colors.foreground }]}>{k}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                {step === "pin_setup" && (
                  <TouchableOpacity onPress={skipPin} style={styles.skipBtn}>
                    <Text style={[styles.skipText, { color: colors.mutedForeground }]}>Skip — use biometrics or no lock</Text>
                  </TouchableOpacity>
                )}
              </View>
            )}

            {/* ── Phone entry ── */}
            {step === "phone" && (
              <View style={styles.formArea}>
                <TouchableOpacity onPress={() => setStep("choose")} style={styles.backBtn}>
                  <Ionicons name="arrow-back" size={20} color={colors.primary} />
                  <Text style={[styles.backText, { color: colors.primary }]}>Back</Text>
                </TouchableOpacity>
                <Text style={[styles.stepTitle, { color: colors.foreground }]}>Enter your phone</Text>
                <Text style={[styles.stepSubtitle, { color: colors.mutedForeground }]}>
                  We'll send a one-time verification code via SMS.
                </Text>
                <View style={[styles.inputWrapper, { borderColor: error ? colors.destructive : colors.border, backgroundColor: colors.card }]}>
                  <Text style={[styles.countryCode, { color: colors.mutedForeground }]}>+1</Text>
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
                {error ? <Text style={[styles.errorText, { color: colors.destructive }]}>{error}</Text> : null}
                <TouchableOpacity
                  style={[styles.primaryBtn, { backgroundColor: colors.primary, opacity: isLoading ? 0.7 : 1 }]}
                  onPress={sendOTP} disabled={isLoading} activeOpacity={0.85}
                >
                  {isLoading
                    ? <ActivityIndicator color="#fff" />
                    : <><Text style={styles.primaryBtnText}>Send Code</Text><Ionicons name="arrow-forward" size={20} color="#fff" /></>
                  }
                </TouchableOpacity>
              </View>
            )}

            {/* ── OTP entry ── */}
            {step === "otp" && (
              <View style={styles.formArea}>
                <TouchableOpacity onPress={() => { setStep("phone"); setOtp(["", "", "", "", "", ""]); }} style={styles.backBtn}>
                  <Ionicons name="arrow-back" size={20} color={colors.primary} />
                  <Text style={[styles.backText, { color: colors.primary }]}>Back</Text>
                </TouchableOpacity>
                <Text style={[styles.stepTitle, { color: colors.foreground }]}>Check your messages</Text>
                <Text style={[styles.stepSubtitle, { color: colors.mutedForeground }]}>
                  Enter the 6-digit code sent to {phone}
                </Text>
                <View style={styles.otpContainer}>
                  {otp.map((digit, i) => (
                    <TextInput
                      key={i}
                      ref={(r) => { otpRefs.current[i] = r; }}
                      style={[styles.otpBox, {
                        backgroundColor: colors.card,
                        borderColor: digit ? colors.primary : colors.border,
                        color: colors.foreground,
                      }]}
                      value={digit}
                      onChangeText={(t) => handleOTPChange(t, i)}
                      onKeyPress={({ nativeEvent }) => handleOTPKeyPress(nativeEvent.key, i)}
                      keyboardType="number-pad"
                      maxLength={1}
                      textAlign="center"
                      autoFocus={i === 0}
                    />
                  ))}
                </View>
                {error ? <Text style={[styles.errorText, { color: colors.destructive }]}>{error}</Text> : null}
                {isLoading && (
                  <View style={styles.loadingRow}>
                    <ActivityIndicator color={colors.primary} />
                    <Text style={[styles.loadingText, { color: colors.mutedForeground }]}>Verifying...</Text>
                  </View>
                )}
                <TouchableOpacity onPress={sendOTP} style={styles.resendBtn} disabled={isLoading}>
                  <Text style={[styles.resendText, { color: colors.primary }]}>Resend code</Text>
                </TouchableOpacity>
              </View>
            )}

            {/* ── Success ── */}
            {step === "success" && (
              <View style={styles.successArea}>
                <LinearGradient colors={[colors.success, colors.accent]} style={styles.successCircle}>
                  <Ionicons name="checkmark" size={48} color="#fff" />
                </LinearGradient>
                <Text style={[styles.successText, { color: colors.foreground }]}>
                  {chosenMode === "local" ? "You're all set!" : "Account verified!"}
                </Text>
                <Text style={[styles.successSub, { color: colors.mutedForeground }]}>
                  {chosenMode === "local"
                    ? "Your data stays private on this device."
                    : "Cloud sync is enabled. Your data is backed up securely."}
                </Text>
              </View>
            )}

          </ScrollView>
        </KeyboardAvoidingView>
      </LinearGradient>
    </TouchableWithoutFeedback>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  kav: { flex: 1 },
  scroll: { flexGrow: 1, paddingHorizontal: 24, justifyContent: "center", gap: 36, paddingVertical: 24 },
  logoArea: { alignItems: "center", gap: 14 },
  logoCircle: { width: 80, height: 80, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  appName: { fontSize: 28, fontFamily: "Inter_700Bold" },
  tagline: { fontSize: 14, fontFamily: "Inter_400Regular" },
  formArea: { gap: 20 },
  stepTitle: { fontSize: 24, fontFamily: "Inter_700Bold" },
  stepSubtitle: { fontSize: 14, fontFamily: "Inter_400Regular", lineHeight: 21, marginTop: -8 },
  modeCard: { borderRadius: 20, overflow: "hidden" },
  modeGrad: { flexDirection: "row", gap: 14, padding: 18 },
  modeIcon: { width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center" },
  modeTitle: { fontSize: 17, fontFamily: "Inter_700Bold", marginBottom: 4 },
  modeSubtitle: { fontSize: 12, fontFamily: "Inter_400Regular", lineHeight: 18, marginBottom: 10 },
  modeBullets: { gap: 4 },
  modeBulletRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  modeBulletText: { fontSize: 12, fontFamily: "Inter_400Regular" },
  privacyNote: { fontSize: 12, fontFamily: "Inter_400Regular", textAlign: "center" },
  pinDots: { flexDirection: "row", justifyContent: "center", gap: 14, marginVertical: 8 },
  pinDot: { width: 18, height: 18, borderRadius: 9, borderWidth: 2 },
  numPad: { flexDirection: "row", flexWrap: "wrap", gap: 12, justifyContent: "center", marginTop: 8 },
  numKey: { width: 80, height: 72, borderRadius: 16, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  numKeyText: { fontSize: 24, fontFamily: "Inter_600SemiBold" },
  skipBtn: { alignItems: "center", paddingTop: 4 },
  skipText: { fontSize: 13, fontFamily: "Inter_400Regular" },
  inputWrapper: { flexDirection: "row", alignItems: "center", borderWidth: 1.5, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 14, gap: 12 },
  countryCode: { fontSize: 16, fontFamily: "Inter_600SemiBold" },
  phoneInput: { flex: 1, fontSize: 18, fontFamily: "Inter_500Medium" },
  otpContainer: { flexDirection: "row", gap: 10, justifyContent: "center" },
  otpBox: { width: 48, height: 56, borderWidth: 1.5, borderRadius: 12, fontSize: 22, fontFamily: "Inter_700Bold" },
  errorText: { fontSize: 13, fontFamily: "Inter_400Regular" },
  primaryBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, paddingVertical: 18, borderRadius: 14 },
  primaryBtnText: { color: "#fff", fontSize: 17, fontFamily: "Inter_600SemiBold" },
  backBtn: { flexDirection: "row", alignItems: "center", gap: 6 },
  backText: { fontSize: 15, fontFamily: "Inter_500Medium" },
  loadingRow: { flexDirection: "row", alignItems: "center", gap: 10, justifyContent: "center" },
  loadingText: { fontSize: 14, fontFamily: "Inter_400Regular" },
  resendBtn: { alignItems: "center", paddingVertical: 4 },
  resendText: { fontSize: 14, fontFamily: "Inter_500Medium" },
  successArea: { alignItems: "center", gap: 20 },
  successCircle: { width: 100, height: 100, borderRadius: 50, alignItems: "center", justifyContent: "center" },
  successText: { fontSize: 28, fontFamily: "Inter_700Bold" },
  successSub: { fontSize: 15, fontFamily: "Inter_400Regular", textAlign: "center", lineHeight: 22 },
});
