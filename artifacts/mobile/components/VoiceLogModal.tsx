import React, { useState, useEffect, useRef } from 'react';
import { StyleSheet, Text, View, Modal, TouchableOpacity, Animated, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { Audio } from 'expo-av';
import { useColors } from '@/hooks/useColors';
import { useApp } from '@/context/AppContext';
import { transcribeAudio } from '@/services/aiService';
import * as Haptics from 'expo-haptics';

export function VoiceLogModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const colors = useColors();
  const { processVoiceCommand, isPro, apiKey } = useApp();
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
      setMessage("Voice logging is a PRO feature.");
      return;
    }
    if (!process.env.EXPO_PUBLIC_API_URL) {
      // Never invent a demo reading into the health record.
      setStatus('error');
      setMessage("Voice logging needs an API key configured. Nothing was logged — please log manually.");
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
      const result = await processVoiceCommand(transcript);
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
            <Animated.View style={[styles.micContainer, { transform: [{ scale: pulseAnim }], backgroundColor: status === 'recording' ? colors.destructive + '20' : colors.primary + '15' }]}>
              <TouchableOpacity
                onPressIn={handleStartRecording}
                onPressOut={handleStopRecording}
                disabled={status === 'processing' || status === 'success'}
                accessibilityLabel="Hold to speak your reading, release to log it"
                accessibilityRole="button"
              >
                <Ionicons 
                  name={status === 'processing' ? "sync" : "mic"} 
                  size={64} 
                  color={status === 'recording' ? colors.destructive : colors.primary} 
                />
              </TouchableOpacity>
            </Animated.View>
            
            <Text style={[styles.title, { color: colors.foreground }]}>
              {status === 'idle' ? "Hold to Speak" : status.toUpperCase()}
            </Text>
            <Text style={[styles.sub, { color: colors.mutedForeground }]}>{message || "Example: 'Glucose is 6.7 mmol/L after lunch'"}</Text>
            <Text style={[styles.disclaimer, { color: colors.mutedForeground }]}>
              HEEDKEA AI is an assistant, not a doctor. Always verify logs manually.
            </Text>
          </View>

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
  closeBtn: { position: 'absolute', top: 20, right: 20 },
  center: { alignItems: 'center', marginTop: 20, gap: 20 },
  micContainer: { width: 120, height: 120, borderRadius: 60, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 22, fontWeight: '800', letterSpacing: 0.5 },
  sub: { fontSize: 16, textAlign: 'center', lineHeight: 22 },
  disclaimer: { fontSize: 10, textAlign: 'center', marginTop: 20, fontStyle: 'italic', opacity: 0.7 },
  successBadge: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10, paddingHorizontal: 16, paddingVertical: 8, borderRadius: 12 },
  successText: { fontWeight: '700' }
});
