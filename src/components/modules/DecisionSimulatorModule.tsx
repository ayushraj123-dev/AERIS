import { useMemo, useState } from 'react';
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
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '@/context/AuthContext';
import { useAeris } from '@/context/AerisContext';
import {
  calculateTransportEmissionsDiff,
  EMISSION_FACTORS_KG_PER_KM,
  EMISSION_FACTOR_SOURCE,
} from '@/lib/emissions';
import {
  AnimatedNumber,
  HoverLift,
  StaggerItem,
  StaggerSection,
} from '@/components/ui/motion';
import {
  Badge,
  Button,
  Input,
  Select,
  Surface,
} from '@/components/ui/primitives';
import type { CommuteMode } from '../../../shared/types';

export function DecisionSimulatorModule() {
  const { user, profile } = useAuth();
  const { snapshot, familyContext, addLedgerEntry, modulePreferences, updateModulePrefs } = useAeris();
  const [baselineMode, setBaselineMode] = useState<CommuteMode>(
    user ? modulePreferences.simulator.baselineMode : familyContext.commuteMode
  );
  const [distanceKm, setDistanceKm] = useState<number>(
    user ? modulePreferences.simulator.distanceKm : familyContext.commuteDistanceKm || 10
  );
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
    shortName: string;
    icon: React.ComponentType<{ className?: string }>;
    exposureTier: string;
    tradeOff: string;
    color: string;
  }> = [
    {
      id: 'remote',
      name: 'Remote / Telework Day',
      shortName: 'Remote',
      icon: Laptop,
      exposureTier: 'Lowest (avoids roadside traffic plume)',
      tradeOff: 'Eliminates commute tailpipe emissions and traffic exposure; depends on job flexibility.',
      color: '#10B981',
    },
    {
      id: 'cycling',
      name: 'Cycling (Side-Street Route)',
      shortName: 'Cycling',
      icon: Bike,
      exposureTier: highSmog
        ? 'High inhaled dose during smog (avoid vigorous pace or wear valved N95)'
        : 'Moderate (elevated breathing rate near roads)',
      tradeOff: 'Zero tailpipe emissions, but higher ventilation rate increases particulate intake on high-AQI days.',
      color: '#0EA5E9',
    },
    {
      id: 'public_transit',
      name: 'Metro / Electric Bus',
      shortName: 'Transit',
      icon: TrainFront,
      exposureTier: highSmog ? 'Moderate (wear N95 on platforms)' : 'Low–Moderate',
      tradeOff: 'Lower per-passenger emissions than solo car; brief station/platform exposure.',
      color: '#1D4ED8',
    },
    {
      id: 'car',
      name: 'Passenger Car (Recirculation On)',
      shortName: 'Car',
      icon: Car,
      exposureTier: 'Lower cabin PM if recirculation + cabin filter are maintained',
      tradeOff: 'Shields occupants from outdoor smog if recirculated, but adds tailpipe emissions and urban NO₂.',
      color: '#F59E0B',
    },
  ];

  const chartData = useMemo(
    () =>
      transportOptions.map((opt) => {
        const diff = calculateTransportEmissionsDiff(baselineMode, opt.id, distanceKm);
        return {
          name: opt.shortName,
          kgCo2e: diff.toKg,
          savedKg: diff.savedKg,
          color: opt.color,
        };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [baselineMode, distanceKm]
  );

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
    if (user && profile?.privacy.saveSimulatorHistory !== false) {
      const nextHistory = [
        {
          id: `sim-${Date.now()}`,
          timestamp: new Date().toISOString(),
          fromMode: baselineMode,
          toMode,
          distanceKm,
          co2SavedKg: diff.savedKg,
        },
        ...modulePreferences.simulator.history,
      ].slice(0, 12);
      updateModulePrefs({
        simulator: {
          baselineMode,
          distanceKm,
          history: nextHistory,
        },
      });
    }
    setLoggedId(toMode);
    setTimeout(() => setLoggedId(null), 2200);
  }

  return (
    <StaggerSection className="space-y-6">
      <StaggerItem>
        <div className="pb-4 border-b border-[#D3DCE8]">
          <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#0284C7] mb-1">
            Analytical Trade-Off Lab
          </div>
          <h1 className="font-[var(--font-display)] text-3xl sm:text-4xl font-bold tracking-tight leading-[1.08] text-[#0E1726]">
            Decision Simulator
          </h1>
          <p className="text-sm text-[#334155] mt-1.5">
            Compare transport carbon math and qualitative particulate exposure tiers with transparent assumptions.
          </p>
        </div>
      </StaggerItem>

      {/* Scenario Parameters & Real-Time Emissions Chart */}
      <StaggerItem>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <Surface variant="elevated" className="lg:col-span-5 p-6 space-y-5">
            <div className="flex items-center gap-2 font-[var(--font-display)] text-lg font-bold text-[#0E1726]">
              <GitCompareArrows className="h-4 w-4 text-[#0284C7]" />
              Scenario Parameters
            </div>

            <div>
              <label
                htmlFor="sim-baseline-mode"
                className="block text-xs font-semibold text-[#334155] mb-1.5"
              >
                Baseline Commute Mode
              </label>
              <Select
                id="sim-baseline-mode"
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

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="sim-distance" className="font-semibold text-[#334155]">
                  Trip Distance (km)
                </label>
                <span className="font-mono font-bold text-[#1D4ED8] tabular-nums">
                  {distanceKm} km
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={80}
                value={Math.min(80, distanceKm)}
                onChange={(e) => setDistanceKm(Number(e.target.value))}
                aria-label="Trip distance slider"
                className="w-full accent-[#1D4ED8] cursor-pointer"
              />
              <Input
                id="sim-distance"
                type="number"
                min={0}
                max={250}
                value={distanceKm}
                onChange={(e) => setDistanceKm(Math.max(0, Number(e.target.value)))}
              />
            </div>

            <div className="rounded-xl bg-[#E2EAF3] border border-[#D3DCE8] p-3 flex items-center justify-between text-xs">
              <span className="text-[#334155] font-medium">Active Atmospheric Context</span>
              <span className="font-mono font-bold text-[#0E1726] tabular-nums">US AQI {aqi}</span>
            </div>
          </Surface>

          <Surface variant="solid" className="lg:col-span-7 p-6 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2 pb-4">
              <div>
                <h2 className="font-[var(--font-display)] text-lg font-bold tracking-tight text-[#0E1726]">
                  Trip Emissions Comparison (kg CO₂e)
                </h2>
                <p className="text-xs text-[#64748B]">
                  Calculated from distance × DEFRA/EPA passenger-km factors
                </p>
              </div>
              <Badge variant="cyan">{distanceKm} km trip</Badge>
            </div>

            <div
              role="region"
              aria-label="Commute mode emissions comparison bar chart"
              className="h-56 w-full"
            >
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} layout="vertical" margin={{ top: 4, right: 20, left: 8, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2EAF3" horizontal={false} />
                  <XAxis type="number" stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis
                    type="category"
                    dataKey="name"
                    stroke="#334155"
                    fontSize={12}
                    tickLine={false}
                    axisLine={false}
                    width={64}
                  />
                  <Tooltip
                    cursor={{ fill: '#F7FAFD' }}
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #D3DCE8',
                      borderRadius: '12px',
                      boxShadow: '0 10px 25px rgba(14, 23, 38, 0.1)',
                      fontSize: '12px',
                      color: '#0E1726',
                    }}
                    formatter={(val) => [`${val} kg CO₂e`, 'Trip Emissions']}
                  />
                  <Bar dataKey="kgCo2e" radius={[0, 8, 8, 0]} barSize={22}>
                    {chartData.map((entry, idx) => (
                      <Cell key={idx} fill={entry.color} fillOpacity={0.95} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Surface>
        </div>
      </StaggerItem>

      {/* Transport Alternatives Grid */}
      <StaggerItem>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {transportOptions.map((opt) => {
            const Icon = opt.icon;
            const diff = calculateTransportEmissionsDiff(baselineMode, opt.id, distanceKm);
            return (
              <HoverLift key={opt.id}>
                <Surface variant="solid" className="p-5 h-full space-y-4 flex flex-col justify-between">
                  <div className="space-y-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-3">
                        <div
                          className="h-10 w-10 rounded-xl flex items-center justify-center shrink-0 text-white"
                          style={{ backgroundColor: opt.color }}
                        >
                          <Icon className="h-4 w-4" />
                        </div>
                        <div>
                          <h3 className="font-[var(--font-display)] text-base font-bold text-[#0E1726]">
                            {opt.name}
                          </h3>
                          <div className="text-xs text-[#64748B] font-mono tabular-nums">
                            <AnimatedNumber value={diff.toKg} decimals={2} /> kg CO₂e / trip
                          </div>
                        </div>
                      </div>
                      {diff.savedKg > 0 && (
                        <Badge variant="mint">
                          -<AnimatedNumber value={diff.savedKg} decimals={2} /> kg CO₂e
                        </Badge>
                      )}
                    </div>

                    <div className="border-y border-[#E2EAF3] divide-y divide-[#E2EAF3] text-xs">
                      <div className="py-2.5">
                        <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[#64748B] block mb-0.5">
                          Exposure Tier
                        </span>
                        <span className="text-[#0E1726] leading-relaxed">{opt.exposureTier}</span>
                      </div>
                      <div className="py-2.5">
                        <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[#64748B] block mb-0.5">
                          Trade-Off
                        </span>
                        <span className="text-[#334155] leading-relaxed">{opt.tradeOff}</span>
                      </div>
                    </div>
                  </div>

                  <Button
                    variant="secondary"
                    size="sm"
                    className="self-start"
                    onClick={() => commitTransportChoice(opt.id, opt.name, opt.exposureTier)}
                  >
                    {loggedId === opt.id ? (
                      <Check className="h-3.5 w-3.5 text-[#059669]" />
                    ) : (
                      <PlusCircle className="h-3.5 w-3.5 text-[#0284C7]" />
                    )}
                    {loggedId === opt.id ? 'Logged to Impact Ledger' : 'Log Decision to Ledger'}
                  </Button>
                </Surface>
              </HoverLift>
            );
          })}
        </div>
      </StaggerItem>

      {/* Qualitative Activity Alternatives */}
      <StaggerItem>
        <Surface variant="editorial" className="p-6 space-y-4">
          <div className="flex items-center gap-2 font-[var(--font-display)] text-base font-bold text-[#0E1726]">
            <Trees className="h-4 w-4 text-[#059669]" />
            Outdoor Activity Alternatives (Qualitative Exposure Comparison)
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {activityOptions.map((act) => (
              <HoverLift key={act.id}>
                <div className="rounded-2xl bg-white border border-[#D3DCE8] p-4 h-full space-y-2 text-xs shadow-[0_4px_14px_rgba(14,23,38,0.04)]">
                  <div className="font-[var(--font-display)] font-bold text-base text-[#0E1726]">
                    {act.name}
                  </div>
                  <p className="text-[#334155] leading-relaxed">{act.exposureNote}</p>
                  <p className="text-[#64748B]">Trade-off: {act.tradeOff}</p>
                </div>
              </HoverLift>
            ))}
          </div>
        </Surface>
      </StaggerItem>

      {/* Transparent Modeling Assumptions */}
      <StaggerItem>
        <Surface variant="solid" className="p-4 flex items-start gap-3 text-xs text-[#334155]">
          <AlertCircle className="h-4 w-4 text-[#0284C7] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="font-semibold text-[#0E1726]">Transparent Modeling Assumptions</div>
            <p className="leading-relaxed">
              Transport carbon differences are computed from {EMISSION_FACTOR_SOURCE}. Personal PM2.5
              exposure depends on ventilation, mask fit, and route proximity to traffic; AERIS reports
              qualitative exposure tiers rather than inventing unverified numeric exposure percentages.
            </p>
          </div>
        </Surface>
      </StaggerItem>
    </StaggerSection>
  );
}
