import { motion, useReducedMotion } from 'framer-motion';
import {
  CalendarClock,
  CheckCircle2,
  Circle,
  Compass,
  FileText,
  Leaf,
  PlusCircle,
  RefreshCw,
  ShieldCheck,
  TrainFront,
  Trees,
} from 'lucide-react';
import { useAeris } from '@/context/AerisContext';
import { cn } from '@/lib/utils';
import {
  AERIS_SNAPPY_SPRING,
  AERIS_SPRING,
  HoverLift,
  StaggerItem,
  StaggerSection,
} from '@/components/ui/motion';
import { Badge, Button, Surface } from '@/components/ui/primitives';
import type { DailyPlanBlock } from '../../../shared/types';

const CATEGORY_META: Record<
  DailyPlanBlock['category'],
  {
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badgeVariant: 'cyan' | 'warning' | 'mint' | 'default';
    nodeColor: string;
  }
> = {
  commute: {
    label: 'Commute',
    icon: TrainFront,
    badgeVariant: 'cyan',
    nodeColor: '#0EA5E9',
  },
  outdoor_alt: {
    label: 'Outdoor Alternative',
    icon: Trees,
    badgeVariant: 'warning',
    nodeColor: '#F59E0B',
  },
  indoor_air: {
    label: 'Indoor Air',
    icon: ShieldCheck,
    badgeVariant: 'mint',
    nodeColor: '#10B981',
  },
  sustainable_routine: {
    label: 'Sustainable Routine',
    icon: Leaf,
    badgeVariant: 'mint',
    nodeColor: '#1D4ED8',
  },
};

export function PlannerModule() {
  const {
    planner,
    loadingPlanner,
    refreshPlanner,
    togglePlanBlock,
    familyContext,
    addLedgerEntry,
    setActiveModule,
  } = useAeris();
  const prefersReduced = useReducedMotion();

  function logBlockToLedger(block: DailyPlanBlock) {
    if (!block.completed) {
      togglePlanBlock(block.id);
    }
    const categoryMap: Record<
      DailyPlanBlock['category'],
      'transport' | 'indoor_air' | 'activity_shift' | 'source_reduction'
    > = {
      commute: 'transport',
      indoor_air: 'indoor_air',
      outdoor_alt: 'activity_shift',
      sustainable_routine: 'source_reduction',
    };

    addLedgerEntry({
      title: block.title,
      category: categoryMap[block.category],
      notes: `Completed planned ${block.period.toLowerCase()} action (${block.timeWindow}).`,
      exposureNote: block.reasoning,
    });
  }

  const completedCount = planner?.blocks.filter((b) => b.completed).length ?? 0;
  const totalCount = planner?.blocks.length ?? 0;
  const progressPct = totalCount > 0 ? (completedCount / totalCount) * 100 : 0;

  return (
    <StaggerSection className="space-y-6">
      {/* Kinetic Briefing Header */}
      <StaggerItem>
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-4 border-b border-[#D3DCE8]">
          <div>
            <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#D97706] mb-1.5">
              Daily Environmental Briefing
            </div>
            <h1 className="font-[var(--font-display)] text-3xl sm:text-4xl font-bold tracking-tight text-[#0E1726]">
              {familyContext.householdName} Schedule
            </h1>
            <p className="text-sm text-[#334155] mt-1.5">
              Adapted to your {familyContext.budgetConstraint} budget tier and real-time atmospheric conditions.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {totalCount > 0 && (
              <div className="flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-white border border-[#D3DCE8] shadow-[0_2px_8px_rgba(14,23,38,0.04)] text-xs">
                <span className="font-mono font-semibold text-[#0E1726] tabular-nums">
                  {completedCount}/{totalCount}
                </span>
                <div className="w-20 h-2 rounded-full bg-[#E2EAF3] overflow-hidden">
                  <motion.div
                    className="h-full rounded-full bg-[#10B981]"
                    initial={false}
                    animate={{ width: `${progressPct}%` }}
                    transition={prefersReduced ? { duration: 0 } : AERIS_SPRING}
                  />
                </div>
              </div>
            )}
            <Button variant="secondary" size="sm" onClick={() => setActiveModule('family')}>
              Edit Schedule
            </Button>
            <Button size="sm" onClick={() => void refreshPlanner()} disabled={loadingPlanner}>
              <RefreshCw className={cn('h-3.5 w-3.5', loadingPlanner && 'animate-spin')} />
              {loadingPlanner ? 'Adapting...' : 'Adapt Briefing'}
            </Button>
          </div>
        </div>
      </StaggerItem>

      {/* Briefing Strategy Summary */}
      {planner?.summary && (
        <StaggerItem>
          <Surface variant="elevated" className="p-6 border-l-4 border-l-[#0EA5E9]">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-8 space-y-2">
                <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.12em] text-[#0284C7] font-semibold">
                  {planner.summary.generatedBy === 'llm' ? (
                    <Compass className="h-3.5 w-3.5" />
                  ) : (
                    <FileText className="h-3.5 w-3.5" />
                  )}
                  {planner.summary.generatedBy === 'llm'
                    ? 'Live AI Briefing Synthesis'
                    : 'Deterministic Public-Health Briefing'}
                </div>
                <h2 className="font-[var(--font-display)] text-xl font-bold tracking-tight text-[#0E1726]">
                  {planner.summary.title}
                </h2>
                <p className="text-sm text-[#334155] leading-relaxed">
                  {planner.summary.recommendation}
                </p>
              </div>
              <div className="lg:col-span-4 lg:border-l lg:border-[#D3DCE8] lg:pl-6 text-xs space-y-1.5 text-[#64748B]">
                <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#0E1726] font-semibold">
                  Confidence &amp; Scope
                </div>
                <p className="leading-relaxed text-[#334155]">
                  {planner.summary.confidenceOrUncertainty}
                </p>
              </div>
            </div>
          </Surface>
        </StaggerItem>
      )}

      {/* Chronological Timeline */}
      {loadingPlanner && !planner ? (
        <div className="space-y-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-36 rounded-2xl bg-[#E2EAF3] border border-[#D3DCE8] animate-pulse"
            />
          ))}
        </div>
      ) : planner ? (
        <div className="relative pl-7 sm:pl-9 space-y-5 before:content-[''] before:absolute before:left-[10px] sm:before:left-[14px] before:top-4 before:bottom-4 before:w-[2px] before:bg-[#D3DCE8]">
          {planner.blocks.map((block) => {
            const meta = CATEGORY_META[block.category];
            const Icon = meta.icon;
            return (
              <StaggerItem key={block.id} className="relative">
                {/* Vivid Category Timeline Node */}
                <motion.span
                  animate={
                    prefersReduced
                      ? undefined
                      : { scale: block.completed ? [1, 1.3, 1] : 1 }
                  }
                  transition={AERIS_SNAPPY_SPRING}
                  className="absolute -left-[24px] sm:-left-[28px] top-6 h-3.5 w-3.5 rounded-full border-2 border-white ring-4 ring-[#EDF2F8] shadow-[0_2px_6px_rgba(14,23,38,0.16)]"
                  style={{
                    backgroundColor: block.completed ? '#10B981' : meta.nodeColor,
                  }}
                />

                <HoverLift>
                  <Surface
                    variant={block.completed ? 'glass' : 'solid'}
                    className={cn(
                      'p-5 sm:p-6 transition-colors',
                      block.completed && 'border-[#10B981] bg-[#ECFDF5]'
                    )}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-4 border-b border-[#D3DCE8]">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 text-xs font-mono font-semibold text-[#0284C7] tabular-nums">
                          <CalendarClock className="h-3.5 w-3.5" />
                          <span className="uppercase tracking-[0.06em]">
                            {block.period}
                          </span>
                          <span className="text-[#94A3B8]">·</span>
                          <span>{block.timeWindow}</span>
                        </div>
                        <h3 className="font-[var(--font-display)] text-lg font-bold tracking-tight text-[#0E1726]">
                          {block.title}
                        </h3>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <Badge variant={meta.badgeVariant}>
                          <Icon className="h-3 w-3" />
                          {meta.label}
                        </Badge>
                      </div>
                    </div>

                    <div className="pt-4 grid grid-cols-1 lg:grid-cols-12 gap-5">
                      <div className="lg:col-span-7 space-y-3">
                        <p className="text-sm text-[#0E1726] leading-relaxed">{block.guidance}</p>
                        <div className="flex flex-wrap items-center gap-4 pt-1">
                          <button
                            type="button"
                            onClick={() => togglePlanBlock(block.id)}
                            className={cn(
                              'inline-flex items-center gap-2 text-xs font-semibold transition cursor-pointer',
                              block.completed
                                ? 'text-[#059669]'
                                : 'text-[#334155] hover:text-[#0E1726]'
                            )}
                          >
                            <motion.span
                              key={block.completed ? 'completed' : 'pending'}
                              initial={prefersReduced ? false : { scale: 0.65, rotate: -15 }}
                              animate={{ scale: 1, rotate: 0 }}
                              transition={prefersReduced ? { duration: 0 } : AERIS_SNAPPY_SPRING}
                              className="inline-flex"
                            >
                              {block.completed ? (
                                <CheckCircle2 className="h-4 w-4 text-[#10B981]" />
                              ) : (
                                <Circle className="h-4 w-4 text-[#64748B]" />
                              )}
                            </motion.span>
                            {block.completed ? 'Completed' : 'Mark Completed'}
                          </button>

                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => logBlockToLedger(block)}
                          >
                            <PlusCircle className="h-3.5 w-3.5 text-[#059669]" />
                            Log to Ledger
                          </Button>
                        </div>
                      </div>

                      <div className="lg:col-span-5 lg:border-l lg:border-[#D3DCE8] lg:pl-5 space-y-2 text-xs">
                        <div>
                          <span className="text-[#059669] font-semibold">Alternative: </span>
                          <span className="text-[#334155] leading-relaxed">{block.alternative}</span>
                        </div>
                        <div className="text-[#64748B] leading-relaxed">
                          <span className="font-semibold text-[#0E1726]">Evidence: </span>
                          {block.reasoning}
                        </div>
                      </div>
                    </div>
                  </Surface>
                </HoverLift>
              </StaggerItem>
            );
          })}
        </div>
      ) : (
        <Surface variant="solid" className="p-8 text-center text-sm text-[#334155]">
          Waiting for environmental telemetry to generate your daily briefing.
        </Surface>
      )}
    </StaggerSection>
  );
}
