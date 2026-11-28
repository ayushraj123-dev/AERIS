import type { CommuteMode } from '../../shared/types';

/**
 * Standard passenger transport emission factors (kg CO2e per passenger-km).
 * Sources: UK DEFRA / DESNZ 2024 Greenhouse Gas Conversion Factors & US EPA GHG Emission Factors Hub.
 * Note: These represent tailpipe/well-to-wheel carbon emissions, NOT personal PM2.5 exposure.
 */
export const EMISSION_FACTORS_KG_PER_KM: Record<CommuteMode, { factor: number; label: string }> = {
  car: { factor: 0.171, label: 'Average passenger car (solo)' },
  public_transit: { factor: 0.041, label: 'Urban rail / metro / bus average' },
  mixed: { factor: 0.095, label: 'Mixed car + public transit' },
  cycling: { factor: 0.0, label: 'Bicycle (zero tailpipe)' },
  walking: { factor: 0.0, label: 'Walking (zero tailpipe)' },
  remote: { factor: 0.0, label: 'Remote / telework (zero trip)' },
};

export const EMISSION_FACTOR_SOURCE =
  'UK DESNZ/DEFRA 2024 & US EPA Passenger Transport Conversion Factors (kg CO₂e / passenger-km)';

export function calculateTransportEmissionsDiff(
  fromMode: CommuteMode,
  toMode: CommuteMode,
  distanceKm: number
): {
  fromKg: number;
  toKg: number;
  savedKg: number;
  assumptions: string[];
  source: string;
} {
  const safeDist = Math.max(0, Number.isFinite(distanceKm) ? distanceKm : 0);
  const fromFactor = EMISSION_FACTORS_KG_PER_KM[fromMode].factor;
  const toFactor = EMISSION_FACTORS_KG_PER_KM[toMode].factor;

  const fromKg = Number((safeDist * fromFactor).toFixed(2));
  const toKg = Number((safeDist * toFactor).toFixed(2));
  const savedKg = Number(Math.max(0, fromKg - toKg).toFixed(2));

  return {
    fromKg,
    toKg,
    savedKg,
    source: EMISSION_FACTOR_SOURCE,
    assumptions: [
      `Round-trip or single-trip distance entered: ${safeDist} km`,
      `${EMISSION_FACTORS_KG_PER_KM[fromMode].label}: ${fromFactor} kg CO₂e/km`,
      `${EMISSION_FACTORS_KG_PER_KM[toMode].label}: ${toFactor} kg CO₂e/km`,
      'CO₂e savings reflect carbon emissions only and are kept strictly separate from personal PM2.5 exposure.',
    ],
  };
}
