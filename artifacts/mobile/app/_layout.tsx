import {
  Inter_300Light,
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  Inter_800ExtraBold,
  useFonts,
} from "@expo-google-fonts/inter";
import { Stack, router } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import React, { useEffect, useRef } from "react";
import { AppState as RNAppState, StyleSheet, View, ActivityIndicator, Text, TouchableOpacity } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import * as SystemUI from "expo-system-ui";
import { useColors } from "@/hooks/useColors";

import { ErrorBoundary } from "@/components/ErrorBoundary";
import { AppProvider, useApp } from "@/context/AppContext";
import LockScreen from "./lock";
import { NotificationBanner } from "@/components/NotificationBanner";
import * as Notifications from "expo-notifications";
import { snoozeMedicationReminder } from "@/lib/notifications";
import { localDateKey } from "@/lib/clinical";

SplashScreen.preventAutoHideAsync();

function RootLayoutNav() {
  const colors = useColors();
  const { medications, toggleMedicationTaken, isOnboarded, isAuthenticated, condition, isLoading, isLocked, lock, profile, passwordResetPending, authLinkError, clearAuthLinkError, pinSetupNeeded, dismissPinSetup } = useApp();

  // Medicine reminder actions: "I took it" marks today's dose;
  // "Remind me in 10 minutes" snoozes once.
  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener((resp) => {
      const data: any = resp.notification.request.content.data;
      if (data?.type !== "medication" || !data.medId) return;
      const med = medications.find((m) => m.id === data.medId);
      if (!med) return;
      if (resp.actionIdentifier === "snooze") {
        snoozeMedicationReminder(med.id, med.name).catch(() => {});
      } else if (resp.actionIdentifier === "taken") {
        const idx = data.time ? med.times.indexOf(data.time) : 0;
        if (idx >= 0) toggleMedicationTaken(med.id, localDateKey(), idx);
      }
    });
    return () => sub.remove();
  }, [medications, toggleMedicationTaken]);

  // Root/system background follows the theme. Without this the area
  // below the app (Android navigation bar, overscroll, transitions)
  // stayed default white against the themed screens.
  useEffect(() => {
    SystemUI.setBackgroundColorAsync(colors.background).catch(() => {});
  }, [colors.background]);

  // Must be above any conditional returns to satisfy Rules of Hooks
  const appState = useRef(RNAppState.currentState);

  // Lock the app when it comes back from background
  useEffect(() => {
    if (!profile?.pinEnabled) return;
    const sub = RNAppState.addEventListener("change", (nextState) => {
      if (
        appState.current.match(/inactive|background/) &&
        nextState === "active" &&
        isAuthenticated &&
        profile.pinEnabled
      ) {
        lock();
      }
      appState.current = nextState;
    });
    return () => sub.remove();
  }, [isAuthenticated, profile?.pinEnabled, lock]);

  // Navigation routing — only when the gate state actually changes, so
  // deep links / in-app navigation are not bounced back Home.
  const gateRef = useRef<string>("");
  useEffect(() => {
    if (isLoading) return;
    const gate = passwordResetPending
      ? "reset"
      : authLinkError && !isAuthenticated
        ? "link-error"
        : !isOnboarded
          ? "onboarding"
          : !isAuthenticated
            ? "auth"
            : !condition
              ? "condition"
              : "tabs";
    if (gate === gateRef.current) return;
    const prev = gateRef.current;
    gateRef.current = gate;
    if (gate === "reset" || gate === "link-error") router.replace("/auth");
    else if (gate === "onboarding") router.replace("/onboarding");
    else if (gate === "auth") router.replace("/auth");
    else if (gate === "condition") router.replace("/condition-select");
    else if (prev === "" || prev === "auth" || prev === "onboarding" || prev === "reset" || prev === "link-error") {
      router.replace("/(tabs)");
    }
    // condition -> tabs: setup navigates itself. Other transitions into
    // "tabs" must not kill deep links / in-app navigation.
  }, [isOnboarded, isAuthenticated, condition, isLoading, passwordResetPending, authLinkError]);

  // Defensive check for profile — after all hooks
  if (!profile) return null;

  if (isLoading) {
    return (
      <View style={{ flex: 1, backgroundColor: "#0A0F1E", justifyContent: "center", alignItems: "center" }}>
        <ActivityIndicator size="large" color="#6366F1" />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <StatusBar style="auto" />
      <NotificationBanner />
      {authLinkError && isAuthenticated && !passwordResetPending && (
        <View style={{ position: "absolute", top: 52, left: 16, right: 16, zIndex: 9998, backgroundColor: "#7C2D12", borderRadius: 12, padding: 14, flexDirection: "row", gap: 10, alignItems: "center" }}>
          <Text style={{ flex: 1, color: "#fff", fontSize: 13, lineHeight: 18 }}>{authLinkError}</Text>
          <TouchableOpacity
            onPress={clearAuthLinkError}
            accessibilityRole="button" accessibilityLabel="Dismiss link error"
            style={{ minWidth: 48, minHeight: 48, alignItems: "center", justifyContent: "center" }}
          >
            <Text style={{ color: "#fff", fontWeight: "700" }}>OK</Text>
          </TouchableOpacity>
        </View>
      )}
      {pinSetupNeeded && isAuthenticated && !isLocked && !passwordResetPending && (
        <View style={{ position: "absolute", bottom: 150, left: 16, right: 16, zIndex: 9997, backgroundColor: "#1E3A5F", borderRadius: 12, padding: 14, flexDirection: "row", gap: 10, alignItems: "center" }}>
          <Text style={{ flex: 1, color: "#fff", fontSize: 13, lineHeight: 18 }}>
            No PIN is set on this phone. Set one so your health data stays private if someone picks up your phone.
          </Text>
          <TouchableOpacity
            onPress={() => { dismissPinSetup(); router.push("/(tabs)/settings" as any); }}
            accessibilityRole="button" accessibilityLabel="Set a PIN in Settings"
            style={{ minHeight: 48, justifyContent: "center", paddingHorizontal: 8 }}
          >
            <Text style={{ color: "#93C5FD", fontWeight: "700" }}>Set PIN</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={dismissPinSetup}
            accessibilityRole="button" accessibilityLabel="Dismiss PIN reminder"
            style={{ minHeight: 48, justifyContent: "center", paddingHorizontal: 8 }}
          >
            <Text style={{ color: "#fff", fontWeight: "700" }}>Later</Text>
          </TouchableOpacity>
        </View>
      )}
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
        <Stack.Screen name="onboarding" options={{ gestureEnabled: false }} />
        <Stack.Screen name="auth" options={{ gestureEnabled: false }} />
        <Stack.Screen name="condition-select" options={{ gestureEnabled: false }} />
        <Stack.Screen name="setup" options={{ gestureEnabled: false }} />
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="log-glucose" options={{ presentation: "modal" }} />
        <Stack.Screen name="log-bp" options={{ presentation: "modal" }} />
        <Stack.Screen name="paywall" options={{ presentation: "modal" }} />
        <Stack.Screen name="learn" options={{ presentation: "card" }} />
        <Stack.Screen name="live-chat" options={{ presentation: "card" }} />
      </Stack>

      {/* Full-screen lock overlay — shown on top of everything when locked */}
      {isLocked && isAuthenticated && (
        <View style={StyleSheet.absoluteFill}>
          <LockScreen />
        </View>
      )}
    </View>
  );
}

function AppContent() {
  const [fontsLoaded, fontError] = useFonts({
    Inter_300Light,
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    Inter_800ExtraBold,
  });

  useEffect(() => {
    if (fontsLoaded || fontError) {
      SplashScreen.hideAsync();
    }
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <KeyboardProvider>
        <RootLayoutNav />
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <ErrorBoundary>
        <AppProvider>
          <AppContent />
        </AppProvider>
      </ErrorBoundary>
    </SafeAreaProvider>
  );
}
