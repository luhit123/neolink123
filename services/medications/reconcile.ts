/**
 * Matches extracted orders against the medication chart and says what each
 * would do: start a new drug, change a running one, stop one, or nothing
 * (already charted). The clinician then ticks which to apply.
 */
import type { Medication } from '../../types';
import { parseDose, fmt } from './doseCheck';
import { frequencyLabel, lookupDrug } from './formulary';
import type { ExtractedOrder } from './orderExtraction';

export type ProposalKind = 'start' | 'change' | 'stop' | 'already' | 'not-on-chart';

export interface OrderDraft {
  name: string;
  dose: string;
  route: string;
  frequency: string;
  indication?: string;
}

export interface Proposal {
  key: string;
  kind: ProposalKind;
  order: ExtractedOrder;
  /** Index in the chart of the drug this changes or stops. */
  existingIndex: number | null;
  /** What will be charted (editable in review). */
  draft: OrderDraft;
  /** "Dose 5 → 10 mcg/kg/min", for a change. */
  changes: string[];
  /** Ticked by default? */
  selected: boolean;
}

const keyOf = (name: string) => lookupDrug(name)?.id ?? name.trim().toLowerCase();

const sameDose = (a?: string, b?: string) => {
  if (!a || !b) return !a && !b;
  const pa = parseDose(a);
  const pb = parseDose(b);
  if (pa && pb) return pa.value === pb.value && pa.unit === pb.unit && pa.perKg === pb.perKg && pa.per === pb.per;
  return a.replace(/\s+/g, '').toLowerCase() === b.replace(/\s+/g, '').toLowerCase();
};

/** "to 10" with the charted "5 mcg/kg/min" → "10 mcg/kg/min". */
const withChartedUnit = (n: number, charted?: string): string | undefined => {
  const p = parseDose(charted);
  if (!p) return undefined;
  const per = p.per === 'dose' ? '' : p.per === 'hour' ? '/h' : `/${p.per}`;
  return `${fmt(n)} ${p.unit}${p.perKg ? '/kg' : ''}${per}`;
};

export const reconcileOrders = (orders: ExtractedOrder[], meds: Medication[]): Proposal[] => {
  const activeIndex = new Map<string, number>();
  meds.forEach((m, i) => {
    if (m.isActive !== false) activeIndex.set(keyOf(m.name), i);
  });

  return orders.map((order, n) => {
    const key = order.drugId ?? order.drugName.toLowerCase();
    const idx = activeIndex.get(key);
    const existing = idx !== undefined ? meds[idx] : undefined;
    const dose = order.dose ?? (order.doseNumber !== undefined ? withChartedUnit(order.doseNumber, existing?.dose) : undefined);
    const draft: OrderDraft = {
      name: existing?.name ?? order.drugName,
      dose: dose ?? existing?.dose ?? '',
      route: order.route ?? existing?.route ?? lookupDrug(order.drugName)?.routes[0] ?? '',
      frequency: order.frequency ?? existing?.frequency ?? '',
      indication: order.indication ?? existing?.indication,
    };
    const base = { key: `${n}-${key}-${order.action}`, order, draft };

    if (order.action === 'stop') {
      return existing
        ? { ...base, kind: 'stop' as const, existingIndex: idx!, changes: [], selected: true }
        : { ...base, kind: 'not-on-chart' as const, existingIndex: null, changes: [], selected: false };
    }
    if (!existing) {
      return { ...base, kind: 'start' as const, existingIndex: null, changes: [], selected: order.confidence !== 'low' };
    }
    const changes: string[] = [];
    if (dose && !sameDose(dose, existing.dose)) changes.push(`Dose ${existing.dose || '—'} → ${dose}`);
    if (order.route && order.route !== existing.route) changes.push(`Route ${existing.route || '—'} → ${order.route}`);
    if (order.frequency && order.frequency !== existing.frequency) {
      changes.push(`Frequency ${frequencyLabel(existing.frequency) || '—'} → ${frequencyLabel(order.frequency)}`);
    }
    return changes.length
      ? { ...base, kind: 'change' as const, existingIndex: idx!, changes, selected: order.action === 'change' || order.confidence === 'high' }
      : { ...base, kind: 'already' as const, existingIndex: idx!, changes, selected: false };
  });
};

/** Can this proposal be applied as it stands? */
export const proposalProblem = (p: Proposal): string | null => {
  if (p.kind === 'start' || p.kind === 'change') {
    if (!p.draft.name.trim()) return 'Enter the drug name.';
    if (!lookupDrug(p.draft.name)?.noDose && !p.draft.dose.trim()) return 'Enter the dose.';
  }
  return null;
};

export const applyProposals = (
  meds: Medication[],
  proposals: Proposal[],
  who: string,
  source: 'voice' | 'note',
  now = new Date().toISOString(),
): Medication[] => {
  const next = meds.map((m) => ({ ...m }));
  for (const p of proposals) {
    if (!p.selected || proposalProblem(p)) continue;
    const evidence = p.order.evidence.slice(0, 200);
    if (p.kind === 'start') {
      next.push({
        name: p.draft.name.trim(),
        dose: p.draft.dose.trim() || (lookupDrug(p.draft.name)?.noDose ? 'As per protocol' : ''),
        route: p.draft.route || undefined,
        frequency: p.draft.frequency || undefined,
        ...(p.draft.indication ? { indication: p.draft.indication } : {}),
        startDate: now,
        isActive: true,
        isCustom: !lookupDrug(p.draft.name),
        addedBy: who,
        addedAt: now,
        source,
        sourceText: evidence,
      });
    } else if (p.kind === 'change' && p.existingIndex !== null) {
      const cur = next[p.existingIndex];
      const change = [
        p.draft.dose !== cur.dose ? `dose ${cur.dose || '—'} → ${p.draft.dose}` : '',
        p.draft.route !== (cur.route ?? '') ? `route ${cur.route || '—'} → ${p.draft.route}` : '',
        p.draft.frequency !== (cur.frequency ?? '') ? `frequency ${cur.frequency || '—'} → ${p.draft.frequency}` : '',
      ].filter(Boolean).join(', ');
      next[p.existingIndex] = {
        ...cur,
        dose: p.draft.dose.trim(),
        route: p.draft.route || cur.route,
        frequency: p.draft.frequency || cur.frequency,
        lastUpdatedBy: who,
        lastUpdatedAt: now,
        history: [...(cur.history || []), { at: now, by: who, change: `${change || 'order updated'} (from ${source === 'voice' ? 'dictation' : 'clinical note'})` }],
      };
    } else if (p.kind === 'stop' && p.existingIndex !== null) {
      next[p.existingIndex] = {
        ...next[p.existingIndex],
        isActive: false,
        stopDate: now,
        stoppedAt: now,
        stoppedBy: who,
        stopReason: `Stopped from ${source === 'voice' ? 'dictation' : 'clinical note'}: "${evidence}"`,
      };
    }
  }
  return next;
};
