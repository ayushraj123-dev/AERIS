import React, { useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Camera,
  CheckCircle2,
  KeyRound,
  Loader2,
  MapPin,
  Plus,
  Search,
  Shield,
  Sliders,
  Star,
  Trash2,
  User as UserIcon,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useAeris } from '@/context/AerisContext';
import { PRESET_CITIES, searchCities } from '@/lib/locationService';
import type { AppRoute } from '@/lib/routes';
import type {
  AqiScalePreference,
  LocationInfo,
  TemperatureUnit,
  ThemePreference,
  WindSpeedUnit,
} from '../../../shared/types';
import { cn, formatTimestamp } from '@/lib/utils';
import { UserAvatar } from '@/components/auth/UserAvatar';
import { StaggerItem, StaggerSection } from '@/components/ui/motion';
import { Badge, Button, Input, Select, Surface } from '@/components/ui/primitives';

type ProfileSection = 'account' | 'personalization' | 'notifications' | 'security';

export function ProfileModule({ onNavigate }: { onNavigate: (route: AppRoute) => void }) {
  const {
    user,
    profile,
    savedLocations,
    providers,
    updateProfile,
    uploadAvatar,
    removeAvatar,
    changePassword,
    deleteAccount,
    resendVerification,
    saveUserLocation,
    setDefaultSavedLocation,
    removeSavedLocation,
    pendingVerificationPath,
  } = useAuth();
  const { setLocation } = useAeris();

  const [section, setSection] = useState<ProfileSection>('account');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Account fields
  const [displayName, setDisplayName] = useState(profile?.displayName ?? '');
  const [savingAccount, setSavingAccount] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);

  // Password change fields
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  // Personalization fields
  const [aqiScale, setAqiScale] = useState<AqiScalePreference>(profile?.aqiScale ?? 'us_aqi');
  const [temperatureUnit, setTemperatureUnit] = useState<TemperatureUnit>(
    profile?.temperatureUnit ?? 'celsius'
  );
  const [windUnit, setWindUnit] = useState<WindSpeedUnit>(profile?.windUnit ?? 'kmh');
  const [themePreference, setThemePreference] = useState<ThemePreference>(
    profile?.themePreference ?? 'kinetic_light'
  );
  const [savingPrefs, setSavingPrefs] = useState(false);

  // Saved location search
  const [locQuery, setLocQuery] = useState('');
  const [locResults, setLocResults] = useState<LocationInfo[]>([]);
  const [searchingLoc, setSearchingLoc] = useState(false);

  // Notifications
  const [emailAlertsEnabled, setEmailAlertsEnabled] = useState(
    profile?.notifications.emailAlertsEnabled ?? false
  );
  const [aqiThreshold, setAqiThreshold] = useState(profile?.notifications.aqiThreshold ?? 150);
  const [dailyBriefingDigest, setDailyBriefingDigest] = useState(
    profile?.notifications.dailyBriefingDigest ?? false
  );

  // Privacy
  const [allowAiPersonalization, setAllowAiPersonalization] = useState(
    profile?.privacy.allowAiPersonalization ?? true
  );
  const [saveSimulatorHistory, setSaveSimulatorHistory] = useState(
    profile?.privacy.saveSimulatorHistory ?? true
  );
  const [locationPrecision, setLocationPrecision] = useState<'city' | 'exact'>(
    profile?.privacy.locationPrecision ?? 'city'
  );

  // Account deletion
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePhrase, setDeletePhrase] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [deleting, setDeleting] = useState(false);

  if (!user || !profile) {
    return (
      <Surface variant="elevated" className="p-8 text-center space-y-4">
        <h2 className="font-[var(--font-display)] text-2xl font-bold text-[#0E1726]">
          Sign in required
        </h2>
        <p className="text-sm text-[#334155]">
          Sign in or create an account to view and manage your profile settings.
        </p>
        <div className="flex justify-center gap-3">
          <Button type="button" onClick={() => onNavigate('signin')}>
            Sign In
          </Button>
          <Button type="button" variant="secondary" onClick={() => onNavigate('signup')}>
            Create Account
          </Button>
        </div>
      </Surface>
    );
  }

  function clearBanners() {
    setNotice(null);
    setError(null);
  }

  async function handleSaveAccount(e: React.FormEvent) {
    e.preventDefault();
    clearBanners();
    setSavingAccount(true);
    try {
      await updateProfile({ displayName });
      setNotice('Display name updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update profile.');
    } finally {
      setSavingAccount(false);
    }
  }

  async function handleAvatarFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    clearBanners();
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setError('Avatar must be a PNG, JPEG, or WebP image.');
      return;
    }
    if (file.size > 256 * 1024) {
      setError('Avatar file size must be 256 KB or smaller.');
      return;
    }

    setAvatarBusy(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read image file.'));
        reader.readAsDataURL(file);
      });
      await uploadAvatar(dataUrl);
      setNotice('Profile picture updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Avatar upload failed.');
    } finally {
      setAvatarBusy(false);
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    clearBanners();
    setSavingPassword(true);
    try {
      await changePassword({ currentPassword, newPassword, confirmPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setNotice('Password changed and session refreshed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to change password.');
    } finally {
      setSavingPassword(false);
    }
  }

  async function handleSavePersonalization(e: React.FormEvent) {
    e.preventDefault();
    clearBanners();
    setSavingPrefs(true);
    try {
      await updateProfile({
        aqiScale,
        temperatureUnit,
        windUnit,
        themePreference,
      });
      setNotice('Display & atmospheric unit preferences saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save preferences.');
    } finally {
      setSavingPrefs(false);
    }
  }

  async function handleSearchSavedCity(e: React.FormEvent) {
    e.preventDefault();
    if (!locQuery.trim()) return;
    setSearchingLoc(true);
    clearBanners();
    try {
      const data = await searchCities(locQuery.trim());
      setLocResults(data.results);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Location search failed.');
    } finally {
      setSearchingLoc(false);
    }
  }

  async function handleAddLocation(loc: LocationInfo) {
    clearBanners();
    try {
      await saveUserLocation(loc, true);
      setLocation(loc);
      setLocResults([]);
      setLocQuery('');
      setNotice(`Saved and activated ${loc.name}, ${loc.country}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save location.');
    }
  }

  async function handleSaveNotifications(e: React.FormEvent) {
    e.preventDefault();
    clearBanners();
    setSavingPrefs(true);
    try {
      await updateProfile({
        notifications: { emailAlertsEnabled, aqiThreshold, dailyBriefingDigest },
      });
      setNotice('Notification preferences updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save notification settings.');
    } finally {
      setSavingPrefs(false);
    }
  }

  async function handleSavePrivacy(e: React.FormEvent) {
    e.preventDefault();
    clearBanners();
    setSavingPrefs(true);
    try {
      await updateProfile({
        privacy: { allowAiPersonalization, saveSimulatorHistory, locationPrecision },
      });
      setNotice('Privacy controls saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save privacy settings.');
    } finally {
      setSavingPrefs(false);
    }
  }

  async function handleDeleteAccount(e: React.FormEvent) {
    e.preventDefault();
    clearBanners();
    setDeleting(true);
    try {
      await deleteAccount({ confirmation: deletePhrase, currentPassword: deletePassword });
      onNavigate('signin');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete account.');
      setDeleting(false);
    }
  }

  const tabs: Array<{ id: ProfileSection; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'account', label: 'Account', icon: UserIcon },
    { id: 'personalization', label: 'Personalization & Locations', icon: Sliders },
    { id: 'notifications', label: 'Notifications', icon: Bell },
    { id: 'security', label: 'Privacy & Security', icon: Shield },
  ];

  return (
    <StaggerSection className="space-y-6">
      <StaggerItem>
        <div className="pb-4 border-b border-[#D3DCE8] flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <UserAvatar
              userId={user.id}
              displayName={profile.displayName}
              avatarDataUrl={profile.avatarDataUrl}
              size="xl"
            />
            <div>
              <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#0284C7]">
                User Profile & Settings · UID {user.id}
              </div>
              <h1 className="font-[var(--font-display)] text-2xl sm:text-3xl font-extrabold text-[#0E1726]">
                {profile.displayName}
              </h1>
              <div className="flex flex-wrap items-center gap-2 mt-1 text-xs text-[#64748B]">
                <span>{user.email}</span>
                <Badge variant={user.emailVerified ? 'mint' : 'warning'}>
                  {user.emailVerified ? 'Verified' : 'Unverified'}
                </Badge>
                <span className="font-mono">
                  Member since {formatTimestamp(user.createdAt)}
                </span>
              </div>
            </div>
          </div>

          <Button type="button" variant="secondary" onClick={() => onNavigate('app')}>
            Return to Observatory
          </Button>
        </div>
      </StaggerItem>

      {(notice || error) && (
        <StaggerItem>
          <div
            role={error ? 'alert' : 'status'}
            className={cn(
              'rounded-xl border px-4 py-3 text-xs sm:text-sm flex items-center gap-2',
              error
                ? 'border-[#F43F5E]/45 bg-[#FFE4E6] text-[#9F1239]'
                : 'border-[#10B981]/40 bg-[#DCFCE7] text-[#065F46]'
            )}
          >
            {error ? <AlertTriangle className="h-4 w-4 shrink-0" /> : <CheckCircle2 className="h-4 w-4 shrink-0" />}
            <span>{error || notice}</span>
          </div>
        </StaggerItem>
      )}

      {/* Section Pill Switcher */}
      <StaggerItem>
        <div className="flex flex-wrap gap-2">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = section === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  clearBanners();
                  setSection(tab.id);
                }}
                className={cn(
                  'inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs sm:text-sm font-semibold transition cursor-pointer border',
                  active
                    ? 'bg-[#0E1726] text-white border-[#0E1726]'
                    : 'bg-white text-[#334155] border-[#D3DCE8] hover:border-[#0284C7]'
                )}
              >
                <Icon className="h-4 w-4" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </StaggerItem>

      {section === 'account' && (
        <StaggerItem className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <Surface variant="solid" className="p-6 space-y-5">
            <div>
              <h2 className="font-[var(--font-display)] text-lg font-bold text-[#0E1726]">
                Identity & Avatar
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                PNG, JPEG, or WebP images up to 256 KB, or automatic initials fallback.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <UserAvatar
                userId={user.id}
                displayName={profile.displayName}
                avatarDataUrl={profile.avatarDataUrl}
                size="xl"
              />
              <div className="flex flex-wrap gap-2">
                <label className="inline-flex items-center gap-2 rounded-xl border border-[#CBD5E1] bg-white hover:bg-[#F7FAFD] hover:border-[#0284C7] px-3.5 py-2 text-xs font-semibold text-[#0E1726] cursor-pointer">
                  <Camera className="h-3.5 w-3.5 text-[#0284C7]" />
                  {avatarBusy ? 'Uploading...' : 'Upload Photo'}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="sr-only"
                    onChange={(e) => void handleAvatarFileChange(e)}
                    disabled={avatarBusy}
                  />
                </label>
                {profile.avatarDataUrl && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => void removeAvatar()}
                  >
                    Remove
                  </Button>
                )}
              </div>
            </div>

            <form onSubmit={handleSaveAccount} className="space-y-4 pt-2 border-t border-[#E2EAF3]">
              <div className="space-y-1.5">
                <label htmlFor="profile-display-name" className="block text-xs font-semibold text-[#334155]">
                  Display Name
                </label>
                <Input
                  id="profile-display-name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#334155]">Email Address</label>
                <div className="flex items-center justify-between gap-2 rounded-xl border border-[#E2EAF3] bg-[#F7FAFD] px-3.5 py-2.5 text-sm text-[#334155]">
                  <span>{user.email}</span>
                  {!user.emailVerified && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        void resendVerification().then((res) =>
                          setNotice(
                            res.delivered
                              ? 'Verification email dispatched.'
                              : 'Verification path prepared below.'
                          )
                        )
                      }
                    >
                      Verify Email
                    </Button>
                  )}
                </div>
                {pendingVerificationPath && !user.emailVerified && (
                  <div className="text-xs text-[#0284C7]">
                    Local dev verification URL: <code>{pendingVerificationPath}</code>
                  </div>
                )}
              </div>

              <Button type="submit" disabled={savingAccount}>
                {savingAccount && <Loader2 className="h-4 w-4 animate-spin" />}
                Save Account Details
              </Button>
            </form>
          </Surface>

          <Surface variant="solid" className="p-6 space-y-5">
            <div>
              <h2 className="font-[var(--font-display)] text-lg font-bold text-[#0E1726]">
                Change Password
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                Minimum 8 characters with letters and numbers. Prior sessions are rotated.
              </p>
            </div>

            <form onSubmit={handleChangePassword} className="space-y-3.5">
              {user.hasPassword && (
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-[#334155]">
                    Current Password
                  </label>
                  <Input
                    type="password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    required
                  />
                </div>
              )}
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-[#334155]">New Password</label>
                <Input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-[#334155]">
                  Confirm New Password
                </label>
                <Input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                />
              </div>
              <Button type="submit" disabled={savingPassword}>
                {savingPassword ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <KeyRound className="h-4 w-4" />
                )}
                Update Password
              </Button>
            </form>
          </Surface>
        </StaggerItem>
      )}

      {section === 'personalization' && (
        <StaggerItem className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <Surface variant="solid" className="p-6 space-y-4">
            <h2 className="font-[var(--font-display)] text-lg font-bold text-[#0E1726]">
              Units, AQI Scale & Contrast
            </h2>
            <form onSubmit={handleSavePersonalization} className="space-y-3.5">
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-[#334155]">AQI Scale</label>
                <Select
                  value={aqiScale}
                  onChange={(e) => setAqiScale(e.target.value as AqiScalePreference)}
                >
                  <option value="us_aqi">US EPA AQI (0–500)</option>
                  <option value="eu_aqi">European CAQI / EU AQI</option>
                </Select>
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-[#334155]">Temperature</label>
                <Select
                  value={temperatureUnit}
                  onChange={(e) => setTemperatureUnit(e.target.value as TemperatureUnit)}
                >
                  <option value="celsius">Celsius (°C)</option>
                  <option value="fahrenheit">Fahrenheit (°F)</option>
                </Select>
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-[#334155]">Wind Speed</label>
                <Select
                  value={windUnit}
                  onChange={(e) => setWindUnit(e.target.value as WindSpeedUnit)}
                >
                  <option value="kmh">km/h</option>
                  <option value="mph">mph</option>
                </Select>
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-[#334155]">Visual Theme</label>
                <Select
                  value={themePreference}
                  onChange={(e) => setThemePreference(e.target.value as ThemePreference)}
                >
                  <option value="kinetic_light">Kinetic Daylight (Default)</option>
                  <option value="high_contrast">Kinetic High Contrast</option>
                </Select>
              </div>
              <Button type="submit" disabled={savingPrefs}>
                {savingPrefs && <Loader2 className="h-4 w-4 animate-spin" />}
                Save Personalization
              </Button>
            </form>
          </Surface>

          <Surface variant="solid" className="p-6 space-y-4">
            <div>
              <h2 className="font-[var(--font-display)] text-lg font-bold text-[#0E1726]">
                Saved Locations ({savedLocations.length})
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                Save multiple cities, switch quickly, or set your default Observatory station.
              </p>
            </div>

            <form onSubmit={handleSearchSavedCity} className="flex gap-2">
              <Input
                value={locQuery}
                onChange={(e) => setLocQuery(e.target.value)}
                placeholder="Add city (e.g., Mumbai, Paris, Tokyo)..."
              />
              <Button type="submit" variant="secondary" disabled={searchingLoc}>
                {searchingLoc ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
              </Button>
            </form>

            {locResults.length > 0 && (
              <div className="divide-y divide-[#E2EAF3] rounded-xl border border-[#D3DCE8] bg-[#F7FAFD] max-h-40 overflow-y-auto">
                {locResults.map((loc, i) => (
                  <button
                    key={`${loc.name}-${i}`}
                    type="button"
                    onClick={() => void handleAddLocation(loc)}
                    className="w-full text-left px-3 py-2 hover:bg-[#E0F2FE] flex items-center justify-between text-xs cursor-pointer"
                  >
                    <span className="font-semibold text-[#0E1726]">
                      {loc.name}, {loc.country}
                    </span>
                    <Plus className="h-3.5 w-3.5 text-[#0284C7]" />
                  </button>
                ))}
              </div>
            )}

            <div className="space-y-2 max-h-60 overflow-y-auto">
              {savedLocations.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#CBD5E1] p-4 text-xs text-[#64748B] space-y-2">
                  <div>No saved locations yet. Add one above or pick a reference station:</div>
                  <div className="flex flex-wrap gap-1.5">
                    {PRESET_CITIES.slice(0, 3).map((city) => (
                      <Button
                        key={city.name}
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => void handleAddLocation(city)}
                      >
                        + {city.name}
                      </Button>
                    ))}
                  </div>
                </div>
              ) : (
                savedLocations.map((loc) => (
                  <div
                    key={loc.id}
                    className="rounded-xl border border-[#D3DCE8] bg-[#F7FAFD] px-3.5 py-2.5 flex items-center justify-between gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setLocation(loc);
                        setNotice(`Switched active station to ${loc.name}.`);
                      }}
                      className="text-left min-w-0 cursor-pointer"
                    >
                      <div className="flex items-center gap-2">
                        <MapPin className="h-3.5 w-3.5 text-[#0284C7] shrink-0" />
                        <span className="text-sm font-semibold text-[#0E1726] truncate">
                          {loc.name}, {loc.country}
                        </span>
                        {loc.isDefault && <Badge variant="mint">Default</Badge>}
                      </div>
                      <div className="font-mono text-[10px] text-[#64748B] mt-0.5 pl-5">
                        {loc.latitude.toFixed(3)}, {loc.longitude.toFixed(3)}
                      </div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      {!loc.isDefault && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          title="Set as default"
                          onClick={() =>
                            void setDefaultSavedLocation(loc.id).then((pref) => {
                              setLocation(pref);
                              setNotice(`${loc.name} set as default location.`);
                            })
                          }
                        >
                          <Star className="h-3.5 w-3.5 text-[#F59E0B]" />
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        title="Remove saved location"
                        onClick={() => void removeSavedLocation(loc.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-[#E11D48]" />
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </Surface>
        </StaggerItem>
      )}

      {section === 'notifications' && (
        <StaggerItem>
          <Surface variant="solid" className="p-6 max-w-2xl space-y-5">
            <div>
              <h2 className="font-[var(--font-display)] text-lg font-bold text-[#0E1726]">
                Notification Preferences
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                Stored per account so alert rules remain consistent as delivery channels are enabled.
              </p>
            </div>

            {!providers.emailDeliveryEnabled && (
              <div className="rounded-xl border border-[#F59E0B]/45 bg-[#FEF3C7] p-3.5 text-xs text-[#92400E]">
                <strong>Delivery Notice:</strong> Background email/push alerts are currently{' '}
                <strong>inactive</strong> because no outbound email provider (`RESEND_API_KEY`) is
                configured on this server. Your preferences below are saved to your profile.
              </div>
            )}

            <form onSubmit={handleSaveNotifications} className="space-y-4">
              <label className="flex items-center justify-between gap-3 rounded-xl border border-[#D3DCE8] bg-[#F7FAFD] px-4 py-3 cursor-pointer">
                <div>
                  <div className="text-sm font-semibold text-[#0E1726]">AQI Threshold Alerts</div>
                  <div className="text-xs text-[#64748B]">
                    Flag when preferred location exceeds threshold ({aqiThreshold} AQI).
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={emailAlertsEnabled}
                  onChange={(e) => setEmailAlertsEnabled(e.target.checked)}
                  className="h-4 w-4"
                />
              </label>

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-[#334155]">
                  Alert Trigger Threshold (US AQI: {aqiThreshold})
                </label>
                <input
                  type="range"
                  min={50}
                  max={300}
                  step={10}
                  value={aqiThreshold}
                  onChange={(e) => setAqiThreshold(Number(e.target.value))}
                  className="w-full"
                />
              </div>

              <label className="flex items-center justify-between gap-3 rounded-xl border border-[#D3DCE8] bg-[#F7FAFD] px-4 py-3 cursor-pointer">
                <div>
                  <div className="text-sm font-semibold text-[#0E1726]">Morning Briefing Digest</div>
                  <div className="text-xs text-[#64748B]">
                    Daily air-quality preparation summary preference.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={dailyBriefingDigest}
                  onChange={(e) => setDailyBriefingDigest(e.target.checked)}
                  className="h-4 w-4"
                />
              </label>

              <Button type="submit" disabled={savingPrefs}>
                Save Notification Preferences
              </Button>
            </form>
          </Surface>
        </StaggerItem>
      )}

      {section === 'security' && (
        <StaggerItem className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <Surface variant="solid" className="p-6 space-y-4">
            <h2 className="font-[var(--font-display)] text-lg font-bold text-[#0E1726]">
              Privacy Controls & AI Grounding
            </h2>
            <form onSubmit={handleSavePrivacy} className="space-y-3.5">
              <label className="flex items-start justify-between gap-3 rounded-xl border border-[#D3DCE8] bg-[#F7FAFD] p-3.5 cursor-pointer">
                <div>
                  <div className="text-sm font-semibold text-[#0E1726]">
                    Use Household Profile in AI Briefings
                  </div>
                  <div className="text-xs text-[#64748B] mt-0.5">
                    When disabled, external AI requests receive only anonymous environmental telemetry
                    without your sensitivities, notes, or schedule.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={allowAiPersonalization}
                  onChange={(e) => setAllowAiPersonalization(e.target.checked)}
                  className="mt-1 h-4 w-4"
                />
              </label>

              <label className="flex items-start justify-between gap-3 rounded-xl border border-[#D3DCE8] bg-[#F7FAFD] p-3.5 cursor-pointer">
                <div>
                  <div className="text-sm font-semibold text-[#0E1726]">
                    Persist Decision Simulator History
                  </div>
                  <div className="text-xs text-[#64748B] mt-0.5">
                    Store recent commute simulation baselines to your account.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={saveSimulatorHistory}
                  onChange={(e) => setSaveSimulatorHistory(e.target.checked)}
                  className="mt-1 h-4 w-4"
                />
              </label>

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-[#334155]">
                  Location Precision Stored
                </label>
                <Select
                  value={locationPrecision}
                  onChange={(e) => setLocationPrecision(e.target.value as 'city' | 'exact')}
                >
                  <option value="city">City-level neighborhood centroid (Recommended)</option>
                  <option value="exact">Exact map pin coordinates</option>
                </Select>
              </div>

              <Button type="submit" disabled={savingPrefs}>
                Save Privacy Settings
              </Button>
            </form>
          </Surface>

          <Surface variant="solid" className="p-6 space-y-4 border-[#FECDD3]">
            <div>
              <Badge variant="danger">Permanent Action</Badge>
              <h2 className="font-[var(--font-display)] text-lg font-bold text-[#9F1239] mt-2">
                Delete Account & All Associated Data
              </h2>
              <p className="text-xs text-[#334155] mt-1 leading-relaxed">
                Permanently deletes your user record, active sessions, profile, avatar, saved
                locations, Family Context, Impact Ledger entries, and saved module preferences from
                the server database. This cannot be undone.
              </p>
            </div>

            {!deleteOpen ? (
              <Button type="button" variant="danger" onClick={() => setDeleteOpen(true)}>
                <Trash2 className="h-4 w-4" />
                Delete Account
              </Button>
            ) : (
              <form
                onSubmit={handleDeleteAccount}
                className="space-y-3 rounded-xl border border-[#F43F5E]/45 bg-[#FFF1F2] p-4"
              >
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-[#9F1239]">
                    Type <code className="font-mono font-bold">DELETE</code> to confirm
                  </label>
                  <Input
                    value={deletePhrase}
                    onChange={(e) => setDeletePhrase(e.target.value)}
                    placeholder="DELETE"
                    required
                  />
                </div>
                {user.hasPassword && (
                  <div className="space-y-1">
                    <label className="block text-xs font-semibold text-[#9F1239]">
                      Confirm your password
                    </label>
                    <Input
                      type="password"
                      value={deletePassword}
                      onChange={(e) => setDeletePassword(e.target.value)}
                      required
                    />
                  </div>
                )}
                <div className="flex gap-2">
                  <Button type="submit" variant="danger" disabled={deleting}>
                    {deleting && <Loader2 className="h-4 w-4 animate-spin" />}
                    Permanently Delete Account
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      setDeleteOpen(false);
                      setDeletePhrase('');
                      setDeletePassword('');
                    }}
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            )}
          </Surface>
        </StaggerItem>
      )}
    </StaggerSection>
  );
}
