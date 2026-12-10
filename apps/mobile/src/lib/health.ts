import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { IS_EXPO_GO } from './share-intent';
import type { Category, Session } from './types';

/**
 * Saves finished workouts to the phone's health app: Apple Health on iPhone, Health Connect on Android.
 * Write-only: wodstash never reads health data.
 *
 * Both are native modules, so they need the wodstash app build (not Expo Go). Apple Health is also
 * opt-in at build time (WODSTASH_IOS_HEALTH=1, see app.config.ts), so the modules are required lazily
 * and every call fails soft: a workout is always logged in History even if saving to Health doesn't work.
 */

export type HealthApp = 'apple' | 'google';

type HealthKit = typeof import('@kingstinct/react-native-healthkit');
type HealthConnect = typeof import('react-native-health-connect');

let hk: HealthKit | null | undefined;
let hc: HealthConnect | null | undefined;

function healthKit(): HealthKit | null {
  if (hk !== undefined) return hk;
  try {
    hk = Platform.OS === 'ios' && !IS_EXPO_GO && Constants.expoConfig?.extra?.iosHealth === true ? (require('@kingstinct/react-native-healthkit') as HealthKit) : null;
  } catch {
    hk = null;
  }
  return hk;
}

function healthConnect(): HealthConnect | null {
  if (hc !== undefined) return hc;
  try {
    hc = Platform.OS === 'android' && !IS_EXPO_GO ? (require('react-native-health-connect') as HealthConnect) : null;
  } catch {
    hc = null;
  }
  return hc;
}

/** Which health app this build can write to, if any. */
export function healthApp(): HealthApp | null {
  if (Platform.OS === 'ios') {
    try {
      return healthKit()?.isHealthDataAvailable() ? 'apple' : null;
    } catch {
      return null;
    }
  }
  return healthConnect() ? 'google' : null;
}

export const HEALTH_NAME: Record<HealthApp, string> = { apple: 'Apple Health', google: 'Health Connect' };

/** Asks for permission to save workouts. Resolves true when granted. */
export async function connectHealth(): Promise<boolean> {
  try {
    const kit = healthKit();
    if (kit) {
      await kit.requestAuthorization({ toShare: ['HKWorkoutTypeIdentifier'] });
      // iOS never says whether "write" was allowed; a denied save fails later and is ignored.
      return true;
    }
    const connect = healthConnect();
    if (connect) {
      if ((await connect.getSdkStatus()) !== connect.SdkAvailabilityStatus.SDK_AVAILABLE) return false;
      if (!(await connect.initialize())) return false;
      const granted = await connect.requestPermission([{ accessType: 'write', recordType: 'ExerciseSession' }]);
      return granted.some((p) => 'recordType' in p && p.recordType === 'ExerciseSession');
    }
  } catch (e) {
    console.warn('[health] connect failed', e);
  }
  return false;
}

/** Writes one logged session as a workout. Never throws. */
export async function saveToHealth(session: Session): Promise<boolean> {
  const start = new Date(session.startedAt);
  const end = new Date(session.endedAt);
  if (end <= start) return false;
  try {
    const kit = healthKit();
    if (kit) {
      await kit.saveWorkoutSample(APPLE_TYPE[session.category], [], start, end, undefined, {
        HKExternalUUID: session.id,
        title: session.title,
      });
      return true;
    }
    const connect = healthConnect();
    if (connect) {
      if (!(await connect.initialize())) return false;
      await connect.insertRecords([
        {
          recordType: 'ExerciseSession',
          startTime: start.toISOString(),
          endTime: end.toISOString(),
          exerciseType: GOOGLE_TYPE[session.category],
          title: session.title,
          metadata: { clientRecordId: session.id },
        },
      ]);
      return true;
    }
  } catch (e) {
    console.warn('[health] save failed', e);
  }
  return false;
}

// HKWorkoutActivityType raw values (stable in HealthKit), so this file loads without the native module.
const APPLE_TYPE: Record<Category, number> = {
  strength: 50, // traditionalStrengthTraining
  hiit: 63, // highIntensityIntervalTraining
  cardio: 73, // mixedCardio
  mobility: 62, // flexibility
  core: 59, // coreTraining
  mixed: 20, // functionalStrengthTraining
};

// Health Connect ExerciseSessionRecord exercise types.
const GOOGLE_TYPE: Record<Category, number> = {
  strength: 70, // STRENGTH_TRAINING
  hiit: 36, // HIGH_INTENSITY_INTERVAL_TRAINING
  cardio: 26, // EXERCISE_CLASS
  mobility: 71, // STRETCHING
  core: 13, // CALISTHENICS
  mixed: 0, // OTHER_WORKOUT
};
