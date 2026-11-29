import { lazy, Suspense, useEffect } from 'react';
import { AnimatePresence, MotionConfig } from 'framer-motion';
import { Loader2, Wind } from 'lucide-react';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { AerisProvider, useAeris } from '@/context/AerisContext';
import { ThemeProvider } from '@/context/ThemeContext';
import { LayoutShell } from '@/components/LayoutShell';
import { ThemeToggle } from '@/components/ThemeToggle';
import { LocationOnboarding } from '@/components/LocationOnboarding';
import { AtmosphericCanvas } from '@/components/AtmosphericCanvas';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import {
  ForgotPasswordView,
  ResetPasswordView,
  SignInView,
  SignUpView,
  VerifyEmailView,
} from '@/components/auth/AuthScreens';
import { AccountOnboarding } from '@/components/auth/AccountOnboarding';
import { PageReveal } from '@/components/ui/motion';
import { isAuthScreenRoute } from '@/lib/routes';

const DashboardModule = lazy(() =>
  import('@/components/modules/DashboardModule').then((m) => ({ default: m.DashboardModule }))
);
const EnvironmentalMapModule = lazy(() =>
  import('@/components/modules/EnvironmentalMapModule').then((m) => ({
    default: m.EnvironmentalMapModule,
  }))
);
const PlannerModule = lazy(() =>
  import('@/components/modules/PlannerModule').then((m) => ({ default: m.PlannerModule }))
);
const FamilyContextModule = lazy(() =>
  import('@/components/modules/FamilyContextModule').then((m) => ({
    default: m.FamilyContextModule,
  }))
);
const IndoorCoachModule = lazy(() =>
  import('@/components/modules/IndoorCoachModule').then((m) => ({
    default: m.IndoorCoachModule,
  }))
);
const DecisionSimulatorModule = lazy(() =>
  import('@/components/modules/DecisionSimulatorModule').then((m) => ({
    default: m.DecisionSimulatorModule,
  }))
);
const ImpactLedgerModule = lazy(() =>
  import('@/components/modules/ImpactLedgerModule').then((m) => ({
    default: m.ImpactLedgerModule,
  }))
);
const ChatModule = lazy(() =>
  import('@/components/modules/ChatModule').then((m) => ({ default: m.ChatModule }))
);
const ProfileModule = lazy(() =>
  import('@/components/modules/ProfileModule').then((m) => ({ default: m.ProfileModule }))
);
const ContactModule = lazy(() =>
  import('@/components/modules/ContactModule').then((m) => ({ default: m.ContactModule }))
);

function ModuleSkeleton() {
  return (
    <div className="space-y-4 animate-pulse">
      <div className="h-24 rounded-2xl bg-white border border-[#D3DCE8] shadow-[0_6px_20px_rgba(14,23,38,0.04)]" />
      <div className="h-64 rounded-2xl bg-white border border-[#D3DCE8] shadow-[0_6px_20px_rgba(14,23,38,0.04)]" />
    </div>
  );
}

function SessionInitializingScreen() {
  return (
    <div className="relative min-h-screen flex items-center justify-center px-4">
      <AtmosphericCanvas activeModule="dashboard" usAqi={null} />
      <div className="relative z-10 flex flex-col items-center gap-3 rounded-2xl border border-[#D3DCE8] bg-white px-7 py-6 shadow-[0_14px_36px_rgba(14,23,38,0.08)]">
        <div className="h-10 w-10 rounded-xl bg-[#1D4ED8] flex items-center justify-center">
          <Wind className="h-5 w-5 text-white" />
        </div>
        <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-[0.12em] text-[#334155]">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0284C7]" />
          Restoring AERIS Session
        </div>
      </div>
    </div>
  );
}

function ActiveModuleView() {
  const { activeModule, navigate } = useAeris();

  function renderModule() {
    switch (activeModule) {
      case 'dashboard':
        return <DashboardModule />;
      case 'map':
        return <EnvironmentalMapModule />;
      case 'planner':
        return <PlannerModule />;
      case 'family':
        return <FamilyContextModule />;
      case 'indoor':
        return <IndoorCoachModule />;
      case 'simulator':
        return <DecisionSimulatorModule />;
      case 'ledger':
        return <ImpactLedgerModule />;
      case 'chat':
        return <ChatModule />;
      case 'profile':
        return <ProfileModule onNavigate={navigate} />;
      case 'contact':
        return <ContactModule />;
    }
  }

  return (
    <Suspense fallback={<ModuleSkeleton />}>
      <AnimatePresence mode="wait">
        <PageReveal key={activeModule}>{renderModule()}</PageReveal>
      </AnimatePresence>
    </Suspense>
  );
}

function AerisRoot() {
  const { initializing, user, profile } = useAuth();
  const {
    parsedRoute,
    currentRoute,
    navigate,
    navigateUrl,
    location,
    onboardingMapMode,
    setActiveModule,
  } = useAeris();

  // Route protection & loop-free redirects
  useEffect(() => {
    if (initializing) return;

    if (user && (currentRoute === 'signin' || currentRoute === 'signup')) {
      if (profile && !profile.onboardingCompleted) {
        navigate('onboarding', { replace: true });
      } else {
        navigate('app', { replace: true });
      }
      return;
    }

    if (!user && (currentRoute === 'profile' || currentRoute === 'onboarding')) {
      navigate('signin', {
        redirectTo: currentRoute === 'profile' ? '/profile' : '/onboarding',
        replace: true,
      });
      return;
    }

    if (user && profile && !profile.onboardingCompleted && currentRoute === 'app') {
      navigate('onboarding', { replace: true });
      return;
    }

    if (currentRoute === 'map') {
      setActiveModule('map');
    } else if (currentRoute === 'profile') {
      setActiveModule('profile');
    } else if (currentRoute === 'contact') {
      setActiveModule('contact');
    }
  }, [initializing, user, profile, currentRoute, navigate, setActiveModule]);

  // Prevent flashing logged-out interface while restoring HTTP-only cookie session
  if (initializing) {
    return <SessionInitializingScreen />;
  }

  if (isAuthScreenRoute(currentRoute)) {
    if (currentRoute === 'signin') {
      return (
        <SignInView
          onNavigate={navigate}
          redirectTo={parsedRoute.redirectTo}
          initialError={parsedRoute.error}
        />
      );
    }
    if (currentRoute === 'signup') {
      return <SignUpView onNavigate={navigate} />;
    }
    if (currentRoute === 'forgot-password') {
      return <ForgotPasswordView onNavigate={navigate} onNavigateUrl={navigateUrl} />;
    }
    if (currentRoute === 'reset-password') {
      return <ResetPasswordView token={parsedRoute.token} onNavigate={navigate} />;
    }
    return <VerifyEmailView token={parsedRoute.token} onNavigate={navigate} />;
  }

  if (currentRoute === 'onboarding' && user) {
    return <AccountOnboarding onComplete={navigate} />;
  }

  // Allow public map viewing directly on /map without requiring login or saved location
  if (currentRoute === 'map' && !location) {
    return (
      <Suspense fallback={<ModuleSkeleton />}>
        <EnvironmentalMapModule onboardingMode />
      </Suspense>
    );
  }

  // Allow public Contact Us page directly on /contact even before selecting a location
  if (currentRoute === 'contact' && !location) {
    return (
      <div className="relative min-h-screen px-4 sm:px-6 py-8">
        <AtmosphericCanvas activeModule="contact" usAqi={null} />
        <div className="relative z-10 max-w-6xl mx-auto space-y-6">
          <div className="flex items-center justify-between rounded-2xl bg-white border border-[#D3DCE8] px-4 py-2.5 shadow-[0_6px_20px_rgba(14,23,38,0.05)]">
            <button
              type="button"
              onClick={() => navigate('app')}
              className="inline-flex items-center gap-2 text-xs font-semibold text-[#0E1726] hover:text-[#0284C7] cursor-pointer"
            >
              <Wind className="h-4 w-4 text-[#1D4ED8]" />
              <span>← Back to AERIS</span>
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => navigate('map')}
                className="text-xs font-semibold text-[#334155] hover:text-[#0284C7] cursor-pointer"
              >
                Spatial Map
              </button>
              {!user && (
                <button
                  type="button"
                  onClick={() => navigate('signin')}
                  className="text-xs font-semibold text-[#1D4ED8] hover:text-[#0284C7] cursor-pointer"
                >
                  Sign In
                </button>
              )}
              <ThemeToggle />
            </div>
          </div>
          <Suspense fallback={<ModuleSkeleton />}>
            <ContactModule />
          </Suspense>
        </div>
      </div>
    );
  }

  if (currentRoute === 'profile' && user) {
    return (
      <LayoutShell>
        <ActiveModuleView />
      </LayoutShell>
    );
  }

  if (!location) {
    if (onboardingMapMode) {
      return (
        <Suspense fallback={<ModuleSkeleton />}>
          <EnvironmentalMapModule onboardingMode />
        </Suspense>
      );
    }
    return <LocationOnboarding />;
  }

  return (
    <LayoutShell>
      <ActiveModuleView />
    </LayoutShell>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MotionConfig reducedMotion="user">
        <ThemeProvider>
          <AuthProvider>
            <AerisProvider>
              <AerisRoot />
            </AerisProvider>
          </AuthProvider>
        </ThemeProvider>
      </MotionConfig>
    </ErrorBoundary>
  );
}
