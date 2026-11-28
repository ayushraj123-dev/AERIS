import React, { useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { CheckSquare, Info, Leaf, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { useAeris } from '@/context/AerisContext';
import { cn, formatTimestamp } from '@/lib/utils';
import {
  AERIS_SNAPPY_SPRING,
  AnimatedNumber,
  HoverLift,
  StaggerItem,
  StaggerSection,
} from '@/components/ui/motion';
import {
  Badge,
  Button,
  Input,
  Select,
  Surface,
} from '@/components/ui/primitives';
import type { ActionLedgerEntry } from '../../../shared/types';

type FilterCategory = 'all' | ActionLedgerEntry['category'];

const FILTER_CATEGORIES: Array<{ id: FilterCategory; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'transport', label: 'Transport' },
  { id: 'indoor_air', label: 'Indoor Air' },
  { id: 'activity_shift', label: 'Activity Shift' },
  { id: 'source_reduction', label: 'Source Reduction' },
];

export function ImpactLedgerModule() {
  const { ledger, addLedgerEntry, removeLedgerEntry } = useAeris();
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<ActionLedgerEntry['category']>('indoor_air');
  const [notes, setNotes] = useState('');
  const [filter, setFilter] = useState<FilterCategory>('all');
  const prefersReduced = useReducedMotion();

  const totalCo2SavedKg = ledger.reduce(
    (sum, item) => sum + (item.transportComparison?.co2SavedKg ?? 0),
    0
  );
  const exposureActionCount = ledger.filter(
    (item) => item.category === 'indoor_air' || item.category === 'activity_shift'
  ).length;

  const filteredEntries = useMemo(
    () => (filter === 'all' ? ledger : ledger.filter((e) => e.category === filter)),
    [ledger, filter]
  );

  function handleQuickAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    addLedgerEntry({
      title: title.trim(),
      category,
      notes: notes.trim() || 'Logged manually by household.',
      exposureNote:
        category === 'transport'
          ? 'Manual transport action (no automated CO₂e math without baseline comparison).'
          : 'Behavioral exposure-reduction habit logged; not converted to a synthetic PM2.5 number.',
    });
    setTitle('');
    setNotes('');
  }

  return (
    <StaggerSection className="space-y-6">
      <StaggerItem>
        <div className="pb-4 border-b border-[#D3DCE8]">
          <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#059669] mb-1.5">
            Verified Action Record
          </div>
          <h1 className="font-[var(--font-display)] text-3xl sm:text-4xl font-bold tracking-tight text-[#0E1726]">
            Impact Ledger
          </h1>
          <p className="text-sm text-[#334155] mt-1.5">
            Tracks completed actions while strictly separating calculated transport emissions from behavioral exposure habits.
          </p>
        </div>
      </StaggerItem>

      {/* Two Strictly Separated Hero Metric Panels */}
      <StaggerItem>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <HoverLift>
            <Surface variant="elevated" className="p-6 border-t-4 border-t-[#10B981]">
              <div className="flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[#059669] mb-2.5">
                <Leaf className="h-4 w-4" />
                Calculated Transport Emissions Avoided
              </div>
              <div className="font-[var(--font-display)] text-5xl font-bold tracking-tight text-[#0E1726] tabular-nums">
                <AnimatedNumber value={totalCo2SavedKg} decimals={2} />{' '}
                <span className="font-mono text-xs font-semibold uppercase tracking-[0.06em] text-[#64748B]">
                  kg CO₂e
                </span>
              </div>
              <p className="text-xs text-[#334155] mt-3 leading-relaxed">
                Summed exclusively from logged Decision Simulator transport comparisons using published DEFRA/EPA passenger-km factors.
              </p>
            </Surface>
          </HoverLift>

          <HoverLift>
            <Surface variant="elevated" className="p-6 border-t-4 border-t-[#0284C7]">
              <div className="flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[#0284C7] mb-2.5">
                <ShieldCheck className="h-4 w-4" />
                Exposure-Reduction Actions Completed
              </div>
              <div className="font-[var(--font-display)] text-5xl font-bold tracking-tight text-[#0E1726] tabular-nums">
                <AnimatedNumber value={exposureActionCount} decimals={0} />{' '}
                <span className="font-mono text-xs font-semibold uppercase tracking-[0.06em] text-[#64748B]">
                  {exposureActionCount === 1 ? 'action' : 'actions'}
                </span>
              </div>
              <p className="text-xs text-[#334155] mt-3 leading-relaxed">
                Count of completed indoor air and outdoor-shift habits. Kept separate from CO₂e because personal PM2.5 dose cannot be verified without indoor sensors.
              </p>
            </Surface>
          </HoverLift>
        </div>
      </StaggerItem>

      {/* Quick Log Form */}
      <StaggerItem>
        <Surface variant="solid" className="p-6 space-y-4">
          <h2 className="font-[var(--font-display)] text-lg font-bold tracking-tight text-[#0E1726]">
            Log Completed Action
          </h2>
          <form onSubmit={handleQuickAdd} className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Action title (e.g., Ran bedroom HEPA 1h before sleep)"
              aria-label="Action title"
              className="md:col-span-5"
            />
            <Input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional notes..."
              aria-label="Action notes"
              className="md:col-span-3"
            />
            <Select
              value={category}
              onChange={(e) => setCategory(e.target.value as ActionLedgerEntry['category'])}
              aria-label="Action category"
              className="md:col-span-2"
            >
              <option value="indoor_air">Indoor Air</option>
              <option value="activity_shift">Activity Shift</option>
              <option value="source_reduction">Source Reduction</option>
              <option value="transport">Transport</option>
            </Select>
            <Button type="submit" className="md:col-span-2">
              <Plus className="h-4 w-4" />
              Add Entry
            </Button>
          </form>
        </Surface>
      </StaggerItem>

      {/* Filterable Action Timeline */}
      <StaggerItem>
        <Surface variant="solid" className="p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3.5 border-b border-[#E2EAF3]">
            <div className="flex items-center gap-2 font-[var(--font-display)] text-lg font-bold tracking-tight text-[#0E1726]">
              <CheckSquare className="h-4 w-4 text-[#0284C7]" />
              <span>Action Timeline ({filteredEntries.length})</span>
            </div>

            <div className="flex flex-wrap gap-1 p-1 rounded-xl bg-[#EDF2F8] border border-[#D3DCE8]">
              {FILTER_CATEGORIES.map((f) => {
                const active = filter === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setFilter(f.id)}
                    className={cn(
                      'relative px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer overflow-hidden',
                      active
                        ? 'text-white'
                        : 'text-[#334155] hover:text-[#0E1726]'
                    )}
                  >
                    {active && (
                      <motion.span
                        layoutId="ledger-filter-pill"
                        transition={prefersReduced ? { duration: 0 } : AERIS_SNAPPY_SPRING}
                        className="absolute inset-0 rounded-lg bg-[#1D4ED8] shadow-[0_2px_8px_rgba(29,78,216,0.22)]"
                        aria-hidden="true"
                      />
                    )}
                    <span className="relative z-10">{f.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {filteredEntries.length === 0 ? (
            <div className="py-12 text-center text-sm text-[#64748B]">
              {ledger.length === 0
                ? 'No actions logged yet. Complete a briefing block, indoor coach step, or decision simulation to build your ledger.'
                : 'No entries match the selected category filter.'}
            </div>
          ) : (
            <div className="relative pl-6 space-y-4 before:content-[''] before:absolute before:left-[8px] before:top-3 before:bottom-3 before:w-[2px] before:bg-[#D3DCE8]">
              {filteredEntries.map((entry) => (
                <div key={entry.id} className="relative">
                  <span className="absolute -left-[21px] top-4 h-3 w-3 rounded-full bg-[#10B981] border-2 border-white ring-4 ring-white shadow-[0_1px_4px_rgba(14,23,38,0.16)]" />
                  <div className="rounded-xl border border-[#D3DCE8] bg-[#F7FAFD] p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3 transition-colors hover:border-[#0284C7]/50">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-sm text-[#0E1726]">{entry.title}</span>
                        <Badge variant="outline">{entry.category.replace('_', ' ')}</Badge>
                        {entry.transportComparison && (
                          <Badge variant="mint">
                            -{entry.transportComparison.co2SavedKg} kg CO₂e (
                            {entry.transportComparison.distanceKm} km)
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-[#334155]">{entry.notes}</p>
                      <div className="text-[11px] text-[#64748B] flex items-start gap-1.5">
                        <Info className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                        <span>{entry.exposureNote}</span>
                      </div>
                      {entry.transportComparison && (
                        <div className="text-[11px] text-[#64748B] pt-1 font-mono">
                          Assumptions: {entry.transportComparison.assumptions.join(' · ')}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-[11px] font-mono text-[#64748B] tabular-nums">
                        {formatTimestamp(entry.timestamp)}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeLedgerEntry(entry.id)}
                        className="p-1.5 rounded-lg text-[#64748B] hover:text-[#E11D48] hover:bg-[#FFE4E6] transition-colors cursor-pointer"
                        aria-label={`Remove ${entry.title}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Surface>
      </StaggerItem>
    </StaggerSection>
  );
}
