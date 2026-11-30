import { Platform } from 'react-native';
import AppleHealthKit, { HealthInputOptions } from 'react-native-health';
import GoogleFit, { Scopes } from 'react-native-google-fit';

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
    return true; // Google Fit check happens during init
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
      const result = await GoogleFit.authorize(options);
      return result.success;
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
      // Simulation for now as Google Fit requires specific config usually not available in Expo Go without dev client
      console.log('[HealthBridge] Android Sync would happen here');
    }

    return results.sort((a, b) => b.timestamp - a.timestamp);
  }
}
