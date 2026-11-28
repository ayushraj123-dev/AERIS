import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { CheckSquare, Info, Leaf, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { useAeris } from '@/context/AerisContext';
import { formatTimestamp } from '@/lib/utils';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Select,
} from '@/components/ui/primitives';
import type { ActionLedgerEntry } from '../../../shared/types';

export function ImpactLedgerModule() {
  const { ledger, addLedgerEntry, removeLedgerEntry } = useAeris();
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<ActionLedgerEntry['category']>('indoor_air');
  const [notes, setNotes] = useState('');

  const totalCo2SavedKg = ledger.reduce(
    (sum, item) => sum + (item.transportComparison?.co2SavedKg ?? 0),
    0
  );
  const exposureActionCount = ledger.filter(
    (item) => item.category === 'indoor_air' || item.category === 'activity_shift'
  ).length;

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
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      className="space-y-6"
    >
      <div>
        <h1 className="font-[var(--font-display)] text-2xl font-bold tracking-tight text-slate-50">
          Impact Ledger
        </h1>
        <p className="text-sm text-slate-400 mt-1">
          Tracks completed household actions while strictly separating calculated transport emissions from exposure-reduction habits.
        </p>
      </div>

      {/* Two Strictly Separated Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <Card className="border-emerald-500/25">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm text-emerald-300">
              <Leaf className="h-4 w-4" />
              Calculated Transport Emissions Avoided
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="font-[var(--font-display)] text-3xl font-bold font-mono text-slate-50">
              {totalCo2SavedKg.toFixed(2)} <span className="text-base font-normal text-slate-400">kg CO₂e</span>
            </div>
            <p className="text-xs text-slate-400 mt-2">
              Summed exclusively from logged Decision Simulator transport comparisons using published DEFRA/EPA passenger-km factors.
            </p>
          </CardContent>
        </Card>

        <Card className="border-teal-500/25">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm text-teal-300">
              <ShieldCheck className="h-4 w-4" />
              Exposure-Reduction Actions Completed
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="font-[var(--font-display)] text-3xl font-bold font-mono text-slate-50">
              {exposureActionCount}{' '}
              <span className="text-base font-normal text-slate-400">
                {exposureActionCount === 1 ? 'action' : 'actions'}
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-2">
              Count of completed indoor air and outdoor-shift actions. Kept separate from CO₂e because personal PM2.5 dose cannot be verified without indoor sensors.
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Quick Log Form */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Log Completed Action</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleQuickAdd} className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Ran bedroom HEPA 1h before sleep"
              className="md:col-span-2"
            />
            <Select
              value={category}
              onChange={(e) => setCategory(e.target.value as ActionLedgerEntry['category'])}
            >
              <option value="indoor_air">Indoor Air</option>
              <option value="activity_shift">Activity Shift</option>
              <option value="source_reduction">Source Reduction</option>
              <option value="transport">Transport</option>
            </Select>
            <Button type="submit">
              <Plus className="h-4 w-4" />
              Add Entry
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Ledger Entries */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="flex items-center gap-2 text-base">
            <CheckSquare className="h-4 w-4 text-teal-400" />
            Action History ({ledger.length})
          </CardTitle>
        </CardHeader>
        <CardContent>
          {ledger.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-400">
              No actions logged yet. Complete a block in the Daily Planner, Indoor Coach, or Decision Simulator to record your impact.
            </div>
          ) : (
            <div className="space-y-3">
              {ledger.map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-xl border border-slate-800/80 bg-slate-900/65 p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-sm text-slate-100">{entry.title}</span>
                      <Badge variant="outline">{entry.category.replace('_', ' ')}</Badge>
                      {entry.transportComparison && (
                        <Badge variant="mint">
                          -{entry.transportComparison.co2SavedKg} kg CO₂e ({entry.transportComparison.distanceKm} km)
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-slate-300">{entry.notes}</p>
                    <div className="text-[11px] text-slate-400 flex items-start gap-1.5">
                      <Info className="h-3.5 w-3.5 text-slate-500 shrink-0 mt-0.5" />
                      <span>{entry.exposureNote}</span>
                    </div>
                    {entry.transportComparison && (
                      <div className="text-[11px] text-slate-500 pt-1">
                        Assumptions: {entry.transportComparison.assumptions.join(' • ')}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-[11px] font-mono text-slate-500">
                      {formatTimestamp(entry.timestamp)}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeLedgerEntry(entry.id)}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-slate-800 transition cursor-pointer"
                      aria-label={`Remove ${entry.title}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </motion.div>
  );
}
