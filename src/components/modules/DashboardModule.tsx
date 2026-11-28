import { motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowRight,
  Clock,
  CloudFog,
  Database,
  Droplets,
  Info,
  RefreshCw,
  ShieldAlert,
  Sparkles,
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
import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from '@/components/ui/primitives';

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
  } = useAeris();

  if (loadingSnapshot && !snapshot) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-44 rounded-2xl bg-slate-900/70 border border-slate-800" />
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 rounded-2xl bg-slate-900/70 border border-slate-800" />
          ))}
        </div>
        <div className="h-72 rounded-2xl bg-slate-900/70 border border-slate-800" />
      </div>
    );
  }

  if (snapshotError && !snapshot) {
    return (
      <Card className="p-8 text-center max-w-xl mx-auto mt-10">
        <AlertTriangle className="h-10 w-10 text-amber-400 mx-auto mb-3" />
        <h2 className="font-[var(--font-display)] text-lg font-semibold text-slate-100">
          Unable to Load Air Quality Telemetry
        </h2>
        <p className="text-sm text-slate-400 mt-2 mb-5">{snapshotError}</p>
        <Button onClick={() => void refreshSnapshot()}>
          <RefreshCw className="h-4 w-4" />
          Retry Connection
        </Button>
      </Card>
    );
  }

  if (!snapshot) return null;

  const { airQuality, weather, hourlyTrend } = snapshot;
  const aqiMeta = getAqiMeta(airQuality.usAqi);
  const primaryProv = getProvenanceBadge(snapshot.primaryProvenance);

  const pollutantCards = [
    { label: 'PM2.5', reading: airQuality.pm25, desc: 'Fine inhalable particles' },
    { label: 'PM10', reading: airQuality.pm10, desc: 'Coarse particulate matter' },
    { label: 'NO₂', reading: airQuality.no2, desc: 'Traffic & combustion gas' },
    { label: 'O₃', reading: airQuality.o3, desc: 'Ground-level ozone' },
    { label: 'SO₂', reading: airQuality.so2, desc: 'Sulfur dioxide' },
    { label: 'CO', reading: airQuality.co, desc: 'Carbon monoxide' },
  ];

  // Find transition index between past/modeled and forecast for chart reference
  const firstForecastLabel = hourlyTrend.find((p) => p.provenance === 'forecast')?.label;

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      className="space-y-6"
    >
      {/* Fallback Warning Banner if Sample Data */}
      {snapshot.isFallbackSample && (
        <div className="rounded-2xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 flex items-start gap-3">
          <AlertTriangle className="h-5 w-5 text-amber-300 shrink-0 mt-0.5" />
          <div className="text-xs sm:text-sm text-amber-200/90">
            <span className="font-semibold">Sample Fallback Active:</span> Live external API was
            unreachable ({snapshot.fallbackReason || 'network error'}). Displaying clearly labeled
            illustrative winter smog data—do not treat these numbers as live local measurements.
          </div>
        </div>
      )}

      {/* Hero Row: Primary AQI + Atmospheric Weather Context */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Card className="lg:col-span-2 relative overflow-hidden">
          <div
            className="absolute -right-16 -top-16 h-56 w-56 rounded-full blur-3xl opacity-20 pointer-events-none"
            style={{ backgroundColor: aqiMeta.ringColor }}
          />
          <CardContent className="pt-6 pb-6">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div className="flex flex-wrap items-center gap-2">
                <Badge className={primaryProv.className}>{primaryProv.label}</Badge>
                <span className="text-xs text-slate-400 flex items-center gap-1.5">
                  <Database className="h-3.5 w-3.5 text-slate-500" />
                  {snapshot.source}
                </span>
              </div>
              <span
                className="text-xs font-mono text-slate-400 flex items-center gap-1.5"
                title={`Fetched at ${formatTimestamp(snapshot.fetchedAt, snapshot.location.timezone)}`}
              >
                <Clock className="h-3.5 w-3.5 text-teal-400" />
                {formatTimestamp(snapshot.timestamp, snapshot.location.timezone)}
              </span>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-6">
              <div>
                <div className="text-xs uppercase tracking-wider text-slate-400 font-medium">
                  {snapshot.location.name}, {snapshot.location.country} • US AQI
                </div>
                <div className="flex items-baseline gap-4 mt-2">
                  <span
                    className={cn(
                      'font-[var(--font-display)] text-5xl sm:text-6xl font-bold tracking-tight',
                      aqiMeta.colorClass
                    )}
                  >
                    {airQuality.usAqi ?? '—'}
                  </span>
                  <div className="space-y-1">
                    <span
                      className={cn(
                        'inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold border',
                        aqiMeta.badgeClass
                      )}
                    >
                      {airQuality.category}
                    </span>
                    {airQuality.europeanAqi !== null && (
                      <div className="text-xs text-slate-400 font-mono">
                        EU AQI: {airQuality.europeanAqi}
                      </div>
                    )}
                  </div>
                </div>
                <p className="text-sm text-slate-300 mt-3 max-w-xl">{aqiMeta.guidanceTier}</p>
                <p
                  className="text-[11px] text-slate-400 mt-2 max-w-xl flex items-start gap-1.5"
                  aria-label="AQI and particulate averaging period note"
                >
                  <Info className="h-3.5 w-3.5 text-teal-400 shrink-0 mt-0.5" />
                  <span>
                    US AQI reflects the provider’s 24-hour / NowCast index, whereas PM2.5 and PM10
                    show current 1-hour modeled concentrations (µg/m³).
                  </span>
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:min-w-[220px]">
                <div className="rounded-xl bg-slate-900/80 border border-slate-800/80 p-3">
                  <div className="text-[11px] uppercase tracking-wider text-slate-400">PM2.5</div>
                  <div className="font-mono text-lg font-semibold text-slate-100 mt-0.5">
                    {airQuality.pm25.value !== null ? airQuality.pm25.value.toFixed(1) : '—'}
                    <span className="text-xs text-slate-400 ml-1">µg/m³</span>
                  </div>
                </div>
                <div className="rounded-xl bg-slate-900/80 border border-slate-800/80 p-3">
                  <div className="text-[11px] uppercase tracking-wider text-slate-400">PM10</div>
                  <div className="font-mono text-lg font-semibold text-slate-100 mt-0.5">
                    {airQuality.pm10.value !== null ? airQuality.pm10.value.toFixed(1) : '—'}
                    <span className="text-xs text-slate-400 ml-1">µg/m³</span>
                  </div>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Weather & Dispersion Card */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              <CloudFog className="h-4 w-4 text-teal-400" />
              Dispersion & Weather
            </CardTitle>
            <Badge className={getProvenanceBadge(weather.provenance).className}>
              {getProvenanceBadge(weather.provenance).label}
            </Badge>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-3 gap-2 pt-1">
              <div className="rounded-xl bg-slate-900/70 border border-slate-800/70 p-2.5">
                <div className="flex items-center gap-1 text-[11px] text-slate-400">
                  <Thermometer className="h-3 w-3 text-teal-400" />
                  Temp
                </div>
                <div className="font-mono text-sm font-semibold mt-1">
                  {weather.temperatureC !== null ? `${weather.temperatureC.toFixed(1)}°C` : '—'}
                </div>
              </div>
              <div className="rounded-xl bg-slate-900/70 border border-slate-800/70 p-2.5">
                <div className="flex items-center gap-1 text-[11px] text-slate-400">
                  <Droplets className="h-3 w-3 text-sky-400" />
                  RH
                </div>
                <div className="font-mono text-sm font-semibold mt-1">
                  {weather.humidityPct !== null ? `${Math.round(weather.humidityPct)}%` : '—'}
                </div>
              </div>
              <div className="rounded-xl bg-slate-900/70 border border-slate-800/70 p-2.5">
                <div className="flex items-center gap-1 text-[11px] text-slate-400">
                  <Wind className="h-3 w-3 text-emerald-400" />
                  Wind
                </div>
                <div className="font-mono text-sm font-semibold mt-1">
                  {weather.windSpeedKmh !== null ? `${weather.windSpeedKmh.toFixed(1)} km/h` : '—'}
                </div>
              </div>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed bg-slate-900/60 border border-slate-800/70 rounded-xl p-3">
              {weather.boundaryLayerNote}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Priority AI Recommendation Card */}
      <Card className="border-teal-500/25 bg-gradient-to-br from-[#0D1623] via-[#0D1420] to-[#0A181B]">
        <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-xl bg-teal-500/15 border border-teal-500/30 flex items-center justify-center">
              <Sparkles className="h-4 w-4 text-teal-300" />
            </div>
            <div>
              <CardTitle>Priority AI Recommendation</CardTitle>
              <div className="text-xs text-slate-400">
                {recommendation?.generatedBy === 'llm'
                  ? `Grounded LLM (${recommendation.modelName})`
                  : 'Grounded Public-Health Engine (Deterministic)'}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void refreshRecommendation()}
              disabled={loadingRecommendation}
            >
              <RefreshCw className={cn('h-3.5 w-3.5', loadingRecommendation && 'animate-spin')} />
              Re-evaluate
            </Button>
            <Button size="sm" onClick={() => setActiveModule('planner')}>
              Open Daily Planner
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {loadingRecommendation && !recommendation ? (
            <div className="h-24 rounded-xl bg-slate-900/60 animate-pulse" />
          ) : recommendation ? (
            <div className="space-y-4">
              <div>
                <h4 className="font-[var(--font-display)] text-base font-semibold text-teal-200">
                  {recommendation.title}
                </h4>
                <p className="text-sm text-slate-200 mt-1.5 leading-relaxed">
                  {recommendation.recommendation}
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl bg-slate-900/70 border border-slate-800/80 p-3.5 space-y-1.5">
                  <div className="font-semibold text-slate-200 flex items-center gap-1.5">
                    <Info className="h-3.5 w-3.5 text-teal-400" />
                    Reasoning & Alternative
                  </div>
                  <p className="text-slate-300 leading-relaxed">{recommendation.reasoning}</p>
                  <p className="text-teal-300/90 pt-1">
                    <span className="font-semibold">Alternative:</span> {recommendation.alternativeAction}
                  </p>
                </div>

                <div className="rounded-xl bg-slate-900/70 border border-slate-800/80 p-3.5 space-y-1.5">
                  <div className="font-semibold text-slate-200 flex items-center gap-1.5">
                    <ShieldAlert className="h-3.5 w-3.5 text-amber-400" />
                    Uncertainty & Assumptions
                  </div>
                  <p className="text-slate-300 leading-relaxed">
                    {recommendation.confidenceOrUncertainty}
                  </p>
                  <ul className="list-disc list-inside text-slate-400 space-y-0.5 pt-1">
                    {recommendation.assumptions.slice(0, 2).map((a, idx) => (
                      <li key={idx}>{a}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          ) : (
            <p className="text-sm text-slate-400">No recommendation available yet.</p>
          )}
        </CardContent>
      </Card>

      {/* Hourly Trend Visualization */}
      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <CardTitle>36-Hour Particulate & AQI Trajectory</CardTitle>
            <p className="text-xs text-slate-400 mt-0.5">
              Combines recent {snapshot.isFallbackSample ? 'sample' : 'modeled'} hours with upcoming forecast hours
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <Badge variant="mint">US AQI</Badge>
            <Badge variant="outline">PM2.5 (µg/m³)</Badge>
          </div>
        </CardHeader>
        <CardContent>
          {hourlyTrend.length > 0 ? (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={hourlyTrend} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
                  <defs>
                    <linearGradient id="aqiGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#14b8a6" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#14b8a6" stopOpacity={0.0} />
                    </linearGradient>
                    <linearGradient id="pm25Grad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#34d399" stopOpacity={0.25} />
                      <stop offset="95%" stopColor="#34d399" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.1)" />
                  <XAxis
                    dataKey="label"
                    stroke="#64748b"
                    fontSize={11}
                    tickLine={false}
                    interval="preserveStartEnd"
                  />
                  <YAxis stroke="#64748b" fontSize={11} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0B1220',
                      borderColor: 'rgba(148,163,184,0.25)',
                      borderRadius: '12px',
                      fontSize: '12px',
                      color: '#f1f5f9',
                    }}
                    formatter={(value, name) => [
                      value ?? 'N/A',
                      name === 'usAqi' ? 'US AQI' : 'PM2.5 (µg/m³)',
                    ]}
                    labelFormatter={(label, payload) => {
                      const prov = payload?.[0]?.payload?.provenance as string | undefined;
                      return `${label} (${prov ?? 'data'})`;
                    }}
                  />
                  {firstForecastLabel && (
                    <ReferenceLine
                      x={firstForecastLabel}
                      stroke="#38bdf8"
                      strokeDasharray="4 4"
                      label={{
                        value: 'Forecast →',
                        fill: '#38bdf8',
                        fontSize: 11,
                        position: 'insideTopRight',
                      }}
                    />
                  )}
                  <Area
                    type="monotone"
                    dataKey="usAqi"
                    stroke="#14b8a6"
                    strokeWidth={2}
                    fill="url(#aqiGrad)"
                    connectNulls
                  />
                  <Area
                    type="monotone"
                    dataKey="pm25"
                    stroke="#34d399"
                    strokeWidth={1.75}
                    fill="url(#pm25Grad)"
                    connectNulls
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-44 flex items-center justify-center text-sm text-slate-400">
              Hourly trend data is not available for this location.
            </div>
          )}
        </CardContent>
      </Card>

      {/* Pollutant Breakdown Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {pollutantCards.map((p) => {
          const prov = getProvenanceBadge(p.reading.provenance);
          return (
            <Card key={p.label} className="p-4">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-slate-300">{p.label}</span>
                <span className={cn('text-[10px] px-1.5 py-0.5 rounded border', prov.className)}>
                  {prov.label}
                </span>
              </div>
              <div className="font-mono text-xl font-bold text-slate-100">
                {p.reading.value !== null ? p.reading.value.toFixed(1) : 'N/A'}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">{p.reading.unit}</div>
              <div className="text-[11px] text-slate-400 mt-2 truncate" title={p.desc}>
                {p.desc}
              </div>
            </Card>
          );
        })}
      </div>
    </motion.div>
  );
}
