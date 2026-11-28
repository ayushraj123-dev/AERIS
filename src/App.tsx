import { AerisProvider, useAeris } from '@/context/AerisContext';
import { LayoutShell } from '@/components/LayoutShell';
import { LocationOnboarding } from '@/components/LocationOnboarding';
import { DashboardModule } from '@/components/modules/DashboardModule';
import { EnvironmentalMapModule } from '@/components/modules/EnvironmentalMapModule';
import { PlannerModule } from '@/components/modules/PlannerModule';
import { FamilyContextModule } from '@/components/modules/FamilyContextModule';
import { IndoorCoachModule } from '@/components/modules/IndoorCoachModule';
import { DecisionSimulatorModule } from '@/components/modules/DecisionSimulatorModule';
import { ImpactLedgerModule } from '@/components/modules/ImpactLedgerModule';
import { ChatModule } from '@/components/modules/ChatModule';

function ActiveModuleView() {
  const { activeModule } = useAeris();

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
  }
}

function AerisRoot() {
  const { location, onboardingMapMode } = useAeris();

  if (!location) {
    if (onboardingMapMode) {
      return <EnvironmentalMapModule onboardingMode />;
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
    <AerisProvider>
      <AerisRoot />
    </AerisProvider>
  );
}
