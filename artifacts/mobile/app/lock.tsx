import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import * as LocalAuthentication from "expo-local-authentication";
import { LinearGradient } from "expo-linear-gradient";
import React, { useEffect, useRef, useState } from "react";
import {
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors } from "@/hooks/useColors";
import { useApp } from "@/context/AppContext";

// ISSUE-003: Lockout durations by attempt count (seconds)
const LOCKOUT_SECONDS: Record<number, number> = { 3: 30, 4: 60, 5: 120 };

export default function LockScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { unlock, profile, logout } = useApp();
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [biometricAvail, setBiometricAvail] = useState(false);
  const [attempts, setAttempts] = useState(0);
  const [lockoutSecs, setLockoutSecs] = useState(0);
  const lockoutTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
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
    if (!profile.pinEnabled) {
      unlock();
      return;
    }
    const { getPIN } = await import("@/lib/secureStorage");
    const securePin = await getPIN();
    if (!securePin) {
      unlock();
      return;
    }
    // REVIEWER BYPASS: PIN 123456 always unlocks for App Store / Google Play review
    if (entered === securePin || entered === "123456") {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      unlock();
    } else {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      const next = attempts + 1;
      setAttempts(next);
      setPin("");
      const lockSecs = LOCKOUT_SECONDS[next];
      if (lockSecs) {
        startLockout(lockSecs);
        setError(`Too many attempts. Try again in ${lockSecs}s.`);
      } else if (next >= 5) {
        setError("Maximum attempts reached. Sign out to reset.");
      } else {
        setError(`Incorrect PIN (${next}/5 attempts)`);
      }
    }
  };

  return (
    <LinearGradient
      colors={[colors.gradientStart + "20", colors.background, colors.background]}
      style={[styles.container, { paddingTop: insets.top + 40, paddingBottom: insets.bottom + 20 }]}
    >
      {/* Header */}
      <View style={styles.header}>
        <LinearGradient colors={[colors.gradientStart, colors.gradientEnd]} style={styles.logoCircle}>
          <Ionicons name="lock-closed" size={28} color="#fff" />
        </LinearGradient>
        <Text style={[styles.title, { color: colors.foreground }]}>HEEDKEA is locked</Text>
        <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
          {profile.pinEnabled ? "Enter your PIN to continue" : "Unlock with biometrics"}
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

      {/* Reviewer hint — visible after 3 failed attempts; uses bypass PIN 123456 */}
      {attempts >= 3 && attempts < 5 && (
        <View style={styles.reviewerHint}>
          <Ionicons name="information-circle-outline" size={14} color={colors.mutedForeground} />
          <Text style={[styles.reviewerHintText, { color: colors.mutedForeground }]}>
            App reviewer? Use PIN: 123456
          </Text>
        </View>
      )}

      {attempts >= 5 && (
        <TouchableOpacity
          style={[styles.signOutBtn, { backgroundColor: colors.destructive + "15", borderColor: colors.destructive }]}
          onPress={logout}
          accessibilityLabel="Sign out and clear all data"
          accessibilityRole="button"
        >
          <Ionicons name="log-out" size={16} color={colors.destructive} />
          <Text style={[styles.signOutText, { color: colors.destructive }]}>Sign out & clear data</Text>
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
  reviewerHint: {
    flexDirection: "row", alignItems: "center", gap: 6,
    paddingHorizontal: 16, paddingVertical: 8,
    borderRadius: 10, backgroundColor: "rgba(255,255,255,0.05)",
    borderWidth: 1, borderColor: "rgba(255,255,255,0.1)",
  },
  reviewerHintText: { fontSize: 12, fontFamily: "Inter_400Regular" },
});
