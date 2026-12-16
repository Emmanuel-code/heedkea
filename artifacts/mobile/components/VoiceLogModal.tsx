import React, { useState, useEffect, useRef } from 'react';
import { StyleSheet, Text, View, Modal, TouchableOpacity, Animated, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { Audio } from 'expo-av';
import { useColors } from '@/hooks/useColors';
import { useApp } from '@/context/AppContext';
import { transcribeAudio } from '@/services/aiService';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { parseVoiceReadingFallback } from '@/lib/units';

export function VoiceLogModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const colors = useColors();
  const { processVoiceCommand, addGlucoseReading, addBPReading, emergencyNumber, isPro, apiKey } = useApp();
  const [status, setStatus] = useState<'idle' | 'recording' | 'processing' | 'success' | 'error'>('idle');
  const [message, setMessage] = useState('');
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const [, setRecording] = useState<Audio.Recording | null>(null);
  const recordingRef = useRef<Audio.Recording | null>(null);
  const startingRef = useRef(false);
  const closedRef = useRef(false);
  const successTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (status !== 'recording') {
      pulseAnim.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1.2, duration: 600, useNativeDriver: true }),
        Animated.timing(pulseAnim, { toValue: 1, duration: 600, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [status]);

  useEffect(() => {
    if (visible) {
      closedRef.current = false;
      setStatus('idle');
      setMessage('');
    }
  }, [visible]);

  // Clean up recording/timers on unmount
  useEffect(() => {
    return () => {
      closedRef.current = true;
      if (successTimerRef.current) clearTimeout(successTimerRef.current);
      recordingRef.current?.stopAndUnloadAsync().catch(() => { });
      recordingRef.current = null;
    };
  }, []);

  const handleStartRecording = async () => {
    if (startingRef.current || recordingRef.current || status === 'processing') return;
    if (!isPro) {
      setStatus('error');
      setMessage("Voice logging is included with HEEDKEA PRO. Manual logging stays free.");
      return;
    }
    if (!process.env.EXPO_PUBLIC_API_URL) {
      // Never invent a demo reading into the health record.
      setStatus('error');
      setMessage("Voice logging is not available right now because the HEEDKEA server is not configured in this build. Nothing was logged — please log manually.");
      return;
    }
    startingRef.current = true;
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      const { status: permission } = await Audio.requestPermissionsAsync();
      if (permission !== 'granted') {
        setStatus('error');
        setMessage("Microphone permission required for voice logging.");
        return;
      }
      await Audio.setAudioModeAsync({
        allowsRecordingIOS: true,
        playsInSilentModeIOS: true,
      });
      const { recording: newRecording } = await Audio.Recording.createAsync(
        Audio.RecordingOptionsPresets.HIGH_QUALITY
      );
      if (closedRef.current) {
        await newRecording.stopAndUnloadAsync().catch(() => { });
        return;
      }
      recordingRef.current = newRecording;
      setRecording(newRecording);
      setStatus('recording');
      setMessage("Listening for your health update...");
    } catch {
      setStatus('error');
      setMessage("Could not start recording. Check permissions.");
    } finally {
      startingRef.current = false;
    }
  };

  const handleStopRecording = async () => {
    // Press-release race: if start is still in flight, wait for the ref.
    if (startingRef.current) {
      for (let i = 0; i < 20 && startingRef.current && !recordingRef.current; i++) {
        await new Promise((r) => setTimeout(r, 100));
      }
    }
    const active = recordingRef.current;
    if (!active) return;
    recordingRef.current = null;
    setRecording(null);
    try {
      setStatus('processing');
      setMessage("AI is transcribing your voice...");
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      await active.stopAndUnloadAsync();
      const uri = active.getURI();
      if (!uri) throw new Error("No recording URI");
      if (closedRef.current) return; // closed during processing: log nothing
      const transcript = await transcribeAudio(uri, apiKey);
      if (closedRef.current) return;
      if (!transcript?.trim()) {
        setStatus('error');
        setMessage("Could not hear a reading. Nothing was logged — please try again or log manually.");
        return;
      }
      setMessage("Understanding: \"" + transcript + "\"");
      // Crisis-range readings (glucose 650/15, BP 280/170) and spoken unit
      // variants ("millimoles per litre") are dropped by the AI parser's
      // narrower ranges. Log those locally first — addGlucoseReading /
      // addBPReading accept the full loggable range and fire the critical
      // caregiver alert — then still run the normal path for any other
      // reading in the same sentence (it will reject the crisis value it
      // cannot handle, so nothing double-logs).
      const fallback = parseVoiceReadingFallback(transcript);
      const localLogged: string[] = [];
      let crisisLogged = false;
      const logFallback = (onlyCrisisRange = false) => {
        // In crisis mode log only the out-of-AI-range reading; a normal
        // second reading in the same sentence goes through the normal
        // path below, so it is not logged twice.
        const glucoseIsCrisisRange =
          fallback.glucoseMgDl !== undefined &&
          (fallback.glucoseMgDl < 20 || fallback.glucoseMgDl > 600);
        const bpIsCrisisRange =
          fallback.systolic !== undefined && fallback.diastolic !== undefined &&
          (fallback.systolic > 260 || fallback.diastolic > 160 ||
           fallback.systolic < 60 || fallback.diastolic < 30);
        if (fallback.glucoseMgDl !== undefined &&
            (!onlyCrisisRange || glucoseIsCrisisRange) &&
            addGlucoseReading(fallback.glucoseMgDl, undefined, "Voice Log")) {
          localLogged.push(`Glucose ${fallback.glucoseMgDl} mg/dL`);
          if (fallback.glucoseMgDl < 70 || fallback.glucoseMgDl > 250) crisisLogged = true;
        }
        if (fallback.systolic !== undefined && fallback.diastolic !== undefined &&
            (!onlyCrisisRange || bpIsCrisisRange) &&
            addBPReading(fallback.systolic, fallback.diastolic, undefined, "Voice Log")) {
          localLogged.push(`Blood Pressure ${fallback.systolic}/${fallback.diastolic}`);
          if (fallback.systolic >= 180 || fallback.diastolic >= 120 ||
              fallback.systolic < 80 || fallback.diastolic < 50) crisisLogged = true;
        }
      };
      if (fallback.crisisRange) logFallback(true);
      const result = await processVoiceCommand(transcript);
      // Unit-variant-only reading the AI path could not understand:
      // log it locally rather than dropping it.
      if (!result.ok && !fallback.crisisRange && fallback.unitVariant) logFallback();
      if (localLogged.length > 0) {
        if (closedRef.current) return;
        setStatus('success');
        setMessage(
          `Logged: ${localLogged.join(", ")}` +
          (crisisLogged
            ? `. This is a critical reading — follow your clinician's plan now, and call ${emergencyNumber} or seek emergency care if you feel unwell.`
            : "")
        );
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        // Crisis message stays on screen until the user closes it.
        if (!crisisLogged) {
          successTimerRef.current = setTimeout(() => { if (!closedRef.current) onClose(); }, 2500);
        }
        return;
      }
      if (closedRef.current) return;
      if (result.ok) {
        setStatus('success');
        setMessage(result.message);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        successTimerRef.current = setTimeout(() => { if (!closedRef.current) onClose(); }, 2500);
      } else {
        setStatus('error');
        setMessage(result.message);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      }
    } catch {
      if (closedRef.current) return;
      setStatus('error');
      setMessage("Processing failed. Nothing was logged — please try again.");
    }
  };

  const handleClose = () => {
    closedRef.current = true;
    if (successTimerRef.current) clearTimeout(successTimerRef.current);
    const active = recordingRef.current;
    recordingRef.current = null;
    setRecording(null);
    active?.stopAndUnloadAsync().catch(() => { });
    setStatus('idle');
    setMessage('');
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={handleClose}>
      <View style={styles.overlay}>
        <BlurView intensity={40} style={StyleSheet.absoluteFill} tint="dark" />
        <View style={[styles.content, { backgroundColor: colors.background }]}>
          <TouchableOpacity
            style={styles.closeBtn}
            onPress={handleClose}
            accessibilityLabel="Close voice log"
            accessibilityRole="button"
          >
            <Ionicons name="close" size={24} color={colors.mutedForeground} />
          </TouchableOpacity>

          <View style={styles.center}>
            <Animated.View style={{ transform: [{ scale: pulseAnim }] }}>
              <TouchableOpacity
                style={[styles.micContainer, { backgroundColor: status === 'recording' ? colors.destructive + '20' : colors.primary + '15' }]}
                onPressIn={handleStartRecording}
                onPressOut={handleStopRecording}
                disabled={status === 'processing' || status === 'success'}
                accessibilityLabel={isPro ? "Hold to speak your reading, release to log it" : "Voice logging is a HEEDKEA PRO feature. Hold to see PRO plans"}
                accessibilityRole="button"
              >
                <Ionicons 
                  name={status === 'processing' ? "sync" : "mic"} 
                  size={64} 
                  color={status === 'recording' ? colors.destructive : colors.primary} 
                />
              </TouchableOpacity>
            </Animated.View>
            
            {!isPro && (
              <View style={[styles.proBadge, { backgroundColor: colors.accent + '20' }]}>
                <Ionicons name="lock-closed" size={13} color={colors.accent} />
                <Text style={[styles.proBadgeText, { color: colors.accent }]}>HEEDKEA PRO FEATURE</Text>
              </View>
            )}
            <Text style={[styles.title, { color: colors.foreground }]}>
              {status === 'idle' ? "Hold to Speak" : status === 'error' && !isPro ? "Voice Logging · PRO" : status.toUpperCase()}
            </Text>
            <Text style={[styles.sub, { color: colors.mutedForeground }]}>{message || "Example: 'Glucose is 6.7 mmol/L after lunch'"}</Text>
            <Text style={[styles.disclaimer, { color: colors.mutedForeground }]}>
              HEEDKEA AI is an assistant, not a doctor. Always verify logs manually.
            </Text>
          </View>

          {!isPro && status === 'error' && (
            <TouchableOpacity
              style={[styles.upgradeBtn, { backgroundColor: "#0F766E" }]}
              onPress={() => { handleClose(); router.push("/paywall" as any); }}
              accessibilityRole="button"
              accessibilityLabel="View HEEDKEA PRO plans for voice logging"
            >
              <Text style={styles.upgradeBtnText}>View PRO Plans</Text>
            </TouchableOpacity>
          )}

          {status === 'success' && (
            <View style={[styles.successBadge, { backgroundColor: colors.success + '20' }]}>
              <Ionicons name="checkmark-circle" size={20} color={colors.success} />
              <Text style={[styles.successText, { color: colors.success }]}>Logged Successfully</Text>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 30 },
  content: { width: '100%', borderRadius: 32, padding: 30, alignItems: 'center', shadowOpacity: 0.1, shadowRadius: 10 },
  closeBtn: { position: 'absolute', top: 8, right: 8, width: 48, height: 48, alignItems: 'center', justifyContent: 'center', zIndex: 1 },
  center: { alignItems: 'center', marginTop: 20, gap: 20 },
  micContainer: { width: 120, height: 120, borderRadius: 60, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 22, fontWeight: '800', letterSpacing: 0.5 },
  sub: { fontSize: 16, textAlign: 'center', lineHeight: 22 },
  disclaimer: { fontSize: 11, lineHeight: 15, textAlign: 'center', marginTop: 16, fontStyle: 'italic' },
  proBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 },
  proBadgeText: { fontSize: 12, fontWeight: '800', letterSpacing: 0.5 },
  upgradeBtn: { marginTop: 16, minHeight: 52, paddingHorizontal: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  upgradeBtnText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  successBadge: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10, paddingHorizontal: 16, paddingVertical: 8, borderRadius: 12 },
  successText: { fontWeight: '700' }
});
