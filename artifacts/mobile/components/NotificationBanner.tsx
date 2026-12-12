import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View, Animated, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '@/context/AppContext';
import { useColors } from '@/hooks/useColors';
import { router, usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

// One banner per alert per app session — old unread alerts live in the
// Alerts tab (badge), they must not hijack every screen on every launch.
const shownThisSession = new Set<string>();

export function NotificationBanner() {
  const { alerts, markAlertRead } = useApp();
  const colors = useColors();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  // Home already shows the newest unread alert inline; the overlay banner
  // is only for the Alerts tab so the same alert never appears twice.
  const onBannerScreen = pathname === '/alerts' || pathname.endsWith('/(tabs)/alerts');
  const [currentAlert, setCurrentAlert] = useState<any>(null);
  const slideAnim = React.useRef(new Animated.Value(-100)).current;

  useEffect(() => {
    // Show the most recent unread alert
    if (!onBannerScreen) { if (currentAlert) hide(); return; }
    const unread = alerts.find(a => !a.read && !shownThisSession.has(a.id) &&
      Date.now() - (a.timestamp ?? 0) < 24 * 60 * 60 * 1000);
    if (unread && (!currentAlert || unread.id !== currentAlert.id)) {
      shownThisSession.add(unread.id);
      setCurrentAlert(unread);
      show();
    } else if (!unread && currentAlert) {
      hide();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alerts, onBannerScreen]);

  useEffect(() => {
    return () => slideAnim.stopAnimation();
  }, [slideAnim]);

  const show = () => {
    Animated.spring(slideAnim, {
      toValue: 20,
      useNativeDriver: true,
      tension: 40,
      friction: 7,
    }).start();
  };

  const hide = () => {
    Animated.timing(slideAnim, {
      toValue: -150,
      duration: 300,
      useNativeDriver: true,
    }).start(() => setCurrentAlert(null));
  };

  const onDismiss = () => {
    if (currentAlert) {
      markAlertRead(currentAlert.id);
      hide();
    }
  };

  if (!currentAlert) return null;

  const getIcon = () => {
    switch (currentAlert.level) {
      case 'critical': return 'alert-circle';
      case 'medium': return 'warning';
      case 'low': return 'information-circle';
      default: return 'notifications';
    }
  };

  const getBgColor = () => {
    switch (currentAlert.level) {
      case 'critical': return '#B91C1C';
      case 'medium': return '#FBBF24';
      // Low/normal sit on the theme card — text must be the theme
      // foreground, not white (white-on-white was invisible in light mode).
      default: return colors.card;
    }
  };

  const getTextColor = () => {
    switch (currentAlert.level) {
      case 'critical': return '#FFFFFF';
      case 'medium': return '#451A03';
      default: return colors.foreground;
    }
  };
  const textColor = getTextColor();

  return (
    <Animated.View 
      style={[
        styles.container, 
        { 
          transform: [{ translateY: slideAnim }],
          backgroundColor: getBgColor(),
          shadowColor: '#000',
          top: insets.top + 8,
        }
      ]}
    >
      <TouchableOpacity
        style={styles.content}
        accessibilityRole="button"
        accessibilityLabel="Open alerts"
        onPress={() => { onDismiss(); router.push('/(tabs)/alerts' as any); }}
      >
        <Ionicons name={getIcon()} size={24} color={textColor} />
        <View style={styles.textContainer}>
          <Text style={[styles.title, { color: textColor }]}>{currentAlert.level.toUpperCase()} ALERT</Text>
          <Text style={[styles.message, { color: textColor }]}>{currentAlert.message}</Text>
        </View>
        <TouchableOpacity
          onPress={onDismiss}
          style={styles.closeBtn}
          accessibilityRole="button"
          accessibilityLabel="Dismiss alert"
        >
          <Ionicons name="close" size={20} color={textColor} />
        </TouchableOpacity>
      </TouchableOpacity>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    top: 40,
    left: 16,
    right: 16,
    borderRadius: 12,
    padding: 16,
    elevation: 5,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    zIndex: 9999,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  textContainer: {
    flex: 1,
    marginLeft: 12,
  },
  title: {
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 2,
    letterSpacing: 1,
  },
  message: {
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 20,
  },
  closeBtn: {
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
