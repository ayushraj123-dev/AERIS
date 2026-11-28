import React, { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Check, RotateCcw, Save, Users } from 'lucide-react';
import { useAeris } from '@/context/AerisContext';
import { DEFAULT_FAMILY_CONTEXT } from '@/lib/contextBuilder';
import { cn } from '@/lib/utils';
import {
  AERIS_SNAPPY_SPRING,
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

const BUDGET_OPTIONS: Array<{ id: BudgetTier; title: string; desc: string }> = [
  { id: 'low', title: 'Low', desc: 'Zero/low-cost DIY & behavioral steps' },
  { id: 'moderate', title: 'Moderate', desc: 'Balanced purifiers, masks & upkeep' },
  { id: 'flexible', title: 'Flexible', desc: 'Multi-room HEPA & dedicated monitors' },
];

export function FamilyContextModule() {
  const { familyContext, updateFamilyContext } = useAeris();
  const [draft, setDraft] = useState<FamilyContextProfile>(familyContext);
  const [activityInput, setActivityInput] = useState(
    familyContext.activityPreferences.join(', ')
  );
  const [savedNotice, setSavedNotice] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const prefersReduced = useReducedMotion();

  useEffect(() => {
    setDraft(familyContext);
    setActivityInput(familyContext.activityPreferences.join(', '));
  }, [familyContext]);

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
    <StaggerSection className="space-y-6">
      <StaggerItem>
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-[#D3DCE8]">
          <div>
            <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#059669] mb-1.5">
              Household Observatory Context
            </div>
            <h1 className="font-[var(--font-display)] text-3xl sm:text-4xl font-bold tracking-tight text-[#0E1726]">
              Family Profile &amp; Equipment
            </h1>
            <p className="text-sm text-[#334155] mt-1.5">
              Every parameter feeds AERIS’s structured AI context for briefings, coaching, and dialogue.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="mint">Synced to AI Context</Badge>
            <Button variant="secondary" size="sm" type="button" onClick={handleReset}>
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Defaults
            </Button>
          </div>
        </div>
      </StaggerItem>

      {validationError && (
        <div
          role="alert"
          className="rounded-xl border border-[#F43F5E]/45 bg-[#FFE4E6] px-4 py-3 text-sm font-medium text-[#9F1239]"
        >
          {validationError}
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Household & Budget */}
          <StaggerItem className="lg:col-span-6 space-y-6">
            <Surface variant="solid" className="p-6 space-y-5">
              <div className="flex items-center gap-2 pb-3 border-b border-[#E2EAF3]">
                <Users className="h-4 w-4 text-[#0284C7]" />
                <h2 className="font-[var(--font-display)] text-lg font-bold tracking-tight text-[#0E1726]">
                  Household &amp; Sensitivity Considerations
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="family-household-name"
                    className="block text-xs font-semibold text-[#334155] mb-1.5"
                  >
                    Household Name
                  </label>
                  <Input
                    id="family-household-name"
                    value={draft.householdName}
                    onChange={(e) => setDraft({ ...draft, householdName: e.target.value })}
                  />
                </div>
                <div>
                  <label
                    htmlFor="family-household-size"
                    className="block text-xs font-semibold text-[#334155] mb-1.5"
                  >
                    Household Size
                  </label>
                  <Input
                    id="family-household-size"
                    type="number"
                    min={1}
                    max={20}
                    value={draft.householdSize}
                    onChange={(e) => setDraft({ ...draft, householdSize: Number(e.target.value) })}
                  />
                </div>
              </div>

              <div>
                <div className="text-xs font-semibold text-[#334155] mb-2">
                  Sensitivity Groups (non-diagnostic)
                </div>
                <div className="flex flex-wrap gap-2">
                  {SENSITIVITY_OPTIONS.map((opt) => {
                    const active = draft.sensitivities.includes(opt.id);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggleSensitivity(opt.id)}
                        className={cn(
                          'px-3.5 py-1.5 rounded-full text-xs font-semibold border transition-all active:scale-[0.97] cursor-pointer',
                          active
                            ? 'bg-[#1D4ED8] text-white border-[#1D4ED8] shadow-[0_4px_12px_rgba(29,78,216,0.2)]'
                            : 'bg-[#F7FAFD] text-[#334155] border-[#CBD5E1] hover:border-[#0284C7] hover:text-[#0E1726]'
                        )}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="text-xs font-semibold text-[#334155] mb-2">
                  Air Solution Budget Tier
                </div>
                <div className="grid grid-cols-3 gap-2.5">
                  {BUDGET_OPTIONS.map((b) => {
                    const active = draft.budgetConstraint === b.id;
                    return (
                      <button
                        key={b.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setDraft({ ...draft, budgetConstraint: b.id })}
                        className={cn(
                          'relative text-left rounded-xl border p-3.5 transition-colors cursor-pointer overflow-hidden',
                          active
                            ? 'border-[#0E1726] text-white shadow-[0_6px_16px_rgba(14,23,38,0.16)]'
                            : 'bg-[#F7FAFD] border-[#CBD5E1] text-[#334155] hover:border-[#0284C7]'
                        )}
                      >
                        {active && (
                          <motion.span
                            layoutId="family-budget-tier"
                            transition={prefersReduced ? { duration: 0 } : AERIS_SNAPPY_SPRING}
                            className="absolute inset-0 bg-[#0E1726]"
                            aria-hidden="true"
                          />
                        )}
                        <div className="relative z-10">
                          <div
                            className={cn(
                              'text-xs font-bold',
                              active ? 'text-white' : 'text-[#0E1726]'
                            )}
                          >
                            {b.title}
                          </div>
                          <div
                            className={cn(
                              'text-[11px] mt-0.5 leading-snug',
                              active ? 'text-[#CBD5E1]' : 'text-[#64748B]'
                            )}
                          >
                            {b.desc}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </Surface>
          </StaggerItem>

          {/* Right Column: Schedule & Commute */}
          <StaggerItem className="lg:col-span-6 space-y-6">
            <Surface variant="solid" className="p-6 space-y-5">
              <div className="pb-3 border-b border-[#E2EAF3]">
                <h2 className="font-[var(--font-display)] text-lg font-bold tracking-tight text-[#0E1726]">
                  Daily Schedule &amp; Commute
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="sched-morning"
                    className="block text-xs font-semibold text-[#334155] mb-1.5"
                  >
                    Morning Commute
                  </label>
                  <Input
                    id="sched-morning"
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
                  <label
                    htmlFor="sched-school"
                    className="block text-xs font-semibold text-[#334155] mb-1.5"
                  >
                    School / Care Window
                  </label>
                  <Input
                    id="sched-school"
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
                  <label
                    htmlFor="sched-exercise"
                    className="block text-xs font-semibold text-[#334155] mb-1.5"
                  >
                    Outdoor Exercise Window
                  </label>
                  <Input
                    id="sched-exercise"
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
                  <label
                    htmlFor="sched-evening"
                    className="block text-xs font-semibold text-[#334155] mb-1.5"
                  >
                    Evening Return
                  </label>
                  <Input
                    id="sched-evening"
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

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                <div>
                  <label
                    htmlFor="commute-mode"
                    className="block text-xs font-semibold text-[#334155] mb-1.5"
                  >
                    Primary Commute Mode
                  </label>
                  <Select
                    id="commute-mode"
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
                  <label
                    htmlFor="commute-distance"
                    className="block text-xs font-semibold text-[#334155] mb-1.5"
                  >
                    Daily Commute Distance (km)
                  </label>
                  <Input
                    id="commute-distance"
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
            </Surface>
          </StaggerItem>

          {/* Bottom Full-Width Equipment & Notes */}
          <StaggerItem className="lg:col-span-12">
            <Surface variant="solid" className="p-6 space-y-5">
              <div className="pb-3 border-b border-[#E2EAF3]">
                <h2 className="font-[var(--font-display)] text-lg font-bold tracking-tight text-[#0E1726]">
                  Indoor Equipment &amp; Activity Preferences
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label
                    htmlFor="equip-hepa"
                    className="block text-xs font-semibold text-[#334155] mb-1.5"
                  >
                    Portable HEPA Purifiers (count)
                  </label>
                  <Input
                    id="equip-hepa"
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
                  <label
                    htmlFor="activity-prefs"
                    className="block text-xs font-semibold text-[#334155] mb-1.5"
                  >
                    Preferred Daily Activities (comma-separated)
                  </label>
                  <Input
                    id="activity-prefs"
                    value={activityInput}
                    onChange={(e) => setActivityInput(e.target.value)}
                    placeholder="Evening walk, Kids outdoor play, Light cycling"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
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
                    <button
                      key={item.key}
                      type="button"
                      role="switch"
                      aria-checked={checked}
                      onClick={() =>
                        setDraft({
                          ...draft,
                          equipment: { ...draft.equipment, [k]: !checked },
                        })
                      }
                      className={cn(
                        'flex items-center justify-between gap-2 rounded-xl border px-3.5 py-3 text-xs transition-all active:scale-[0.98] cursor-pointer text-left',
                        checked
                          ? 'bg-[#ECFDF5] border-[#10B981] text-[#065F46] font-semibold'
                          : 'bg-[#F7FAFD] border-[#CBD5E1] text-[#334155] hover:border-[#0284C7]'
                      )}
                    >
                      <span>{item.label}</span>
                      <span
                        className={cn(
                          'h-6 w-10 rounded-full p-0.5 transition-colors shrink-0 flex items-center',
                          checked
                            ? 'bg-[#10B981] justify-end'
                            : 'bg-[#CBD5E1] justify-start'
                        )}
                      >
                        <motion.span
                          layout
                          transition={prefersReduced ? { duration: 0 } : AERIS_SNAPPY_SPRING}
                          className="h-5 w-5 rounded-full bg-white shadow-[0_1px_3px_rgba(14,23,38,0.25)]"
                        />
                      </span>
                    </button>
                  );
                })}
              </div>

              <div>
                <label
                  htmlFor="family-notes"
                  className="block text-xs font-semibold text-[#334155] mb-1.5"
                >
                  Additional Household Notes
                </label>
                <Input
                  id="family-notes"
                  value={draft.notes}
                  onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                  placeholder="Any specific routines, floor level, or constraints..."
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#E2EAF3]">
                {savedNotice && (
                  <span className="text-xs font-semibold text-[#059669] flex items-center gap-1.5">
                    <Check className="h-4 w-4" />
                    Profile saved &amp; AI briefings updated
                  </span>
                )}
                <Button type="submit">
                  <Save className="h-4 w-4" />
                  Save Household Profile
                </Button>
              </div>
            </Surface>
          </StaggerItem>
        </div>
      </form>
    </StaggerSection>
  );
}
