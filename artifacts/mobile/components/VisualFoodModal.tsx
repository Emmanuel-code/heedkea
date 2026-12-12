import React, { useRef, useState } from 'react';
import { StyleSheet, Text, View, Modal, TouchableOpacity, Image, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import * as ImagePicker from 'expo-image-picker';
import { useColors } from '@/hooks/useColors';
import { useApp } from '@/context/AppContext';
import { analyzeFoodImage, FoodAnalysis } from '@/services/aiService';
import { scanGlucometerDisplay, GlucometerScanResult } from '@/services/glucometerScanService';
import * as Haptics from 'expo-haptics';
import { formatGlucose } from '@/lib/units';
import { router } from 'expo-router';

type ScanMode = 'food' | 'device';

export function VisualFoodModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const colors = useColors();
  const { addGlucoseReading, addBPReading, addHealthEvent, apiKey, profile } = useApp();
  const closedRef = useRef(false);
  
  const [status, setStatus] = useState<'idle' | 'analyzing' | 'confirm_food' | 'confirm_device' | 'success' | 'error'>('idle');
  const [image, setImage] = useState<string | null>(null);
  const [foodAnalysis, setFoodAnalysis] = useState<FoodAnalysis | null>(null);
  const [deviceAnalysis, setDeviceAnalysis] = useState<GlucometerScanResult | null>(null);
  const [message, setMessage] = useState('');
  const [mode, setMode] = useState<ScanMode>('food');

  const handlePickImage = async (useCamera: boolean, scanMode: ScanMode) => {
    try {
      const permission = useCamera 
        ? await ImagePicker.requestCameraPermissionsAsync() 
        : await ImagePicker.requestMediaLibraryPermissionsAsync();

      if (permission.status !== 'granted') {
        setStatus('error');
        setMessage("Permission required to access camera/photos.");
        return;
      }

      const result = useCamera 
        ? await ImagePicker.launchCameraAsync({ base64: true, quality: 0.5 }) 
        : await ImagePicker.launchImageLibraryAsync({ base64: true, quality: 0.5 });

      if (!result.canceled && result.assets[0].base64) {
        setMode(scanMode);
        setImage(result.assets[0].uri);
        handleAnalyze(result.assets[0].base64, scanMode);
      }
    } catch (err) {
      console.error("Image picking error:", err);
      setStatus('error');
      setMessage("Failed to capture image.");
    }
  };

  const handleAnalyze = async (base64: string, scanMode: ScanMode) => {
    closedRef.current = false;
    setStatus('analyzing');
    setMessage(scanMode === 'food' ? "Gemini is analyzing your meal..." : "Reading medical device screen...");
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

    if (scanMode === 'food') {
      const result = await analyzeFoodImage(base64, apiKey);
      if (closedRef.current) return; // closed while analysing: log nothing
      if (result.success) {
        setFoodAnalysis(result);
        setStatus('confirm_food');
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      } else {
        setStatus('error');
        setMessage("AI couldn't recognize this meal. Try a clearer photo.");
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      }
    } else {
      const result = await scanGlucometerDisplay(base64, apiKey);
      if (closedRef.current) return;
      if (result.success) {
        setDeviceAnalysis(result);
        setStatus('confirm_device');
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      } else {
        setStatus('error');
        setMessage(result.errorMessage || "Could not read the device screen. Try a clearer photo.");
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      }
    }
  };

  const handleConfirmFood = () => {
    if (!foodAnalysis) return;
    // A scanned meal is an event, never a 0 mg/dL glucose reading.
    const saved = addHealthEvent({
      kind: 'meal',
      food: foodAnalysis.food,
      carbsGrams: Number.isFinite(foodAnalysis.carbsGrams) ? foodAnalysis.carbsGrams : undefined,
      notes: `Meal: ${foodAnalysis.food} (${foodAnalysis.calories} kcal, ${foodAnalysis.carbsGrams}g carbs)`,
    });
    if (!saved) { setStatus('error'); setMessage('That meal estimate did not look valid, so nothing was logged.'); return; }
    complete("Meal logged successfully!");
  };

  const handleConfirmDevice = () => {
    if (!deviceAnalysis || !deviceAnalysis.primaryValue) return;
    if (deviceAnalysis.deviceType === 'bp_monitor' && deviceAnalysis.secondaryValue) {
      const saved = addBPReading(deviceAnalysis.primaryValue, deviceAnalysis.secondaryValue, undefined, "Scanned via camera");
      if (!saved) { setStatus('error'); setMessage('That BP did not look plausible, so nothing was logged. Enter it manually to double-check.'); return; }
      complete("Blood pressure logged!");
    } else {
      // valueMgDl is already converted from mmol/L by the scan service.
      const valueMgDl = deviceAnalysis.valueMgDl;
      if (!valueMgDl || !addGlucoseReading(valueMgDl, undefined, "Scanned via camera")) {
        setStatus('error');
        setMessage('That glucose value did not look plausible, so nothing was logged. Enter it manually to double-check.');
        return;
      }
      complete(`Glucose reading logged: ${formatGlucose(valueMgDl, profile.glucoseUnit || 'mmol/L')}!`);
    }
  };

  const complete = (msg: string) => {
    setStatus('success');
    setMessage(msg);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setTimeout(() => {
      onClose();
      reset();
    }, 2000);
  };

  const reset = () => {
    setStatus('idle');
    setImage(null);
    setFoodAnalysis(null);
    setDeviceAnalysis(null);
    setMessage('');
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={() => { closedRef.current = true; onClose(); reset(); }}>
      <View style={styles.overlay}>
        <BlurView intensity={60} style={StyleSheet.absoluteFill} tint="dark" />
        <View style={[styles.content, { backgroundColor: colors.background }]}>
          <TouchableOpacity style={styles.closeBtn} onPress={() => { closedRef.current = true; onClose(); reset(); }} accessibilityLabel="Close scanner" accessibilityRole="button">
            <Ionicons name="close" size={24} color={colors.mutedForeground} />
          </TouchableOpacity>

          <Text style={[styles.title, { color: colors.foreground }]}>AI Vision Scanner</Text>
          
          {status === 'idle' && (
            <View style={styles.idleContainer}>
              <View style={styles.optionBox}>
                <Ionicons name="restaurant" size={32} color={colors.primary} />
                <Text style={[styles.instruction, { color: colors.mutedForeground }]}>
                  Scan a meal to estimate carbs, calories, and sodium.
                </Text>
                <TouchableOpacity style={[styles.actionBtn, { backgroundColor: colors.primary }]} onPress={() => handlePickImage(true, 'food')} accessibilityLabel="Scan meal with camera" accessibilityRole="button">
                  <Ionicons name="camera" size={18} color="#fff" />
                  <Text style={styles.actionBtnText}>Scan Meal</Text>
                </TouchableOpacity>
              </View>

              <View style={styles.optionBox}>
                <Ionicons name="hardware-chip" size={32} color="#10B981" />
                <Text style={[styles.instruction, { color: colors.mutedForeground }]}>
                  Scan your glucometer or BP monitor screen to log readings automatically.
                </Text>
                <TouchableOpacity style={[styles.actionBtn, { backgroundColor: "#10B981" }]} onPress={() => handlePickImage(true, 'device')} accessibilityLabel="Scan glucometer or BP monitor screen" accessibilityRole="button">
                  <Ionicons name="camera" size={18} color="#fff" />
                  <Text style={styles.actionBtnText}>Scan Device Screen</Text>
                </TouchableOpacity>
              </View>

              <TouchableOpacity style={styles.galleryBtn} onPress={() => handlePickImage(false, 'food')} accessibilityLabel="Choose meal photo from gallery" accessibilityRole="button">
                <Text style={{ color: colors.primary, fontWeight: '600' }}>Choose from Gallery instead</Text>
              </TouchableOpacity>
            </View>
          )}

          {status === 'analyzing' && (
            <View style={styles.center}>
              {image && <Image source={{ uri: image }} style={styles.preview} />}
              <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: 20 }} />
              <Text style={[styles.statusText, { color: colors.foreground }]}>{message}</Text>
            </View>
          )}

          {status === 'confirm_food' && foodAnalysis && (
            <View style={styles.center}>
              {image && <Image source={{ uri: image }} style={styles.previewSmall} />}
              <Text style={[styles.foodName, { color: colors.foreground }]}>{foodAnalysis.food}</Text>
              
              <View style={styles.statsGrid}>
                <View style={styles.statItem}>
                  <Text style={[styles.statValue, { color: colors.primary }]}>{foodAnalysis.carbsGrams}g</Text>
                  <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>Carbs</Text>
                </View>
                <View style={styles.statItem}>
                  <Text style={[styles.statValue, { color: colors.destructive }]}>{foodAnalysis.sodiumMg}mg</Text>
                  <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>Sodium</Text>
                </View>
                <View style={styles.statItem}>
                  <Text style={[styles.statValue, { color: colors.success }]}>{foodAnalysis.calories}</Text>
                  <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>Calories</Text>
                </View>
              </View>

              <Text style={[styles.portion, { color: colors.mutedForeground }]}>Portion: {foodAnalysis.portionSize}</Text>

              <TouchableOpacity style={[styles.confirmBtn, { backgroundColor: colors.primary }]} onPress={handleConfirmFood} accessibilityLabel="Confirm and log meal" accessibilityRole="button">
                <Text style={styles.confirmBtnText}>Confirm & Log Meal</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.confirmBtn, { backgroundColor: "#6366F1", marginTop: 10, flexDirection: 'row', gap: 8, justifyContent: 'center' }]}
                onPress={() => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                  onClose();
                  reset();
                  router.push("/digital-twin" as any);
                }}
              >
                <Ionicons name="analytics" size={20} color="#fff" />
                <Text style={styles.confirmBtnText}>Simulate Glycemic Impact</Text>
              </TouchableOpacity>
              
              <TouchableOpacity style={styles.retryBtn} onPress={() => setStatus('idle')}>
                <Text style={{ color: colors.mutedForeground }}>Retake Photo</Text>
              </TouchableOpacity>
            </View>
          )}

          {status === 'confirm_device' && deviceAnalysis && (
            <View style={styles.center}>
              {image && <Image source={{ uri: image }} style={styles.previewSmall} />}
              <Text style={[styles.foodName, { color: colors.foreground }]}>
                {deviceAnalysis.deviceType === 'bp_monitor' ? "Blood Pressure" : "Glucose Reading"}
              </Text>
              
              <View style={[styles.statsGrid, { justifyContent: 'center', gap: 40 }]}>
                <View style={styles.statItem}>
                  <Text style={[styles.statValue, { color: "#10B981", fontSize: 32 }]}>{deviceAnalysis.primaryValue}</Text>
                  <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>
                    {deviceAnalysis.deviceType === 'bp_monitor' ? "Systolic" : `${deviceAnalysis.unit}${deviceAnalysis.valueMgDl ? ` = ${formatGlucose(deviceAnalysis.valueMgDl, profile.glucoseUnit || 'mmol/L')}` : ''}`}
                  </Text>
                </View>
                {deviceAnalysis.secondaryValue && (
                  <View style={styles.statItem}>
                    <Text style={[styles.statValue, { color: "#3B82F6", fontSize: 32 }]}>{deviceAnalysis.secondaryValue}</Text>
                    <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>Diastolic</Text>
                  </View>
                )}
              </View>

              <View style={[styles.confidenceBadge, { backgroundColor: deviceAnalysis.confidence === 'high' ? "#10B98120" : "#F59E0B20" }]}>
                <Text style={{ color: deviceAnalysis.confidence === 'high' ? "#10B981" : "#F59E0B", fontWeight: '600' }}>
                  {deviceAnalysis.confidence.toUpperCase()} CONFIDENCE
                </Text>
              </View>

              <TouchableOpacity style={[styles.confirmBtn, { backgroundColor: "#10B981" }]} onPress={handleConfirmDevice} accessibilityLabel="Confirm and log scanned reading" accessibilityRole="button">
                <Text style={styles.confirmBtnText}>Confirm & Log Reading</Text>
              </TouchableOpacity>
              
              <TouchableOpacity style={styles.retryBtn} onPress={() => setStatus('idle')}>
                <Text style={{ color: colors.mutedForeground }}>Retake Photo</Text>
              </TouchableOpacity>
            </View>
          )}

          {status === 'success' && (
            <View style={styles.center}>
              <Ionicons name="checkmark-circle" size={80} color={colors.success} />
              <Text style={[styles.successText, { color: colors.success }]}>{message}</Text>
            </View>
          )}

          {status === 'error' && (
            <View style={styles.center}>
              <Ionicons name="alert-circle" size={80} color={colors.destructive} />
              <Text style={[styles.errorText, { color: colors.destructive }]}>{message}</Text>
              <TouchableOpacity style={[styles.actionBtn, { backgroundColor: colors.primary, marginTop: 20 }]} onPress={() => setStatus('idle')}>
                <Text style={styles.actionBtnText}>Try Again</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end' },
  content: { borderTopLeftRadius: 32, borderTopRightRadius: 32, padding: 30, minHeight: '60%', alignItems: 'center' },
  closeBtn: { position: 'absolute', top: 20, right: 20, zIndex: 10 },
  title: { fontSize: 24, fontWeight: '800', marginBottom: 20 },
  idleContainer: { width: '100%', gap: 20, paddingVertical: 10 },
  optionBox: { alignItems: 'center', gap: 12, padding: 20, borderRadius: 20, borderWidth: 1, borderColor: 'rgba(150,150,150,0.2)' },
  instruction: { textAlign: 'center', fontSize: 14, lineHeight: 20 },
  actionBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 20, paddingVertical: 12, borderRadius: 16 },
  actionBtnText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  galleryBtn: { alignSelf: 'center', marginTop: 10, padding: 10 },
  center: { alignItems: 'center', width: '100%' },
  preview: { width: 250, height: 250, borderRadius: 24 },
  previewSmall: { width: 120, height: 120, borderRadius: 16, marginBottom: 15 },
  statusText: { marginTop: 20, fontSize: 16, fontWeight: '600' },
  foodName: { fontSize: 22, fontWeight: '700', marginBottom: 15, textAlign: 'center' },
  statsGrid: { flexDirection: 'row', justifyContent: 'space-around', width: '100%', marginVertical: 20 },
  statItem: { alignItems: 'center' },
  statValue: { fontSize: 20, fontWeight: '800' },
  statLabel: { fontSize: 12, fontWeight: '600', marginTop: 4 },
  portion: { fontStyle: 'italic', marginBottom: 30 },
  confidenceBadge: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 12, marginBottom: 24 },
  confirmBtn: { width: '100%', paddingVertical: 18, borderRadius: 18, alignItems: 'center' },
  confirmBtnText: { color: '#fff', fontSize: 18, fontWeight: '800' },
  retryBtn: { marginTop: 15 },
  successText: { fontSize: 20, fontWeight: '700', marginTop: 20 },
  errorText: { fontSize: 16, textAlign: 'center', marginTop: 20, paddingHorizontal: 20 }
});

