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
import { AppState as RNAppState, StyleSheet, View, ActivityIndicator } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { ErrorBoundary } from "@/components/ErrorBoundary";
import { AppProvider, useApp } from "@/context/AppContext";
import LockScreen from "./lock";
import { NotificationBanner } from "@/components/NotificationBanner";

SplashScreen.preventAutoHideAsync();

function RootLayoutNav() {
  const { isOnboarded, isAuthenticated, condition, isLoading, isLocked, lock, profile, passwordResetPending, authLinkError } = useApp();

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

  // Navigation routing
  useEffect(() => {
    if (isLoading) return;
    if (passwordResetPending || authLinkError) {
      // Recovery / expired-link landing: /auth shows the reset form or
      // the honest link error, even for an already signed-in user.
      router.replace("/auth");
    } else if (!isOnboarded) {
      router.replace("/onboarding");
    } else if (!isAuthenticated) {
      router.replace("/auth");
    } else if (!condition) {
      router.replace("/condition-select");
    } else {
      router.replace("/(tabs)");
    }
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
    <View style={{ flex: 1 }}>
      <NotificationBanner />
      <Stack screenOptions={{ headerShown: false }}>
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
    <GestureHandlerRootView>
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
