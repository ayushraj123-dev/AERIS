import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AirVent,
  ChefHat,
  Check,
  Filter,
  Flame,
  Home,
  Info,
  PlusCircle,
  ShieldCheck,
  Wind,
} from 'lucide-react';
import { useAeris } from '@/context/AerisContext';
import { cn } from '@/lib/utils';
import {
  AERIS_SNAPPY_SPRING,
  HoverLift,
  StaggerItem,
  StaggerSection,
} from '@/components/ui/motion';
import { Badge, Button, Surface } from '@/components/ui/primitives';

type RoomKey = 'bedroom' | 'kitchen' | 'living' | 'kids';

const ROOM_GUIDANCE: Record<
  RoomKey,
  {
    title: string;
    priority: string;
    filtration: string;
    sourceControl: string;
    lowCostTip: string;
  }
> = {
  bedroom: {
    title: 'Bedroom · Clean-Air Sleep Zone',
    priority: 'Highest priority: occupants spend 7–9 hours here overnight when winter smog peaks.',
    filtration:
      'Place portable HEPA or Corsi-Rosenthal box 1–2 meters from the bed on medium-quiet mode 1 hour before sleep.',
    sourceControl:
      'Keep exterior windows latched overnight during inversions; avoid scented candles or mosquito coils indoors.',
    lowCostTip:
      'Roll a damp towel or apply adhesive foam tape along bottom door/window gaps to curb outdoor smoke infiltration.',
  },
  kitchen: {
    title: 'Kitchen · Combustion & Aerosol Control',
    priority: 'Cooking (especially frying and gas burners) is a leading indoor PM2.5 and NO₂ spike source.',
    filtration:
      'Run vented range hood exhaust on high before igniting burners and for 10–15 minutes after cooking.',
    sourceControl:
      'Use lids on pans, prefer lower-smoke methods (steaming, pressure cooking) on severe smog days, and avoid dry-charring.',
    lowCostTip:
      'If no vented hood exists, crack only the kitchen window while closing interior doors to isolate fumes briefly.',
  },
  living: {
    title: 'Living Room · Shared Daytime Zone',
    priority: 'Focus on dust resuspension and entryway particulate tracking.',
    filtration:
      'Match purifier CADR to room size; keep units away from curtains and corners so airflow circulates freely.',
    sourceControl:
      'Leave outdoor shoes at the entrance, wipe pet paws, and avoid burning incense or wood.',
    lowCostTip:
      'Damp-mop hard floors and wipe surfaces with a wet cloth instead of dry sweeping or feather dusting.',
  },
  kids: {
    title: 'Kids’ Study & Play Area',
    priority: 'Children breathe faster per body weight; keep active indoor play areas low-dust.',
    filtration:
      'If you have only one purifier, move it to the study/play space in the afternoon and back to the bedroom at night.',
    sourceControl:
      'Avoid aerosol sprays, harsh volatile cleaners, and craft glues in closed rooms during winter smog.',
    lowCostTip:
      'Build a 4-filter Corsi-Rosenthal cube using a standard box fan and MERV-13 furnace filters for high CADR at low cost.',
  },
};

export function IndoorCoachModule() {
  const { snapshot, familyContext, addLedgerEntry, modulePreferences, updateModulePrefs } = useAeris();
  const [selectedRoom, setSelectedRoom] = useState<RoomKey>(modulePreferences.indoor.defaultRoom);
  const [loggedKey, setLoggedKey] = useState<string | null>(null);

  useEffect(() => {
    setSelectedRoom(modulePreferences.indoor.defaultRoom);
  }, [modulePreferences.indoor.defaultRoom]);

  function handleSelectRoom(roomKey: RoomKey) {
    setSelectedRoom(roomKey);
    updateModulePrefs({ indoor: { defaultRoom: roomKey } });
  }

  const aqi = snapshot?.airQuality.usAqi ?? 120;
  const shouldSeal = aqi > 100;
  const room = ROOM_GUIDANCE[selectedRoom];

  function handleLogAction(title: string, note: string) {
    addLedgerEntry({
      title,
      category: 'indoor_air',
      notes: note,
      exposureNote: `Applied indoor air management action under ${familyContext.budgetConstraint} budget tier.`,
    });
    setLoggedKey(title);
    setTimeout(() => setLoggedKey(null), 2000);
  }

  return (
    <StaggerSection className="space-y-6">
      <StaggerItem>
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-4 border-b border-[#D3DCE8]">
          <div>
            <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#059669] mb-1">
              Indoor Environmental Control
            </div>
            <h1 className="font-[var(--font-display)] text-3xl sm:text-4xl font-bold tracking-tight leading-[1.08] text-[#0E1726]">
              Indoor Air Coach
            </h1>
            <p className="text-sm text-[#334155] mt-1.5">
              Tailored filtration, envelope timing, and source control for your{' '}
              <span className="text-[#059669] font-semibold">{familyContext.budgetConstraint}</span>{' '}
              budget profile.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline">
              <Info className="h-3 w-3" />
              {familyContext.equipment.hasIndoorPmMonitor
                ? 'Guidance · Outdoor Proxy'
                : 'Guidance Only · No Live Indoor Sensor'}
            </Badge>
            <Badge variant={shouldSeal ? 'warning' : 'mint'}>
              <Wind className="h-3.5 w-3.5" />
              {shouldSeal ? `AQI ${aqi} · Seal Envelope` : `AQI ${aqi} · Timed Ventilation Safe`}
            </Badge>
          </div>
        </div>
      </StaggerItem>

      {/* Playful Animated Airflow Ribbon Banner */}
      <StaggerItem>
        <Surface variant="glass" className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-[#E0F2FE] border border-[#0EA5E9]/35 flex items-center justify-center shrink-0">
              <Wind className="h-4 w-4 text-[#0284C7]" />
            </div>
            <div className="text-xs">
              <div className="font-semibold text-[#0E1726]">
                {shouldSeal
                  ? 'Recirculation & Filtration Mode Recommended'
                  : 'Clean Cross-Ventilation Window Available'}
              </div>
              <div className="text-[#64748B]">
                {shouldSeal
                  ? 'Keep outdoor intake closed while running interior particle capture.'
                  : 'Brief fresh-air purge lowers indoor CO₂ without raising particulate load.'}
              </div>
            </div>
          </div>

          <svg
            viewBox="0 0 220 36"
            className="h-8 w-44 sm:w-52 shrink-0"
            aria-hidden="true"
          >
            <path
              d="M4 12 Q 36 4, 68 12 T 132 12 T 196 12 T 216 12"
              fill="none"
              stroke={shouldSeal ? '#F97316' : '#0EA5E9'}
              strokeWidth="2"
              strokeLinecap="round"
              strokeDasharray="16 10"
              className="aeris-breeze-flow"
            />
            <path
              d="M4 24 Q 40 31, 76 24 T 148 24 T 216 24"
              fill="none"
              stroke="#10B981"
              strokeWidth="2"
              strokeLinecap="round"
              strokeDasharray="12 12"
              className="aeris-breeze-flow-slow"
            />
          </svg>
        </Surface>
      </StaggerItem>

      {/* Three Asymmetric Environmental Pillars (5 / 4 / 3 grid) */}
      <StaggerItem>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <HoverLift className="lg:col-span-5">
            <Surface
              variant="elevated"
              className="h-full p-5 border-t-4 border-t-[#0284C7] flex flex-col justify-between space-y-4"
            >
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] uppercase tracking-[0.08em] font-semibold text-[#0284C7] flex items-center gap-2">
                    <AirVent className="h-4 w-4" />
                    Ventilation Posture
                  </span>
                  <span className="font-mono text-[11px] text-[#64748B] tabular-nums">
                    Outdoor AQI {aqi}
                  </span>
                </div>
                <p className="text-sm text-[#334155] leading-relaxed">
                  {shouldSeal
                    ? `Outdoor US AQI (${aqi}) is elevated. Keep exterior windows closed and rely on indoor air cleaning rather than natural cross-ventilation.`
                    : `Outdoor US AQI (${aqi}) is moderate or good. A 10–15 minute cross-ventilation window away from rush-hour traffic helps clear indoor CO₂.`}
                </p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                className="self-start"
                onClick={() =>
                  handleLogAction(
                    shouldSeal ? 'Sealed Windows & Draft Gaps' : 'Timed Clean-Window Ventilation',
                    `Executed based on outdoor US AQI ${aqi}.`
                  )
                }
              >
                {loggedKey ===
                (shouldSeal ? 'Sealed Windows & Draft Gaps' : 'Timed Clean-Window Ventilation') ? (
                  <Check className="h-3.5 w-3.5 text-[#059669]" />
                ) : (
                  <PlusCircle className="h-3.5 w-3.5 text-[#0284C7]" />
                )}
                Log Posture Action
              </Button>
            </Surface>
          </HoverLift>

          <HoverLift className="lg:col-span-4">
            <Surface
              variant="solid"
              className="h-full p-5 border-t-4 border-t-[#10B981] flex flex-col justify-between space-y-4"
            >
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] uppercase tracking-[0.08em] font-semibold text-[#059669] flex items-center gap-2">
                    <Filter className="h-4 w-4" />
                    Filtration Status
                  </span>
                  <span className="font-mono text-[11px] text-[#64748B] tabular-nums">
                    {familyContext.equipment.hepaPurifiers} HEPA
                    {familyContext.equipment.hasCorsiRosenthalBox ? ' + DIY' : ''}
                  </span>
                </div>
                <p className="text-sm text-[#334155] leading-relaxed">
                  {familyContext.equipment.hepaPurifiers > 0 ||
                  familyContext.equipment.hasCorsiRosenthalBox
                    ? 'Run filtration continuously on medium/auto in occupied rooms. Avoid ionizers or ozone-generating modes.'
                    : 'No dedicated HEPA unit listed. A DIY Corsi-Rosenthal box (box fan + MERV-13 filters) offers effective particulate capture at low cost.'}
                </p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                className="self-start"
                onClick={() =>
                  handleLogAction(
                    'Ran Indoor Particulate Filtration',
                    'Continuous medium-speed filtration in primary occupied room.'
                  )
                }
              >
                {loggedKey === 'Ran Indoor Particulate Filtration' ? (
                  <Check className="h-3.5 w-3.5 text-[#059669]" />
                ) : (
                  <PlusCircle className="h-3.5 w-3.5 text-[#10B981]" />
                )}
                Log Filtration Run
              </Button>
            </Surface>
          </HoverLift>

          <HoverLift className="lg:col-span-3">
            <Surface
              variant="solid"
              className="h-full p-5 border-t-4 border-t-[#F97316] flex flex-col justify-between space-y-4"
            >
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] uppercase tracking-[0.08em] font-semibold text-[#EA580C] flex items-center gap-2">
                    <Flame className="h-4 w-4" />
                    Source Control
                  </span>
                  <span className="font-mono text-[11px] text-[#64748B]">
                    {familyContext.equipment.hasKitchenExhaust ? 'Exhaust Hood' : 'No Hood'}
                  </span>
                </div>
                <p className="text-sm text-[#334155] leading-relaxed">
                  Avoid indoor combustion (incense, candles, tobacco, wood) and dry sweeping. Use kitchen exhaust during all cooking to prevent trapped PM2.5 and NO₂ spikes.
                </p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                className="self-start"
                onClick={() =>
                  handleLogAction(
                    'Avoided Indoor Smoke & Wet-Mopped',
                    'Eliminated indoor combustion sources and used damp cleaning.'
                  )
                }
              >
                {loggedKey === 'Avoided Indoor Smoke & Wet-Mopped' ? (
                  <Check className="h-3.5 w-3.5 text-[#059669]" />
                ) : (
                  <PlusCircle className="h-3.5 w-3.5 text-[#F97316]" />
                )}
                Log Source Control
              </Button>
            </Surface>
          </HoverLift>
        </div>
      </StaggerItem>

      {/* Room-Specific Interactive Playbook */}
      <StaggerItem>
        <Surface variant="solid" className="p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#E2EAF3]">
            <div className="flex items-center gap-2.5">
              <Home className="h-4 w-4 text-[#059669]" />
              <h2 className="font-[var(--font-display)] text-lg font-bold tracking-tight text-[#0E1726]">
                Room-Specific Playbook
              </h2>
            </div>

            <div className="flex flex-wrap gap-1 p-1 rounded-xl bg-[#E2EAF3] border border-[#D3DCE8]">
              {(
                [
                  { id: 'bedroom', label: 'Bedroom' },
                  { id: 'kitchen', label: 'Kitchen' },
                  { id: 'living', label: 'Living Room' },
                  { id: 'kids', label: 'Kids Area' },
                ] as Array<{ id: RoomKey; label: string }>
              ).map((r) => {
                const active = selectedRoom === r.id;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => handleSelectRoom(r.id)}
                    className={cn(
                      'relative px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer',
                      active ? 'text-white' : 'text-[#334155] hover:text-[#0E1726]'
                    )}
                  >
                    {active && (
                      <motion.span
                        layoutId="indoor-room-pill"
                        transition={AERIS_SNAPPY_SPRING}
                        className="absolute inset-0 rounded-lg bg-[#1D4ED8] shadow-[0_3px_10px_rgba(29,78,216,0.25)]"
                      />
                    )}
                    <span className="relative z-10">{r.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rounded-2xl bg-[#F7FAFD] border border-[#D3DCE8] border-l-4 border-l-[#10B981] p-4 flex items-start gap-3">
            {selectedRoom === 'kitchen' ? (
              <ChefHat className="h-5 w-5 text-[#F97316] shrink-0 mt-0.5" />
            ) : (
              <ShieldCheck className="h-5 w-5 text-[#059669] shrink-0 mt-0.5" />
            )}
            <div>
              <h3 className="font-[var(--font-display)] text-base font-bold text-[#0E1726]">
                {room.title}
              </h3>
              <p className="text-sm text-[#334155] mt-1">{room.priority}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5 pt-1">
            <div className="space-y-1.5">
              <div className="font-mono text-[11px] uppercase tracking-[0.08em] font-semibold text-[#0284C7]">
                Filtration Guidance
              </div>
              <p className="text-xs text-[#334155] leading-relaxed">{room.filtration}</p>
            </div>
            <div className="space-y-1.5 md:border-l md:border-[#E2EAF3] md:pl-5">
              <div className="font-mono text-[11px] uppercase tracking-[0.08em] font-semibold text-[#D97706]">
                Source Control
              </div>
              <p className="text-xs text-[#334155] leading-relaxed">{room.sourceControl}</p>
            </div>
            <div className="space-y-1.5 md:border-l md:border-[#E2EAF3] md:pl-5">
              <div className="font-mono text-[11px] uppercase tracking-[0.08em] font-semibold text-[#059669]">
                Low-Cost Alternative
              </div>
              <p className="text-xs text-[#334155] leading-relaxed">{room.lowCostTip}</p>
            </div>
          </div>
        </Surface>
      </StaggerItem>
    </StaggerSection>
  );
}
