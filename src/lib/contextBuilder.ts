import type {
  AirQualitySnapshot,
  FamilyContextProfile,
  StructuredAIContext,
} from '../../shared/types';

export const DEFAULT_FAMILY_CONTEXT: FamilyContextProfile = {
  householdName: 'Sharma Household',
  householdSize: 4,
  sensitivities: ['children', 'respiratory_sensitivity'],
  schedule: {
    morningCommuteWindow: '07:45 – 08:45',
    schoolOrCareWindow: '08:00 – 14:30',
    outdoorExerciseWindow: '17:30 – 18:15',
    eveningReturnWindow: '18:30 – 20:00',
  },
  commuteMode: 'car',
  commuteDistanceKm: 12,
  budgetConstraint: 'moderate',
  equipment: {
    hepaPurifiers: 1,
    hasMerv13Hvac: false,
    hasCorsiRosenthalBox: false,
    hasIndoorPmMonitor: false,
    hasWindowSeals: true,
    hasKitchenExhaust: true,
  },
  activityPreferences: ['Evening walk', 'Kids outdoor play', 'Light cycling'],
  notes: 'Winter smog season; bedroom clean-air priority for child with mild dust/smoke sensitivity.',
};

export function buildStructuredAIContext(
  snapshot: AirQualitySnapshot,
  family: FamilyContextProfile
): StructuredAIContext {
  const forecastPoints = snapshot.hourlyTrend
    .filter((p) => p.provenance === 'forecast' && p.usAqi !== null)
    .slice(0, 12);

  const forecastAqis = forecastPoints
    .map((p) => p.usAqi)
    .filter((v): v is number => v !== null);

  return {
    location: snapshot.location,
    environmentalData: {
      usAqi: snapshot.airQuality.usAqi,
      category: snapshot.airQuality.category,
      pm25: snapshot.airQuality.pm25.value,
      pm10: snapshot.airQuality.pm10.value,
      no2: snapshot.airQuality.no2.value,
      o3: snapshot.airQuality.o3.value,
      temperatureC: snapshot.weather.temperatureC,
      humidityPct: snapshot.weather.humidityPct,
      windSpeedKmh: snapshot.weather.windSpeedKmh,
      primaryProvenance: snapshot.primaryProvenance,
      source: snapshot.source,
      next12hPeakAqi: forecastAqis.length > 0 ? Math.max(...forecastAqis) : null,
      next12hLowestAqi: forecastAqis.length > 0 ? Math.min(...forecastAqis) : null,
    },
    dataTimestamps: {
      observationTime: snapshot.timestamp,
      fetchedAt: snapshot.fetchedAt,
    },
    userSchedule: family.schedule,
    userPreferences: {
      commuteMode: family.commuteMode,
      commuteDistanceKm: family.commuteDistanceKm,
      activityPreferences: family.activityPreferences,
      sensitivities: family.sensitivities,
      notes: family.notes,
    },
    availableResources: {
      budgetConstraint: family.budgetConstraint,
      equipment: family.equipment,
    },
  };
}
