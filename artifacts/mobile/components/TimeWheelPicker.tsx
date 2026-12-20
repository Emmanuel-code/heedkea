import React, { useEffect, useRef, useState } from "react";
import { Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useColors } from "@/hooks/useColors";

/**
 * Elderly-first time picker: big scroll wheels for hour, minute and
 * AM/PM. No typing, no 24-hour confusion. Value in/out is "HH:MM" 24h.
 */
const ROW = 56;
const HOURS = Array.from({ length: 12 }, (_, i) => i + 1);
const MINUTES = Array.from({ length: 12 }, (_, i) => i * 5);

export function to12h(hhmm: string): { hour: number; minute: number; ampm: "AM" | "PM" } {
  const [h, m] = hhmm.split(":").map(Number);
  const hour24 = Number.isFinite(h) ? h : 8;
  return {
    hour: hour24 % 12 === 0 ? 12 : hour24 % 12,
    minute: Number.isFinite(m) ? Math.round(m / 5) * 5 % 60 : 0,
    ampm: hour24 >= 12 ? "PM" : "AM",
  };
}

export function to24h(hour: number, minute: number, ampm: "AM" | "PM"): string {
  const h24 = ampm === "AM" ? hour % 12 : (hour % 12) + 12;
  return `${String(h24).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export function formatTimePlain(hhmm: string): string {
  const t = to12h(hhmm);
  return `${t.hour}:${String(t.minute).padStart(2, "0")} ${t.ampm}`;
}

function Wheel<T extends string | number>({
  values, selected, onPick, label, format,
}: {
  values: T[]; selected: T; onPick: (v: T) => void; label: string;
  format?: (v: T) => string;
}) {
  const colors = useColors();
  const ref = useRef<ScrollView>(null);
  useEffect(() => {
    const idx = values.indexOf(selected);
    if (idx >= 0) ref.current?.scrollTo({ y: idx * ROW, animated: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <View style={{ flex: 1, alignItems: "center" }}>
      <Text style={{ fontSize: 15, fontFamily: "Inter_600SemiBold", color: colors.mutedForeground, marginBottom: 8 }}>{label}</Text>
      <ScrollView
        ref={ref}
        showsVerticalScrollIndicator={false}
        snapToInterval={ROW}
        decelerationRate="fast"
        style={{ height: ROW * 3 }}
        contentContainerStyle={{ paddingVertical: ROW }}
        onMomentumScrollEnd={(e) => {
          const idx = Math.round(e.nativeEvent.contentOffset.y / ROW);
          const v = values[Math.max(0, Math.min(values.length - 1, idx))];
          if (v !== undefined) onPick(v);
        }}
      >
        {values.map((v) => (
          <TouchableOpacity
            key={String(v)}
            style={{ height: ROW, alignItems: "center", justifyContent: "center" }}
            onPress={() => onPick(v)}
            accessibilityRole="button"
            accessibilityLabel={`${label} ${format ? format(v) : v}`}
          >
            <Text style={{
              fontSize: v === selected ? 32 : 24,
              fontFamily: v === selected ? "Inter_800ExtraBold" : "Inter_400Regular",
              color: v === selected ? colors.primary : colors.mutedForeground,
            }}>
              {format ? format(v) : v}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );
}

export function TimeWheelPicker({
  visible, value, onDone, onCancel,
}: {
  visible: boolean; value: string;
  onDone: (hhmm: string) => void; onCancel: () => void;
}) {
  const colors = useColors();
  const init = to12h(value);
  const [hour, setHour] = useState(init.hour);
  const [minute, setMinute] = useState(init.minute);
  const [ampm, setAmpm] = useState<"AM" | "PM">(init.ampm);
  useEffect(() => {
    if (visible) { const t = to12h(value); setHour(t.hour); setMinute(t.minute); setAmpm(t.ampm); }
  }, [visible, value]);

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onCancel}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, { backgroundColor: colors.card }]}>
          <Text style={[styles.title, { color: colors.foreground }]}>What time?</Text>
          <Text style={[styles.big, { color: colors.primary }]}>
            {hour}:{String(minute).padStart(2, "0")} {ampm}
          </Text>
          <Text style={[styles.help, { color: colors.mutedForeground }]}>
            {ampm === "AM" ? "Morning" : "Afternoon / evening"} — slide up or down, or tap a number.
          </Text>
          <View style={{ flexDirection: "row" }}>
            <Wheel values={HOURS} selected={hour} onPick={setHour} label="Hour" />
            <Wheel values={MINUTES} selected={minute} onPick={setMinute} label="Minutes" format={(v) => String(v).padStart(2, "0")} />
            <Wheel values={["AM", "PM"] as const} selected={ampm} onPick={(v) => setAmpm(v as "AM" | "PM")} label="Morning?" />
          </View>
          <TouchableOpacity
            style={[styles.done, { backgroundColor: colors.primary }]}
            onPress={() => onDone(to24h(hour, minute, ampm))}
            accessibilityRole="button" accessibilityLabel="Save this time"
          >
            <Text style={styles.doneText}>Save time</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.cancel} onPress={onCancel} accessibilityRole="button">
            <Text style={{ fontSize: 17, fontFamily: "Inter_600SemiBold", color: colors.mutedForeground }}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end" },
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 24, paddingBottom: 36 },
  title: { fontSize: 24, fontFamily: "Inter_700Bold", textAlign: "center" },
  big: { fontSize: 44, fontFamily: "Inter_800ExtraBold", textAlign: "center", marginVertical: 6 },
  help: { fontSize: 16, fontFamily: "Inter_400Regular", textAlign: "center", marginBottom: 16 },
  done: { minHeight: 64, borderRadius: 16, alignItems: "center", justifyContent: "center", marginTop: 20 },
  doneText: { color: "#fff", fontSize: 19, fontFamily: "Inter_700Bold" },
  cancel: { minHeight: 56, alignItems: "center", justifyContent: "center" },
});
