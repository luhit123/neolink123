/**
 * One baby's journey from birth to outcome, with red flags at each step.
 * Built only from the analysis case (no names).
 */
import type { AnalysisCase } from './types';
import { CAUSE_INFO } from './insights';

export type FlagLevel = 'red' | 'amber';

export interface TimelineStep {
  key: 'birth' | 'arrival' | 'stay' | 'outcome';
  title: string;
  at?: string;
  facts: string[];
  flags: Array<{ label: string; level: FlagLevel }>;
}

const hoursBetween = (a?: string, b?: string) => {
  const x = Date.parse(a ?? '');
  const y = Date.parse(b ?? '');
  return Number.isFinite(x) && Number.isFinite(y) ? (y - x) / 3600_000 : null;
};

const ageText = (h: number) => (h < 48 ? `${Math.round(h)} hours` : h < 24 * 60 ? `${Math.round(h / 24)} days` : `${Math.round(h / 24 / 30.4)} months`);

const PLACE: Record<string, string> = { home: 'at home', transit: 'on the way', facility: 'in a health facility', Private: 'in a private hospital' };

export const caseTimeline = (c: AnalysisCase): TimelineStep[] => {
  const steps: TimelineStep[] = [];
  const d = c.delivery;
  const m = c.mother ?? {};
  const u = c.unitStay;

  // ---- birth
  const birthFlags: TimelineStep['flags'] = [];
  const birthFacts: string[] = [];
  if (d?.birthWeightG !== undefined) {
    birthFacts.push(`Birth weight ${(d.birthWeightG / 1000).toFixed(2)} kg`);
    if (d.birthWeightG < 1500) birthFlags.push({ label: d.birthWeightG < 1000 ? 'Under 1 kg' : 'Under 1.5 kg', level: 'red' });
    else if (d.birthWeightG < 2500) birthFlags.push({ label: 'Low birth weight', level: 'amber' });
  }
  if (d?.gestationalWeeks !== undefined) {
    birthFacts.push(`${d.gestationalWeeks} weeks of pregnancy`);
    if (d.gestationalWeeks < 32) birthFlags.push({ label: 'Very preterm', level: 'red' });
    else if (d.gestationalWeeks < 37) birthFlags.push({ label: 'Preterm', level: 'amber' });
  }
  if (d?.place) {
    birthFacts.push(`Born ${PLACE[d.place] ?? `at a ${d.place}`}`);
    if (d.place === 'home' || d.place === 'transit') birthFlags.push({ label: 'Born outside a facility', level: 'amber' });
  }
  if (d?.mode) birthFacts.push(d.mode === 'caesarean' ? 'Caesarean birth' : d.mode === 'assisted' ? 'Assisted birth' : 'Normal birth');
  if (d?.apgar5 !== undefined && d.apgar5 < 7) birthFlags.push({ label: `APGAR ${d.apgar5} at 5 min`, level: 'red' });
  if (d?.resuscitated) birthFlags.push({ label: 'Needed resuscitation', level: 'red' });
  if (m.hypertension) birthFlags.push({ label: m.preEclampsia ? 'Mother: pre-eclampsia' : 'Mother: high BP', level: 'amber' });
  if (m.anemiaReported) birthFlags.push({ label: 'Mother: anemia', level: 'amber' });
  if (m.ageYears !== undefined && m.ageYears < 20) birthFlags.push({ label: `Mother aged ${m.ageYears}`, level: 'amber' });
  if (m.ancVisits !== undefined && m.ancVisits < 4) birthFlags.push({ label: `${m.ancVisits} ANC visits`, level: 'amber' });
  if (d?.gestationalWeeks !== undefined && d.gestationalWeeks < 34 && m.antenatalSteroids && m.antenatalSteroids !== 'complete') {
    birthFlags.push({ label: 'No full antenatal steroids', level: 'red' });
  }
  if (m.previousNeonatalDeath) birthFlags.push({ label: 'Mother lost a newborn before', level: 'amber' });
  steps.push({ key: 'birth', title: 'Birth', at: d?.birthAt, facts: birthFacts, flags: birthFlags });

  // ---- arrival
  if (u) {
    const flags: TimelineStep['flags'] = [];
    const facts: string[] = [];
    if (u.inborn === true) facts.push('Born in this hospital');
    if (u.inborn === false) {
      facts.push(c.journey?.fromFacilityName ? `Sent by ${c.journey.fromFacilityName}` : c.journey?.referralType === 'community' ? 'Brought from home' : 'Born elsewhere');
      flags.push({ label: 'Born elsewhere', level: 'amber' });
      if (c.journey?.transport) {
        const own = !c.journey.transport.startsWith('ambulance');
        facts.push(own ? 'Self-arranged transport' : 'Government ambulance');
        if (own) flags.push({ label: 'No ambulance', level: 'amber' });
      }
    }
    if (u.ageAtAdmissionHours !== undefined) {
      facts.push(`Age on arrival ${ageText(u.ageAtAdmissionHours)}`);
      if (u.inborn === false && u.ageAtAdmissionHours >= 24) flags.push({ label: 'Arrived after day 1', level: 'red' });
    }
    if (u.unitName) facts.push(`Admitted to ${u.unitName}`);
    steps.push({ key: 'arrival', title: 'Arrival', at: u.admittedAt, facts, flags });

    // ---- stay
    const stayFacts = u.diagnoses.slice(0, 4);
    const stayHours = hoursBetween(u.admittedAt, u.endedAt);
    if (stayHours !== null) stayFacts.push(`${Math.max(1, Math.round(stayHours / 24))} day(s) in the unit`);
    steps.push({ key: 'stay', title: 'In the unit', facts: stayFacts, flags: [] });
  }

  // ---- outcome
  if (u?.outcome || c.outcome === 'died') {
    const flags: TimelineStep['flags'] = [];
    const facts: string[] = [];
    let title = 'Outcome';
    if (u?.outcome === 'died' || c.outcome === 'died') {
      title = 'Died';
      if (c.death) {
        facts.push(`Cause: ${CAUSE_INFO[c.death.mainCause].label}`);
        if (c.death.contributingCauses.length) facts.push(`Also: ${c.death.contributingCauses.map((x) => CAUSE_INFO[x].label).join(', ')}`);
        facts.push(`Age at death ${ageText(c.death.ageHours)}`);
        const after = hoursBetween(u?.admittedAt, c.death.diedAt);
        if (after !== null && after < 24) flags.push({ label: 'Died within 24 h of arrival', level: 'red' });
        if (!c.death.certified) flags.push({ label: 'No death certificate saved', level: 'amber' });
      }
    } else if (u?.outcome === 'referred') {
      title = 'Referred on';
      if (u.referredTo) facts.push(`To ${u.referredTo}`);
      if (u.referralReason) facts.push(`Reason: ${u.referralReason}`);
    } else if (u?.outcome === 'discharged') {
      title = 'Went home';
    }
    steps.push({ key: 'outcome', title, at: c.death?.diedAt ?? u?.endedAt, facts, flags });
  } else if (u) {
    steps.push({ key: 'outcome', title: 'Still in the unit', facts: [], flags: [] });
  }
  return steps;
};

export const redFlagCount = (steps: TimelineStep[]) => steps.reduce((s, st) => s + st.flags.filter((f) => f.level === 'red').length, 0);
