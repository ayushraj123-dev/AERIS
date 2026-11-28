import { useState } from 'react';
import { motion } from 'framer-motion';
import {
  AirVent,
  ChefHat,
  Check,
  Filter,
  Flame,
  Home,
  PlusCircle,
  Sparkles,
  Wind,
} from 'lucide-react';
import { useAeris } from '@/context/AerisContext';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from '@/components/ui/primitives';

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
    title: 'Bedroom (Clean-Air Sleep Zone)',
    priority: 'Highest priority: humans spend 7–9 hours here overnight when winter smog peaks.',
    filtration:
      'Place portable HEPA or Corsi-Rosenthal box 1–2 meters from the bed on medium-quiet mode 1 hour before sleep.',
    sourceControl:
      'Keep exterior windows latched overnight during inversions; avoid scented candles or mosquito coils indoors.',
    lowCostTip:
      'Roll a damp towel or use adhesive foam tape along bottom door/window gaps to reduce outdoor smoke infiltration.',
  },
  kitchen: {
    title: 'Kitchen (Combustion & Aerosol Control)',
    priority: 'Cooking (especially frying and gas burners) is a leading indoor PM2.5 and NO₂ spike source.',
    filtration:
      'Run vented range hood exhaust on high before igniting burners and for 10–15 minutes after cooking.',
    sourceControl:
      'Use lids on pans, prefer lower-smoke methods (steaming, pressure cooking) on severe smog days, and avoid dry-charring.',
    lowCostTip:
      'If no vented hood exists, crack only the kitchen window while closing interior doors to isolate cooking fumes briefly.',
  },
  living: {
    title: 'Living Room (Shared Daytime Space)',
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
      'If you have only one purifier, move it to the kids’ study/play space in the afternoon and back to the bedroom at night.',
    sourceControl:
      'Avoid aerosol sprays, harsh volatile cleaners, and craft glues in closed rooms during winter smog.',
    lowCostTip:
      'Build a 4-filter Corsi-Rosenthal cube using a standard box fan and MERV-13 furnace filters for high CADR at low cost.',
  },
};

export function IndoorCoachModule() {
  const { snapshot, familyContext, addLedgerEntry } = useAeris();
  const [selectedRoom, setSelectedRoom] = useState<RoomKey>('bedroom');
  const [loggedKey, setLoggedKey] = useState<string | null>(null);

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
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      className="space-y-6"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-[var(--font-display)] text-2xl font-bold tracking-tight text-slate-50">
            Indoor Air Coach
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Practical filtration, ventilation timing, and source control for your{' '}
            <span className="text-teal-300 font-medium">{familyContext.budgetConstraint}</span> budget
          </p>
        </div>
        <Badge variant={shouldSeal ? 'warning' : 'mint'}>
          <Wind className="h-3.5 w-3.5" />
          {shouldSeal
            ? `US AQI ${aqi}: Keep Windows Sealed`
            : `US AQI ${aqi}: Timed Ventilation Safe`}
        </Badge>
      </div>

      {/* Ventilation & Filtration Strategy Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <AirVent className="h-4 w-4 text-teal-400" />
              Ventilation Decision
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-slate-300">
            <p className="leading-relaxed">
              {shouldSeal
                ? `Outdoor US AQI (${aqi}) is elevated. Keep exterior windows closed and rely on indoor air cleaning rather than natural cross-ventilation.`
                : `Outdoor US AQI (${aqi}) is moderate or good. A 10–15 minute cross-ventilation window away from rush-hour traffic helps clear indoor CO₂.`}
            </p>
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                handleLogAction(
                  shouldSeal ? 'Sealed Windows & Draft Gaps' : 'Timed Clean-Window Ventilation',
                  `Executed based on outdoor US AQI ${aqi}.`
                )
              }
            >
              {loggedKey === (shouldSeal ? 'Sealed Windows & Draft Gaps' : 'Timed Clean-Window Ventilation') ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <PlusCircle className="h-3.5 w-3.5 text-teal-400" />
              )}
              Log Action
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <Filter className="h-4 w-4 text-emerald-400" />
              Filtration Setup ({familyContext.equipment.hepaPurifiers} HEPA)
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-slate-300">
            <p className="leading-relaxed">
              {familyContext.equipment.hepaPurifiers > 0 || familyContext.equipment.hasCorsiRosenthalBox
                ? 'Run filtration continuously on medium/auto in occupied rooms. Avoid ionizers or ozone-generating modes.'
                : 'No dedicated HEPA purifier listed. A DIY Corsi-Rosenthal box (box fan + MERV-13 filters) offers effective particulate capture at a fraction of commercial cost.'}
            </p>
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                handleLogAction(
                  'Ran Indoor Particulate Filtration',
                  'Continuous medium-speed filtration in primary occupied room.'
                )
              }
            >
              {loggedKey === 'Ran Indoor Particulate Filtration' ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <PlusCircle className="h-3.5 w-3.5 text-teal-400" />
              )}
              Log Action
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <Flame className="h-4 w-4 text-amber-400" />
              Indoor Source Awareness
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-slate-300">
            <p className="leading-relaxed">
              Avoid indoor combustion (incense, candles, tobacco, wood) and dry sweeping. Use kitchen exhaust during all cooking to prevent trapped PM2.5 and NO₂ spikes.
            </p>
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                handleLogAction(
                  'Avoided Indoor Smoke & Wet-Mopped',
                  'Eliminated indoor combustion sources and used damp cleaning.'
                )
              }
            >
              {loggedKey === 'Avoided Indoor Smoke & Wet-Mopped' ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <PlusCircle className="h-3.5 w-3.5 text-teal-400" />
              )}
              Log Action
            </Button>
          </CardContent>
        </Card>
      </div>

      {/* Room-Specific Interactive Coach */}
      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <CardTitle className="flex items-center gap-2">
            <Home className="h-4 w-4 text-teal-400" />
            Room-Specific Playbook
          </CardTitle>
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: 'bedroom', label: 'Bedroom' },
                { id: 'kitchen', label: 'Kitchen' },
                { id: 'living', label: 'Living Room' },
                { id: 'kids', label: 'Kids Area' },
              ] as Array<{ id: RoomKey; label: string }>
            ).map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setSelectedRoom(r.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition cursor-pointer ${
                  selectedRoom === r.id
                    ? 'bg-teal-500/15 text-teal-300 border-teal-500/40'
                    : 'bg-slate-900/70 text-slate-400 border-slate-800 hover:text-slate-200'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="rounded-xl bg-slate-900/75 border border-slate-800 p-4">
            <h3 className="font-[var(--font-display)] text-base font-semibold text-teal-200 flex items-center gap-2">
              {selectedRoom === 'kitchen' ? (
                <ChefHat className="h-4 w-4 text-teal-400" />
              ) : (
                <Sparkles className="h-4 w-4 text-teal-400" />
              )}
              {room.title}
            </h3>
            <p className="text-sm text-slate-300 mt-1.5">{room.priority}</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
            <div className="rounded-xl bg-slate-900/60 border border-slate-800/80 p-4 space-y-1.5">
              <div className="text-xs font-semibold uppercase tracking-wider text-teal-300">
                Filtration Guidance
              </div>
              <p className="text-slate-300 text-xs leading-relaxed">{room.filtration}</p>
            </div>
            <div className="rounded-xl bg-slate-900/60 border border-slate-800/80 p-4 space-y-1.5">
              <div className="text-xs font-semibold uppercase tracking-wider text-amber-300">
                Source Control
              </div>
              <p className="text-slate-300 text-xs leading-relaxed">{room.sourceControl}</p>
            </div>
            <div className="rounded-xl bg-slate-900/60 border border-slate-800/80 p-4 space-y-1.5">
              <div className="text-xs font-semibold uppercase tracking-wider text-emerald-300">
                Low-Cost Alternative
              </div>
              <p className="text-slate-300 text-xs leading-relaxed">{room.lowCostTip}</p>
            </div>
          </div>
        </CardContent>
      </Card>
    </motion.div>
  );
}
