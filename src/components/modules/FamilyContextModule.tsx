import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Check, RotateCcw, Save, Users } from 'lucide-react';
import { useAeris } from '@/context/AerisContext';
import { DEFAULT_FAMILY_CONTEXT } from '@/lib/contextBuilder';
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
import type {
  BudgetTier,
  CommuteMode,
  FamilyContextProfile,
  SensitivityGroup,
} from '../../../shared/types';

const SENSITIVITY_OPTIONS: Array<{ id: SensitivityGroup; label: string }> = [
  { id: 'none', label: 'No specific sensitivities' },
  { id: 'children', label: 'Children in household' },
  { id: 'older_adults', label: 'Older adults (65+)' },
  { id: 'respiratory_sensitivity', label: 'Respiratory / asthma sensitivity' },
];

export function FamilyContextModule() {
  const { familyContext, updateFamilyContext } = useAeris();
  const [draft, setDraft] = useState<FamilyContextProfile>(familyContext);
  const [activityInput, setActivityInput] = useState(familyContext.activityPreferences.join(', '));
  const [savedNotice, setSavedNotice] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  function toggleSensitivity(id: SensitivityGroup) {
    setDraft((prev) => {
      if (id === 'none') {
        return { ...prev, sensitivities: ['none'] };
      }
      const withoutNone = prev.sensitivities.filter((s) => s !== 'none');
      const exists = withoutNone.includes(id);
      const next = exists ? withoutNone.filter((s) => s !== id) : [...withoutNone, id];
      return { ...prev, sensitivities: next.length > 0 ? next : ['none'] };
    });
  }

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!draft.householdName.trim()) {
      setValidationError('Household name is required.');
      return;
    }
    if (draft.householdSize < 1 || draft.householdSize > 20) {
      setValidationError('Household size must be between 1 and 20.');
      return;
    }
    if (draft.commuteDistanceKm < 0 || draft.commuteDistanceKm > 250) {
      setValidationError('Commute distance must be between 0 and 250 km.');
      return;
    }
    if (draft.equipment.hepaPurifiers < 0 || draft.equipment.hepaPurifiers > 20) {
      setValidationError('HEPA purifier count must be between 0 and 20.');
      return;
    }

    setValidationError(null);
    const parsedActivities = activityInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    updateFamilyContext({
      ...draft,
      activityPreferences: parsedActivities.length > 0 ? parsedActivities : ['Evening walk'],
    });
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2500);
  }

  function handleReset() {
    setDraft(DEFAULT_FAMILY_CONTEXT);
    setActivityInput(DEFAULT_FAMILY_CONTEXT.activityPreferences.join(', '));
    updateFamilyContext(DEFAULT_FAMILY_CONTEXT);
    setValidationError(null);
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
            Family Context
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Feeds directly into AERIS’s structured AI context for personalized plans, indoor coaching, and chat.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" type="button" onClick={handleReset}>
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Defaults
          </Button>
        </div>
      </div>

      {validationError && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {validationError}
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-5">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Household & Sensitivities */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Users className="h-4 w-4 text-teal-400" />
                Household & Sensitivity Profile
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1.5">
                    Household Name
                  </label>
                  <Input
                    value={draft.householdName}
                    onChange={(e) => setDraft({ ...draft, householdName: e.target.value })}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1.5">
                    Household Size
                  </label>
                  <Input
                    type="number"
                    min={1}
                    max={20}
                    value={draft.householdSize}
                    onChange={(e) => setDraft({ ...draft, householdSize: Number(e.target.value) })}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400 mb-2">
                  Sensitivity Considerations (non-diagnostic)
                </label>
                <div className="flex flex-wrap gap-2">
                  {SENSITIVITY_OPTIONS.map((opt) => {
                    const active = draft.sensitivities.includes(opt.id);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => toggleSensitivity(opt.id)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition cursor-pointer ${
                          active
                            ? 'bg-teal-500/15 text-teal-300 border-teal-500/40'
                            : 'bg-slate-900/70 text-slate-400 border-slate-800 hover:text-slate-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1.5">
                  Budget Constraint for Air Solutions
                </label>
                <Select
                  value={draft.budgetConstraint}
                  onChange={(e) =>
                    setDraft({ ...draft, budgetConstraint: e.target.value as BudgetTier })
                  }
                >
                  <option value="low">Low — Prioritize zero/low-cost DIY & behavioral steps</option>
                  <option value="moderate">Moderate — Balanced purifiers, masks & filter upkeep</option>
                  <option value="flexible">Flexible — Multi-room HEPA & dedicated PM monitoring</option>
                </Select>
              </div>
            </CardContent>
          </Card>

          {/* Schedule & Commute */}
          <Card>
            <CardHeader>
              <CardTitle>Daily Schedule & Commute</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1.5">
                    Morning Commute
                  </label>
                  <Input
                    value={draft.schedule.morningCommuteWindow}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        schedule: { ...draft.schedule, morningCommuteWindow: e.target.value },
                      })
                    }
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1.5">
                    School / Care Window
                  </label>
                  <Input
                    value={draft.schedule.schoolOrCareWindow}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        schedule: { ...draft.schedule, schoolOrCareWindow: e.target.value },
                      })
                    }
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1.5">
                    Outdoor Exercise Window
                  </label>
                  <Input
                    value={draft.schedule.outdoorExerciseWindow}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        schedule: { ...draft.schedule, outdoorExerciseWindow: e.target.value },
                      })
                    }
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1.5">
                    Evening Return
                  </label>
                  <Input
                    value={draft.schedule.eveningReturnWindow}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        schedule: { ...draft.schedule, eveningReturnWindow: e.target.value },
                      })
                    }
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1.5">
                    Primary Commute Mode
                  </label>
                  <Select
                    value={draft.commuteMode}
                    onChange={(e) =>
                      setDraft({ ...draft, commuteMode: e.target.value as CommuteMode })
                    }
                  >
                    <option value="car">Passenger Car</option>
                    <option value="public_transit">Public Transit (Metro / Bus)</option>
                    <option value="mixed">Mixed Car + Transit</option>
                    <option value="cycling">Cycling</option>
                    <option value="walking">Walking</option>
                    <option value="remote">Remote / Work from Home</option>
                  </Select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1.5">
                    Daily Commute Distance (km)
                  </label>
                  <Input
                    type="number"
                    min={0}
                    max={250}
                    value={draft.commuteDistanceKm}
                    onChange={(e) =>
                      setDraft({ ...draft, commuteDistanceKm: Number(e.target.value) })
                    }
                  />
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Indoor Equipment & Preferences */}
          <Card className="lg:col-span-2">
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle>Indoor Equipment & Activity Preferences</CardTitle>
              <Badge variant="mint">Synced to AI Context</Badge>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1.5">
                    Portable HEPA Purifiers (count)
                  </label>
                  <Input
                    type="number"
                    min={0}
                    max={20}
                    value={draft.equipment.hepaPurifiers}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        equipment: { ...draft.equipment, hepaPurifiers: Number(e.target.value) },
                      })
                    }
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-400 mb-1.5">
                    Preferred Daily Activities (comma-separated)
                  </label>
                  <Input
                    value={activityInput}
                    onChange={(e) => setActivityInput(e.target.value)}
                    placeholder="Evening walk, Kids outdoor play, Light cycling"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                {[
                  { key: 'hasCorsiRosenthalBox', label: 'Corsi-Rosenthal DIY Box' },
                  { key: 'hasMerv13Hvac', label: 'MERV-13 HVAC Filter' },
                  { key: 'hasIndoorPmMonitor', label: 'Indoor PM2.5 Monitor' },
                  { key: 'hasWindowSeals', label: 'Window Draft Seals' },
                  { key: 'hasKitchenExhaust', label: 'Kitchen Exhaust Hood' },
                ].map((item) => {
                  const k = item.key as keyof typeof draft.equipment;
                  const checked = Boolean(draft.equipment[k]);
                  return (
                    <label
                      key={item.key}
                      className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-xs cursor-pointer transition ${
                        checked
                          ? 'bg-teal-500/15 border-teal-500/40 text-teal-200'
                          : 'bg-slate-900/60 border-slate-800 text-slate-400'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            equipment: { ...draft.equipment, [k]: e.target.checked },
                          })
                        }
                        className="accent-teal-400"
                      />
                      <span>{item.label}</span>
                    </label>
                  );
                })}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1.5">
                  Additional Household Notes
                </label>
                <Input
                  value={draft.notes}
                  onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                  placeholder="Any specific routines, floor level, or constraints..."
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                {savedNotice && (
                  <span className="text-xs text-emerald-400 flex items-center gap-1">
                    <Check className="h-4 w-4" />
                    Context saved & AI updated
                  </span>
                )}
                <Button type="submit">
                  <Save className="h-4 w-4" />
                  Save Family Context
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </form>
    </motion.div>
  );
}
