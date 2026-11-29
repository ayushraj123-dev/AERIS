import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  Map as MapIcon,
  ShieldCheck,
  User as UserIcon,
  Wind,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import type { AppRoute } from '@/lib/routes';
import { cn } from '@/lib/utils';
import { AtmosphericCanvas } from '@/components/AtmosphericCanvas';
import { ThemeToggle } from '@/components/ThemeToggle';
import { AERIS_SPRING, LivePulse } from '@/components/ui/motion';
import { Badge, Button, Input, Surface } from '@/components/ui/primitives';

interface PasswordStrengthResult {
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
  barClass: string;
  validForSubmit: boolean;
}

function evaluatePasswordStrength(password: string): PasswordStrengthResult {
  if (!password) {
    return { score: 0, label: 'Enter a password', barClass: 'bg-[#CBD5E1]', validForSubmit: false };
  }
  const hasMinLen = password.length >= 8;
  const hasLetterAndDigit = /[a-zA-Z]/.test(password) && /\d/.test(password);
  const hasUpperAndLower = /[a-z]/.test(password) && /[A-Z]/.test(password);
  const hasSymbolOrLong = /[^A-Za-z0-9]/.test(password) || password.length >= 12;

  let points = 0;
  if (hasMinLen) points += 1;
  if (hasLetterAndDigit) points += 1;
  if (hasUpperAndLower) points += 1;
  if (hasSymbolOrLong) points += 1;

  const score = Math.min(4, Math.max(1, points)) as 1 | 2 | 3 | 4;
  const labels: Record<1 | 2 | 3 | 4, string> = {
    1: 'Weak (min 8 chars + letter & number)',
    2: 'Fair (usable)',
    3: 'Strong',
    4: 'Very strong',
  };
  const colors: Record<1 | 2 | 3 | 4, string> = {
    1: 'bg-[#E11D48]',
    2: 'bg-[#F59E0B]',
    3: 'bg-[#0EA5E9]',
    4: 'bg-[#10B981]',
  };
  return {
    score,
    label: labels[score],
    barClass: colors[score],
    validForSubmit: hasMinLen && hasLetterAndDigit,
  };
}

function AuthShell({
  eyebrow,
  title,
  subtitle,
  onNavigate,
  children,
}: {
  eyebrow: string;
  title: string;
  subtitle: string;
  onNavigate: (route: AppRoute) => void;
  children: React.ReactNode;
}) {
  return (
    <div className="relative min-h-screen flex items-center justify-center px-4 py-10">
      <AtmosphericCanvas activeModule="dashboard" usAqi={null} />

      <div className="fixed top-4 right-4 z-30">
        <ThemeToggle />
      </div>

      <div className="relative z-10 w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left Atmospheric Brand Column */}
        <motion.div
          initial={{ opacity: 0, x: -14 }}
          animate={{ opacity: 1, x: 0 }}
          transition={AERIS_SPRING}
          className="lg:col-span-5 flex flex-col justify-between rounded-2xl border border-[#D3DCE8] bg-[#0E1726] text-white p-7 shadow-[0_18px_48px_rgba(14,23,38,0.18)]"
        >
          <div className="space-y-6">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => onNavigate('app')}
                className="inline-flex items-center gap-2.5 text-left cursor-pointer group"
              >
                <div className="relative h-9 w-9 rounded-xl bg-[#1D4ED8] flex items-center justify-center shadow-[0_4px_12px_rgba(29,78,216,0.35)]">
                  <Wind className="h-4.5 w-4.5 text-white" />
                  <span className="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-[#10B981] border-2 border-[#0E1726]" />
                </div>
                <div>
                  <div className="font-[var(--font-display)] font-extrabold text-xl tracking-tight leading-none">
                    AERIS
                  </div>
                  <div className="font-mono text-[9px] uppercase tracking-[0.16em] text-[#38BDF8] mt-1">
                    Kinetic Air Observatory
                  </div>
                </div>
              </button>

              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.1em] text-[#7DD3FC]">
                <LivePulse color="#10B981" />
                Live Telemetry
              </span>
            </div>

            {/* Kinetic Wind Vector SVG Emblem */}
            <div className="rounded-xl border border-white/10 bg-white/[0.04] p-4">
              <svg viewBox="0 0 280 96" className="w-full h-24" fill="none" aria-hidden="true">
                <circle cx="52" cy="48" r="28" stroke="#38BDF8" strokeOpacity="0.35" strokeWidth="1.5" />
                <circle
                  cx="52"
                  cy="48"
                  r="18"
                  stroke="#10B981"
                  strokeOpacity="0.65"
                  strokeWidth="1.5"
                  strokeDasharray="4 4"
                />
                <circle cx="52" cy="48" r="5" fill="#10B981" />
                <path
                  d="M92 34 C 132 18, 174 52, 224 28 C 242 20, 258 26, 268 32"
                  stroke="#38BDF8"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeDasharray="22 8"
                  className="aeris-breeze-flow"
                />
                <path
                  d="M96 56 C 140 42, 180 72, 230 50 C 246 43, 258 48, 268 54"
                  stroke="#F97316"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeDasharray="16 10"
                  className="aeris-breeze-flow-slow"
                />
                <circle cx="242" cy="24" r="3.5" fill="#38BDF8" />
                <circle cx="212" cy="64" r="3" fill="#F97316" />
              </svg>
              <div className="mt-2 flex items-center justify-between text-[11px] font-mono text-[#94A3B8]">
                <span>WAQI + CAMS + RainViewer</span>
                <span className="text-[#10B981]">Per-User Isolated</span>
              </div>
            </div>

            <div className="space-y-3">
              <h2 className="font-[var(--font-display)] text-2xl font-bold tracking-tight leading-snug">
                Personal atmospheric intelligence, isolated to your account.
              </h2>
              <p className="text-xs sm:text-sm text-[#CBD5E1] leading-relaxed">
                Save multiple cities, persist your household air profile and Impact Ledger, and
                tailor daily briefings without exposing sensitive data.
              </p>
            </div>
          </div>

          <div className="mt-6 pt-5 border-t border-white/10 space-y-3">
            <div className="flex items-center gap-2 text-xs text-[#CBD5E1]">
              <ShieldCheck className="h-4 w-4 text-[#10B981] shrink-0" />
              <span>HTTP-only session cookies, salted scrypt auth, and per-UID isolation.</span>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('map')}
              className="w-full inline-flex items-center justify-between rounded-xl border border-white/15 bg-white/[0.06] hover:bg-white/[0.12] px-3.5 py-2.5 text-xs font-semibold text-white transition cursor-pointer"
            >
              <span className="inline-flex items-center gap-2">
                <MapIcon className="h-3.5 w-3.5 text-[#38BDF8]" />
                Explore Public Spatial Map First
              </span>
              <ArrowRight className="h-3.5 w-3.5 text-[#38BDF8]" />
            </button>
          </div>
        </motion.div>

        {/* Right Crisp White Form Panel */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={AERIS_SPRING}
          className="lg:col-span-7 flex"
        >
          <Surface variant="elevated" className="w-full p-6 sm:p-8 flex flex-col justify-center">
            <div className="mb-6">
              <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-[#0284C7]">
                {eyebrow}
              </div>
              <h1 className="font-[var(--font-display)] text-2xl sm:text-3xl font-extrabold tracking-tight text-[#0E1726] mt-1">
                {title}
              </h1>
              <p className="text-sm text-[#334155] mt-1.5">{subtitle}</p>
            </div>
            {children}
          </Surface>
        </motion.div>
      </div>
    </div>
  );
}

export function SignInView({
  onNavigate,
  redirectTo,
  initialError,
}: {
  onNavigate: (route: AppRoute) => void;
  redirectTo?: string | null;
  initialError?: string | null;
}) {
  const { login, providers } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(
    initialError === 'oauth_failed'
      ? 'Google sign-in could not be completed. Please try again.'
      : initialError === 'oauth_state_invalid'
      ? 'Authentication state expired. Please retry Google sign-in.'
      : null
  );

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim() || !password) {
      setError('Please enter both your email address and password.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const bundle = await login({ email: email.trim(), password, rememberMe });
      if (!bundle.profile.onboardingCompleted) {
        onNavigate('onboarding');
      } else if (redirectTo === '/profile') {
        onNavigate('profile');
      } else if (redirectTo === '/contact') {
        onNavigate('contact');
      } else if (redirectTo === '/map') {
        onNavigate('map');
      } else {
        onNavigate('app');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthShell
      eyebrow="Account Access"
      title="Sign in to AERIS"
      subtitle="Restore your saved monitoring locations, household profile, and impact records."
      onNavigate={onNavigate}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-xl border border-[#F43F5E]/45 bg-[#FFE4E6] px-3.5 py-2.5 text-xs sm:text-sm text-[#9F1239]"
          >
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="space-y-1.5">
          <label htmlFor="signin-email" className="block text-xs font-semibold text-[#334155]">
            Email address
          </label>
          <div className="relative">
            <Mail className="h-4 w-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              id="signin-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="pl-10"
              required
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label htmlFor="signin-password" className="block text-xs font-semibold text-[#334155]">
              Password
            </label>
            <button
              type="button"
              onClick={() => onNavigate('forgot-password')}
              className="text-xs font-semibold text-[#0284C7] hover:text-[#1D4ED8] cursor-pointer"
            >
              Forgot password?
            </button>
          </div>
          <div className="relative">
            <Lock className="h-4 w-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              id="signin-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              className="pl-10 pr-10"
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#0E1726] cursor-pointer"
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>

        <label className="flex items-center gap-2 text-xs text-[#334155] cursor-pointer select-none">
          <input
            type="checkbox"
            checked={rememberMe}
            onChange={(e) => setRememberMe(e.target.checked)}
            className="h-4 w-4 rounded border-[#CBD5E1] text-[#1D4ED8] focus:ring-[#0284C7]"
          />
          Keep me signed in on this browser (30 days)
        </label>

        <Button type="submit" size="lg" className="w-full" disabled={loading}>
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
          {loading ? 'Signing in...' : 'Sign In'}
        </Button>

        {providers.googleEnabled && (
          <a
            href="/api/auth/google"
            className="w-full h-11 px-5 rounded-xl border border-[#CBD5E1] bg-white hover:bg-[#F7FAFD] hover:border-[#0284C7] text-sm font-semibold text-[#0E1726] flex items-center justify-center gap-2 transition"
          >
            Continue with Google
          </a>
        )}

        <div className="pt-4 border-t border-[#E2EAF3] flex flex-wrap items-center justify-between gap-2 text-xs text-[#334155]">
          <span>
            New to AERIS?{' '}
            <button
              type="button"
              onClick={() => onNavigate('signup')}
              className="font-semibold text-[#1D4ED8] hover:text-[#0284C7] cursor-pointer"
            >
              Create an account
            </button>
          </span>
          <button
            type="button"
            onClick={() => onNavigate('app')}
            className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#64748B] hover:text-[#0E1726] cursor-pointer"
          >
            Continue as guest →
          </button>
        </div>
      </form>
    </AuthShell>
  );
}

export function SignUpView({ onNavigate }: { onNavigate: (route: AppRoute) => void }) {
  const { register, providers } = useAuth();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const strength = useMemo(() => evaluatePasswordStrength(password), [password]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (fullName.trim().length < 2) {
      setError('Please enter your full name.');
      return;
    }
    if (!strength.validForSubmit) {
      setError('Password must be at least 8 characters and include a letter and number.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Password confirmation does not match.');
      return;
    }
    if (!acceptedTerms) {
      setError('Please acknowledge the privacy and environmental telemetry terms.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      await register({
        fullName: fullName.trim(),
        email: email.trim(),
        password,
        confirmPassword,
        acceptedTerms,
      });
      onNavigate('onboarding');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create account.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthShell
      eyebrow="New Account"
      title="Create your AERIS account"
      subtitle="Personalize air-quality telemetry, saved locations, and your household clean-air plan."
      onNavigate={onNavigate}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-xl border border-[#F43F5E]/45 bg-[#FFE4E6] px-3.5 py-2.5 text-xs sm:text-sm text-[#9F1239]"
          >
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <label htmlFor="signup-name" className="block text-xs font-semibold text-[#334155]">
              Full name
            </label>
            <div className="relative">
              <UserIcon className="h-4 w-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                id="signup-name"
                autoComplete="name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Aarav Sharma"
                className="pl-10"
                required
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="signup-email" className="block text-xs font-semibold text-[#334155]">
              Email address
            </label>
            <div className="relative">
              <Mail className="h-4 w-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                id="signup-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="pl-10"
                required
              />
            </div>
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="signup-password" className="block text-xs font-semibold text-[#334155]">
            Password
          </label>
          <div className="relative">
            <Lock className="h-4 w-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              id="signup-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 8 characters with letters & numbers"
              className="pl-10 pr-10"
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#0E1726] cursor-pointer"
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          {/* Password Strength Meter */}
          <div className="space-y-1 pt-1">
            <div className="grid grid-cols-4 gap-1.5">
              {[1, 2, 3, 4].map((step) => (
                <div
                  key={step}
                  className={cn(
                    'h-1.5 rounded-full transition-colors',
                    strength.score >= step ? strength.barClass : 'bg-[#E2EAF3]'
                  )}
                />
              ))}
            </div>
            <div className="font-mono text-[10px] text-[#64748B]">{strength.label}</div>
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="signup-confirm" className="block text-xs font-semibold text-[#334155]">
            Confirm password
          </label>
          <Input
            id="signup-confirm"
            type={showPassword ? 'text' : 'password'}
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Re-enter password"
            required
          />
          {confirmPassword && confirmPassword !== password && (
            <div className="text-[11px] text-[#E11D48]">Passwords do not match.</div>
          )}
        </div>

        <label className="flex items-start gap-2.5 text-xs text-[#334155] bg-[#F7FAFD] border border-[#D3DCE8] rounded-xl p-3 cursor-pointer">
          <input
            type="checkbox"
            checked={acceptedTerms}
            onChange={(e) => setAcceptedTerms(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-[#CBD5E1] text-[#1D4ED8]"
          />
          <span>
            I understand AERIS stores my profile and preferences securely per account, provides
            non-diagnostic public-health guidance, and never shares personal details across users.
          </span>
        </label>

        <Button type="submit" size="lg" className="w-full" disabled={loading}>
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
          {loading ? 'Creating account...' : 'Create Account'}
        </Button>

        {providers.googleEnabled && (
          <a
            href="/api/auth/google"
            className="w-full h-11 px-5 rounded-xl border border-[#CBD5E1] bg-white hover:bg-[#F7FAFD] hover:border-[#0284C7] text-sm font-semibold text-[#0E1726] flex items-center justify-center gap-2 transition"
          >
            Sign up with Google
          </a>
        )}

        <div className="pt-3 border-t border-[#E2EAF3] flex items-center justify-between text-xs text-[#334155]">
          <span>
            Already have an account?{' '}
            <button
              type="button"
              onClick={() => onNavigate('signin')}
              className="font-semibold text-[#1D4ED8] hover:text-[#0284C7] cursor-pointer"
            >
              Sign in
            </button>
          </span>
        </div>
      </form>
    </AuthShell>
  );
}

export function ForgotPasswordView({
  onNavigate,
  onNavigateUrl,
}: {
  onNavigate: (route: AppRoute) => void;
  onNavigateUrl: (url: string) => void;
}) {
  const { requestPasswordReset } = useAuth();
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    message: string;
    delivered: boolean;
    devResetPath?: string;
  } | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim()) {
      setError('Enter your account email address.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await requestPasswordReset(email.trim());
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to request password recovery.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthShell
      eyebrow="Password Recovery"
      title="Reset your password"
      subtitle="Request a single-use recovery link valid for 15 minutes."
      onNavigate={onNavigate}
    >
      <div className="space-y-4">
        {result ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-[#10B981]/40 bg-[#DCFCE7] p-4 text-xs sm:text-sm text-[#065F46] flex items-start gap-2.5">
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">{result.message}</div>
                {!result.delivered && result.devResetPath && (
                  <div className="mt-2 text-xs text-[#065F46] space-y-2">
                    <p>
                      Local development mode (no email delivery provider configured): use the
                      generated one-time recovery link below.
                    </p>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => onNavigateUrl(result.devResetPath!)}
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      Open Password Reset Screen
                    </Button>
                  </div>
                )}
              </div>
            </div>
            <Button type="button" variant="secondary" onClick={() => onNavigate('signin')}>
              <ArrowLeft className="h-4 w-4" />
              Back to Sign In
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-[#F43F5E]/45 bg-[#FFE4E6] px-3.5 py-2.5 text-xs text-[#9F1239]"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}
            <div className="space-y-1.5">
              <label htmlFor="forgot-email" className="block text-xs font-semibold text-[#334155]">
                Account email
              </label>
              <Input
                id="forgot-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                required
              />
            </div>
            <Button type="submit" size="lg" className="w-full" disabled={loading}>
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
              {loading ? 'Preparing recovery link...' : 'Send Recovery Link'}
            </Button>
            <button
              type="button"
              onClick={() => onNavigate('signin')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#334155] hover:text-[#0E1726] cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Sign In
            </button>
          </form>
        )}
      </div>
    </AuthShell>
  );
}

export function ResetPasswordView({
  token,
  onNavigate,
}: {
  token: string | null;
  onNavigate: (route: AppRoute) => void;
}) {
  const { resetPassword } = useAuth();
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(
    !token ? 'No recovery token was supplied in this URL.' : null
  );
  const [done, setDone] = useState(false);

  const strength = useMemo(() => evaluatePasswordStrength(newPassword), [newPassword]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!token) {
      setError('Invalid or missing recovery token.');
      return;
    }
    if (!strength.validForSubmit) {
      setError('New password must be at least 8 characters and include a letter and number.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Password confirmation does not match.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      await resetPassword({ token, newPassword, confirmPassword });
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Password reset failed.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthShell
      eyebrow="Password Update"
      title="Set a new password"
      subtitle="Updating your password rotates and clears all prior browser sessions."
      onNavigate={onNavigate}
    >
      {done ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-[#10B981]/40 bg-[#DCFCE7] p-4 text-sm text-[#065F46] flex items-start gap-2.5">
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
            <span>Your password has been updated. Sign in with your new credentials.</span>
          </div>
          <Button type="button" size="lg" onClick={() => onNavigate('signin')}>
            Continue to Sign In
          </Button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-[#F43F5E]/45 bg-[#FFE4E6] px-3.5 py-2.5 text-xs text-[#9F1239]"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="reset-password" className="block text-xs font-semibold text-[#334155]">
              New password
            </label>
            <Input
              id="reset-password"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Minimum 8 chars with letter and number"
              disabled={!token}
              required
            />
            <div className="font-mono text-[10px] text-[#64748B]">{strength.label}</div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="reset-confirm" className="block text-xs font-semibold text-[#334155]">
              Confirm new password
            </label>
            <Input
              id="reset-confirm"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter new password"
              disabled={!token}
              required
            />
          </div>

          <Button type="submit" size="lg" className="w-full" disabled={loading || !token}>
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
            {loading ? 'Updating password...' : 'Confirm Password Change'}
          </Button>

          <button
            type="button"
            onClick={() => onNavigate('forgot-password')}
            className="text-xs font-semibold text-[#0284C7] hover:text-[#1D4ED8] cursor-pointer"
          >
            Request a new recovery link
          </button>
        </form>
      )}
    </AuthShell>
  );
}

export function VerifyEmailView({
  token,
  onNavigate,
}: {
  token: string | null;
  onNavigate: (route: AppRoute) => void;
}) {
  const { user, verifyEmail, resendVerification, pendingVerificationPath } = useAuth();
  const [status, setStatus] = useState<'idle' | 'verifying' | 'verified' | 'error'>(
    token ? 'verifying' : 'idle'
  );
  const [message, setMessage] = useState<string>('');

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    setStatus('verifying');
    verifyEmail(token)
      .then((res) => {
        if (!cancelled) {
          setStatus('verified');
          setMessage(`Email ${res.email} verified.`);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setStatus('error');
          setMessage(err instanceof Error ? err.message : 'Verification link is invalid or expired.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [token, verifyEmail]);

  async function handleResend() {
    try {
      const res = await resendVerification();
      setMessage(
        res.delivered
          ? 'Verification link sent to your email.'
          : res.devVerificationPath
          ? 'Local dev verification link refreshed below.'
          : 'Your account is already verified.'
      );
    } catch (err) {
      setStatus('error');
      setMessage(err instanceof Error ? err.message : 'Could not resend verification.');
    }
  }

  return (
    <AuthShell
      eyebrow="Email Verification"
      title={status === 'verified' ? 'Email Verified' : 'Verify your email'}
      subtitle="Keep your account recovery and notification preferences verified."
      onNavigate={onNavigate}
    >
      <div className="space-y-4">
        {status === 'verifying' && (
          <div className="flex items-center gap-2 text-sm text-[#334155]">
            <Loader2 className="h-4 w-4 animate-spin text-[#0284C7]" />
            Validating verification token...
          </div>
        )}

        {status === 'verified' && (
          <div className="rounded-xl border border-[#10B981]/40 bg-[#DCFCE7] p-4 text-sm text-[#065F46] flex items-start gap-2.5">
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{message}</span>
          </div>
        )}

        {status === 'error' && (
          <div className="rounded-xl border border-[#F43F5E]/45 bg-[#FFE4E6] p-4 text-sm text-[#9F1239] flex items-start gap-2.5">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{message}</span>
          </div>
        )}

        {status === 'idle' && (
          <div className="rounded-xl border border-[#D3DCE8] bg-[#F7FAFD] p-4 text-sm text-[#334155] space-y-2">
            <div className="flex items-center gap-2">
              <Badge variant={user?.emailVerified ? 'mint' : 'warning'}>
                {user?.emailVerified ? 'Verified' : 'Verification Pending'}
              </Badge>
              {user && <span className="font-mono text-xs text-[#64748B]">{user.email}</span>}
            </div>
            {pendingVerificationPath && (
              <p className="text-xs text-[#64748B]">
                Local development token URL:{' '}
                <code className="font-mono text-[#0E1726]">{pendingVerificationPath}</code>
              </p>
            )}
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={() => onNavigate('app')}>
            Continue to AERIS
          </Button>
          {user && !user.emailVerified && (
            <Button type="button" variant="secondary" onClick={() => void handleResend()}>
              Resend Verification
            </Button>
          )}
        </div>
      </div>
    </AuthShell>
  );
}
