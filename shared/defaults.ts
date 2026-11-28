import type {
  FamilyContextProfile,
  NotificationPreferences,
  PrivacyPreferences,
  UserModulePreferences,
} from './types.js';

export const DEFAULT_FAMILY_CONTEXT: FamilyContextProfile = {
  householdName: 'My Household',
  householdSize: 2,
  sensitivities: ['none'],
  schedule: {
    morningCommuteWindow: '08:00 – 09:00',
    schoolOrCareWindow: '08:30 – 15:00',
    outdoorExerciseWindow: '17:30 – 18:15',
    eveningReturnWindow: '18:30 – 20:00',
  },
  commuteMode: 'public_transit',
  commuteDistanceKm: 10,
  budgetConstraint: 'moderate',
  equipment: {
    hepaPurifiers: 0,
    hasMerv13Hvac: false,
    hasCorsiRosenthalBox: false,
    hasIndoorPmMonitor: false,
    hasWindowSeals: false,
    hasKitchenExhaust: true,
  },
  activityPreferences: ['Evening walk'],
  notes: '',
};

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  emailAlertsEnabled: false,
  aqiThreshold: 150,
  dailyBriefingDigest: false,
};

export const DEFAULT_PRIVACY_PREFERENCES: PrivacyPreferences = {
  allowAiPersonalization: true,
  saveSimulatorHistory: true,
  locationPrecision: 'city',
};

export const DEFAULT_MODULE_PREFERENCES: UserModulePreferences = {
  planner: {
    completedBlockIds: [],
    completedDate: null,
  },
  simulator: {
    baselineMode: 'car',
    distanceKm: 10,
    history: [],
  },
  indoor: {
    defaultRoom: 'bedroom',
  },
};
