import type { ModuleId } from '@/context/AerisContext';

interface AtmosphereAccent {
  primary: string;
  secondary: string;
  tertiary: string;
}

function getAtmosphereAccent(moduleId: ModuleId, usAqi: number | null): AtmosphereAccent {
  if (moduleId === 'dashboard' && usAqi !== null) {
    if (usAqi > 200) {
      return { primary: '#E11D48', secondary: '#F97316', tertiary: '#F59E0B' };
    }
    if (usAqi > 150) {
      return { primary: '#F97316', secondary: '#F59E0B', tertiary: '#0284C7' };
    }
    if (usAqi > 100) {
      return { primary: '#D97706', secondary: '#0EA5E9', tertiary: '#10B981' };
    }
    if (usAqi <= 50) {
      return { primary: '#10B981', secondary: '#0EA5E9', tertiary: '#1D4ED8' };
    }
  }

  switch (moduleId) {
    case 'map':
      return { primary: '#0EA5E9', secondary: '#1D4ED8', tertiary: '#10B981' };
    case 'planner':
      return { primary: '#F97316', secondary: '#0EA5E9', tertiary: '#10B981' };
    case 'indoor':
      return { primary: '#10B981', secondary: '#0284C7', tertiary: '#F59E0B' };
    case 'simulator':
      return { primary: '#1D4ED8', secondary: '#0EA5E9', tertiary: '#F97316' };
    case 'ledger':
      return { primary: '#059669', secondary: '#0284C7', tertiary: '#10B981' };
    case 'chat':
      return { primary: '#0284C7', secondary: '#F97316', tertiary: '#10B981' };
    case 'family':
      return { primary: '#10B981', secondary: '#F97316', tertiary: '#0EA5E9' };
    default:
      return { primary: '#0EA5E9', secondary: '#10B981', tertiary: '#1D4ED8' };
  }
}

export function AtmosphericCanvas({
  activeModule,
  usAqi,
}: {
  activeModule: ModuleId;
  usAqi: number | null;
}) {
  const accent = getAtmosphereAccent(activeModule, usAqi);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 overflow-hidden z-0 bg-[var(--aeris-bg)] transition-colors duration-200"
    >
      {/* Crisp subtle sky-chart dot matrix (solid SVG circles, zero CSS blur) */}
      <svg className="absolute inset-0 h-full w-full" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <pattern
            id="aeris-sky-matrix"
            width="48"
            height="48"
            patternUnits="userSpaceOnUse"
          >
            <circle cx="24" cy="24" r="1" fill="#94A3B8" fillOpacity="0.24" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#aeris-sky-matrix)" />
      </svg>

      {/* Living air-current breeze ribbons */}
      <svg
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 h-full w-full"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <path
          d="M-80 210 C 260 120, 520 310, 860 200 C 1120 115, 1300 220, 1520 160"
          stroke={accent.primary}
          strokeWidth="2"
          strokeOpacity="0.16"
          strokeDasharray="18 14"
          strokeLinecap="round"
          className="aeris-breeze-flow"
        />
        <path
          d="M-60 245 C 300 165, 560 345, 900 235 C 1150 155, 1320 260, 1540 200"
          stroke={accent.secondary}
          strokeWidth="1.5"
          strokeOpacity="0.14"
          strokeDasharray="10 18"
          strokeLinecap="round"
          className="aeris-breeze-flow-slow"
        />
        <path
          d="M-100 680 C 220 590, 480 760, 840 650 C 1120 565, 1300 710, 1540 620"
          stroke={accent.secondary}
          strokeWidth="2"
          strokeOpacity="0.15"
          strokeDasharray="20 16"
          strokeLinecap="round"
          className="aeris-breeze-flow-slow"
        />
        <path
          d="M-40 715 C 270 635, 520 795, 880 690 C 1160 610, 1340 735, 1540 660"
          stroke={accent.tertiary}
          strokeWidth="1.5"
          strokeOpacity="0.12"
          strokeDasharray="8 16"
          strokeLinecap="round"
          className="aeris-breeze-flow"
        />
      </svg>

      {/* Joyful crisp floating atmospheric spheres (solid vector fills, zero blur) */}
      <svg
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 h-full w-full"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <g className="aeris-float-sway">
          <circle cx="1180" cy="145" r="72" fill={accent.primary} fillOpacity="0.06" />
          <circle
            cx="1180"
            cy="145"
            r="92"
            stroke={accent.primary}
            strokeWidth="1.5"
            strokeOpacity="0.16"
            strokeDasharray="6 8"
          />
          <circle cx="1290" cy="235" r="14" fill={accent.tertiary} fillOpacity="0.14" />
        </g>

        <g className="aeris-float-bob">
          <circle cx="190" cy="740" r="54" fill={accent.secondary} fillOpacity="0.07" />
          <circle
            cx="190"
            cy="740"
            r="74"
            stroke={accent.secondary}
            strokeWidth="1.5"
            strokeOpacity="0.16"
          />
          <circle cx="310" cy="675" r="10" fill={accent.primary} fillOpacity="0.18" />
        </g>

        <g className="aeris-float-sway" style={{ animationDelay: '-4s' }}>
          <circle cx="1310" cy="750" r="36" fill={accent.tertiary} fillOpacity="0.08" />
          <circle cx="136" cy="180" r="18" fill={accent.primary} fillOpacity="0.11" />
          <circle
            cx="136"
            cy="180"
            r="28"
            stroke={accent.primary}
            strokeWidth="1"
            strokeOpacity="0.2"
          />
        </g>
      </svg>
    </div>
  );
}
