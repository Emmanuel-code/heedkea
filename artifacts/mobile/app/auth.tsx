import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { LinearGradient } from "expo-linear-gradient";
import React, { useEffect, useRef, useState } from "react";
import * as Linking from "expo-linking";
import {
  ActivityIndicator,
  Image,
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
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors } from "@/hooks/useColors";
import { useApp, AuthMode } from "@/context/AppContext";
import { supabase, isSupabaseConfigured } from "@/lib/supabase";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { isWeakPin } from "@/lib/clinical";
import {
  normalizeEmail, validateEmail, validatePasswordPair,
  mapEmailAuthError, signUpOutcome,
} from "@/lib/emailAuth";

type Step = "choose" | "pin_setup" | "pin_confirm" | "phone" | "otp" | "email" | "email_confirm" | "forgot" | "reset_sent" | "reset_password" | "success";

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
  const { width } = useWindowDimensions();
  // 360-wide phones get tighter spacing so cards/keypad/OTP fit comfortably.
  const compact = width <= 380;
  const { setAuthenticated, setPhoneNumber, setAuthMode, setPin, completeAccountSignIn, passwordResetPending, clearPasswordReset, authLinkError, clearAuthLinkError } = useApp();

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
  const [notice, setNotice] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [emailMode, setEmailMode] = useState<"sign_in" | "sign_up">("sign_in");
  const [needsConfirmResend, setNeedsConfirmResend] = useState(false);
  const otpRefs = useRef<(TextInput | null)[]>([]);
  const scrollRef = useRef<ScrollView>(null);
  const [resendCooldown, setResendCooldown] = useState(0);

  // Every step starts at the top; passwords never carry across steps.
  useEffect(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
    if (step !== "email") { setPassword(""); setConfirmPassword(""); }
  }, [step]);

  // First-time users default to Create account, returning to Sign in.
  useEffect(() => {
    AsyncStorage.getItem("cloudUserId")
      .then((id) => { if (!id) setEmailMode("sign_up"); })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = setTimeout(() => setResendCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [resendCooldown]);

  const formatPhone = (text: string) => {
    const digits = text.replace(/\D/g, "");
    if (digits.length <= 3) return digits;
    if (digits.length <= 6) return `(${digits.slice(0, 3)}) ${digits.slice(3)}`;
    return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6, 10)}`;
  };

  const chooseMode = (mode: AuthMode) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    clearAuthLinkError();
    setError(""); setNotice("");
    setChosenMode(mode);
    setAuthMode(mode);
    if (mode === "local") {
      setStep("pin_setup");
    } else {
      setStep("email");
    }
  };

  const choosePhone = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    clearAuthLinkError();
    setError(""); setNotice("");
    setChosenMode("account");
    setAuthMode("account");
    setStep("phone");
  };

  // Recovery deep link: land straight on the new-password form.
  useEffect(() => {
    if (passwordResetPending) {
      setChosenMode("account");
      setStep("reset_password");
    }
  }, [passwordResetPending]);

  // Expired/invalid email link: show the honest error on this screen.
  useEffect(() => {
    if (authLinkError) setError(authLinkError);
  }, [authLinkError]);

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
    if (digits.length < 7 || countryCode.replace(/\D/g, "").length + digits.length > 15) {
      setError("Please enter a valid phone number for the selected country code");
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
      setOtp(["", "", "", "", "", ""]);
      setResendCooldown(30);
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
        // Same completion as email: preserve first-account local data,
        // restore cloud NOW (not only on next cold start), mark signed in.
        await completeAccountSignIn(data.user.id);
      }
      setStep("success");
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch {
      setError("Verification failed. Check your connection.");
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    }
    setIsLoading(false);
  };

  /* ─── Email + password flow via Supabase ─── */
  const authRedirectUrl = () => Linking.createURL("auth-callback");

  const finishAccountAuth = async (userId: string) => {
    await completeAccountSignIn(userId);
    setStep("success");
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  const submitEmail = async () => {
    const cleanEmail = normalizeEmail(email);
    const emailError = validateEmail(cleanEmail);
    if (emailError) { setError(emailError); return; }
    if (emailMode === "sign_up") {
      const pwError = validatePasswordPair(password, confirmPassword);
      if (pwError) { setError(pwError); return; }
    } else if (!password) {
      setError("Enter your password.");
      return;
    }
    setIsLoading(true); setError(""); setNotice(""); setNeedsConfirmResend(false);
    try {
      if (emailMode === "sign_up") {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: { emailRedirectTo: authRedirectUrl() },
        });
        if (signUpError) {
          const mapped = mapEmailAuthError(signUpError, "sign_up");
          setError(mapped.message);
          if (mapped.code === "already_registered") setEmailMode("sign_in");
          return;
        }
        const outcome = signUpOutcome(data);
        if (outcome === "session" && data.user?.id) {
          await finishAccountAuth(data.user.id);
        } else if (outcome === "already_registered") {
          setEmailMode("sign_in");
          setError("An account with this email already exists. Sign in instead — or use “Forgot password?” if you can't remember the password.");
        } else {
          // Confirmation ON: account created, NOT signed in yet.
          setStep("email_confirm");
        }
      } else {
        const { data, error: signInError } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (signInError) {
          const mapped = mapEmailAuthError(signInError, "sign_in");
          setError(mapped.message);
          if (mapped.code === "unconfirmed") setNeedsConfirmResend(true);
          return;
        }
        if (data.user?.id) await finishAccountAuth(data.user.id);
        else setError("Sign-in didn't complete. Check your connection and try again.");
      }
    } catch (e: any) {
      setError(mapEmailAuthError(e, emailMode === "sign_up" ? "sign_up" : "sign_in").message);
    } finally {
      setIsLoading(false);
    }
  };

  const resendConfirmation = async () => {
    const cleanEmail = normalizeEmail(email);
    const emailError = validateEmail(cleanEmail);
    if (emailError) { setError(emailError); return; }
    setIsLoading(true); setError(""); setNotice("");
    try {
      const { error: resendError } = await supabase.auth.resend({
        type: "signup",
        email: cleanEmail,
        options: { emailRedirectTo: authRedirectUrl() },
      });
      if (resendError) {
        setError(mapEmailAuthError(resendError, "resend").message);
        return;
      }
      setNotice(`Confirmation link sent to ${cleanEmail}. Open it, then come back and sign in. Check spam/junk if it doesn't arrive in a few minutes.`);
      setNeedsConfirmResend(false);
    } catch (e: any) {
      setError(mapEmailAuthError(e, "resend").message);
    } finally {
      setIsLoading(false);
    }
  };

  const sendPasswordReset = async () => {
    const cleanEmail = normalizeEmail(email);
    const emailError = validateEmail(cleanEmail);
    if (emailError) { setError(emailError); return; }
    setIsLoading(true); setError(""); setNotice("");
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
        redirectTo: authRedirectUrl(),
      });
      if (resetError) {
        const mapped = mapEmailAuthError(resetError, "reset");
        // Rate-limit / offline / provider-off are real failures worth
        // showing; anything else stays neutral so this screen never
        // reveals whether an account exists for an address.
        if (["rate_limit", "network", "provider_disabled"].includes(mapped.code)) {
          setError(mapped.message);
          return;
        }
      }
      setStep("reset_sent");
    } catch (e: any) {
      const mapped = mapEmailAuthError(e, "reset");
      if (mapped.code === "network") setError(mapped.message);
      else setStep("reset_sent");
    } finally {
      setIsLoading(false);
    }
  };

  const submitNewPassword = async () => {
    const pwError = validatePasswordPair(password, confirmPassword);
    if (pwError) { setError(pwError); return; }
    setIsLoading(true); setError("");
    try {
      const { data, error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) {
        setError(mapEmailAuthError(updateError, "update_password").message);
        return;
      }
      const userId = data.user?.id;
      clearPasswordReset();
      setPassword(""); setConfirmPassword("");
      if (userId) await finishAccountAuth(userId);
      else { setStep("email"); setNotice("Password updated. Sign in with your new password."); }
    } catch (e: any) {
      setError(mapEmailAuthError(e, "update_password").message);
    } finally {
      setIsLoading(false);
    }
  };

  const cancelPasswordReset = async () => {
    // The recovery link created a live session; cancelling signs it out
    // rather than leaving the phone signed in via the link alone.
    clearPasswordReset();
    clearAuthLinkError();
    setPassword(""); setConfirmPassword(""); setError("");
    await supabase.auth.signOut().catch(() => { });
    setStep("choose");
  };


  return (
    <>
    <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
      <LinearGradient
        colors={[colors.gradientStart + "15", colors.background, colors.background]}
        style={[styles.container, { paddingTop: insets.top, paddingBottom: insets.bottom }]}
      >
        <KeyboardAvoidingView style={styles.kav} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <ScrollView
            ref={scrollRef}
            contentContainerStyle={[styles.scroll, compact && styles.scrollCompact]}
            keyboardShouldPersistTaps="handled"
          >

            {/* Logo */}
            <View style={[styles.logoArea, compact && styles.logoAreaCompact]}>
              <Image
                source={require("../assets/images/icon.png")}
                style={[styles.logoImage, compact && styles.logoImageCompact]}
                resizeMode="contain"
                accessibilityLabel="HEEDKEA logo"
              />
              <Text style={[styles.appName, compact && styles.appNameCompact, { color: colors.foreground }]}>HEEDKEA</Text>
              <Text style={[styles.tagline, { color: colors.mutedForeground }]}>Track. Notice. Stay Prepared.</Text>
            </View>

            {/* ── Choose mode ── */}
            {step === "choose" && (
              <View style={[styles.formArea, compact && styles.formAreaCompact]}>
                <Text style={[styles.stepTitle, compact && styles.stepTitleCompact, { color: colors.foreground }]}>How do you want to use HEEDKEA?</Text>
                <Text style={[styles.stepSubtitle, { color: colors.mutedForeground }]}>
                  Your health data is private. Choose what works best for you.
                </Text>

                {!isSupabaseConfigured && (
                  <Text style={[styles.errorText, { color: colors.destructive }]}>
                    Accounts are not available in this build yet — use “Keep it private” below. Your data stays on this phone and you can add an account later.
                  </Text>
                )}
                <TouchableOpacity
                  style={[styles.modeCard, { backgroundColor: colors.card, borderColor: colors.accent, borderWidth: 2, opacity: isSupabaseConfigured ? 1 : 0.5 }]}
                  onPress={() => isSupabaseConfigured && chooseMode("account")} activeOpacity={0.85}
                  disabled={!isSupabaseConfigured}
                  accessibilityLabel="Use an email account with cloud sync"
                  accessibilityRole="button"
                >
                  <LinearGradient colors={[colors.accent + "15", "transparent"]} style={[styles.modeGrad, compact && styles.modeGradCompact]}>
                    <View style={[styles.modeIcon, { backgroundColor: colors.accent + "20" }]}>
                      <Ionicons name="mail" size={28} color={colors.accent} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.modeTitle, { color: colors.foreground }]}>Email account · Recommended</Text>
                      <Text style={[styles.modeSubtitle, { color: colors.mutedForeground }]}>
                        Sign up or sign in with email and password. Your records sync to the cloud, so a new phone restores your readings, medications, caregivers and profile.
                      </Text>
                      <View style={styles.modeBullets}>
                        {["Cloud backup of your records", "Sign in on another device", "Automatic caregiver alerts"].map((b) => (
                          <View key={b} style={styles.modeBulletRow}>
                            <Ionicons name="checkmark-circle" size={14} color={colors.accent} />
                            <Text style={[styles.modeBulletText, { color: colors.mutedForeground }]}>{b}</Text>
                          </View>
                        ))}
                      </View>
                    </View>
                  </LinearGradient>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.modeCard, { backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1.5, opacity: isSupabaseConfigured ? 1 : 0.5 }]}
                  onPress={() => isSupabaseConfigured && choosePhone()} activeOpacity={0.85}
                  disabled={!isSupabaseConfigured}
                  accessibilityLabel="Use a phone number account with cloud sync"
                  accessibilityRole="button"
                >
                  <View style={[styles.modeGrad, compact && styles.modeGradCompact]}>
                    <View style={[styles.modeIcon, { backgroundColor: colors.muted }]}>
                      <Ionicons name="call" size={26} color={colors.foreground} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.modeTitle, { color: colors.foreground }]}>Phone number</Text>
                      <Text style={[styles.modeSubtitle, { color: colors.mutedForeground }]}>
                        Same cloud account, verified with an SMS code instead of a password. Your PIN stays per-phone either way: set a new one on a new phone.
                      </Text>
                    </View>
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.modeCard, { backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1.5 }]}
                  onPress={() => chooseMode("local")} activeOpacity={0.85}
                >
                  <LinearGradient colors={[colors.primary + "15", "transparent"]} style={[styles.modeGrad, compact && styles.modeGradCompact]}>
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

                {error ? <Text style={[styles.errorText, { color: colors.destructive }]}>{error}</Text> : null}

                <Text style={[styles.privacyNote, { color: colors.mutedForeground }]}>
                  🔒 Your data is never sold or shared with advertisers.
                </Text>
              </View>
            )}

            {/* ── PIN setup ── */}
            {(step === "pin_setup" || step === "pin_confirm") && (
              <View style={[styles.formArea, compact && styles.formAreaCompact]}>
                <TouchableOpacity onPress={() => { setStep("choose"); setPinState(""); setPinConfirm(""); setError(""); }} style={styles.backBtn} accessibilityRole="button" accessibilityLabel="Back to sign-in choices">
                  <Ionicons name="arrow-back" size={20} color={colors.primary} />
                  <Text style={[styles.backText, { color: colors.primary }]}>Back</Text>
                </TouchableOpacity>
                <Text style={[styles.stepTitle, compact && styles.stepTitleCompact, { color: colors.foreground }]}>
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
                  <TouchableOpacity onPress={skipPin} style={styles.skipBtn} accessibilityRole="button" accessibilityLabel="Skip PIN setup, no lock">
                    <Text style={[styles.skipText, { color: colors.mutedForeground }]}>Skip — no lock (set a PIN later in Settings)</Text>
                  </TouchableOpacity>
                )}
              </View>
            )}

            {/* ── Phone entry ── */}
            {step === "phone" && (
              <View style={[styles.formArea, compact && styles.formAreaCompact]}>
                <TouchableOpacity onPress={() => setStep("choose")} style={styles.backBtn} accessibilityRole="button" accessibilityLabel="Back to sign-in choices">
                  <Ionicons name="arrow-back" size={20} color={colors.primary} />
                  <Text style={[styles.backText, { color: colors.primary }]}>Back</Text>
                </TouchableOpacity>
                <Text style={[styles.stepTitle, compact && styles.stepTitleCompact, { color: colors.foreground }]}>Enter your phone</Text>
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
              <View style={[styles.formArea, compact && styles.formAreaCompact]}>
                <TouchableOpacity onPress={() => { setStep("phone"); setOtp(["", "", "", "", "", ""]); }} style={styles.backBtn} accessibilityRole="button" accessibilityLabel="Back to phone entry">
                  <Ionicons name="arrow-back" size={20} color={colors.primary} />
                  <Text style={[styles.backText, { color: colors.primary }]}>Back</Text>
                </TouchableOpacity>
                <Text style={[styles.stepTitle, compact && styles.stepTitleCompact, { color: colors.foreground }]}>Check your messages</Text>
                <Text style={[styles.stepSubtitle, { color: colors.mutedForeground }]}>
                  Enter the 6-digit code sent to {countryCode} {phone.replace(/\D/g, "").replace(/^0+/, "")}. Codes expire after a few minutes.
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
                <TouchableOpacity onPress={sendOTP} style={styles.resendBtn} disabled={isLoading || resendCooldown > 0} accessibilityRole="button">
                  <Text style={[styles.resendText, { color: resendCooldown > 0 ? colors.mutedForeground : colors.primary }]}>
                    {resendCooldown > 0 ? `Resend code in ${resendCooldown}s` : "Resend code"}
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            {/* ── Email + password ── */}
            {step === "email" && (
              <View style={[styles.formArea, compact && styles.formAreaCompact]}>
                <TouchableOpacity onPress={() => { setStep("choose"); setError(""); setNotice(""); }} style={styles.backBtn} accessibilityLabel="Back to sign-in choices" accessibilityRole="button">
                  <Ionicons name="arrow-back" size={20} color={colors.primary} />
                  <Text style={[styles.backText, { color: colors.primary }]}>Back</Text>
                </TouchableOpacity>
                <Text style={[styles.stepTitle, compact && styles.stepTitleCompact, { color: colors.foreground }]}>
                  {emailMode === "sign_in" ? "Sign in with email" : "Create your account"}
                </Text>
                <Text style={[styles.stepSubtitle, { color: colors.mutedForeground }]}>
                  {emailMode === "sign_in"
                    ? "Welcome back. Signing in restores your synced readings, medications, caregivers and profile."
                    : "One account for cloud backup and automatic caregiver alerts. We may email you a confirmation link first."}
                </Text>

                <View style={[styles.segment, { backgroundColor: colors.muted }]}>
                  {(["sign_in", "sign_up"] as const).map((m) => (
                    <TouchableOpacity
                      key={m}
                      style={[styles.segmentBtn, emailMode === m && { backgroundColor: colors.card }]}
                      onPress={() => { setEmailMode(m); setError(""); setNotice(""); setNeedsConfirmResend(false); }}
                      accessibilityLabel={m === "sign_in" ? "Sign in" : "Create account"}
                      accessibilityRole="button"
                      accessibilityState={{ selected: emailMode === m }}
                    >
                      <Text style={[styles.segmentText, { color: emailMode === m ? colors.foreground : colors.mutedForeground }]}>
                        {m === "sign_in" ? "Sign in" : "Create account"}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <View style={[styles.inputWrapper, { borderColor: colors.border, backgroundColor: colors.card }]}>
                  <Ionicons name="mail-outline" size={20} color={colors.mutedForeground} />
                  <TextInput
                    style={[styles.textInput, { color: colors.foreground }]}
                    placeholder="Email address"
                    placeholderTextColor={colors.mutedForeground}
                    value={email}
                    onChangeText={(t) => { setEmail(t); setError(""); }}
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoComplete="email"
                    textContentType="emailAddress"
                    returnKeyType="next"
                    accessibilityLabel="Email address"
                  />
                </View>

                <View style={[styles.inputWrapper, { borderColor: colors.border, backgroundColor: colors.card }]}>
                  <Ionicons name="lock-closed-outline" size={20} color={colors.mutedForeground} />
                  <TextInput
                    style={[styles.textInput, { color: colors.foreground }]}
                    placeholder={emailMode === "sign_up" ? "Password (8+ chars, letter + number)" : "Password"}
                    placeholderTextColor={colors.mutedForeground}
                    value={password}
                    onChangeText={(t) => { setPassword(t); setError(""); }}
                    secureTextEntry={!showPassword}
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoComplete={emailMode === "sign_up" ? "new-password" : "current-password"}
                    textContentType={emailMode === "sign_up" ? "newPassword" : "password"}
                    returnKeyType={emailMode === "sign_up" ? "next" : "done"}
                    onSubmitEditing={emailMode === "sign_in" ? submitEmail : undefined}
                    accessibilityLabel="Password"
                  />
                  <TouchableOpacity
                    onPress={() => setShowPassword((v) => !v)}
                    style={styles.eyeBtn}
                    accessibilityLabel={showPassword ? "Hide password" : "Show password"}
                    accessibilityRole="button"
                  >
                    <Ionicons name={showPassword ? "eye-off-outline" : "eye-outline"} size={22} color={colors.mutedForeground} />
                  </TouchableOpacity>
                </View>

                {emailMode === "sign_up" && (
                  <View style={[styles.inputWrapper, { borderColor: colors.border, backgroundColor: colors.card }]}>
                    <Ionicons name="lock-closed-outline" size={20} color={colors.mutedForeground} />
                    <TextInput
                      style={[styles.textInput, { color: colors.foreground }]}
                      placeholder="Confirm password"
                      placeholderTextColor={colors.mutedForeground}
                      value={confirmPassword}
                      onChangeText={(t) => { setConfirmPassword(t); setError(""); }}
                      secureTextEntry={!showPassword}
                      autoCapitalize="none"
                      autoCorrect={false}
                      autoComplete="new-password"
                      textContentType="newPassword"
                      returnKeyType="done"
                      onSubmitEditing={submitEmail}
                      accessibilityLabel="Confirm password"
                    />
                  </View>
                )}

                {error ? <Text style={[styles.errorText, { color: colors.destructive }]}>{error}</Text> : null}
                {notice ? <Text style={[styles.noticeText, { color: colors.success }]}>{notice}</Text> : null}

                <TouchableOpacity
                  style={[styles.primaryBtn, { backgroundColor: colors.primary, opacity: isLoading ? 0.7 : 1 }]}
                  onPress={submitEmail} disabled={isLoading} activeOpacity={0.85}
                  accessibilityLabel={emailMode === "sign_in" ? "Sign in" : "Create account"}
                  accessibilityRole="button"
                >
                  {isLoading
                    ? <ActivityIndicator color="#fff" />
                    : <><Text style={styles.primaryBtnText}>{emailMode === "sign_in" ? "Sign in" : "Create account"}</Text><Ionicons name="arrow-forward" size={20} color="#fff" /></>
                  }
                </TouchableOpacity>

                {needsConfirmResend && (
                  <TouchableOpacity onPress={resendConfirmation} style={styles.resendBtn} disabled={isLoading} accessibilityRole="button">
                    <Text style={[styles.resendText, { color: colors.primary }]}>Resend confirmation email</Text>
                  </TouchableOpacity>
                )}
                {emailMode === "sign_in" && (
                  <TouchableOpacity
                    onPress={() => { setStep("forgot"); setError(""); setNotice(""); }}
                    style={styles.resendBtn} accessibilityRole="button"
                  >
                    <Text style={[styles.resendText, { color: colors.primary }]}>Forgot password?</Text>
                  </TouchableOpacity>
                )}
              </View>
            )}

            {/* ── Confirm email (account created, not signed in) ── */}
            {step === "email_confirm" && (
              <View style={[styles.formArea, compact && styles.formAreaCompact]}>
                <View style={[styles.successCircle, { backgroundColor: colors.accent + "20", alignSelf: "center" }]}>
                  <Ionicons name="mail-unread-outline" size={44} color={colors.accent} />
                </View>
                <Text style={[styles.stepTitle, { color: colors.foreground, textAlign: "center" }]}>Check your inbox</Text>
                <Text style={[styles.stepSubtitle, { color: colors.mutedForeground, textAlign: "center" }]}>
                  We sent a confirmation link to {normalizeEmail(email)}. Open it to activate your account, then come back and sign in. You're not signed in yet. Check spam/junk if it doesn't arrive in a few minutes.
                </Text>
                {error ? <Text style={[styles.errorText, { color: colors.destructive }]}>{error}</Text> : null}
                {notice ? <Text style={[styles.noticeText, { color: colors.success }]}>{notice}</Text> : null}
                <TouchableOpacity
                  style={[styles.primaryBtn, { backgroundColor: colors.primary }]}
                  onPress={() => { setEmailMode("sign_in"); setStep("email"); setError(""); setNotice(""); }}
                  activeOpacity={0.85} accessibilityRole="button"
                >
                  <Text style={styles.primaryBtnText}>I've confirmed — sign in</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={resendConfirmation} style={styles.resendBtn} disabled={isLoading} accessibilityRole="button">
                  <Text style={[styles.resendText, { color: colors.primary }]}>{isLoading ? "Sending…" : "Resend confirmation email"}</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => { setStep("choose"); setError(""); setNotice(""); }} style={styles.resendBtn} accessibilityRole="button">
                  <Text style={[styles.resendText, { color: colors.mutedForeground }]}>Use another way</Text>
                </TouchableOpacity>
              </View>
            )}

            {/* ── Forgot password ── */}
            {step === "forgot" && (
              <View style={[styles.formArea, compact && styles.formAreaCompact]}>
                <TouchableOpacity onPress={() => { setStep("email"); setError(""); }} style={styles.backBtn} accessibilityRole="button">
                  <Ionicons name="arrow-back" size={20} color={colors.primary} />
                  <Text style={[styles.backText, { color: colors.primary }]}>Back</Text>
                </TouchableOpacity>
                <Text style={[styles.stepTitle, compact && styles.stepTitleCompact, { color: colors.foreground }]}>Forgot password?</Text>
                <Text style={[styles.stepSubtitle, { color: colors.mutedForeground }]}>
                  Enter your account email and we'll send a link to set a new password.
                </Text>
                <View style={[styles.inputWrapper, { borderColor: colors.border, backgroundColor: colors.card }]}>
                  <Ionicons name="mail-outline" size={20} color={colors.mutedForeground} />
                  <TextInput
                    style={[styles.textInput, { color: colors.foreground }]}
                    placeholder="Email address"
                    placeholderTextColor={colors.mutedForeground}
                    value={email}
                    onChangeText={(t) => { setEmail(t); setError(""); }}
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoComplete="email"
                    textContentType="emailAddress"
                    returnKeyType="done"
                    onSubmitEditing={sendPasswordReset}
                    accessibilityLabel="Email address"
                  />
                </View>
                {error ? <Text style={[styles.errorText, { color: colors.destructive }]}>{error}</Text> : null}
                <TouchableOpacity
                  style={[styles.primaryBtn, { backgroundColor: colors.primary, opacity: isLoading ? 0.7 : 1 }]}
                  onPress={sendPasswordReset} disabled={isLoading} activeOpacity={0.85} accessibilityRole="button"
                >
                  {isLoading
                    ? <ActivityIndicator color="#fff" />
                    : <><Text style={styles.primaryBtnText}>Send reset link</Text><Ionicons name="arrow-forward" size={20} color="#fff" /></>
                  }
                </TouchableOpacity>
              </View>
            )}

            {/* ── Reset link sent (neutral wording) ── */}
            {step === "reset_sent" && (
              <View style={[styles.formArea, compact && styles.formAreaCompact]}>
                <View style={[styles.successCircle, { backgroundColor: colors.accent + "20", alignSelf: "center" }]}>
                  <Ionicons name="mail-unread-outline" size={44} color={colors.accent} />
                </View>
                <Text style={[styles.stepTitle, { color: colors.foreground, textAlign: "center" }]}>Check your inbox</Text>
                <Text style={[styles.stepSubtitle, { color: colors.mutedForeground, textAlign: "center" }]}>
                  If an account exists for {normalizeEmail(email)}, a password reset link is on its way. Open the newest email and tap the link — it brings you back here to set a new password. Check spam/junk too.
                </Text>
                <TouchableOpacity
                  style={[styles.primaryBtn, { backgroundColor: colors.primary }]}
                  onPress={() => { setEmailMode("sign_in"); setStep("email"); setError(""); }}
                  activeOpacity={0.85} accessibilityRole="button"
                >
                  <Text style={styles.primaryBtnText}>Back to sign in</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={sendPasswordReset} style={styles.resendBtn} disabled={isLoading} accessibilityRole="button">
                  <Text style={[styles.resendText, { color: colors.primary }]}>{isLoading ? "Sending…" : "Resend reset link"}</Text>
                </TouchableOpacity>
              </View>
            )}

            {/* ── Set new password (recovery deep link) ── */}
            {step === "reset_password" && (
              <View style={[styles.formArea, compact && styles.formAreaCompact]}>
                <Text style={[styles.stepTitle, compact && styles.stepTitleCompact, { color: colors.foreground }]}>Set a new password</Text>
                <Text style={[styles.stepSubtitle, { color: colors.mutedForeground }]}>
                  Your reset link worked. Choose a new password for your HEEDKEA account — at least 8 characters, with a letter and a number.
                </Text>
                <View style={[styles.inputWrapper, { borderColor: colors.border, backgroundColor: colors.card }]}>
                  <Ionicons name="lock-closed-outline" size={20} color={colors.mutedForeground} />
                  <TextInput
                    style={[styles.textInput, { color: colors.foreground }]}
                    placeholder="New password"
                    placeholderTextColor={colors.mutedForeground}
                    value={password}
                    onChangeText={(t) => { setPassword(t); setError(""); }}
                    secureTextEntry={!showPassword}
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoComplete="new-password"
                    textContentType="newPassword"
                    returnKeyType="next"
                    accessibilityLabel="New password"
                  />
                  <TouchableOpacity
                    onPress={() => setShowPassword((v) => !v)}
                    style={styles.eyeBtn}
                    accessibilityLabel={showPassword ? "Hide password" : "Show password"}
                    accessibilityRole="button"
                  >
                    <Ionicons name={showPassword ? "eye-off-outline" : "eye-outline"} size={22} color={colors.mutedForeground} />
                  </TouchableOpacity>
                </View>
                <View style={[styles.inputWrapper, { borderColor: colors.border, backgroundColor: colors.card }]}>
                  <Ionicons name="lock-closed-outline" size={20} color={colors.mutedForeground} />
                  <TextInput
                    style={[styles.textInput, { color: colors.foreground }]}
                    placeholder="Confirm new password"
                    placeholderTextColor={colors.mutedForeground}
                    value={confirmPassword}
                    onChangeText={(t) => { setConfirmPassword(t); setError(""); }}
                    secureTextEntry={!showPassword}
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoComplete="new-password"
                    textContentType="newPassword"
                    returnKeyType="done"
                    onSubmitEditing={submitNewPassword}
                    accessibilityLabel="Confirm new password"
                  />
                </View>
                {error ? <Text style={[styles.errorText, { color: colors.destructive }]}>{error}</Text> : null}
                <TouchableOpacity
                  style={[styles.primaryBtn, { backgroundColor: colors.primary, opacity: isLoading ? 0.7 : 1 }]}
                  onPress={submitNewPassword} disabled={isLoading} activeOpacity={0.85} accessibilityRole="button"
                >
                  {isLoading
                    ? <ActivityIndicator color="#fff" />
                    : <><Text style={styles.primaryBtnText}>Save new password</Text><Ionicons name="checkmark" size={20} color="#fff" /></>
                  }
                </TouchableOpacity>
                <TouchableOpacity onPress={cancelPasswordReset} style={styles.resendBtn} disabled={isLoading} accessibilityRole="button">
                  <Text style={[styles.resendText, { color: colors.mutedForeground }]}>Cancel — sign out</Text>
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
  scrollCompact: { paddingHorizontal: 20, gap: 24, paddingVertical: 16 },
  logoArea: { alignItems: "center", gap: 14 },
  logoAreaCompact: { gap: 10 },
  logoImage: { width: 80, height: 80, borderRadius: 24 },
  logoImageCompact: { width: 64, height: 64, borderRadius: 20 },
  appName: { fontSize: 28, fontFamily: "Inter_700Bold" },
  appNameCompact: { fontSize: 24 },
  tagline: { fontSize: 14, fontFamily: "Inter_400Regular" },
  formArea: { gap: 20 },
  formAreaCompact: { gap: 16 },
  stepTitle: { fontSize: 24, fontFamily: "Inter_700Bold", flexShrink: 1 },
  stepTitleCompact: { fontSize: 22 },
  stepSubtitle: { fontSize: 14, fontFamily: "Inter_400Regular", lineHeight: 21, marginTop: -8 },
  modeCard: { borderRadius: 20, overflow: "hidden" },
  modeGrad: { flexDirection: "row", gap: 14, padding: 18 },
  modeGradCompact: { gap: 12, padding: 14 },
  modeIcon: { width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center" },
  modeTitle: { fontSize: 17, fontFamily: "Inter_700Bold", marginBottom: 4 },
  modeSubtitle: { fontSize: 14, fontFamily: "Inter_400Regular", lineHeight: 18, marginBottom: 10 },
  modeBullets: { gap: 4 },
  modeBulletRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  modeBulletText: { fontSize: 12, fontFamily: "Inter_400Regular" },
  privacyNote: { fontSize: 12, fontFamily: "Inter_400Regular", textAlign: "center" },
  pinDots: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    alignSelf: "center",
    width: "100%",
    maxWidth: 320,
    gap: 14,
    marginVertical: 8,
  },
  pinDot: { width: 18, height: 18, borderRadius: 9, borderWidth: 2 },
  numPad: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
    justifyContent: "center",
    alignSelf: "center",
    width: "100%",
    maxWidth: 320,
    marginTop: 8,
  },
  numKey: {
    flexGrow: 1,
    flexBasis: "28%",
    maxWidth: 96,
    height: 68,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  numKeyText: { fontSize: 24, fontFamily: "Inter_600SemiBold" },
  skipBtn: { alignItems: "center", justifyContent: "center", minHeight: 48, paddingHorizontal: 16 },
  skipText: { fontSize: 13, fontFamily: "Inter_400Regular" },
  inputWrapper: { flexDirection: "row", alignItems: "center", borderWidth: 1.5, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 14, gap: 12 },
  countryCode: { fontSize: 16, fontFamily: "Inter_600SemiBold" },
  phoneInput: { flex: 1, minWidth: 0, fontSize: 18, fontFamily: "Inter_500Medium" },
  // Six boxes share the row width (360px screen: ~46px each) and never overflow.
  otpContainer: { flexDirection: "row", gap: 8, justifyContent: "center", width: "100%" },
  otpBox: {
    flex: 1,
    minWidth: 0,
    maxWidth: 52,
    height: 56,
    paddingHorizontal: 0,
    borderWidth: 1.5,
    borderRadius: 12,
    fontSize: 22,
    fontFamily: "Inter_700Bold",
  },
  errorText: { fontSize: 13, fontFamily: "Inter_400Regular" },
  primaryBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, paddingVertical: 18, borderRadius: 14 },
  primaryBtnText: { color: "#fff", fontSize: 17, fontFamily: "Inter_600SemiBold" },
  backBtn: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 48, alignSelf: "flex-start", paddingRight: 12 },
  backText: { fontSize: 15, fontFamily: "Inter_500Medium" },
  loadingRow: { flexDirection: "row", alignItems: "center", gap: 10, justifyContent: "center" },
  loadingText: { fontSize: 14, fontFamily: "Inter_400Regular" },
  resendBtn: { alignItems: "center", justifyContent: "center", minHeight: 48 },
  resendText: { fontSize: 14, fontFamily: "Inter_500Medium" },
  textInput: { flex: 1, minWidth: 0, fontSize: 16, fontFamily: "Inter_500Medium", minHeight: 28 },
  eyeBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  noticeText: { fontSize: 13, fontFamily: "Inter_500Medium", lineHeight: 19 },
  segment: { flexDirection: "row", borderRadius: 12, padding: 4, gap: 4 },
  segmentBtn: { flex: 1, minHeight: 48, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  segmentText: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  successArea: { alignItems: "center", gap: 20 },
  successCircle: { width: 100, height: 100, borderRadius: 50, alignItems: "center", justifyContent: "center" },
  successText: { fontSize: 28, fontFamily: "Inter_700Bold" },
  successSub: { fontSize: 15, fontFamily: "Inter_400Regular", textAlign: "center", lineHeight: 22 },
});
