import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import * as LocalAuthentication from "expo-local-authentication";
import { LinearGradient } from "expo-linear-gradient";
import React, { useEffect, useState } from "react";
import {
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors } from "@/hooks/useColors";
import { useApp } from "@/context/AppContext";

export default function LockScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { unlock, profile, logout } = useApp();
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [biometricAvail, setBiometricAvail] = useState(false);
  const [attempts, setAttempts] = useState(0);

  useEffect(() => {
    checkBiometric();
  }, []);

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
        promptMessage: "Unlock PulseGuard",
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
    setPin((p) => p.slice(0, -1));
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  };

  const checkPin = (entered: string) => {
    if (!profile.pinEnabled || !profile.pin) {
      unlock();
      return;
    }
    if (entered === profile.pin) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      unlock();
    } else {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      const next = attempts + 1;
      setAttempts(next);
      setError(next >= 5 ? "Too many attempts. Sign out to reset." : `Incorrect PIN (${next}/5 attempts)`);
      setPin("");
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
        <Text style={[styles.title, { color: colors.foreground }]}>PulseGuard is locked</Text>
        <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
          {profile.pinEnabled ? "Enter your PIN to continue" : "Unlock with biometrics"}
        </Text>
      </View>

      {/* PIN dots */}
      <View style={styles.pinDots}>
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

      {error ? (
        <Text style={[styles.errorText, { color: colors.destructive }]}>{error}</Text>
      ) : null}

      {/* Numpad */}
      <View style={styles.numPad}>
        {["1","2","3","4","5","6","7","8","9"].map((k) => (
          <TouchableOpacity
            key={k}
            style={[styles.numKey, { backgroundColor: colors.card, borderColor: colors.border }]}
            onPress={() => handleDigit(k)}
            activeOpacity={0.7}
          >
            <Text style={[styles.numKeyText, { color: colors.foreground }]}>{k}</Text>
          </TouchableOpacity>
        ))}

        {/* Bottom row: biometric | 0 | backspace */}
        <TouchableOpacity
          style={[styles.numKey, { backgroundColor: colors.card, borderColor: colors.border }]}
          onPress={biometricAvail ? triggerBiometric : undefined}
          disabled={!biometricAvail}
          activeOpacity={biometricAvail ? 0.7 : 1}
        >
          <Ionicons
            name="finger-print"
            size={26}
            color={biometricAvail ? colors.primary : colors.border}
          />
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.numKey, { backgroundColor: colors.card, borderColor: colors.border }]}
          onPress={() => handleDigit("0")}
          activeOpacity={0.7}
        >
          <Text style={[styles.numKeyText, { color: colors.foreground }]}>0</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.numKey, { backgroundColor: colors.card, borderColor: colors.border }]}
          onPress={handleBackspace}
          activeOpacity={0.7}
        >
          <Ionicons name="backspace" size={22} color={colors.mutedForeground} />
        </TouchableOpacity>
      </View>

      {/* Emergency sign out */}
      {attempts >= 5 && (
        <TouchableOpacity
          style={[styles.signOutBtn, { backgroundColor: colors.destructive + "15", borderColor: colors.destructive }]}
          onPress={logout}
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
  errorText: { fontSize: 13, fontFamily: "Inter_500Medium" },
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
