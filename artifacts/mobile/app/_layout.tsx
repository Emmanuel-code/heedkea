import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  useFonts,
} from "@expo-google-fonts/inter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Stack, router } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import React, { useEffect, useRef } from "react";
import { AppState as RNAppState, StyleSheet, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { ErrorBoundary } from "@/components/ErrorBoundary";
import { AppProvider, useApp } from "@/context/AppContext";
import LockScreen from "./lock";

SplashScreen.preventAutoHideAsync();

const queryClient = new QueryClient();

function RootLayoutNav() {
  const { isOnboarded, isAuthenticated, condition, isLoading, isLocked, lock, profile } = useApp();
  const appState = useRef(RNAppState.currentState);

  // Lock the app when it comes back from background
  useEffect(() => {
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
  }, [isAuthenticated, profile.pinEnabled, lock]);

  // Navigation routing
  useEffect(() => {
    if (isLoading) return;
    if (!isOnboarded) {
      router.replace("/onboarding");
    } else if (!isAuthenticated) {
      router.replace("/auth");
    } else if (!condition) {
      router.replace("/condition-select");
    } else {
      router.replace("/(tabs)");
    }
  }, [isOnboarded, isAuthenticated, condition, isLoading]);

  return (
    <View style={{ flex: 1 }}>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="onboarding" options={{ gestureEnabled: false }} />
        <Stack.Screen name="auth" options={{ gestureEnabled: false }} />
        <Stack.Screen name="condition-select" options={{ gestureEnabled: false }} />
        <Stack.Screen name="setup" options={{ gestureEnabled: false }} />
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="log-glucose" options={{ presentation: "modal" }} />
        <Stack.Screen name="log-bp" options={{ presentation: "modal" }} />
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
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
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
        <QueryClientProvider client={queryClient}>
          <AppProvider>
            <AppContent />
          </AppProvider>
        </QueryClientProvider>
      </ErrorBoundary>
    </SafeAreaProvider>
  );
}
