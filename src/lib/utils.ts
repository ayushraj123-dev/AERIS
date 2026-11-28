import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import type { AqiCategory, DataProvenance } from '../../shared/types';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function getAqiMeta(aqi: number | null): {
  category: AqiCategory;
  colorClass: string;
  badgeClass: string;
  ringColor: string;
  guidanceTier: string;
} {
  if (aqi === null || Number.isNaN(aqi)) {
    return {
      category: 'Moderate',
      colorClass: 'text-slate-300',
      badgeClass: 'bg-slate-800/80 text-slate-300 border-slate-700',
      ringColor: '#64748b',
      guidanceTier: 'Data unavailable',
    };
  }
  if (aqi <= 50) {
    return {
      category: 'Good',
      colorClass: 'text-emerald-400',
      badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
      ringColor: '#34d399',
      guidanceTier: 'Low particulate concern',
    };
  }
  if (aqi <= 100) {
    return {
      category: 'Moderate',
      colorClass: 'text-teal-300',
      badgeClass: 'bg-teal-500/15 text-teal-300 border-teal-500/30',
      ringColor: '#2dd4bf',
      guidanceTier: 'Sensitive groups monitor symptoms',
    };
  }
  if (aqi <= 150) {
    return {
      category: 'Unhealthy for Sensitive Groups',
      colorClass: 'text-amber-300',
      badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
      ringColor: '#fbbf24',
      guidanceTier: 'Reduce prolonged outdoor exertion for sensitive groups',
    };
  }
  if (aqi <= 200) {
    return {
      category: 'Unhealthy',
      colorClass: 'text-orange-400',
      badgeClass: 'bg-orange-500/15 text-orange-300 border-orange-500/30',
      ringColor: '#fb923c',
      guidanceTier: 'Move vigorous activities indoors; filter indoor air',
    };
  }
  if (aqi <= 300) {
    return {
      category: 'Very Unhealthy',
      colorClass: 'text-rose-400',
      badgeClass: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
      ringColor: '#fb7185',
      guidanceTier: 'Avoid outdoor exertion; prioritize clean-air rooms',
    };
  }
  return {
    category: 'Hazardous',
    colorClass: 'text-red-400',
    badgeClass: 'bg-red-500/20 text-red-300 border-red-500/40',
    ringColor: '#f87171',
    guidanceTier: 'Emergency smog protocol; stay indoors with filtration',
  };
}

export function getProvenanceBadge(provenance: DataProvenance): {
  label: string;
  className: string;
  description: string;
} {
  switch (provenance) {
    case 'measured':
      return {
        label: 'Measured',
        className: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
        description: 'Direct station or assimilated current observation',
      };
    case 'forecast':
      return {
        label: 'Forecast',
        className: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
        description: 'Atmospheric model forecast for upcoming hours',
      };
    case 'modeled':
      return {
        label: 'Modeled',
        className: 'bg-teal-500/15 text-teal-300 border-teal-500/30',
        description: 'Regional chemical transport / reanalysis estimate',
      };
    case 'sample':
      return {
        label: 'Sample Data',
        className: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
        description: 'Illustrative fallback dataset used because live API was unreachable',
      };
  }
}

export function formatTimestamp(iso: string, timeZone?: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    const options: Intl.DateTimeFormatOptions = {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    };
    if (timeZone && timeZone !== 'auto') {
      options.timeZone = timeZone;
      options.timeZoneName = 'short';
    }
    return d.toLocaleString(undefined, options);
  } catch {
    return iso;
  }
}
