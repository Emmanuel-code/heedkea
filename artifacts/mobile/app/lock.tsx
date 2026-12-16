import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import * as LocalAuthentication from "expo-local-authentication";
import { LinearGradient } from "expo-linear-gradient";
import React, { useEffect, useRef, useState } from "react";
import {
  Alert,
  Linking,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors } from "@/hooks/useColors";
import { useApp } from "@/context/AppContext";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { verifyPinDetailed, isWeakPin, lockoutSecondsForAttempt } from "@/lib/clinical";
import { getStoredPin } from "@/lib/pinStorage";

const ATTEMPTS_KEY = "pinAttempts";
const LOCKOUT_UNTIL_KEY = "pinLockoutUntil";

export default function LockScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { unlock, profile, logout, setPin: setContextPin, emergencyNumber } = useApp();
  const [mode, setMode] = useState<"unlock" | "set_new" | "confirm_new">("unlock");
  const [newPin, setNewPin] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [biometricAvail, setBiometricAvail] = useState(false);
  const [attempts, setAttempts] = useState(0);
  const [lockoutSecs, setLockoutSecs] = useState(0);
  const lockoutTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  // Restore persisted lockout — remounting/killing the app must not reset it.
  useEffect(() => {
    (async () => {
      try {
        const [attemptsRaw, untilRaw] = await AsyncStorage.multiGet([ATTEMPTS_KEY, LOCKOUT_UNTIL_KEY]);
        const savedAttempts = Number(attemptsRaw[1]) || 0;
        const until = Number(untilRaw[1]) || 0;
        setAttempts(savedAttempts);
        const remaining = Math.ceil((until - Date.now()) / 1000);
        if (remaining > 0) {
          startLockout(remaining);
          setError(`Too many attempts. Try again in ${remaining}s.`);
        }
      } catch { /* fail closed: PIN entry still requires the correct PIN */ }
    })();
    checkBiometric();
    return () => {
      if (lockoutTimer.current) clearInterval(lockoutTimer.current);
    };
  }, []);

  // ISSUE-003: Start a countdown timer for the given duration
  const startLockout = (secs: number) => {
    setLockoutSecs(secs);
    if (lockoutTimer.current) clearInterval(lockoutTimer.current);
    lockoutTimer.current = setInterval(() => {
      setLockoutSecs((prev) => {
        if (prev <= 1) {
          clearInterval(lockoutTimer.current!);
          lockoutTimer.current = null;
          setError("");
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  };

  const checkBiometric = async () => {
    try {
      // Honour the Settings biometric preference (audit: toggle must gate).
      const pref = await AsyncStorage.getItem("biometricsEnabled").catch(() => null);
      if (pref !== "true") { setBiometricAvail(false); return; }
      const compatible = await LocalAuthentication.hasHardwareAsync();
      const enrolled = await LocalAuthentication.isEnrolledAsync();
      setBiometricAvail(compatible && enrolled);
      if (compatible && enrolled) {
        triggerBiometric();
      }
    } catch {}
  };

  const triggerBiometric = async () => {
    try {
      const result = await LocalAuthentication.authenticateAsync({
        promptMessage: "Unlock HEEDKEA",
        fallbackLabel: "Use PIN",
        cancelLabel: "Cancel",
        disableDeviceFallback: false,
      });
      if (result.success) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        unlock();
      }
    } catch {}
  };

  const handleDigit = (digit: string) => {
    if (lockoutSecs > 0) return;
    if (pin.length >= 6) return;
    const next = pin + digit;
    setPin(next);
    setError("");
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (next.length === 6) {
      setTimeout(() => checkPin(next), 150);
    }
  };

  const handleBackspace = () => {
    if (lockoutSecs > 0) return;
    setPin((p) => p.slice(0, -1));
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  };

  const checkPin = async (entered: string) => {
    if (lockoutSecs > 0) return;
    if (mode === "set_new") {
      if (isWeakPin(entered)) {
        setPin("");
        setError("That PIN is too easy to guess. Choose a less obvious 6-digit PIN.");
        return;
      }
      setNewPin(entered);
      setPin("");
      setMode("confirm_new");
      setError("");
      return;
    }
    if (mode === "confirm_new") {
      if (entered !== newPin) {
        setPin(""); setNewPin(""); setMode("set_new");
        setError("PINs don't match. Choose your new PIN again.");
        return;
      }
      const ok = await setContextPin(entered);
      if (!ok) {
        setPin(""); setNewPin(""); setMode("set_new");
        setError("Your new PIN could not be saved on this device. Please try again.");
        return;
      }
      await AsyncStorage.multiRemove([ATTEMPTS_KEY, LOCKOUT_UNTIL_KEY]).catch(() => { });
      setAttempts(0);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      unlock();
      return;
    }
    const stored = await getStoredPin().catch(() => null);
    if (!stored) {
      // No PIN on THIS device (never set, toggle off, or new phone after
      // cloud restore). Never accept arbitrary digits as a PIN.
      setPin("");
      setError("No PIN is set on this phone, so there is nothing to unlock with a PIN. Your PIN does not carry over from another phone — set a new PIN for this phone in Settings.");
      return;
    }
    const verdict = verifyPinDetailed(entered, stored);
    if (verdict === "ok_must_reset") {
      // Weak PIN, or an older storage format (plaintext/early hash): it was
      // correct, so no lockout — but a new PIN in the current stronger
      // format must be set before entering. The old value is never kept.
      setPin("");
      setMode("set_new");
      setError("Set a new 6-digit PIN for this phone to continue (your old PIN needs a security upgrade, or was too easy to guess).");
      await AsyncStorage.multiRemove([ATTEMPTS_KEY, LOCKOUT_UNTIL_KEY]).catch(() => { });
      setAttempts(0);
    } else if (verdict === "ok") {
      await AsyncStorage.multiRemove([ATTEMPTS_KEY, LOCKOUT_UNTIL_KEY]).catch(() => { });
      setAttempts(0);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      unlock();
    } else {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      const next = attempts + 1;
      setAttempts(next);
      setPin("");
      const lockSecs = lockoutSecondsForAttempt(next);
      const until = lockSecs > 0 ? Date.now() + lockSecs * 1000 : 0;
      await AsyncStorage.multiSet([
        [ATTEMPTS_KEY, String(next)],
        [LOCKOUT_UNTIL_KEY, String(until)],
      ]).catch(() => { });
      if (lockSecs > 0) {
        startLockout(lockSecs);
        setError(`Too many attempts. Try again in ${lockSecs}s.`);
      } else {
        setError(`Incorrect PIN (${next} failed attempt${next === 1 ? "" : "s"})`);
      }
    }
  };

  return (
    <LinearGradient
      colors={[colors.background, colors.background, colors.background]}
      style={[styles.container, { backgroundColor: colors.background, paddingTop: insets.top + 40, paddingBottom: insets.bottom + 20 }]}
    >
      {/* Header */}
      <View style={styles.header}>
        <LinearGradient colors={[colors.gradientStart, colors.gradientEnd]} style={styles.logoCircle}>
          <Ionicons name="lock-closed" size={28} color="#fff" />
        </LinearGradient>
        <Text style={[styles.title, { color: colors.foreground }]}>HEEDKEA is locked</Text>
        <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
          {mode === "set_new"
            ? "Set a new PIN for this phone"
            : mode === "confirm_new"
            ? "Enter the new PIN again"
            : profile.pinEnabled
            ? "Enter your PIN to continue"
            : "No PIN is set on this phone"}
        </Text>
      </View>

      {/* PIN dots */}
      <View style={styles.pinDots} accessibilityLabel={`PIN entry: ${pin.length} of 6 digits entered`}>
        {Array.from({ length: 6 }).map((_, i) => (
          <View
            key={i}
            style={[
              styles.pinDot,
              { backgroundColor: i < pin.length ? colors.primary : "transparent", borderColor: i < pin.length ? colors.primary : colors.border },
            ]}
          />
        ))}
      </View>

      {lockoutSecs > 0 ? (
        <Text style={[styles.errorText, { color: colors.warning }]}>
          Locked for {lockoutSecs}s — too many incorrect attempts
        </Text>
      ) : error ? (
        <Text style={[styles.errorText, { color: colors.destructive }]}>{error}</Text>
      ) : null}

      {/* Numpad — ISSUE-029: accessibilityLabel on each key */}
      <View style={styles.numPad} accessibilityLabel="PIN keypad">
        {["1","2","3","4","5","6","7","8","9"].map((k) => (
          <TouchableOpacity
            key={k}
            style={[styles.numKey, { backgroundColor: lockoutSecs > 0 ? colors.muted : colors.card, borderColor: colors.border }]}
            onPress={() => handleDigit(k)}
            activeOpacity={0.7}
            disabled={lockoutSecs > 0}
            accessibilityLabel={`PIN digit ${k}`}
            accessibilityRole="button"
          >
            <Text style={[styles.numKeyText, { color: lockoutSecs > 0 ? colors.mutedForeground : colors.foreground }]}>{k}</Text>
          </TouchableOpacity>
        ))}

        {/* Bottom row: biometric | 0 | backspace */}
        <TouchableOpacity
          style={[styles.numKey, { backgroundColor: colors.card, borderColor: colors.border }]}
          onPress={biometricAvail ? triggerBiometric : undefined}
          disabled={!biometricAvail || lockoutSecs > 0}
          activeOpacity={biometricAvail ? 0.7 : 1}
          accessibilityLabel="Unlock with biometrics"
          accessibilityRole="button"
        >
          <Ionicons
            name="finger-print"
            size={26}
            color={biometricAvail && lockoutSecs === 0 ? colors.primary : colors.border}
          />
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.numKey, { backgroundColor: lockoutSecs > 0 ? colors.muted : colors.card, borderColor: colors.border }]}
          onPress={() => handleDigit("0")}
          activeOpacity={0.7}
          disabled={lockoutSecs > 0}
          accessibilityLabel="PIN digit 0"
          accessibilityRole="button"
        >
          <Text style={[styles.numKeyText, { color: lockoutSecs > 0 ? colors.mutedForeground : colors.foreground }]}>0</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.numKey, { backgroundColor: colors.card, borderColor: colors.border }]}
          onPress={handleBackspace}
          activeOpacity={0.7}
          accessibilityLabel="Delete last PIN digit"
          accessibilityRole="button"
        >
          <Ionicons name="backspace" size={22} color={colors.mutedForeground} />
        </TouchableOpacity>
      </View>

      {!profile.pinEnabled && mode === "unlock" && (
        <TouchableOpacity
          style={[styles.signOutBtn, { backgroundColor: colors.primary + "15", borderColor: colors.primary }]}
          onPress={unlock}
          accessibilityLabel="Continue without a PIN"
          accessibilityRole="button"
        >
          <Text style={[styles.signOutText, { color: colors.primary }]}>Continue (set a PIN in Settings)</Text>
        </TouchableOpacity>
      )}

      <TouchableOpacity
        style={[styles.signOutBtn, { backgroundColor: colors.destructive, borderColor: colors.destructive, minHeight: 52 }]}
        onPress={() => { void Linking.openURL(`tel:${emergencyNumber}`).catch(() => {}); }}
        accessibilityLabel={`Call emergency number ${emergencyNumber}`}
        accessibilityRole="button"
      >
        <Ionicons name="call" size={18} color="#fff" />
        <Text style={[styles.signOutText, { color: "#fff" }]}>Emergency? Call {emergencyNumber}</Text>
      </TouchableOpacity>

      {mode === "unlock" && profile.pinEnabled && (
        <TouchableOpacity
          style={[styles.signOutBtn, { backgroundColor: colors.destructive + "15", borderColor: colors.destructive, minHeight: 48 }]}
          onPress={() => Alert.alert(
            "Forgot your PIN?",
            "Signing out erases HEEDKEA data from this phone. Cloud-synced data comes back when you sign in again; local-only data that was never backed up will be lost.",
            [
              { text: "Cancel", style: "cancel" },
              { text: "Sign out & clear", style: "destructive", onPress: () => { void logout(); } },
            ],
          )}
          accessibilityLabel="Forgot PIN, sign out and clear data"
          accessibilityRole="button"
        >
          <Ionicons name="log-out" size={16} color={colors.destructive} />
          <Text style={[styles.signOutText, { color: colors.destructive }]}>Forgot PIN? Sign out & clear data</Text>
        </TouchableOpacity>
      )}
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: "center", gap: 28 },
  header: { alignItems: "center", gap: 14 },
  logoCircle: { width: 72, height: 72, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 22, fontFamily: "Inter_700Bold" },
  subtitle: { fontSize: 14, fontFamily: "Inter_400Regular" },
  pinDots: { flexDirection: "row", gap: 16 },
  pinDot: { width: 18, height: 18, borderRadius: 9, borderWidth: 2 },
  errorText: { fontSize: 13, fontFamily: "Inter_500Medium", textAlign: "center", paddingHorizontal: 20 },
  numPad: { flexDirection: "row", flexWrap: "wrap", gap: 14, justifyContent: "center", width: 290 },
  numKey: {
    width: 80, height: 72, borderRadius: 18, borderWidth: 1,
    alignItems: "center", justifyContent: "center",
  },
  numKeyText: { fontSize: 26, fontFamily: "Inter_600SemiBold" },
  signOutBtn: {
    flexDirection: "row", alignItems: "center", gap: 8,
    borderWidth: 1.5, borderRadius: 14, paddingHorizontal: 20, paddingVertical: 12,
  },
  signOutText: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
});
