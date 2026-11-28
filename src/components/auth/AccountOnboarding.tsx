import React, { useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Compass,
  Loader2,
  MapPin,
  Search,
  Shield,
  Sliders,
  Users,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useAeris } from '@/context/AerisContext';
import { PRESET_CITIES, requestBrowserLocation, searchCities } from '@/lib/locationService';
import type { AppRoute } from '@/lib/routes';
import type {
  AqiScalePreference,
  BudgetTier,
  CommuteMode,
  LocationInfo,
  SensitivityGroup,
  TemperatureUnit,
  WindSpeedUnit,
} from '../../../shared/types';
import { cn } from '@/lib/utils';
import { AtmosphericCanvas } from '@/components/AtmosphericCanvas';
import { AERIS_SPRING } from '@/components/ui/motion';
import { Badge, Button, Input, Select, Surface } from '@/components/ui/primitives';

const STEPS = [
  { id: 1, title: 'Welcome', icon: Shield },
  { id: 2, title: 'Location', icon: MapPin },
  { id: 3, title: 'Units & Scale', icon: Sliders },
  { id: 4, title: 'Household (Optional)', icon: Users },
];

export function AccountOnboarding({ onComplete }: { onComplete: (route: AppRoute) => void }) {
  const {
    user,
    profile,
    userFamilyContext,
    updateProfile,
    saveUserLocation,
    saveUserFamilyContext,
  } = useAuth();
  const { setLocation, setUserGeolocation } = useAeris();

  const [step, setStep] = useState(1);
  const [selectedLoc, setSelectedLoc] = useState<LocationInfo | null>(
    profile?.preferredLocation ?? PRESET_CITIES[0]
  );
  const [cityQuery, setCityQuery] = useState('');
  const [searchResults, setSearchResults] = useState<LocationInfo[]>(PRESET_CITIES);
  const [searching, setSearching] = useState(false);
  const [geoLoading, setGeoLoading] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);

  const [aqiScale, setAqiScale] = useState<AqiScalePreference>(profile?.aqiScale ?? 'us_aqi');
  const [tempUnit, setTempUnit] = useState<TemperatureUnit>(profile?.temperatureUnit ?? 'celsius');
  const [windUnit, setWindUnit] = useState<WindSpeedUnit>(profile?.windUnit ?? 'kmh');

  const [commuteMode, setCommuteMode] = useState<CommuteMode>(
    userFamilyContext?.commuteMode ?? 'public_transit'
  );
  const [budgetConstraint, setBudgetConstraint] = useState<BudgetTier>(
    userFamilyContext?.budgetConstraint ?? 'moderate'
  );
  const [sensitivities, setSensitivities] = useState<SensitivityGroup[]>(
    userFamilyContext?.sensitivities ?? ['none']
  );

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!cityQuery.trim()) {
      setSearchResults(PRESET_CITIES);
      return;
    }
    setSearching(true);
    try {
      const data = await searchCities(cityQuery.trim());
      setSearchResults(data.results);
    } catch {
      setSearchResults([]);
    } finally {
      setSearching(false);
    }
  }

  async function handleGeolocate() {
    setGeoLoading(true);
    setGeoError(null);
    try {
      const { location, coords } = await requestBrowserLocation();
      setUserGeolocation(coords);
      setSelectedLoc(location);
    } catch (err) {
      setGeoError(err instanceof Error ? err.message : 'Unable to detect location.');
    } finally {
      setGeoLoading(false);
    }
  }

  function toggleSensitivity(group: SensitivityGroup) {
    setSensitivities((prev) => {
      if (group === 'none') return ['none'];
      const cleaned = prev.filter((s) => s !== 'none');
      const exists = cleaned.includes(group);
      const next = exists ? cleaned.filter((s) => s !== group) : [...cleaned, group];
      return next.length > 0 ? next : ['none'];
    });
  }

  async function handleFinish(skipHousehold = false) {
    setSaving(true);
    setError(null);
    try {
      const finalLocation = selectedLoc ?? PRESET_CITIES[0];
      await saveUserLocation(finalLocation, true);
      setLocation(finalLocation);

      await updateProfile({
        preferredLocation: finalLocation,
        aqiScale,
        temperatureUnit: tempUnit,
        windUnit,
        onboardingCompleted: true,
      });

      if (!skipHousehold && userFamilyContext) {
        await saveUserFamilyContext({
          ...userFamilyContext,
          commuteMode,
          budgetConstraint,
          sensitivities,
        });
      }

      onComplete('app');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save onboarding preferences.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="relative min-h-screen flex items-center justify-center px-4 py-10">
      <AtmosphericCanvas activeModule="dashboard" usAqi={null} />

      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={AERIS_SPRING}
        className="relative z-10 w-full max-w-2xl space-y-5"
      >
        {/* Step Progress Header */}
        <Surface variant="solid" className="p-4 sm:px-6">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div>
              <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#0284C7]">
                Account Onboarding · Step {step} of {STEPS.length}
              </div>
              <div className="font-[var(--font-display)] text-lg font-bold text-[#0E1726]">
                Configure Your Observatory
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleFinish(true)}
              disabled={saving}
              className="text-xs font-semibold text-[#64748B] hover:text-[#0E1726] cursor-pointer"
            >
              Skip setup →
            </button>
          </div>
          <div className="grid grid-cols-4 gap-2">
            {STEPS.map((s) => {
              const active = step === s.id;
              const done = step > s.id;
              return (
                <div key={s.id} className="space-y-1.5">
                  <div
                    className={cn(
                      'h-1.5 rounded-full transition-colors',
                      done ? 'bg-[#10B981]' : active ? 'bg-[#1D4ED8]' : 'bg-[#E2EAF3]'
                    )}
                  />
                  <div
                    className={cn(
                      'font-mono text-[10px] truncate',
                      active ? 'font-bold text-[#0E1726]' : 'text-[#64748B]'
                    )}
                  >
                    {s.title}
                  </div>
                </div>
              );
            })}
          </div>
        </Surface>

        <Surface variant="elevated" className="p-6 sm:p-7 space-y-6">
          {error && (
            <div className="rounded-xl border border-[#F43F5E]/45 bg-[#FFE4E6] px-4 py-3 text-xs text-[#9F1239]">
              {error}
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              <Badge variant="mint">Account Ready</Badge>
              <h2 className="font-[var(--font-display)] text-2xl sm:text-3xl font-extrabold text-[#0E1726]">
                Welcome to AERIS, {profile?.displayName || user?.fullName || 'Observer'}
              </h2>
              <p className="text-sm text-[#334155] leading-relaxed">
                Your account isolates your saved cities, household air preferences, and Impact
                Ledger privately to your unique user ID. Let&apos;s set a default location and your
                preferred atmospheric units in under a minute.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
                <div className="rounded-xl border border-[#D3DCE8] bg-[#F7FAFD] p-3.5">
                  <div className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#0284C7] font-semibold">
                    Telemetry
                  </div>
                  <div className="text-xs text-[#334155] mt-1">
                    Measured WAQI stations fused with CAMS models and radar layers.
                  </div>
                </div>
                <div className="rounded-xl border border-[#D3DCE8] bg-[#F7FAFD] p-3.5">
                  <div className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#059669] font-semibold">
                    Privacy-First
                  </div>
                  <div className="text-xs text-[#334155] mt-1">
                    All household fields are optional and editable anytime in Settings.
                  </div>
                </div>
                <div className="rounded-xl border border-[#D3DCE8] bg-[#F7FAFD] p-3.5">
                  <div className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#D97706] font-semibold">
                    Multi-City
                  </div>
                  <div className="text-xs text-[#334155] mt-1">
                    Save multiple cities and switch instantaneously from the top navigation.
                  </div>
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div>
                <h2 className="font-[var(--font-display)] text-xl font-bold text-[#0E1726]">
                  Choose your primary monitoring location
                </h2>
                <p className="text-xs text-[#64748B] mt-1">
                  Browser geolocation is optional and only accessed if you explicitly click below.
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => void handleGeolocate()}
                  disabled={geoLoading}
                >
                  {geoLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Compass className="h-3.5 w-3.5 text-[#0284C7]" />
                  )}
                  Use Current Coordinates
                </Button>
                {selectedLoc && (
                  <Badge variant="cyan">
                    Selected: {selectedLoc.name}, {selectedLoc.country}
                  </Badge>
                )}
              </div>

              {geoError && <div className="text-xs text-[#D97706]">{geoError}</div>}

              <form onSubmit={handleSearch} className="flex gap-2">
                <Input
                  value={cityQuery}
                  onChange={(e) => setCityQuery(e.target.value)}
                  placeholder="Search city (e.g., Delhi, London, Tokyo)..."
                />
                <Button type="submit" variant="secondary" disabled={searching}>
                  {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                  Search
                </Button>
              </form>

              <div className="divide-y divide-[#E2EAF3] border border-[#D3DCE8] rounded-xl bg-[#F7FAFD] max-h-48 overflow-y-auto">
                {searchResults.map((loc, idx) => {
                  const isSel =
                    selectedLoc &&
                    Math.abs(selectedLoc.latitude - loc.latitude) < 0.01 &&
                    Math.abs(selectedLoc.longitude - loc.longitude) < 0.01;
                  return (
                    <button
                      key={`${loc.name}-${idx}`}
                      type="button"
                      onClick={() => setSelectedLoc(loc)}
                      className={cn(
                        'w-full text-left px-3.5 py-2.5 flex items-center justify-between transition cursor-pointer',
                        isSel ? 'bg-[#E0F2FE]' : 'hover:bg-[#E2EAF3]'
                      )}
                    >
                      <div>
                        <div className="text-sm font-semibold text-[#0E1726]">{loc.name}</div>
                        <div className="text-xs text-[#64748B]">
                          {[loc.region, loc.country].filter(Boolean).join(', ')}
                        </div>
                      </div>
                      {isSel && <Check className="h-4 w-4 text-[#0284C7]" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div>
                <h2 className="font-[var(--font-display)] text-xl font-bold text-[#0E1726]">
                  Preferred air index & measurement units
                </h2>
                <p className="text-xs text-[#64748B] mt-1">
                  Applied immediately across Observatory cards and briefings.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#334155]">Primary AQI Scale</label>
                  <Select
                    value={aqiScale}
                    onChange={(e) => setAqiScale(e.target.value as AqiScalePreference)}
                  >
                    <option value="us_aqi">US EPA AQI (0–500)</option>
                    <option value="eu_aqi">European CAQI / EU AQI</option>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#334155]">Temperature</label>
                  <Select
                    value={tempUnit}
                    onChange={(e) => setTempUnit(e.target.value as TemperatureUnit)}
                  >
                    <option value="celsius">Celsius (°C)</option>
                    <option value="fahrenheit">Fahrenheit (°F)</option>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#334155]">Wind Speed</label>
                  <Select
                    value={windUnit}
                    onChange={(e) => setWindUnit(e.target.value as WindSpeedUnit)}
                  >
                    <option value="kmh">km/h</option>
                    <option value="mph">mph</option>
                  </Select>
                </div>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="font-[var(--font-display)] text-xl font-bold text-[#0E1726]">
                    Optional household personalization
                  </h2>
                  <p className="text-xs text-[#64748B] mt-1">
                    Completely optional — skip anytime or refine later in Family Profile.
                  </p>
                </div>
                <Badge variant="outline">Optional</Badge>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#334155]">Primary Commute</label>
                  <Select
                    value={commuteMode}
                    onChange={(e) => setCommuteMode(e.target.value as CommuteMode)}
                  >
                    <option value="public_transit">Public Transit</option>
                    <option value="car">Car</option>
                    <option value="walking">Walking</option>
                    <option value="cycling">Cycling</option>
                    <option value="remote">Remote / Work from Home</option>
                    <option value="mixed">Mixed</option>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#334155]">Equipment Budget</label>
                  <Select
                    value={budgetConstraint}
                    onChange={(e) => setBudgetConstraint(e.target.value as BudgetTier)}
                  >
                    <option value="low">Low (DIY & behavioral focus)</option>
                    <option value="moderate">Moderate (balanced purifiers & masks)</option>
                    <option value="flexible">Flexible (multi-room HEPA & monitors)</option>
                  </Select>
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-semibold text-[#334155]">
                  Sensitivity guidance tier (optional)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {(
                    [
                      { id: 'none', label: 'Standard guidance (no preference)' },
                      { id: 'children', label: 'Children in household' },
                      { id: 'older_adults', label: 'Older adults (65+)' },
                      { id: 'respiratory_sensitivity', label: 'Respiratory sensitivity' },
                    ] as Array<{ id: SensitivityGroup; label: string }>
                  ).map((item) => {
                    const active = sensitivities.includes(item.id);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => toggleSensitivity(item.id)}
                        className={cn(
                          'text-left rounded-xl border px-3 py-2 text-xs font-medium flex items-center justify-between cursor-pointer transition',
                          active
                            ? 'bg-[#E0F2FE] border-[#0284C7] text-[#075985]'
                            : 'bg-[#F7FAFD] border-[#D3DCE8] text-[#334155] hover:border-[#0284C7]'
                        )}
                      >
                        <span>{item.label}</span>
                        {active && <Check className="h-3.5 w-3.5 text-[#0284C7]" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Footer Navigation Controls */}
          <div className="pt-4 border-t border-[#E2EAF3] flex items-center justify-between gap-2">
            <div>
              {step > 1 && (
                <Button type="button" variant="secondary" onClick={() => setStep((s) => s - 1)}>
                  <ArrowLeft className="h-4 w-4" />
                  Back
                </Button>
              )}
            </div>

            <div className="flex items-center gap-2">
              {step === 4 && (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={saving}
                  onClick={() => void handleFinish(true)}
                >
                  Skip Optional Step
                </Button>
              )}

              {step < 4 ? (
                <Button type="button" onClick={() => setStep((s) => s + 1)}>
                  Continue
                  <ArrowRight className="h-4 w-4" />
                </Button>
              ) : (
                <Button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleFinish(false)}
                >
                  {saving ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4" />
                  )}
                  {saving ? 'Saving...' : 'Launch AERIS'}
                </Button>
              )}
            </div>
          </div>
        </Surface>
      </motion.div>
    </div>
  );
}
