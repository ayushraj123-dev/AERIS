import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Activity,
  AlertCircle,
  CalendarClock,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Compass,
  GitCompareArrows,
  Home,
  LayoutDashboard,
  Loader2,
  LogIn,
  LogOut,
  Mail,
  Map as MapIcon,
  MapPin,
  Menu,
  MessageSquareText,
  RefreshCw,
  Search,
  Settings,
  Star,
  Trash2,
  UserPlus,
  Users,
  Wind,
  X,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useAeris, type ModuleId } from '@/context/AerisContext';
import { UserAvatar } from '@/components/auth/UserAvatar';
import { PRESET_CITIES, requestBrowserLocation, searchCities } from '@/lib/locationService';
import { cn, formatTimestamp, getAqiMeta, getProvenanceBadge } from '@/lib/utils';
import type { LocationInfo } from '../../shared/types';
import { AtmosphericCanvas } from './AtmosphericCanvas';
import { ThemeToggle } from './ThemeToggle';
import { AERIS_SNAPPY_SPRING, AERIS_SPRING, LivePulse } from './ui/motion';
import { Button, Input } from './ui/primitives';

interface NavGroup {
  label: string;
  items: Array<{
    id: ModuleId;
    label: string;
    shortLabel: string;
    icon: React.ComponentType<{ className?: string }>;
    accentClass: string;
  }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Observe',
    items: [
      {
        id: 'dashboard',
        label: 'Observatory',
        shortLabel: 'Observe',
        icon: LayoutDashboard,
        accentClass: 'text-[#0EA5E9]',
      },
      {
        id: 'map',
        label: 'Spatial Map',
        shortLabel: 'Map',
        icon: MapIcon,
        accentClass: 'text-[#10B981]',
      },
    ],
  },
  {
    label: 'Adapt',
    items: [
      {
        id: 'planner',
        label: 'Daily Briefing',
        shortLabel: 'Briefing',
        icon: CalendarClock,
        accentClass: 'text-[#F97316]',
      },
      {
        id: 'indoor',
        label: 'Indoor Air Coach',
        shortLabel: 'Indoor',
        icon: Home,
        accentClass: 'text-[#10B981]',
      },
      {
        id: 'simulator',
        label: 'Decision Lab',
        shortLabel: 'Lab',
        icon: GitCompareArrows,
        accentClass: 'text-[#0EA5E9]',
      },
    ],
  },
  {
    label: 'Record & Guide',
    items: [
      {
        id: 'family',
        label: 'Family Profile',
        shortLabel: 'Family',
        icon: Users,
        accentClass: 'text-[#F59E0B]',
      },
      {
        id: 'ledger',
        label: 'Impact Ledger',
        shortLabel: 'Ledger',
        icon: CheckSquare,
        accentClass: 'text-[#10B981]',
      },
      {
        id: 'chat',
        label: 'AERIS Intelligence',
        shortLabel: 'AI',
        icon: MessageSquareText,
        accentClass: 'text-[#0EA5E9]',
      },
      {
        id: 'contact',
        label: 'Contact Us',
        shortLabel: 'Contact',
        icon: Mail,
        accentClass: 'text-[#0284C7]',
      },
    ],
  },
];

const ALL_NAV_ITEMS = NAV_GROUPS.flatMap((g) => g.items);

export function LayoutShell({ children }: { children: React.ReactNode }) {
  const { user, profile, savedLocations, logout, setDefaultSavedLocation } = useAuth();
  const {
    activeModule,
    setActiveModule,
    navigate,
    location,
    setLocation,
    clearLocation,
    setUserGeolocation,
    snapshot,
    loadingSnapshot,
    refreshSnapshot,
  } = useAeris();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<LocationInfo[]>(PRESET_CITIES);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [geoLoading, setGeoLoading] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);

  const aqiMeta = getAqiMeta(snapshot?.airQuality.usAqi ?? null);
  const provMeta = snapshot ? getProvenanceBadge(snapshot.primaryProvenance) : null;
  const activeNavItem =
    activeModule === 'profile'
      ? { id: 'profile' as ModuleId, label: 'Profile & Settings', shortLabel: 'Profile' }
      : ALL_NAV_ITEMS.find((item) => item.id === activeModule);

  useEffect(() => {
    if (!searchOpen && !profileMenuOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setSearchOpen(false);
        setProfileMenuOpen(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [searchOpen, profileMenuOpen]);

  useEffect(() => {
    if (!searchOpen) return;
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setSearchResults(PRESET_CITIES);
      setSearchError(null);
      return;
    }
    if (trimmed.length < 2) return;

    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearching(true);
      setSearchError(null);
      try {
        const data = await searchCities(trimmed);
        if (!cancelled) setSearchResults(data.results);
      } catch (err) {
        if (!cancelled) {
          setSearchError(err instanceof Error ? err.message : 'Search failed');
          setSearchResults([]);
        }
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery, searchOpen]);

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!searchQuery.trim()) {
      setSearchResults(PRESET_CITIES);
      return;
    }
    setSearching(true);
    setSearchError(null);
    try {
      const data = await searchCities(searchQuery);
      setSearchResults(data.results);
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Search failed');
      setSearchResults([]);
    } finally {
      setSearching(false);
    }
  }

  async function handleUseCurrentLocation() {
    setGeoLoading(true);
    setGeoError(null);
    try {
      const { location: geoLoc, coords } = await requestBrowserLocation();
      setUserGeolocation(coords);
      setLocation(geoLoc);
      setSearchOpen(false);
    } catch (err) {
      setGeoError(err instanceof Error ? err.message : 'Geolocation failed.');
    } finally {
      setGeoLoading(false);
    }
  }

  const isMapView = activeModule === 'map';

  return (
    <div className="relative min-h-screen flex flex-col lg:flex-row text-[#0E1726]">
      <AtmosphericCanvas
        activeModule={activeModule}
        usAqi={snapshot?.airQuality.usAqi ?? null}
      />

      {/* Crisp Floating Cloud-White Desktop Pill-Rail */}
      <aside
        className={cn(
          'hidden lg:flex lg:flex-col lg:fixed lg:top-3.5 lg:bottom-3.5 lg:left-3.5 z-30 rounded-2xl bg-white border border-[#D3DCE8] shadow-[0_12px_32px_rgba(14,23,38,0.07)] transition-all duration-300',
          collapsed ? 'lg:w-[74px]' : 'lg:w-[244px]'
        )}
      >
        {/* Brand Header */}
        <div className="px-4 py-3.5 border-b border-[#E2EAF3] flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 overflow-hidden">
            <div className="relative h-9 w-9 shrink-0 rounded-xl bg-[#1D4ED8] flex items-center justify-center shadow-[0_4px_12px_rgba(29,78,216,0.24)]">
              <Wind className="h-4.5 w-4.5 text-white" />
              <span className="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-[#10B981] border-2 border-white" />
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <div className="font-[var(--font-display)] font-extrabold tracking-tight text-xl leading-none text-[#0E1726]">
                  AERIS
                </div>
                <div className="font-mono text-[9px] font-semibold uppercase tracking-[0.16em] text-[#0284C7] mt-1 truncate">
                  Kinetic Air
                </div>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            className="p-1.5 rounded-lg text-[#64748B] hover:text-[#0E1726] hover:bg-[#EDF2F8] transition cursor-pointer"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand navigation' : 'Collapse navigation'}
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        </div>

        {/* Grouped Navigation */}
        <nav className="flex-1 px-2.5 py-3.5 space-y-4 overflow-y-auto" aria-label="Main navigation">
          {NAV_GROUPS.map((group) => (
            <div key={group.label} className="space-y-1">
              {!collapsed && (
                <div className="px-3 pb-1 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#64748B]">
                  {group.label}
                </div>
              )}
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = activeModule === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveModule(item.id)}
                    title={collapsed ? item.label : undefined}
                    className={cn(
                      'relative w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13px] font-semibold transition-colors cursor-pointer',
                      collapsed && 'justify-center px-0',
                      active
                        ? 'text-white'
                        : 'text-[#334155] hover:text-[#0E1726] hover:bg-[#EDF2F8]'
                    )}
                  >
                    {active && (
                      <motion.span
                        layoutId="aeris-active-nav"
                        transition={AERIS_SNAPPY_SPRING}
                        className="absolute inset-0 rounded-xl bg-[#0E1726] shadow-[0_4px_12px_rgba(14,23,38,0.16)]"
                      />
                    )}
                    <Icon
                      className={cn(
                        'relative z-10 h-4 w-4 shrink-0 transition-colors',
                        active ? item.accentClass : 'text-[#64748B]'
                      )}
                    />
                    {!collapsed && <span className="relative z-10 truncate">{item.label}</span>}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Bottom Telemetry Station Pill */}
        <div className="p-3 border-t border-[#E2EAF3]">
          {collapsed ? (
            <button
              type="button"
              onClick={() => {
                setGeoError(null);
                setSearchOpen(true);
              }}
              className="w-full py-2.5 rounded-xl bg-[#F7FAFD] border border-[#D3DCE8] hover:border-[#0284C7] flex flex-col items-center gap-1 transition cursor-pointer"
              title={location ? `${location.name}: US AQI ${snapshot?.airQuality.usAqi ?? '—'}` : 'Select location'}
            >
              <LivePulse color={aqiMeta.ringColor} />
              <span className="font-mono text-[11px] font-semibold tabular-nums text-[#0E1726]">
                {snapshot?.airQuality.usAqi ?? '—'}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setGeoError(null);
                setSearchOpen(true);
              }}
              className="w-full text-left rounded-xl bg-[#F7FAFD] hover:bg-[#EDF2F8] border border-[#D3DCE8] hover:border-[#0284C7] p-3 transition cursor-pointer"
            >
              <div className="flex items-center justify-between font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[#64748B] mb-1.5">
                <span className="flex items-center gap-1.5">
                  <Activity className="h-3 w-3 text-[#0284C7]" />
                  Station
                </span>
                {provMeta && (
                  <span className={cn('px-1.5 py-0.5 rounded-full text-[9px] border', provMeta.className)}>
                    {provMeta.label}
                  </span>
                )}
              </div>
              <div className="font-semibold text-xs text-[#0E1726] truncate">
                {location ? `${location.name}, ${location.country}` : 'No location selected'}
              </div>
              <div className="mt-2 pt-2 border-t border-[#E2EAF3] flex items-center justify-between text-xs">
                <span className={cn('font-mono font-bold tabular-nums', aqiMeta.colorClass)}>
                  AQI {snapshot?.airQuality.usAqi ?? '—'}
                </span>
                <span className="text-[#334155] font-mono text-[11px] tabular-nums">
                  {snapshot?.airQuality.pm25.value !== null &&
                  snapshot?.airQuality.pm25.value !== undefined
                    ? `${snapshot.airQuality.pm25.value.toFixed(1)} µg/m³`
                    : '—'}
                </span>
              </div>
            </button>
          )}
        </div>
      </aside>

      {/* Main Observatory Viewport */}
      <div
        className={cn(
          'relative z-10 flex-1 flex flex-col min-h-screen transition-all duration-300',
          collapsed ? 'lg:pl-[96px]' : 'lg:pl-[268px]'
        )}
      >
        {/* Playful Solid Floating Header Strip */}
        <header className="sticky top-0 z-20 px-4 sm:px-6 pt-3.5 pb-2">
          <div
            className={cn(
              'mx-auto flex items-center justify-between gap-3 rounded-2xl bg-white border border-[#D3DCE8] px-3.5 py-2 shadow-[0_6px_20px_rgba(14,23,38,0.05)]',
              isMapView ? 'max-w-none' : 'max-w-7xl'
            )}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen((v) => !v)}
                className="lg:hidden p-2 rounded-xl border border-[#D3DCE8] bg-[#F7FAFD] text-[#0E1726] hover:border-[#0284C7] cursor-pointer"
                aria-label="Toggle navigation menu"
              >
                {mobileMenuOpen ? <X className="h-4.5 w-4.5" /> : <Menu className="h-4.5 w-4.5" />}
              </button>

              <div className="lg:hidden flex items-center gap-2">
                <div className="relative h-6 w-6 rounded-lg bg-[#1D4ED8] flex items-center justify-center">
                  <Wind className="h-3.5 w-3.5 text-white" />
                  <span className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-[#10B981] border border-white" />
                </div>
                <span className="font-[var(--font-display)] font-extrabold text-base tracking-tight text-[#0E1726]">
                  AERIS
                </span>
              </div>

              {activeNavItem && (
                <span className="hidden lg:inline-flex items-center gap-2 rounded-full bg-[#EDF2F8] px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-[#334155]">
                  <span className="h-2 w-2 rounded-full bg-[#0284C7]" />
                  {activeNavItem.label}
                </span>
              )}

              <button
                type="button"
                onClick={() => {
                  setGeoError(null);
                  setSearchOpen(true);
                }}
                className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#F7FAFD] hover:bg-[#E2EAF3] border border-[#D3DCE8] text-xs sm:text-sm text-[#0E1726] transition cursor-pointer min-w-0"
              >
                <LivePulse color={aqiMeta.ringColor} />
                <MapPin className="h-3.5 w-3.5 text-[#0284C7] shrink-0" />
                <span className="truncate max-w-[130px] sm:max-w-[260px] font-semibold">
                  {location
                    ? `${location.name}${location.region ? `, ${location.region}` : ''}`
                    : 'Select Location'}
                </span>
                <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[#0284C7] hidden sm:inline">
                  Switch
                </span>
              </button>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              {snapshot && (
                <span className="hidden md:inline-flex items-center gap-1.5 text-[11px] font-mono text-[#64748B] tabular-nums">
                  {formatTimestamp(snapshot.timestamp, snapshot.location.timezone)}
                </span>
              )}
              {snapshot?.isFallbackSample && (
                <span className="hidden sm:inline-flex items-center px-2.5 py-0.5 rounded-full font-mono text-[10px] font-semibold uppercase tracking-[0.06em] border bg-[#FEF3C7] text-[#92400E] border-[#F59E0B]/45">
                  Sample Fallback
                </span>
              )}
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void refreshSnapshot()}
                disabled={loadingSnapshot || !location}
                aria-label="Refresh air quality data"
              >
                <RefreshCw className={cn('h-3.5 w-3.5 text-[#0284C7]', loadingSnapshot && 'animate-spin')} />
                <span className="hidden sm:inline">Sync</span>
              </Button>

              <ThemeToggle />

              {/* Account Avatar Dropdown or Guest Auth Actions */}
              {user && profile ? (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setProfileMenuOpen((v) => !v)}
                    aria-haspopup="menu"
                    aria-expanded={profileMenuOpen}
                    aria-label="Open account menu"
                    className="flex items-center gap-2 rounded-full border border-[#D3DCE8] bg-[#F7FAFD] hover:border-[#0284C7] pl-1 pr-2.5 py-1 transition cursor-pointer"
                  >
                    <UserAvatar
                      userId={user.id}
                      displayName={profile.displayName}
                      avatarDataUrl={profile.avatarDataUrl}
                      size="sm"
                    />
                    <span className="hidden md:inline max-w-[110px] truncate text-xs font-semibold text-[#0E1726]">
                      {profile.displayName}
                    </span>
                    <ChevronDown className="h-3.5 w-3.5 text-[#64748B]" />
                  </button>

                  <AnimatePresence>
                    {profileMenuOpen && (
                      <motion.div
                        initial={{ opacity: 0, y: 6, scale: 0.98 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 4, scale: 0.98 }}
                        transition={AERIS_SNAPPY_SPRING}
                        role="menu"
                        className="absolute right-0 mt-2 w-72 rounded-2xl border border-[#D3DCE8] bg-white p-3 shadow-[0_20px_48px_rgba(14,23,38,0.16)] z-50 space-y-2.5"
                      >
                        <div className="flex items-center gap-3 pb-2.5 border-b border-[#E2EAF3]">
                          <UserAvatar
                            userId={user.id}
                            displayName={profile.displayName}
                            avatarDataUrl={profile.avatarDataUrl}
                            size="md"
                          />
                          <div className="min-w-0">
                            <div className="text-sm font-bold text-[#0E1726] truncate">
                              {profile.displayName}
                            </div>
                            <div className="text-xs text-[#64748B] truncate">{user.email}</div>
                          </div>
                        </div>

                        {savedLocations.length > 0 && (
                          <div className="space-y-1 pb-2 border-b border-[#E2EAF3]">
                            <div className="font-mono text-[9px] font-semibold uppercase tracking-[0.12em] text-[#64748B] px-1">
                              Saved Locations
                            </div>
                            <div className="max-h-28 overflow-y-auto space-y-0.5">
                              {savedLocations.map((saved) => {
                                const isCurrent =
                                  location &&
                                  Math.abs(location.latitude - saved.latitude) < 0.01 &&
                                  Math.abs(location.longitude - saved.longitude) < 0.01;
                                return (
                                  <button
                                    key={saved.id}
                                    type="button"
                                    onClick={() => {
                                      setLocation(saved);
                                      setProfileMenuOpen(false);
                                    }}
                                    className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-xs hover:bg-[#EDF2F8] text-left cursor-pointer"
                                  >
                                    <span className="truncate font-medium text-[#0E1726]">
                                      {saved.name}
                                    </span>
                                    {isCurrent && <Check className="h-3.5 w-3.5 text-[#059669] shrink-0" />}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            setProfileMenuOpen(false);
                            setActiveModule('profile');
                          }}
                          className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-semibold text-[#0E1726] hover:bg-[#EDF2F8] transition cursor-pointer"
                        >
                          <Settings className="h-4 w-4 text-[#0284C7]" />
                          Profile & Account Preferences
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setProfileMenuOpen(false);
                            void logout().then(() => navigate('signin'));
                          }}
                          className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-semibold text-[#9F1239] hover:bg-[#FFE4E6] transition cursor-pointer"
                        >
                          <LogOut className="h-4 w-4" />
                          Sign Out
                        </button>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              ) : (
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => navigate('signin')}
                  >
                    <LogIn className="h-3.5 w-3.5 text-[#0284C7]" />
                    <span className="hidden sm:inline">Sign In</span>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => navigate('signup')}
                    className="hidden sm:inline-flex"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    Sign Up
                  </Button>
                </div>
              )}
            </div>
          </div>

          {/* Mobile Navigation Drawer */}
          <AnimatePresence>
            {mobileMenuOpen && (
              <motion.div
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={AERIS_SNAPPY_SPRING}
                className="lg:hidden mt-2 rounded-2xl border border-[#D3DCE8] bg-white p-3 grid grid-cols-2 gap-2 shadow-[0_16px_40px_rgba(14,23,38,0.12)]"
              >
                {ALL_NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = activeModule === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveModule(item.id);
                        setMobileMenuOpen(false);
                      }}
                      className={cn(
                        'flex items-center gap-2 px-3 py-2.5 rounded-xl text-xs font-semibold transition cursor-pointer',
                        active
                          ? 'bg-[#0E1726] text-white'
                          : 'bg-[#F7FAFD] text-[#334155] border border-[#E2EAF3] hover:border-[#0284C7]'
                      )}
                    >
                      <Icon
                        className={cn(
                          'h-4 w-4 shrink-0',
                          active ? item.accentClass : 'text-[#64748B]'
                        )}
                      />
                      <span>{item.shortLabel}</span>
                    </button>
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>
        </header>

        {/* Location Observatory Modal */}
        <AnimatePresence>
          {searchOpen && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              role="dialog"
              aria-modal="true"
              aria-labelledby="location-modal-title"
              className="fixed inset-0 z-50 bg-[#0E1726]/45 flex items-start justify-center pt-16 px-4"
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.96, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: 8 }}
                transition={AERIS_SPRING}
                className="w-full max-w-lg rounded-2xl border border-[#D3DCE8] bg-white p-5 shadow-[0_24px_64px_rgba(14,23,38,0.2)] space-y-4"
              >
                <div className="flex items-center justify-between pb-3 border-b border-[#E2EAF3]">
                  <div>
                    <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#0284C7]">
                      Station Coordinates
                    </div>
                    <h2
                      id="location-modal-title"
                      className="font-[var(--font-display)] text-xl font-bold text-[#0E1726] mt-0.5"
                    >
                      Monitoring Location
                    </h2>
                    <p className="text-xs text-[#64748B] mt-0.5">
                      Personalizes briefings, planner, and household guidance.
                    </p>
                  </div>
                  <button
                    onClick={() => setSearchOpen(false)}
                    className="p-1.5 rounded-xl text-[#64748B] hover:text-[#0E1726] hover:bg-[#EDF2F8] cursor-pointer"
                    aria-label="Close location modal"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => void handleUseCurrentLocation()}
                    disabled={geoLoading}
                  >
                    {geoLoading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Compass className="h-3.5 w-3.5" />
                    )}
                    {geoLoading ? 'Detecting...' : 'Use Current Location'}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setSearchOpen(false);
                      setActiveModule('map');
                    }}
                  >
                    <MapIcon className="h-3.5 w-3.5 text-[#0284C7]" />
                    Pick on Spatial Map
                  </Button>
                </div>

                {geoError && (
                  <div className="rounded-xl border border-[#F59E0B]/45 bg-[#FEF3C7] px-3 py-2 text-xs text-[#92400E] flex items-start gap-2">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                    <span>{geoError}</span>
                  </div>
                )}

                <form onSubmit={handleSearch} className="flex gap-2">
                  <Input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search city (e.g., Delhi, Lahore, Beijing, London)..."
                    autoFocus
                  />
                  <Button type="submit" variant="secondary" disabled={searching}>
                    {searching ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Search className="h-4 w-4" />
                    )}
                    <span>Search</span>
                  </Button>
                </form>

                {searchError && <div className="text-xs text-[#E11D48]">{searchError}</div>}

                {user && savedLocations.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#64748B]">
                      Your Saved Locations
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {savedLocations.map((saved) => (
                        <div
                          key={saved.id}
                          className="inline-flex items-center gap-1 rounded-full border border-[#D3DCE8] bg-[#F7FAFD] pl-2.5 pr-1.5 py-1 text-xs"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setLocation(saved);
                              setSearchOpen(false);
                            }}
                            className="font-semibold text-[#0E1726] hover:text-[#0284C7] cursor-pointer"
                          >
                            {saved.name}
                          </button>
                          {!saved.isDefault && (
                            <button
                              type="button"
                              title="Set as default location"
                              onClick={() => void setDefaultSavedLocation(saved.id)}
                              className="p-0.5 text-[#64748B] hover:text-[#F59E0B] cursor-pointer"
                            >
                              <Star className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="divide-y divide-[#E2EAF3] border border-[#D3DCE8] rounded-xl bg-[#F7FAFD] max-h-56 overflow-y-auto">
                  {searchResults.length === 0 && !searching ? (
                    <div className="text-xs text-[#64748B] py-4 text-center">
                      No matching cities found.
                    </div>
                  ) : (
                    searchResults.map((loc, idx) => (
                      <button
                        key={`${loc.name}-${loc.latitude}-${idx}`}
                        type="button"
                        onClick={() => {
                          setLocation(loc);
                          setSearchOpen(false);
                        }}
                        className="w-full text-left px-3.5 py-2.5 hover:bg-[#E2EAF3] flex items-center justify-between transition cursor-pointer"
                      >
                        <div>
                          <div className="text-sm font-semibold text-[#0E1726]">{loc.name}</div>
                          <div className="text-xs text-[#64748B]">
                            {[loc.region, loc.country].filter(Boolean).join(', ')}
                          </div>
                        </div>
                        <span className="text-[11px] font-mono text-[#64748B] tabular-nums">
                          {loc.latitude.toFixed(2)}, {loc.longitude.toFixed(2)}
                        </span>
                      </button>
                    ))
                  )}
                </div>

                {location && (
                  <div className="pt-3 border-t border-[#E2EAF3] flex items-center justify-between gap-2">
                    <span className="text-xs text-[#64748B] truncate">
                      Saved: {location.name}, {location.country}
                    </span>
                    <Button
                      type="button"
                      variant="danger"
                      size="sm"
                      onClick={() => {
                        setSearchOpen(false);
                        clearLocation();
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Clear Saved Location
                    </Button>
                  </div>
                )}
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        <main
          className={cn(
            'flex-1 w-full mx-auto',
            isMapView ? 'px-4 sm:px-6 py-3 max-w-none' : 'px-4 sm:px-6 py-5 max-w-7xl'
          )}
        >
          {children}
        </main>
      </div>
    </div>
  );
}
