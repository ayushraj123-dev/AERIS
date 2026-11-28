import { useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertCircle,
  Bike,
  Car,
  Check,
  GitCompareArrows,
  Laptop,
  PlusCircle,
  TrainFront,
  Trees,
} from 'lucide-react';
import { useAeris } from '@/context/AerisContext';
import {
  calculateTransportEmissionsDiff,
  EMISSION_FACTORS_KG_PER_KM,
  EMISSION_FACTOR_SOURCE,
} from '@/lib/emissions';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Select,
} from '@/components/ui/primitives';
import type { CommuteMode } from '../../../shared/types';

export function DecisionSimulatorModule() {
  const { snapshot, familyContext, addLedgerEntry } = useAeris();
  const [baselineMode, setBaselineMode] = useState<CommuteMode>(familyContext.commuteMode);
  const [distanceKm, setDistanceKm] = useState<number>(familyContext.commuteDistanceKm || 10);
  const [loggedId, setLoggedId] = useState<string | null>(null);

  const aqi = snapshot?.airQuality.usAqi ?? 120;
  const highSmog = aqi > 150;
  const forecast12hAqis = snapshot
    ? snapshot.hourlyTrend
        .filter((p) => p.provenance === 'forecast' && p.usAqi !== null)
        .slice(0, 12)
        .map((p) => p.usAqi as number)
    : [];
  const next12hForecastLow = forecast12hAqis.length > 0 ? Math.min(...forecast12hAqis) : null;

  const transportOptions: Array<{
    id: CommuteMode;
    name: string;
    icon: React.ComponentType<{ className?: string }>;
    exposureTier: string;
    tradeOff: string;
  }> = [
    {
      id: 'public_transit',
      name: 'Metro / Electric Bus',
      icon: TrainFront,
      exposureTier: highSmog ? 'Moderate (wear N95 on platforms)' : 'Low–Moderate',
      tradeOff: 'Lower per-passenger emissions than solo car; brief station/platform exposure.',
    },
    {
      id: 'remote',
      name: 'Remote / Telework Day',
      icon: Laptop,
      exposureTier: 'Lowest (avoids roadside traffic plume)',
      tradeOff: 'Eliminates commute tailpipe emissions and traffic exposure; depends on job flexibility.',
    },
    {
      id: 'cycling',
      name: 'Cycling (Side-Street Route)',
      icon: Bike,
      exposureTier: highSmog
        ? 'High inhaled dose during smog (avoid vigorous pace or wear valved N95)'
        : 'Moderate (elevated breathing rate near roads)',
      tradeOff: 'Zero tailpipe emissions, but higher ventilation rate increases particulate intake on high-AQI days.',
    },
    {
      id: 'car',
      name: 'Passenger Car (Recirculation On)',
      icon: Car,
      exposureTier: 'Lower cabin PM if recirculation + cabin filter are maintained',
      tradeOff: 'Shields occupants from outdoor smog if recirculated, but adds tailpipe emissions and urban NO₂.',
    },
  ];

  const activityOptions = [
    {
      id: 'act-indoor',
      name: 'Indoor Mobility / Home Strength',
      exposureNote: 'Avoids outdoor particulate spikes; keeps breathing rate in filtered indoor air.',
      tradeOff: 'Requires minimal space; lacks outdoor daylight.',
    },
    {
      id: 'act-timed',
      name: 'Timed Low-AQI Window Walk',
      exposureNote: `Target afternoon/lower-AQI forecast hours (${
        next12hForecastLow !== null
          ? `next 12h forecast low: ${next12hForecastLow} AQI`
          : '12h forecast unavailable'
      }) away from arterial roads.`,
      tradeOff: 'Preserves outdoor routine with lower intensity, though regional smog may still persist.',
    },
  ];

  function commitTransportChoice(toMode: CommuteMode, label: string, exposureTier: string) {
    const diff = calculateTransportEmissionsDiff(baselineMode, toMode, distanceKm);
    addLedgerEntry({
      title: `Switched commute: ${EMISSION_FACTORS_KG_PER_KM[baselineMode].label} → ${label}`,
      category: 'transport',
      notes: `Simulated ${distanceKm} km trip under US AQI ${aqi}.`,
      transportComparison: {
        fromMode: baselineMode,
        toMode,
        distanceKm,
        co2SavedKg: diff.savedKg,
        emissionFactorSource: diff.source,
        assumptions: diff.assumptions,
      },
      exposureNote: exposureTier,
    });
    setLoggedId(toMode);
    setTimeout(() => setLoggedId(null), 2200);
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      className="space-y-6"
    >
      <div>
        <h1 className="font-[var(--font-display)] text-2xl font-bold tracking-tight text-slate-50">
          Decision Simulator
        </h1>
        <p className="text-sm text-slate-400 mt-1">
          Compare transport and activity trade-offs with transparent assumptions—without fabricated exposure percentages.
        </p>
      </div>

      {/* Simulation Parameters */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <GitCompareArrows className="h-4 w-4 text-teal-400" />
            Commute Comparison Parameters
          </CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1.5">
              Baseline Commute Mode
            </label>
            <Select
              value={baselineMode}
              onChange={(e) => setBaselineMode(e.target.value as CommuteMode)}
            >
              <option value="car">Average Passenger Car</option>
              <option value="mixed">Mixed Car + Transit</option>
              <option value="public_transit">Public Transit</option>
              <option value="cycling">Cycling</option>
              <option value="walking">Walking</option>
            </Select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1.5">
              Trip Distance (km)
            </label>
            <Input
              type="number"
              min={0}
              max={250}
              value={distanceKm}
              onChange={(e) => setDistanceKm(Math.max(0, Number(e.target.value)))}
            />
          </div>
          <div className="rounded-xl bg-slate-900/75 border border-slate-800 p-3 text-xs text-slate-300">
            <span className="text-slate-400">Current Context:</span> US AQI{' '}
            <span className="font-mono font-semibold text-teal-300">{aqi}</span>
          </div>
        </CardContent>
      </Card>

      {/* Transport Alternatives Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {transportOptions.map((opt) => {
          const Icon = opt.icon;
          const diff = calculateTransportEmissionsDiff(baselineMode, opt.id, distanceKm);
          return (
            <Card key={opt.id}>
              <CardContent className="pt-5 space-y-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="h-9 w-9 rounded-xl bg-teal-500/15 border border-teal-500/30 flex items-center justify-center">
                      <Icon className="h-4 w-4 text-teal-300" />
                    </div>
                    <div>
                      <h3 className="font-[var(--font-display)] text-sm font-semibold text-slate-100">
                        {opt.name}
                      </h3>
                      <div className="text-xs text-slate-400 font-mono">
                        {diff.toKg} kg CO₂e / trip
                      </div>
                    </div>
                  </div>
                  {diff.savedKg > 0 && (
                    <Badge variant="mint">-{diff.savedKg} kg CO₂e vs baseline</Badge>
                  )}
                </div>

                <div className="rounded-xl bg-slate-900/70 border border-slate-800/80 p-3 text-xs space-y-1.5">
                  <div>
                    <span className="font-semibold text-slate-200">Exposure Tier: </span>
                    <span className="text-slate-300">{opt.exposureTier}</span>
                  </div>
                  <div>
                    <span className="font-semibold text-slate-200">Trade-off: </span>
                    <span className="text-slate-400">{opt.tradeOff}</span>
                  </div>
                </div>

                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => commitTransportChoice(opt.id, opt.name, opt.exposureTier)}
                >
                  {loggedId === opt.id ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <PlusCircle className="h-3.5 w-3.5 text-teal-400" />
                  )}
                  {loggedId === opt.id ? 'Logged to Impact Ledger' : 'Log Decision to Ledger'}
                </Button>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Activity Alternatives */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Trees className="h-4 w-4 text-emerald-400" />
            Outdoor Activity Alternatives (Qualitative Exposure Comparison)
          </CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {activityOptions.map((act) => (
            <div
              key={act.id}
              className="rounded-xl bg-slate-900/70 border border-slate-800 p-4 space-y-2 text-xs"
            >
              <div className="font-semibold text-sm text-slate-100">{act.name}</div>
              <p className="text-slate-300 leading-relaxed">{act.exposureNote}</p>
              <p className="text-slate-400">Trade-off: {act.tradeOff}</p>
            </div>
          ))}
        </CardContent>
      </Card>

      {/* Transparent Assumptions */}
      <Card className="border-slate-800/90 bg-slate-900/40">
        <CardContent className="pt-5 flex items-start gap-3 text-xs text-slate-400">
          <AlertCircle className="h-4 w-4 text-teal-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="font-semibold text-slate-200">Transparent Modeling Assumptions</div>
            <p>
              Transport carbon differences are computed from {EMISSION_FACTOR_SOURCE}. Personal PM2.5
              exposure depends on ventilation, mask fit, and route proximity to traffic; therefore,
              AERIS reports qualitative exposure tiers rather than inventing unverified numeric exposure
              percentages.
            </p>
          </div>
        </CardContent>
      </Card>
    </motion.div>
  );
}
