import { motion } from 'framer-motion';
import {
  CalendarClock,
  CheckCircle2,
  Circle,
  Leaf,
  PlusCircle,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  TrainFront,
  Trees,
} from 'lucide-react';
import { useAeris } from '@/context/AerisContext';
import { cn } from '@/lib/utils';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from '@/components/ui/primitives';
import type { DailyPlanBlock } from '../../../shared/types';

const CATEGORY_META: Record<
  DailyPlanBlock['category'],
  { label: string; icon: React.ComponentType<{ className?: string }>; badgeClass: string }
> = {
  commute: {
    label: 'Commute',
    icon: TrainFront,
    badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  },
  outdoor_alt: {
    label: 'Outdoor Alternative',
    icon: Trees,
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  },
  indoor_air: {
    label: 'Indoor Air',
    icon: ShieldCheck,
    badgeClass: 'bg-teal-500/15 text-teal-300 border-teal-500/30',
  },
  sustainable_routine: {
    label: 'Sustainable Routine',
    icon: Leaf,
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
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

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      className="space-y-6"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-[var(--font-display)] text-2xl font-bold tracking-tight text-slate-50">
            AI Daily Planner
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Schedule-aware recommendations tailored to {familyContext.householdName} (
            {familyContext.budgetConstraint} budget)
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => setActiveModule('family')}>
            Edit Family Schedule
          </Button>
          <Button size="sm" onClick={() => void refreshPlanner()} disabled={loadingPlanner}>
            <RefreshCw className={cn('h-3.5 w-3.5', loadingPlanner && 'animate-spin')} />
            {loadingPlanner ? 'Adapting...' : 'Adapt Plan'}
          </Button>
        </div>
      </div>

      {/* Strategy Summary */}
      {planner?.summary && (
        <Card className="border-teal-500/25">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Sparkles className="h-4 w-4 text-teal-400" />
              {planner.summary.title}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-slate-200 leading-relaxed">{planner.summary.recommendation}</p>
            <div className="flex flex-wrap gap-2 text-xs">
              <Badge variant="mint">
                {planner.summary.generatedBy === 'llm' ? 'Live LLM Plan' : 'Deterministic Public-Health Plan'}
              </Badge>
              <span className="text-slate-400">{planner.summary.confidenceOrUncertainty}</span>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Time Blocks */}
      {loadingPlanner && !planner ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-48 rounded-2xl bg-slate-900/70 border border-slate-800 animate-pulse" />
          ))}
        </div>
      ) : planner ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {planner.blocks.map((block) => {
            const meta = CATEGORY_META[block.category];
            const Icon = meta.icon;
            return (
              <Card
                key={block.id}
                className={cn(
                  'transition-all duration-150',
                  block.completed && 'border-emerald-500/35 bg-emerald-950/15'
                )}
              >
                <CardContent className="pt-5 space-y-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-mono text-teal-300 flex items-center gap-1">
                          <CalendarClock className="h-3.5 w-3.5" />
                          {block.period} • {block.timeWindow}
                        </span>
                      </div>
                      <h3 className="font-[var(--font-display)] text-base font-semibold text-slate-100">
                        {block.title}
                      </h3>
                    </div>
                    <Badge className={meta.badgeClass}>
                      <Icon className="h-3 w-3" />
                      {meta.label}
                    </Badge>
                  </div>

                  <p className="text-sm text-slate-200 leading-relaxed">{block.guidance}</p>

                  <div className="rounded-xl bg-slate-900/75 border border-slate-800/80 p-3 text-xs space-y-1">
                    <div className="text-teal-300 font-medium">Alternative Option</div>
                    <div className="text-slate-300">{block.alternative}</div>
                    <div className="text-slate-500 pt-1">Why: {block.reasoning}</div>
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <button
                      type="button"
                      onClick={() => togglePlanBlock(block.id)}
                      className="flex items-center gap-2 text-xs font-medium text-slate-300 hover:text-teal-300 transition cursor-pointer"
                    >
                      {block.completed ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                      ) : (
                        <Circle className="h-4 w-4 text-slate-500" />
                      )}
                      {block.completed ? 'Completed' : 'Mark Completed'}
                    </button>

                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => logBlockToLedger(block)}
                    >
                      <PlusCircle className="h-3.5 w-3.5 text-teal-400" />
                      Log to Ledger
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      ) : (
        <Card className="p-8 text-center text-sm text-slate-400">
          Waiting for air quality context to generate your daily plan.
        </Card>
      )}
    </motion.div>
  );
}
