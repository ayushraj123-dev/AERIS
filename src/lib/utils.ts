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
      colorClass: 'text-[#334155]',
      badgeClass: 'bg-[#E2EAF3] text-[#334155] border-[#CBD5E1]',
      ringColor: '#64748B',
      guidanceTier: 'Data unavailable',
    };
  }
  if (aqi <= 50) {
    return {
      category: 'Good',
      colorClass: 'text-[#059669]',
      badgeClass: 'bg-[#DCFCE7] text-[#065F46] border-[#10B981]/40',
      ringColor: '#10B981',
      guidanceTier: 'Low particulate concern',
    };
  }
  if (aqi <= 100) {
    return {
      category: 'Moderate',
      colorClass: 'text-[#0284C7]',
      badgeClass: 'bg-[#E0F2FE] text-[#075985] border-[#0EA5E9]/40',
      ringColor: '#0EA5E9',
      guidanceTier: 'Sensitive groups monitor symptoms',
    };
  }
  if (aqi <= 150) {
    return {
      category: 'Unhealthy for Sensitive Groups',
      colorClass: 'text-[#D97706]',
      badgeClass: 'bg-[#FEF3C7] text-[#92400E] border-[#F59E0B]/45',
      ringColor: '#F59E0B',
      guidanceTier: 'Reduce prolonged outdoor exertion for sensitive groups',
    };
  }
  if (aqi <= 200) {
    return {
      category: 'Unhealthy',
      colorClass: 'text-[#EA580C]',
      badgeClass: 'bg-[#FFEDD5] text-[#9A3412] border-[#F97316]/45',
      ringColor: '#F97316',
      guidanceTier: 'Move vigorous activities indoors; filter indoor air',
    };
  }
  if (aqi <= 300) {
    return {
      category: 'Very Unhealthy',
      colorClass: 'text-[#E11D48]',
      badgeClass: 'bg-[#FFE4E6] text-[#9F1239] border-[#F43F5E]/45',
      ringColor: '#F43F5E',
      guidanceTier: 'Avoid outdoor exertion; prioritize clean-air rooms',
    };
  }
  return {
    category: 'Hazardous',
    colorClass: 'text-[#BE123C]',
    badgeClass: 'bg-[#FECDD3] text-[#881337] border-[#E11D48]/55',
    ringColor: '#BE123C',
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
        className: 'bg-[#DCFCE7] text-[#065F46] border-[#10B981]/40',
        description: 'Direct station or assimilated current observation',
      };
    case 'forecast':
      return {
        label: 'Forecast',
        className: 'bg-[#E0F2FE] text-[#075985] border-[#0EA5E9]/40',
        description: 'Atmospheric model forecast for upcoming hours',
      };
    case 'modeled':
      return {
        label: 'Modeled',
        className: 'bg-[#E2EAF3] text-[#1E3A8A] border-[#93C5FD]',
        description: 'Regional chemical transport / reanalysis estimate',
      };
    case 'unavailable':
      return {
        label: 'Unavailable',
        className: 'bg-[#E2EAF3] text-[#475569] border-[#CBD5E1]',
        description: 'Upstream weather telemetry temporarily unavailable',
      };
    case 'sample':
      return {
        label: 'Sample Data',
        className: 'bg-[#FEF3C7] text-[#92400E] border-[#F59E0B]/45',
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
