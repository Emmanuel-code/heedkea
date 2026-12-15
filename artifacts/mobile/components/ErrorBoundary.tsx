import React, { Component, ReactNode } from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { CRASH_LOG_KEY, parseCrashLog, appendCrashLog } from "@/lib/crashLog";

interface Props { children: ReactNode; }
interface State { hasError: boolean; error: string | null; }

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, error: null };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error: error.message };
  }

  componentDidCatch(error: Error) {
    console.error("[HEEDKEA Error Boundary]", error.message);
    // Local-only crash log (no network): user can export it from Settings.
    AsyncStorage.getItem(CRASH_LOG_KEY)
      .then((raw) => AsyncStorage.setItem(CRASH_LOG_KEY, JSON.stringify(
        appendCrashLog(parseCrashLog(raw), { at: Date.now(), message: error.message, stack: error.stack }))))
      .catch(() => {});
  }

  handleReset = () => {
    // Only reset React error state — never delete user health data on recovery
    this.setState({ hasError: false, error: null });
  };

  render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <View style={styles.container}>
        <Text style={styles.emoji}>⚠️</Text>
        <Text style={styles.title}>Something went wrong</Text>
        <Text style={styles.message}>
          HEEDKEA ran into an unexpected error. Your saved readings are still stored on this device.
        </Text>
        {__DEV__ && this.state.error && (
          <View style={styles.errorBox}>
            <Text style={styles.errorText} numberOfLines={3}>{this.state.error}</Text>
          </View>
        )}
        <TouchableOpacity style={styles.btn} onPress={this.handleReset} accessibilityRole="button" accessibilityLabel="Reload app">
          <Text style={styles.btnText}>Reload App</Text>
        </TouchableOpacity>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1, justifyContent: "center", alignItems: "center",
    backgroundColor: "#0A0F1E", padding: 32,
  },
  emoji: { fontSize: 64, marginBottom: 16 },
  title: { fontSize: 22, fontWeight: "800", color: "#fff", marginBottom: 8 },
  message: { fontSize: 15, color: "rgba(255,255,255,0.6)", textAlign: "center", lineHeight: 22 },
  errorBox: {
    marginTop: 20, backgroundColor: "rgba(239,68,68,0.1)",
    borderRadius: 12, padding: 12, borderWidth: 1, borderColor: "rgba(239,68,68,0.3)",
  },
  errorText: { color: "#B91C1C", fontSize: 12, fontFamily: "monospace" },
  btn: {
    marginTop: 32, backgroundColor: "#6366F1",
    paddingHorizontal: 32, paddingVertical: 14, minHeight: 48, justifyContent: "center", borderRadius: 16,
  },
  btnText: { color: "#fff", fontWeight: "700", fontSize: 16 },
});
