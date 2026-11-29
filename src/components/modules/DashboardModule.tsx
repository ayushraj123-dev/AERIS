import { motion, useReducedMotion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowRight,
  Clock,
  CloudFog,
  Database,
  Droplets,
  ExternalLink,
  Info,
  Map as MapIcon,
  Radar,
  Radio,
  RefreshCw,
  ShieldAlert,
  Thermometer,
  Wind,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAeris } from '@/context/AerisContext';
import { formatTimestamp, getAqiMeta, getProvenanceBadge, cn } from '@/lib/utils';
import {
  AERIS_SPRING,
  AnimatedNumber,
  HoverLift,
  LivePulse,
  StaggerItem,
  StaggerSection,
} from '@/components/ui/motion';
import { Badge, Button, Surface } from '@/components/ui/primitives';

function OrbitalAqiGauge({
  aqi,
  scaleLabel,
  ringColor,
  colorClass,
}: {
  aqi: number | null;
  scaleLabel: string;
  ringColor: string;
  colorClass: string;
}) {
  const prefersReduced = useReducedMotion();
  const radius = 64;
  const circumference = 2 * Math.PI * radius;
  const ratio =
    aqi === null || Number.isNaN(aqi)
      ? 0.08
      : Math.min(1, Math.max(0.08, aqi / 300));
  const dashOffset = circumference * (1 - ratio);

  return (
    <div
      className="relative h-40 w-40 sm:h-44 sm:w-44 shrink-0 flex items-center justify-center"
      aria-label={`US AQI Orbital Gauge: ${aqi ?? 'Unavailable'}`}
    >
      <svg
        viewBox="0 0 160 160"
        className="h-full w-full -rotate-90"
        aria-hidden="true"
      >
        {/* Subtle rotating outer tick ring */}
        <motion.circle
          cx="80"
          cy="80"
          r="74"
          fill="none"
          stroke="#CBD5E1"
          strokeWidth="1.5"
          strokeDasharray="2 7"
          animate={prefersReduced ? undefined : { rotate: 360 }}
          transition={
            prefersReduced
              ? undefined
              : { duration: 48, repeat: Infinity, ease: 'linear' }
          }
          style={{ transformOrigin: '80px 80px' }}
        />

        {/* Track circle */}
        <circle
          cx="80"
          cy="80"
          r={radius}
          fill="none"
          stroke="#E2EAF3"
          strokeWidth="10"
        />

        {/* Spring-animated AQI severity arc */}
        <motion.circle
          cx="80"
          cy="80"
          r={radius}
          fill="none"
          stroke={ringColor}
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={circumference}
          initial={
            prefersReduced
              ? { strokeDashoffset: dashOffset }
              : { strokeDashoffset: circumference }
          }
          animate={{ strokeDashoffset: dashOffset }}
          transition={prefersReduced ? { duration: 0 } : AERIS_SPRING}
        />
      </svg>

      {/* Center Numeral */}
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <div
          className={cn(
            'font-[var(--font-display)] text-5xl sm:text-6xl font-extrabold tracking-tight leading-none tabular-nums',
            colorClass
          )}
        >
          <AnimatedNumber value={aqi} decimals={0} />
        </div>
        <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-[#64748B] mt-1.5">
          {scaleLabel}
        </span>
      </div>
    </div>
  );
}

export function DashboardModule() {
  const {
    snapshot,
    loadingSnapshot,
    snapshotError,
    refreshSnapshot,
    recommendation,
    loadingRecommendation,
    refreshRecommendation,
    setActiveModule,
    formatTemperature,
    formatWindSpeed,
    getPrimaryAqiDisplay,
  } = useAeris();
  const prefersReduced = useReducedMotion();

  if (loadingSnapshot && !snapshot) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-52 rounded-2xl bg-[#E2EAF3] border border-[#D3DCE8]" />
        <div className="h-44 rounded-2xl bg-[#E2EAF3] border border-[#D3DCE8]" />
        <div className="h-72 rounded-2xl bg-[#E2EAF3] border border-[#D3DCE8]" />
      </div>
    );
  }

  if (snapshotError && !snapshot) {
    return (
      <Surface variant="elevated" className="p-8 text-center max-w-xl mx-auto mt-12">
        <AlertTriangle className="h-10 w-10 text-[#D97706] mx-auto mb-3" />
        <h2 className="font-[var(--font-display)] text-xl font-bold text-[#0E1726]">
          Telemetry Stream Interrupted
        </h2>
        <p className="text-sm text-[#334155] mt-2 mb-5">{snapshotError}</p>
        <Button onClick={() => void refreshSnapshot()}>
          <RefreshCw className="h-4 w-4" />
          Reconnect Telemetry
        </Button>
      </Surface>
    );
  }

  if (!snapshot) return null;

  const { airQuality, weather, hourlyTrend } = snapshot;
  const primaryAqi = getPrimaryAqiDisplay(airQuality);
  const aqiMeta = getAqiMeta(airQuality.usAqi);
  const primaryProv = getProvenanceBadge(snapshot.primaryProvenance);

  const pollutantCards = [
    { label: 'PM2.5', reading: airQuality.pm25, desc: 'Fine particles (<2.5 µm)', accent: '#0284C7' },
    { label: 'PM10', reading: airQuality.pm10, desc: 'Coarse particles (<10 µm)', accent: '#10B981' },
    { label: 'NO₂', reading: airQuality.no2, desc: 'Traffic & combustion', accent: '#F97316' },
    { label: 'O₃', reading: airQuality.o3, desc: 'Ground-level ozone', accent: '#1D4ED8' },
    { label: 'SO₂', reading: airQuality.so2, desc: 'Sulfur dioxide', accent: '#D97706' },
    { label: 'CO', reading: airQuality.co, desc: 'Carbon monoxide', accent: '#E11D48' },
  ];

  const firstForecastLabel = hourlyTrend.find((p) => p.provenance === 'forecast')?.label;
  const windSpeed = weather.windSpeedKmh;

  return (
    <StaggerSection className="space-y-6">
      {/* Fallback / Partial-Live / Stale-Cache Warning Banner */}
      {snapshot.isFallbackSample ? (
        <StaggerItem>
          <div className="rounded-2xl border border-[#F59E0B]/45 bg-[#FEF3C7] px-4 py-3 flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-[#D97706] shrink-0 mt-0.5" />
            <div className="text-xs sm:text-sm text-[#92400E]">
              <span className="font-semibold">Sample Fallback Active:</span> Live external API was
              unreachable ({snapshot.fallbackReason || 'network error'}). Displaying clearly labeled
              illustrative winter smog data—do not treat these figures as live local measurements.
            </div>
          </div>
        </StaggerItem>
      ) : snapshot.fallbackReason ? (
        <StaggerItem>
          <div className="rounded-2xl border border-[#0EA5E9]/40 bg-[#E0F2FE] px-4 py-3 flex items-start gap-3">
            <Info className="h-5 w-5 text-[#0284C7] shrink-0 mt-0.5" />
            <div className="text-xs sm:text-sm text-[#075985]">
              <span className="font-semibold">Upstream Telemetry Notice:</span>{' '}
              {snapshot.fallbackReason}
            </div>
          </div>
        </StaggerItem>
      ) : null}

      {/* Kinetic Atmospheric Hero with Orbital AQI Gauge */}
      <StaggerItem>
        <Surface variant="elevated" className="p-6 sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#E2EAF3]">
            <div className="flex flex-wrap items-center gap-2.5">
              <LivePulse color={aqiMeta.ringColor} />
              <Badge className={primaryProv.className}>{primaryProv.label}</Badge>
              <span className="text-xs text-[#334155] flex items-center gap-1.5">
                <Database className="h-3.5 w-3.5 text-[#0284C7]" />
                {snapshot.source}
              </span>
            </div>
            <span
              className="text-xs font-mono text-[#334155] flex items-center gap-1.5 tabular-nums"
              title={`Fetched at ${formatTimestamp(snapshot.fetchedAt, snapshot.location.timezone)}`}
            >
              <Clock className="h-3.5 w-3.5 text-[#0284C7]" />
              {formatTimestamp(snapshot.timestamp, snapshot.location.timezone)}
            </span>
          </div>

          <div className="pt-6 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            {/* Orbital Gauge & Primary Guidance */}
            <div className="lg:col-span-7 flex flex-col sm:flex-row items-start sm:items-center gap-6">
              <OrbitalAqiGauge
                aqi={primaryAqi.value}
                scaleLabel={primaryAqi.label}
                ringColor={aqiMeta.ringColor}
                colorClass={aqiMeta.colorClass}
              />

              <div className="space-y-3">
                <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#0284C7]">
                  {snapshot.location.name}, {snapshot.location.country} — Live Index
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <span
                    className={cn(
                      'inline-flex items-center px-3 py-1 rounded-full font-mono text-[11px] font-semibold uppercase tracking-[0.06em] border',
                      aqiMeta.badgeClass
                    )}
                  >
                    {airQuality.category}
                  </span>
                  {airQuality.europeanAqi !== null && (
                    <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-[#F7FAFD] border border-[#D3DCE8] text-xs font-mono font-medium text-[#334155] tabular-nums">
                      EU AQI {airQuality.europeanAqi}
                    </span>
                  )}
                </div>

                <p className="text-base font-semibold text-[#0E1726] max-w-md leading-snug">
                  {aqiMeta.guidanceTier}
                </p>

                <p
                  className="text-xs text-[#64748B] max-w-md flex items-start gap-1.5"
                  aria-label="AQI and particulate averaging period note"
                >
                  <Info className="h-3.5 w-3.5 text-[#0284C7] shrink-0 mt-0.5" />
                  <span>
                    US AQI reflects the provider’s 24-hour / NowCast index, whereas PM2.5 and PM10
                    show current 1-hour modeled concentrations (µg/m³).
                  </span>
                </p>
              </div>
            </div>

            {/* Integrated Fine Particulate & Dispersion Strip */}
            <div className="lg:col-span-5 lg:border-l lg:border-[#E2EAF3] lg:pl-7 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <HoverLift>
                  <div className="rounded-xl bg-[#F7FAFD] border border-[#D3DCE8] p-3.5">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-[#64748B]">
                        PM2.5
                      </span>
                      <span className="h-2 w-2 rounded-full bg-[#0284C7]" aria-hidden="true" />
                    </div>
                    <div className="font-[var(--font-display)] text-3xl font-bold text-[#0E1726] mt-1 tabular-nums">
                      <AnimatedNumber value={airQuality.pm25.value} decimals={1} />
                      <span className="font-mono text-xs font-normal text-[#64748B] ml-1">
                        µg/m³
                      </span>
                    </div>
                  </div>
                </HoverLift>

                <HoverLift>
                  <div className="rounded-xl bg-[#F7FAFD] border border-[#D3DCE8] p-3.5">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-[#64748B]">
                        PM10
                      </span>
                      <span className="h-2 w-2 rounded-full bg-[#10B981]" aria-hidden="true" />
                    </div>
                    <div className="font-[var(--font-display)] text-3xl font-bold text-[#0E1726] mt-1 tabular-nums">
                      <AnimatedNumber value={airQuality.pm10.value} decimals={1} />
                      <span className="font-mono text-xs font-normal text-[#64748B] ml-1">
                        µg/m³
                      </span>
                    </div>
                  </div>
                </HoverLift>
              </div>

              <div className="pt-3 border-t border-[#E2EAF3] space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[#334155] flex items-center gap-1.5">
                    <CloudFog className="h-3.5 w-3.5 text-[#0284C7]" />
                    Boundary Dispersion
                  </span>
                  {(() => {
                    const availability =
                      weather.availability ??
                      (weather.provenance === 'unavailable'
                        ? 'unavailable'
                        : weather.isStale
                        ? 'cached'
                        : weather.provenance === 'sample'
                        ? 'sample'
                        : 'fresh');
                    if (availability === 'unavailable') {
                      return (
                        <Badge className="bg-[#E2EAF3] text-[#475569] border-[#CBD5E1]">
                          UNAVAILABLE
                        </Badge>
                      );
                    }
                    if (availability === 'partial') {
                      return (
                        <Badge className="bg-[#FEF3C7] text-[#92400E] border-[#F59E0B]/45">
                          PARTIAL DATA
                        </Badge>
                      );
                    }
                    if (availability === 'cached') {
                      return (
                        <Badge className="bg-[#E0F2FE] text-[#075985] border-[#0EA5E9]/40">
                          CACHED
                        </Badge>
                      );
                    }
                    if (availability === 'sample' || weather.provenance === 'sample') {
                      return (
                        <Badge className={getProvenanceBadge('sample').className}>
                          SAMPLE DATA
                        </Badge>
                      );
                    }
                    if (weather.providerSource === 'met_no_weather') {
                      return (
                        <Badge className={getProvenanceBadge('modeled').className}>
                          MODELED — MET Norway
                        </Badge>
                      );
                    }
                    return (
                      <Badge className={getProvenanceBadge(weather.provenance).className}>
                        MODELED — Open-Meteo
                      </Badge>
                    );
                  })()}
                </div>

                <div className="grid grid-cols-3 gap-2 text-xs">
                  <HoverLift>
                    <div className="rounded-xl bg-[#F7FAFD] border border-[#D3DCE8] px-3 py-2.5 h-full">
                      <div className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#64748B] flex items-center gap-1">
                        <Thermometer className="h-3 w-3 text-[#F97316]" />
                        Temp
                      </div>
                      <div className="font-mono font-semibold text-[#0E1726] mt-1 tabular-nums">
                        {formatTemperature(weather.temperatureC)}
                      </div>
                    </div>
                  </HoverLift>

                  <HoverLift>
                    <div className="rounded-xl bg-[#F7FAFD] border border-[#D3DCE8] px-3 py-2.5 h-full">
                      <div className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#64748B] flex items-center gap-1">
                        <Droplets className="h-3 w-3 text-[#0284C7]" />
                        Humidity
                      </div>
                      <div className="font-mono font-semibold text-[#0E1726] mt-1 tabular-nums">
                        {weather.humidityPct !== null ? `${Math.round(weather.humidityPct)}%` : '—'}
                      </div>
                    </div>
                  </HoverLift>

                  <HoverLift>
                    <div className="rounded-xl bg-[#F7FAFD] border border-[#D3DCE8] px-3 py-2.5 h-full">
                      <div className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#64748B] flex items-center gap-1">
                        <motion.span
                          animate={
                            !prefersReduced && windSpeed !== null && windSpeed > 0.5
                              ? { x: [0, 2.5, 0] }
                              : undefined
                          }
                          transition={{
                            duration: Math.max(0.9, 3.2 - Math.min(2, (windSpeed ?? 5) / 15)),
                            repeat: Infinity,
                            ease: 'easeInOut',
                          }}
                          className="inline-flex"
                        >
                          <Wind className="h-3 w-3 text-[#10B981]" />
                        </motion.span>
                        Wind
                      </div>
                      <div className="font-mono font-semibold text-[#0E1726] mt-1 tabular-nums">
                        {formatWindSpeed(windSpeed)}
                      </div>
                    </div>
                  </HoverLift>
                </div>

                <p className="text-xs text-[#334155] leading-relaxed">{weather.boundaryLayerNote}</p>
                {(weather.attribution || weather.weatherTimestamp) && (
                  <p className="font-mono text-[10px] text-[#64748B] tabular-nums">
                    {weather.attribution ?? 'Weather Forecast'}
                    {weather.weatherTimestamp
                      ? ` · Forecast: ${formatTimestamp(weather.weatherTimestamp, snapshot.location.timezone)}`
                      : ''}
                  </p>
                )}
              </div>
            </div>
          </div>

          {snapshot.measuredStation ? (
            <div className="mt-6 pt-5 border-t border-[#E2EAF3] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Radio className="h-4 w-4 text-[#059669] shrink-0" />
                  <span className="font-[var(--font-display)] font-bold text-sm text-[#0E1726]">
                    {snapshot.measuredStation.name}
                  </span>
                  <Badge variant="mint">
                    {snapshot.measuredStation.distanceKm.toFixed(1)} km away
                  </Badge>
                  <span className="font-mono text-[11px] text-[#64748B]">
                    {snapshot.measuredStation.provider}
                  </span>
                  {snapshot.measuredStation.attribution && (
                    <span className="text-[11px] text-[#64748B]">
                      · {snapshot.measuredStation.attribution}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-[#64748B] tabular-nums">
                  {snapshot.measuredStation.timestamp && (
                    <span>
                      Obs:{' '}
                      {formatTimestamp(
                        snapshot.measuredStation.timestamp,
                        snapshot.location.timezone
                      )}
                    </span>
                  )}
                  {snapshot.measuredStation.stationUrl && (
                    <a
                      href={snapshot.measuredStation.stationUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-sans font-semibold text-[#1D4ED8] hover:underline"
                    >
                      Station page
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              </div>

              {snapshot.measuredStation.pollutants.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {snapshot.measuredStation.pollutants.map((sub) => (
                    <div
                      key={sub.parameter}
                      className="rounded-xl bg-[#F7FAFD] border border-[#D3DCE8] px-3 py-1.5 flex items-baseline gap-2"
                    >
                      <span className="font-mono text-[11px] font-semibold text-[#334155]">
                        {sub.label}
                      </span>
                      <span className="font-mono text-xs font-bold text-[#0E1726] tabular-nums">
                        {sub.value}
                      </span>
                      <span className="font-mono text-[10px] text-[#64748B]">{sub.unit}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            snapshot.stationSearchNote && (
              <div className="mt-6 pt-4 border-t border-[#E2EAF3] flex items-start sm:items-center gap-2 text-xs text-[#334155]">
                <Radio className="h-3.5 w-3.5 text-[#64748B] shrink-0 mt-0.5 sm:mt-0" />
                <span>{snapshot.stationSearchNote}</span>
              </div>
            )
          )}
        </Surface>
      </StaggerItem>

      {/* Analytical Observatory Briefing */}
      <StaggerItem>
        <Surface variant="solid" className="p-6 border-l-4 border-l-[#1D4ED8]">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#E2EAF3]">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-[#E0F2FE] border border-[#0EA5E9]/35 flex items-center justify-center shrink-0">
                <Radar className="h-5 w-5 text-[#1D4ED8]" />
              </div>
              <div>
                <h2 className="font-[var(--font-display)] text-lg font-bold tracking-tight text-[#0E1726]">
                  Observatory Priority Briefing
                </h2>
                <div className="font-mono text-[11px] text-[#64748B]">
                  {recommendation?.generatedBy === 'llm'
                    ? `Synthesized via ${recommendation.modelName}`
                    : 'Grounded Public-Health Synthesis (Deterministic)'}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void refreshRecommendation()}
                disabled={loadingRecommendation}
              >
                <RefreshCw className={cn('h-3.5 w-3.5', loadingRecommendation && 'animate-spin')} />
                Re-evaluate
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setActiveModule('map')}>
                <MapIcon className="h-3.5 w-3.5 text-[#0284C7]" />
                Spatial Map
              </Button>
              <Button size="sm" onClick={() => setActiveModule('planner')}>
                Daily Briefing
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>

          <div className="pt-5">
            {loadingRecommendation && !recommendation ? (
              <div className="h-24 rounded-xl bg-[#E2EAF3] animate-pulse" />
            ) : recommendation ? (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 space-y-3">
                  <h3 className="font-[var(--font-display)] text-xl font-bold text-[#0E1726]">
                    {recommendation.title}
                  </h3>
                  <p className="text-sm text-[#334155] leading-relaxed">
                    {recommendation.recommendation}
                  </p>
                  <div className="rounded-xl bg-[#DCFCE7] border border-[#10B981]/35 px-3.5 py-2.5 flex items-start gap-2 text-xs text-[#065F46]">
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 mt-0.5 text-[#059669]" />
                    <span>
                      <strong className="font-semibold">Alternative:</strong>{' '}
                      {recommendation.alternativeAction}
                    </span>
                  </div>
                </div>

                <div className="lg:col-span-5 lg:border-l lg:border-[#E2EAF3] lg:pl-6 space-y-3 text-xs">
                  <div className="space-y-1">
                    <div className="font-semibold text-[#0E1726] flex items-center gap-1.5">
                      <Info className="h-3.5 w-3.5 text-[#0284C7]" />
                      Evidence &amp; Context
                    </div>
                    <p className="text-[#334155] leading-relaxed">{recommendation.reasoning}</p>
                  </div>

                  <div className="space-y-1 pt-2.5 border-t border-[#E2EAF3]">
                    <div className="font-semibold text-[#92400E] flex items-center gap-1.5">
                      <ShieldAlert className="h-3.5 w-3.5 text-[#D97706]" />
                      Uncertainty &amp; Assumptions
                    </div>
                    <p className="text-[#334155] leading-relaxed">
                      {recommendation.confidenceOrUncertainty}
                    </p>
                    <ul className="list-disc list-inside text-[#64748B] space-y-0.5">
                      {recommendation.assumptions.slice(0, 2).map((a, idx) => (
                        <li key={idx}>{a}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-sm text-[#64748B]">No recommendation available yet.</p>
            )}
          </div>
        </Surface>
      </StaggerItem>

      {/* 36-Hour Atmospheric Trajectory */}
      <StaggerItem>
        <Surface variant="solid" className="p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-5">
            <div>
              <h2 className="font-[var(--font-display)] text-lg font-bold tracking-tight text-[#0E1726]">
                36-Hour Particulate &amp; AQI Trajectory
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                Seamless transition from recent {snapshot.isFallbackSample ? 'sample' : 'modeled'} hours
                into atmospheric forecast
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <Badge variant="cyan">US AQI</Badge>
              <Badge variant="mint">PM2.5 (µg/m³)</Badge>
            </div>
          </div>

          {hourlyTrend.length > 0 ? (
            <div
              role="region"
              aria-label="36-hour US AQI and PM2.5 trajectory chart"
              className="h-72 w-full"
            >
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={hourlyTrend} margin={{ top: 12, right: 12, left: -18, bottom: 0 }}>
                  <defs>
                    <pattern
                      id="aerisHatchAqi"
                      patternUnits="userSpaceOnUse"
                      width="6"
                      height="6"
                      patternTransform="rotate(45)"
                    >
                      <line
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="6"
                        stroke="#0284C7"
                        strokeWidth="1.5"
                        strokeOpacity="0.24"
                      />
                    </pattern>
                    <pattern
                      id="aerisDotsPm25"
                      patternUnits="userSpaceOnUse"
                      width="6"
                      height="6"
                    >
                      <circle cx="2" cy="2" r="1.1" fill="#10B981" fillOpacity="0.32" />
                    </pattern>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2EAF3" vertical={false} />
                  <XAxis
                    dataKey="label"
                    stroke="#64748B"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                    interval="preserveStartEnd"
                  />
                  <YAxis stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #D3DCE8',
                      borderRadius: '12px',
                      boxShadow: '0 10px 25px rgba(14, 23, 38, 0.1)',
                      fontSize: '12px',
                      color: '#0E1726',
                    }}
                    formatter={(value, name) => [
                      value ?? 'N/A',
                      name === 'usAqi' ? 'US AQI' : 'PM2.5 (µg/m³)',
                    ]}
                    labelFormatter={(label, payload) => {
                      const prov = payload?.[0]?.payload?.provenance as string | undefined;
                      return `${label} · ${prov ?? 'data'}`;
                    }}
                  />
                  {firstForecastLabel && (
                    <ReferenceLine
                      x={firstForecastLabel}
                      stroke="#F97316"
                      strokeDasharray="4 4"
                      label={{
                        value: 'Forecast →',
                        fill: '#EA580C',
                        fontSize: 11,
                        position: 'insideTopRight',
                      }}
                    />
                  )}
                  <Area
                    type="monotone"
                    dataKey="usAqi"
                    stroke="#0284C7"
                    strokeWidth={2.25}
                    fill="url(#aerisHatchAqi)"
                    connectNulls
                    isAnimationActive
                  />
                  <Area
                    type="monotone"
                    dataKey="pm25"
                    stroke="#10B981"
                    strokeWidth={2}
                    fill="url(#aerisDotsPm25)"
                    connectNulls
                    isAnimationActive
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-44 flex items-center justify-center text-sm text-[#64748B]">
              Hourly trend data is not available for this location.
            </div>
          )}
        </Surface>
      </StaggerItem>

      {/* Six-Pollutant Instrument Tiles */}
      <StaggerItem>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {pollutantCards.map((p) => {
            const prov = getProvenanceBadge(p.reading.provenance);
            return (
              <HoverLift key={p.label}>
                <Surface
                  variant="solid"
                  className="p-4 h-full hover:border-[#0284C7]/60 transition-colors"
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="flex items-center gap-1.5 font-mono text-xs font-bold text-[#0E1726]">
                      <span
                        className="h-2 w-2 rounded-full shrink-0"
                        style={{ backgroundColor: p.accent }}
                        aria-hidden="true"
                      />
                      {p.label}
                    </span>
                    <span
                      className={cn(
                        'font-mono text-[9px] font-semibold uppercase tracking-[0.06em] px-1.5 py-0.5 rounded-full border',
                        prov.className
                      )}
                    >
                      {prov.label}
                    </span>
                  </div>
                  <div className="font-[var(--font-display)] text-2xl font-bold text-[#0E1726] tabular-nums">
                    <AnimatedNumber value={p.reading.value} decimals={1} fallback="N/A" />
                  </div>
                  <div className="font-mono text-[11px] text-[#64748B] mt-0.5">{p.reading.unit}</div>
                  <div className="text-[11px] text-[#334155] mt-2 truncate" title={p.desc}>
                    {p.desc}
                  </div>
                </Surface>
              </HoverLift>
            );
          })}
        </div>
      </StaggerItem>
    </StaggerSection>
  );
}
