import { Platform } from 'react-native';
import AppleHealthKit, { HealthInputOptions } from 'react-native-health';
// NOTE: Google Fit APIs were shut down by Google in 2025; react-native-google-fit
// no longer works on real devices. Android health sync is disabled until a
// Health Connect integration replaces it. Import kept (lazy) to avoid ripping
// out the feature; do not call GoogleFit methods.
const GoogleFit: any = null;
const Scopes: any = {};

export interface HealthData {
  value: number;
  timestamp: number;
  type: 'glucose' | 'bp';
  secondary?: number;
}

const permissions: any = {
  permissions: {
    read: [
      AppleHealthKit.Constants.Permissions.BloodGlucose,
      AppleHealthKit.Constants.Permissions.BloodPressureSystolic,
      AppleHealthKit.Constants.Permissions.BloodPressureDiastolic,
    ],
    write: [],
  },
};

export class HealthBridge {
  static async isAvailable(): Promise<boolean> {
    if (Platform.OS === 'ios') {
      return new Promise((resolve) => {
        AppleHealthKit.isAvailable((err, available) => {
          resolve(available && !err);
        });
      });
    }
    return false; // Android: Google Fit shut down (2025); Health Connect integration pending
  }

  static async authorize(): Promise<boolean> {
    if (Platform.OS === 'ios') {
      return new Promise((resolve) => {
        AppleHealthKit.initHealthKit(permissions, (err) => {
          if (err) {
            console.warn('[HealthBridge] iOS Auth Error:', err);
            resolve(false);
          } else {
            resolve(true);
          }
        });
      });
    } else {
      const options = {
        scopes: [
          Scopes.FITNESS_BLOOD_GLUCOSE_READ,
          Scopes.FITNESS_BLOOD_PRESSURE_READ,
        ],
      };
      console.warn('[HealthBridge] Google Fit unavailable (API shut down); Health Connect pending.');
      return false;
    }
  }

  static async fetchRecentData(days: number = 7): Promise<HealthData[]> {
    const results: HealthData[] = [];
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);

    if (Platform.OS === 'ios') {
      // Fetch Glucose
      const glucose = await new Promise<HealthData[]>((resolve) => {
        const options: HealthInputOptions = { startDate: startDate.toISOString() };
        AppleHealthKit.getBloodGlucoseSamples(options, (err, samples) => {
          if (err || !samples) return resolve([]);
          resolve(samples.map(s => ({
            value: s.value,
            timestamp: new Date(s.startDate).getTime(),
            type: 'glucose'
          })));
        });
      });
      results.push(...glucose);

      // Fetch BP
      const bp = await new Promise<HealthData[]>((resolve) => {
        const options: HealthInputOptions = { startDate: startDate.toISOString() };
        AppleHealthKit.getBloodPressureSamples(options, (err, samples) => {
          if (err || !samples) return resolve([]);
          resolve(samples.map(s => ({
            value: s.bloodPressureSystolicValue,
            secondary: s.bloodPressureDiastolicValue,
            timestamp: new Date(s.startDate).getTime(),
            type: 'bp'
          })));
        });
      });
      results.push(...bp);
    } else {
      // Android / Google Fit
      // Android health sync unavailable until Health Connect integration ships.
      console.log('[HealthBridge] Android sync unavailable (Health Connect pending)');
    }

    return results.sort((a, b) => b.timestamp - a.timestamp);
  }
}
