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
  const { processVoiceCommand, isPro, apiKey, envMode } = useApp();
  const [status, setStatus] = useState<'idle' | 'recording' | 'processing' | 'success' | 'error'>('idle');
  const [message, setMessage] = useState('');
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const [recording, setRecording] = useState<Audio.Recording | null>(null);

  useEffect(() => {
    if (status === 'recording') {
      Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, { toValue: 1.2, duration: 600, useNativeDriver: true }),
          Animated.timing(pulseAnim, { toValue: 1, duration: 600, useNativeDriver: true }),
        ])
      ).start();
    } else {
      pulseAnim.setValue(1);
    }
  }, [status]);

  // Clean up recording on unmount
  useEffect(() => {
    return () => {
      if (recording) {
        recording.stopAndUnloadAsync();
      }
    };
  }, [recording]);

  const handleStartRecording = async () => {
    if (!isPro) {
      setStatus('error');
      setMessage("Voice logging is a PRO feature.");
      return;
    }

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
      
      setRecording(newRecording);
      setStatus('recording');
      setMessage("Listening for your health update...");
    } catch (err) {
      console.error("Failed to start recording:", err);
      setStatus('error');
      setMessage("Could not start recording. Check permissions.");
    }
  };

  const handleStopRecording = async () => {
    if (!recording) return;

    try {
      setStatus('processing');
      setMessage("AI is transcribing your voice...");
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

      await recording.stopAndUnloadAsync();
      const uri = recording.getURI();
      setRecording(null);

      if (!uri) throw new Error("No recording URI");

      let transcript = "";
      
      if (envMode === 'demo' && !apiKey) {
        // Fallback for demo mode without API key
        const mockTranscripts = [
          "Logged my glucose at 125 after a ham sandwich",
          "Blood pressure is 135 over 85 feeling a bit tired",
          "I just had an apple and my sugar is 98",
          "Morning check glucose is 110"
        ];
        transcript = mockTranscripts[Math.floor(Math.random() * mockTranscripts.length)];
        await new Promise(r => setTimeout(r, 1500)); // Simulate processing delay
      } else {
        transcript = await transcribeAudio(uri, apiKey);
      }

      setMessage("Understanding: \"" + transcript + "\"");
      const result = await processVoiceCommand(transcript);
      
      if (result.ok) {
        setStatus('success');
        setMessage(result.message);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        setTimeout(onClose, 2500);
      } else {
        setStatus('error');
        setMessage(result.message);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      }
    } catch (err) {
      console.error("Voice Log processing failed:", err);
      setStatus('error');
      setMessage("Processing failed. Please try again.");
      setRecording(null);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade">
      <View style={styles.overlay}>
        <BlurView intensity={40} style={StyleSheet.absoluteFill} tint="dark" />
        <View style={[styles.content, { backgroundColor: colors.background }]}>
          <TouchableOpacity 
            style={styles.closeBtn} 
            onPress={() => {
              if (recording) recording.stopAndUnloadAsync();
              onClose();
            }}
          >
            <Ionicons name="close" size={24} color={colors.mutedForeground} />
          </TouchableOpacity>

          <View style={styles.center}>
            <Animated.View style={[styles.micContainer, { transform: [{ scale: pulseAnim }], backgroundColor: status === 'recording' ? colors.destructive + '20' : colors.primary + '15' }]}>
              <TouchableOpacity 
                onPressIn={handleStartRecording}
                onPressOut={handleStopRecording}
                disabled={status === 'processing' || status === 'success'}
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
            <Text style={[styles.sub, { color: colors.mutedForeground }]}>{message || "Example: 'Glucose is 120 after lunch'"}</Text>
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
