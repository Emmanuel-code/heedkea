import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { LinearGradient } from "expo-linear-gradient";
import React, { useRef, useState } from "react";
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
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
import { isWeakPin } from "@/lib/clinical";
import { countryIsoForDialCode } from "@/lib/emergencyNumber";

type Step = "choose" | "pin_setup" | "pin_confirm" | "phone" | "otp" | "success";

const COUNTRY_CODES = [
  { code: "+1", label: "United States / Canada (+1)" },
  { code: "+233", label: "Ghana (+233)" },
  { code: "+234", label: "Nigeria (+234)" },
  { code: "+44", label: "United Kingdom (+44)" },
  { code: "+254", label: "Kenya (+254)" },
  { code: "+27", label: "South Africa (+27)" },
  { code: "+20", label: "Egypt (+20)" },
  { code: "+212", label: "Morocco (+212)" },
  { code: "+251", label: "Ethiopia (+251)" },
  { code: "+255", label: "Tanzania (+255)" },
  { code: "+256", label: "Uganda (+256)" },
  { code: "+237", label: "Cameroon (+237)" },
  { code: "+225", label: "Côte d'Ivoire (+225)" },
  { code: "+221", label: "Senegal (+221)" },
  { code: "+91", label: "India (+91)" },
  { code: "+82", label: "South Korea (+82)" },
  { code: "+81", label: "Japan (+81)" },
  { code: "+86", label: "China (+86)" },
  { code: "+63", label: "Philippines (+63)" },
  { code: "+62", label: "Indonesia (+62)" },
  { code: "+60", label: "Malaysia (+60)" },
  { code: "+65", label: "Singapore (+65)" },
  { code: "+92", label: "Pakistan (+92)" },
  { code: "+880", label: "Bangladesh (+880)" },
  { code: "+971", label: "UAE (+971)" },
  { code: "+966", label: "Saudi Arabia (+966)" },
  { code: "+49", label: "Germany (+49)" },
  { code: "+33", label: "France (+33)" },
  { code: "+39", label: "Italy (+39)" },
  { code: "+34", label: "Spain (+34)" },
  { code: "+31", label: "Netherlands (+31)" },
  { code: "+46", label: "Sweden (+46)" },
  { code: "+41", label: "Switzerland (+41)" },
  { code: "+61", label: "Australia (+61)" },
  { code: "+64", label: "New Zealand (+64)" },
  { code: "+55", label: "Brazil (+55)" },
  { code: "+52", label: "Mexico (+52)" },
  { code: "+54", label: "Argentina (+54)" },
  { code: "+57", label: "Colombia (+57)" },
];

function detectDefaultCountryCode(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    const tzMap: Record<string, string> = {
      "Africa/Accra": "+233",
      "Africa/Lagos": "+234",
      "Africa/Nairobi": "+254",
      "Africa/Johannesburg": "+27",
      "Africa/Cairo": "+20",
      "Africa/Casablanca": "+212",
      "Africa/Addis_Ababa": "+251",
      "Africa/Dar_es_Salaam": "+255",
      "Africa/Kampala": "+256",
      "Africa/Douala": "+237",
      "Africa/Abidjan": "+225",
      "Africa/Dakar": "+221",
      "Europe/London": "+44",
      "Europe/Berlin": "+49",
      "Europe/Paris": "+33",
      "Europe/Rome": "+39",
      "Europe/Madrid": "+34",
      "Europe/Amsterdam": "+31",
      "Europe/Stockholm": "+46",
      "Europe/Zurich": "+41",
      "Asia/Seoul": "+82",
      "Asia/Tokyo": "+81",
      "Asia/Shanghai": "+86",
      "Asia/Kolkata": "+91",
      "Asia/Calcutta": "+91",
      "Asia/Manila": "+63",
      "Asia/Jakarta": "+62",
      "Asia/Kuala_Lumpur": "+60",
      "Asia/Singapore": "+65",
      "Asia/Karachi": "+92",
      "Asia/Dhaka": "+880",
      "Asia/Dubai": "+971",
      "Asia/Riyadh": "+966",
      "Australia/Sydney": "+61",
      "Australia/Melbourne": "+61",
      "Pacific/Auckland": "+64",
      "America/Sao_Paulo": "+55",
      "America/Mexico_City": "+52",
      "America/Argentina/Buenos_Aires": "+54",
      "America/Bogota": "+57",
    };
    if (tzMap[tz]) return tzMap[tz];
  } catch {}
  return "+1";
}

export default function AuthScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { setAuthenticated, setPhoneNumber, setAuthMode, setPin, setCloudUserId, setSyncEnabled, restoreFromCloud, setEmergencyCountry } = useApp();

  const [step, setStep] = useState<Step>("choose");
  const [chosenMode, setChosenMode] = useState<AuthMode>("local");
  const [phone, setPhone] = useState("");
  const [countryCode, setCountryCode] = useState(detectDefaultCountryCode);
  const [showCountryPicker, setShowCountryPicker] = useState(false);
  const [countrySearch, setCountrySearch] = useState("");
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
        if (isWeakPin(next)) { // same weak-PIN rules everywhere
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          setError("That PIN is too easy to guess. Choose a less obvious 6-digit PIN.");
          setPinState("");
          return;
        }
        setError("");
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        setTimeout(() => setStep("pin_confirm"), 200);
      }
    }
  };

  const handlePinBackspace = (isConfirm: boolean) => {
    if (isConfirm) setPinConfirm((p) => p.slice(0, -1));
    else setPinState((p) => p.slice(0, -1));
  };

  const confirmPin = async (confirmVal: string) => {
    if (confirmVal !== pin) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setError("PINs don't match. Try again.");
      setPinState(""); setPinConfirm("");
      setStep("pin_setup");
      return;
    }
    const ok = await setPin(pin);
    if (!ok) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setError("That PIN could not be set. Choose a less obvious 6-digit PIN and try again.");
      setPinState(""); setPinConfirm("");
      setStep("pin_setup");
      return;
    }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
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
    if (digits.length <= 15) {
      setPhone(countryCode === "+1" ? formatPhone(text) : digits);
      setError("");
    }
  };

  const sendOTP = async () => {
    const digits = phone.replace(/\D/g, "").replace(/^0+/, "");
    if (digits.length < 7) {
      setError("Please enter a valid phone number");
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }
    setIsLoading(true);
    setError("");
    try {
      const intlPhone = `${countryCode}${digits}`;
      const { error: authError } = await supabase.auth.signInWithOtp({ phone: intlPhone });
      if (authError) {
        // Supabase phone auth requires carrier config — fall back gracefully
        const msg = authError.message.toLowerCase();
        if (msg.includes("not enabled") || msg.includes("provider") || msg.includes("unsupported")) {
          setError("Phone sign-in isn't available right now. You can go back and use HEEDKEA on this device without an account, or try again later.");
        } else if (msg.includes("rate") || msg.includes("too many")) {
          setError("Too many attempts. Please wait a few minutes and try again.");
        } else if (msg.includes("invalid") && msg.includes("phone")) {
          setError("That phone number doesn't look right. Check the country code and number, then try again.");
        } else {
          setError("We couldn't send the code. Check your connection and number, then try again.");
        }
        setIsLoading(false);
        return;
      }
      setPhoneNumber(digits);
      // Default the emergency number's country from the signup
      // country code (editable later in Settings).
      const iso = countryIsoForDialCode(countryCode);
      if (iso) setEmergencyCountry(iso);
      setStep("otp");
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e: any) {
      setError("Failed to send code. Check your connection.");
    }
    setIsLoading(false);
  };

  const handleOTPChange = (text: string, index: number) => {
    // Support paste and SMS autofill: distribute all pasted digits across
    // the boxes starting at the focused one.
    const digits = text.replace(/\D/g, "");
    const newOtp = [...otp];
    if (digits.length === 0) {
      newOtp[index] = "";
    } else {
      for (let i = 0; i < digits.length && index + i < 6; i++) {
        newOtp[index + i] = digits[i];
      }
    }
    setOtp(newOtp);
    setError("");
    const nextIndex = Math.min(index + Math.max(digits.length, 0), 5);
    if (digits && nextIndex > index) otpRefs.current[nextIndex]?.focus();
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
      const digits = phone.replace(/\D/g, "").replace(/^0+/, "");
      const intlPhone = `${countryCode}${digits}`;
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
        setAuthMode("account");
        // Phone change: pull readings/meds/caregivers/profile/health events
        // down NOW, not only on next cold start.
        await restoreFromCloud(data.user.id).catch(() => null);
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
    <>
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
              <Text style={[styles.appName, { color: colors.foreground }]}>HEEDKEA</Text>
              <Text style={[styles.tagline, { color: colors.mutedForeground }]}>Track. Notice. Stay Prepared.</Text>
            </View>

            {/* ── Choose mode ── */}
            {step === "choose" && (
              <View style={styles.formArea}>
                <Text style={[styles.stepTitle, { color: colors.foreground }]}>How do you want to use HEEDKEA?</Text>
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
                        No account needed. Your readings stay only on this phone — if the phone is lost or replaced, they are gone unless you export a backup file. Automatic caregiver alerts need an account; without one you press Send yourself.
                      </Text>
                      <View style={styles.modeBullets}>
                        {["No sign-up required", "Core tracking works offline", "Optional PIN lock", "Add cloud sync later"].map((b) => (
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
                        Phone verification creates an account (via Supabase) and syncs your health records to the cloud, so signing in on a new phone restores your readings, medications, caregivers and profile. Your PIN stays per-phone: set a new one there.
                      </Text>
                      <View style={styles.modeBullets}>
                        {["Sign in on another device", "Cloud backup of your records", "Sync when you are online"].map((b) => (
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
                    ? "This 6-digit PIN locks the app on this phone only. It does not carry over to a new phone — there you will set a new PIN. If you forget it, the only reset is signing out and clearing this phone's data, so keep a backup."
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
                        accessibilityLabel={k === "⌫" ? "Delete last digit" : `PIN digit ${k}`}
                        accessibilityRole="button"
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
                  <TouchableOpacity
                    onPress={() => setShowCountryPicker(true)}
                    style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingRight: 8, borderRightWidth: 1, borderRightColor: colors.border }}
                    accessibilityLabel="Select country code"
                    accessibilityRole="button"
                  >
                    <Text style={[styles.countryCode, { color: colors.foreground }]}>{countryCode}</Text>
                    <Ionicons name="chevron-down" size={14} color={colors.mutedForeground} />
                  </TouchableOpacity>
                  <TextInput
                    style={[styles.phoneInput, { color: colors.foreground }]}
                    placeholder={countryCode === "+1" ? "(555) 000-0000" : "Phone number"}
                    placeholderTextColor={colors.mutedForeground}
                    value={phone}
                    onChangeText={handlePhoneChange}
                    keyboardType="phone-pad"
                    autoComplete="tel"
                    textContentType="telephoneNumber"
                    autoFocus
                    maxLength={18}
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
                      maxLength={6}
                      autoComplete="sms-otp"
                      textContentType="oneTimeCode"
                      importantForAutofill="yes"
                      textAlign="center"
                      autoFocus={i === 0}
                      accessibilityLabel={`One-time password code digit ${i + 1}`}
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
                    ? "Your readings stay on this device. AI and caregiver features will ask before sending anything."
                    : "Cloud sync is on. Your records will sync to your account when you are online."}
                </Text>
              </View>
            )}

          </ScrollView>
        </KeyboardAvoidingView>
      </LinearGradient>
    </TouchableWithoutFeedback>

      <Modal visible={showCountryPicker} transparent animationType="slide" presentationStyle="overFullScreen" onRequestClose={() => setShowCountryPicker(false)}>
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end" }}>
          <View style={{ backgroundColor: colors.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, paddingBottom: insets.bottom + 20, maxHeight: "75%" }}>
            <Text style={{ fontSize: 18, fontFamily: "Inter_700Bold", color: colors.foreground, marginBottom: 12 }}>Select Country Code</Text>
            <TextInput
              value={countrySearch}
              onChangeText={setCountrySearch}
              placeholder="Search country or code (e.g. Ghana, +233)"
              placeholderTextColor={colors.mutedForeground}
              style={{ backgroundColor: colors.muted, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, color: colors.foreground, marginBottom: 10, fontSize: 14 }}
            />
            <ScrollView keyboardShouldPersistTaps="handled">
              {COUNTRY_CODES.filter((c) =>
                c.label.toLowerCase().includes(countrySearch.toLowerCase()) ||
                c.code.includes(countrySearch)
              ).map((c) => (
                <TouchableOpacity
                  key={c.code}
                  style={{ paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.border, flexDirection: "row", justifyContent: "space-between" }}
                  onPress={() => {
                    setCountryCode(c.code);
                    setShowCountryPicker(false);
                    setCountrySearch("");
                  }}
                >
                  <Text style={{ fontSize: 15, color: colors.foreground }}>{c.label}</Text>
                  {countryCode === c.code && <Ionicons name="checkmark" size={18} color={colors.primary} />}
                </TouchableOpacity>
              ))}
            </ScrollView>
            <TouchableOpacity
              style={{ marginTop: 12, paddingVertical: 12, alignItems: "center", backgroundColor: colors.muted, borderRadius: 12 }}
              onPress={() => { setShowCountryPicker(false); setCountrySearch(""); }}
            >
              <Text style={{ fontSize: 15, fontFamily: "Inter_600SemiBold", color: colors.foreground }}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </>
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
