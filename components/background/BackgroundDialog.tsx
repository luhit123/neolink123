/**
 * "Background for review": the mother, the birth, the journey here and the
 * home, in quick taps. Only the questions that apply to this baby are shown;
 * anything already in the record is counted as answered. Empty = not known.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { PlaceOfDelivery } from '../../types';
import type {
  AnemiaTreatmentGiven, ArrivalDetails, BirthCare, HbTiming, KmcRecord, MaternalHistory, MotherEducation, Patient, ViralMarkerStatus,
} from '../../types';
import { Alert, Button, Dialog, Input, cn } from '../ui';
import { Chips, ChipOption, MultiChips, NumberInput, Question, YesNo } from './controls';
import {
  arrivalMeasures, backgroundProgress, informedBeforehand, isAsked, isFacilityReferral, isOutborn,
  MEASURE_SOURCE_LABEL, SECTIONS, SectionId,
} from '../../services/background/questions';
import { DISTRICT_NAMES, blockSuggestions, rememberBlock } from '../../services/background/places';
import { ATTENDANT_LABEL, FACILITY_LEVEL_LABEL, TRANSFER_CARE_LABEL, TRANSPORT_LABEL } from '../../services/background/labels';

// ─────────────────────────────────────────────────────────────────────────────
// Draft ↔ patient
// ─────────────────────────────────────────────────────────────────────────────

export interface BackgroundDraft {
  district: string;
  block: string;
  village: string;
  travelToSncuMinutes?: number;
  maternalHistory: MaternalHistory;
  placeOfDelivery?: PlaceOfDelivery;
  birthCare: BirthCare;
  arrival: ArrivalDetails;
  kmc?: KmcRecord;
}

export const draftFrom = (p: Patient): BackgroundDraft => ({
  district: p.district ?? '',
  block: p.block ?? '',
  village: p.village ?? '',
  travelToSncuMinutes: typeof p.travelToSncuMinutes === 'number' ? p.travelToSncuMinutes : undefined,
  maternalHistory: { ...(p.maternalHistory ?? {}) },
  placeOfDelivery: p.placeOfDelivery || undefined,
  birthCare: { ...(p.birthCare ?? {}) },
  arrival: { ...(p.arrival ?? {}) },
  kmc: p.kmc ? { ...p.kmc } : undefined,
});

const isEmpty = (v: unknown) => v === undefined || v === null || v === '' || (typeof v === 'number' && !Number.isFinite(v));
const clean = <T extends object>(o: T): T =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => !isEmpty(v))) as T;
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * The patient with the draft applied: only fields that changed. A field that
 * is cleared is written as null ('' for text), so the saved value goes too.
 */
export const applyDraft = (p: Patient, d: BackgroundDraft, by: { name: string; email: string }, now = new Date()): Patient => {
  const changes: Record<string, unknown> = {};
  const setText = (key: 'district' | 'block' | 'village', next: string) => {
    const v = next.trim().replace(/\s+/g, ' ');
    if (v !== (p[key] ?? '').trim()) changes[key] = v;
  };
  setText('district', d.district);
  setText('block', d.block);
  setText('village', d.village);
  if (!same(d.travelToSncuMinutes, p.travelToSncuMinutes)) changes.travelToSncuMinutes = d.travelToSncuMinutes ?? null;
  if ((d.placeOfDelivery ?? '') !== (p.placeOfDelivery ?? '')) changes.placeOfDelivery = d.placeOfDelivery ?? '';

  const objects: Array<['maternalHistory' | 'birthCare' | 'arrival', object]> = [
    ['maternalHistory', clean(d.maternalHistory)],
    ['birthCare', clean(d.birthCare)],
    ['arrival', clean(d.arrival)],
  ];
  for (const [key, next] of objects) {
    const prev = clean((p[key] ?? {}) as object);
    if (!same(next, prev)) changes[key] = next;
  }
  const kmc = d.kmc ? clean(d.kmc) : undefined;
  if (!same(kmc, p.kmc ? clean(p.kmc) : undefined)) changes.kmc = kmc ?? null;

  if (!Object.keys(changes).length) return p;
  return {
    ...p,
    ...changes,
    lastEditedAt: now.toISOString(),
    lastUpdatedByName: by.name,
    lastUpdatedByEmail: by.email,
  } as Patient;
};

// ─────────────────────────────────────────────────────────────────────────────
// Choices
// ─────────────────────────────────────────────────────────────────────────────

const EDUCATION: ChipOption<MotherEducation>[] = [
  { value: 'none', label: 'Never went' }, { value: 'primary', label: 'Primary' },
  { value: 'secondary', label: 'Secondary' }, { value: 'higher', label: 'Higher' },
];
const TD: ChipOption<number>[] = [{ value: 0, label: 'None' }, { value: 1, label: '1 dose' }, { value: 2, label: '2 doses or booster' }];
const HIV: ChipOption<ViralMarkerStatus>[] = [{ value: 'Negative', label: 'Negative' }, { value: 'Positive', label: 'Positive' }, { value: 'Not Done', label: 'Not tested' }];
const ANEMIA_TX: ChipOption<AnemiaTreatmentGiven>[] = [
  { value: 'oral-iron', label: 'Iron tablets' }, { value: 'iv-iron', label: 'IV iron' }, { value: 'transfusion', label: 'Blood transfusion' },
];
const HB_AT: Array<{ at: HbTiming; label: string }> = [
  { at: 'T1', label: '1st trimester' }, { at: 'T2', label: '2nd trimester' }, { at: 'T3', label: '3rd trimester' }, { at: 'delivery', label: 'At delivery' },
];
type SteroidChoice = 'none' | 'partial' | 'full';
const STEROIDS: ChipOption<SteroidChoice>[] = [{ value: 'none', label: 'Not given' }, { value: 'partial', label: 'Partial course' }, { value: 'full', label: 'Full course' }];
const PLACE: ChipOption<PlaceOfDelivery>[] = [
  { value: PlaceOfDelivery.Home, label: 'Home' }, { value: PlaceOfDelivery.Ambulance, label: 'On the way' },
  { value: PlaceOfDelivery.GovernmentHospital, label: 'Government hospital' }, { value: PlaceOfDelivery.PrivateHospital, label: 'Private hospital' },
];
const options = <T extends string>(labels: Record<T, string>): ChipOption<T>[] =>
  (Object.keys(labels) as T[]).map((value) => ({ value, label: labels[value] }));
const FACILITY_LEVELS = options(FACILITY_LEVEL_LABEL);
const ATTENDANT = options(ATTENDANT_LABEL);
const TRANSPORT = options(TRANSPORT_LABEL);
const TRANSFER_CARE = options(TRANSFER_CARE_LABEL);

// ─────────────────────────────────────────────────────────────────────────────
// Layout
// ─────────────────────────────────────────────────────────────────────────────

const Section: React.FC<{
  id: SectionId;
  label: string;
  hint: string;
  asked: number;
  answered: number;
  defaultOpen: boolean;
  children: React.ReactNode;
}> = ({ id, label, hint, asked, answered, defaultOpen, children }) => {
  const [open, setOpen] = useState(defaultOpen);
  const done = answered === asked;
  return (
    <section id={`bg-${id}`} className="overflow-hidden rounded-xl border border-line">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-3 bg-surface-muted px-4 py-3 text-left"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-ink">{label}</span>
          <span className="block truncate text-xs text-ink-subtle">{hint}</span>
        </span>
        <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold', done ? 'bg-success-50 text-success-700' : 'bg-white text-ink-muted ring-1 ring-line')}>
          {answered}/{asked}
        </span>
        <ChevronDown aria-hidden="true" className={cn('h-4 w-4 shrink-0 text-ink-subtle transition-transform', open && 'rotate-180')} />
      </button>
      {open && <div className="divide-y divide-line px-4">{children}</div>}
    </section>
  );
};

const Datalist: React.FC<{ id: string; values: string[] }> = ({ id, values }) => (
  <datalist id={id}>{values.map((v) => <option key={v} value={v} />)}</datalist>
);

// ─────────────────────────────────────────────────────────────────────────────
// Dialog
// ─────────────────────────────────────────────────────────────────────────────

interface Props {
  patient: Patient;
  open: boolean;
  onClose: () => void;
  onSave: (updated: Patient) => Promise<void> | void;
  userName: string;
  userEmail: string;
}

const BackgroundDialog: React.FC<Props> = ({ patient, open, onClose, onSave, userName, userEmail }) => {
  const [draft, setDraft] = useState<BackgroundDraft>(() => draftFrom(patient));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) { setDraft(draftFrom(patient)); setError(''); }
    // Start from the saved record each time the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const by = { name: userName, email: userEmail };
  const preview = useMemo(() => applyDraft(patient, draft, by), [patient, draft, userName, userEmail]); // eslint-disable-line react-hooks/exhaustive-deps
  const progress = useMemo(() => backgroundProgress(preview), [preview]);
  const [initialOpen] = useState(() => new Set(backgroundProgress(patient).sections.filter((s) => s.answered < s.asked).map((s) => s.id)));
  const measures = arrivalMeasures(preview);
  const asked = (id: string) => isAsked(preview, id);

  const mh = draft.maternalHistory;
  const setMh = (patch: Partial<MaternalHistory>) => setDraft((d) => ({ ...d, maternalHistory: { ...d.maternalHistory, ...patch } }));
  const setBirth = (patch: Partial<BirthCare>) => setDraft((d) => ({ ...d, birthCare: { ...d.birthCare, ...patch } }));
  const setArrival = (patch: Partial<ArrivalDetails>) => setDraft((d) => ({ ...d, arrival: { ...d.arrival, ...patch } }));

  const hbValue = (at: HbTiming) => mh.hbReadings?.find((r) => r.at === at)?.value;
  const setHb = (at: HbTiming, value: number | undefined) => {
    const rest = (mh.hbReadings ?? []).filter((r) => r.at !== at);
    const next = value === undefined ? rest : [...rest, { at, value }];
    const order: HbTiming[] = ['T1', 'T2', 'T3', 'delivery'];
    setMh({ hbReadings: next.length ? next.sort((a, b) => order.indexOf(a.at) - order.indexOf(b.at)) : undefined });
  };

  const steroidChoice: SteroidChoice | undefined = mh.antenatalSteroidsGiven === false ? 'none'
    : mh.antenatalSteroidsGiven === true && mh.steroidDoses !== undefined ? (mh.steroidDoses >= 2 ? 'full' : 'partial') : undefined;

  const sectionOf = (id: SectionId) => progress.sections.find((s) => s.id === id);
  const outborn = isOutborn(preview);
  const facilityReferral = outborn && isFacilityReferral(preview);
  const viaNeoLink = typeof patient.metadata?.referralId === 'string';

  const handleSave = async () => {
    setError('');
    const updated = applyDraft(patient, draft, by);
    if (updated === patient) { onClose(); return; }
    setSaving(true);
    try {
      await onSave(updated);
      rememberBlock(updated.district, updated.block);
      rememberBlock(updated.referringDistrict, updated.arrival?.fromBlock);
      onClose();
    } catch (e) {
      console.error('Background save failed:', e);
      setError(e instanceof Error && /permission/i.test(e.message)
        ? 'You do not have permission to save these details. Ask a doctor or the unit admin.'
        : 'The details could not be saved. Check the connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  const render = (id: SectionId, children: React.ReactNode) => {
    const s = sectionOf(id);
    const meta = SECTIONS.find((x) => x.id === id)!;
    if (!s) return null;
    return (
      <Section key={id} id={id} label={meta.label} hint={meta.hint} asked={s.asked} answered={s.answered} defaultOpen={initialOpen.has(id)}>
        {children}
      </Section>
    );
  };

  const measureHint = (m?: { value: number; from: keyof typeof MEASURE_SOURCE_LABEL }, unit = '') =>
    m && m.from !== 'entered' ? `${m.value}${unit} ${MEASURE_SOURCE_LABEL[m.from]}. Enter a value to correct it.` : undefined;

  return (
    <Dialog
      open={open}
      onClose={saving ? () => undefined : onClose}
      size="lg"
      title="Background for review"
      description="What AI Analysis needs to find gaps in care. Fill what you know; leave the rest empty."
      footer={(
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={handleSave} loading={saving}>Save</Button>
        </>
      )}
    >
      <div className="space-y-3 px-5 py-4">
        <div>
          <div className="flex items-baseline justify-between text-sm">
            <span className="font-medium text-ink">{progress.answered} of {progress.asked} answered</span>
            <span className="text-xs text-ink-subtle">Empty means not known</span>
          </div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
            <div className="h-full rounded-full bg-primary-600 transition-all" style={{ width: `${progress.asked ? (progress.answered / progress.asked) * 100 : 0}%` }} />
          </div>
        </div>

        {render('home', (
          <>
            <Question label="Home district">
              <Input list="bg-districts" value={draft.district} onChange={(e) => setDraft({ ...draft, district: e.target.value })} aria-label="Home district" autoComplete="off" />
              <Datalist id="bg-districts" values={DISTRICT_NAMES} />
            </Question>
            <Question label="Block" hint="Health block (BPHC) or development block.">
              <Input list="bg-blocks" value={draft.block} onChange={(e) => setDraft({ ...draft, block: e.target.value })} aria-label="Block" autoComplete="off" />
              <Datalist id="bg-blocks" values={blockSuggestions(draft.district)} />
            </Question>
            <Question label="Village or ward">
              <Input value={draft.village} onChange={(e) => setDraft({ ...draft, village: e.target.value })} aria-label="Village or ward" autoComplete="off" />
            </Question>
            <Question label="Time from home to the nearest SNCU" hint="Usual time by road. 1 hour = 60 minutes." inline>
              <NumberInput label="Minutes to the nearest SNCU" unit="min" min={0} max={1440} value={draft.travelToSncuMinutes} onChange={(v) => setDraft({ ...draft, travelToSncuMinutes: v })} />
            </Question>
          </>
        ))}

        {render('mother', (
          <>
            <Question label="Mother’s age" inline>
              <NumberInput label="Mother’s age" unit="years" min={10} max={60} value={mh.maternalAge} onChange={(v) => setMh({ maternalAge: v })} />
            </Question>
            <Question label="Schooling">
              <Chips label="Schooling" options={EDUCATION} value={mh.education} onChange={(v) => setMh({ education: v })} />
            </Question>
            <Question label="BPL card" hint="Household has a below-poverty-line card." inline>
              <YesNo label="BPL card" value={mh.bplCard} onChange={(v) => setMh({ bplCard: v })} />
            </Question>
            <Question label="Height and MUAC" hint="MUAC: mid-upper arm circumference.">
              <div className="flex flex-wrap gap-2">
                <NumberInput label="Height" unit="cm" step="0.1" min={100} max={200} value={mh.heightCm} onChange={(v) => setMh({ heightCm: v })} />
                <NumberInput label="MUAC" unit="cm MUAC" step="0.1" min={10} max={45} value={mh.muacCm} onChange={(v) => setMh({ muacCm: v })} />
              </div>
            </Question>
            <Question label="Pregnancies, this one included" inline>
              <NumberInput
                label="Pregnancies"
                min={1}
                max={20}
                value={mh.gravida}
                onChange={(v) => setMh(v === 1 ? { gravida: v, birthIntervalMonths: undefined } : { gravida: v })}
              />
            </Question>
            {asked('interval') && (
              <Question label="Gap since the last birth" inline>
                <NumberInput label="Months since the last birth" unit="months" min={0} max={360} value={mh.birthIntervalMonths} onChange={(v) => setMh({ birthIntervalMonths: v })} />
              </Question>
            )}
          </>
        ))}

        {render('pregnancy', (
          <>
            <Question label="Antenatal visits" hint="0 if none." inline>
              <NumberInput
                label="Antenatal visits"
                min={0}
                max={30}
                value={mh.ancVisits}
                onChange={(v) => setMh(v === undefined ? { ancVisits: undefined } : { ancVisits: v, ancReceived: v > 0, ...(v === 0 ? { firstAncWeek: undefined } : {}) })}
              />
            </Question>
            {asked('first-anc') && (
              <Question label="Week of pregnancy at the first visit" inline>
                <NumberInput label="Week of the first antenatal visit" unit="weeks" min={1} max={42} value={mh.firstAncWeek} onChange={(v) => setMh({ firstAncWeek: v })} />
              </Question>
            )}
            <Question label="IFA tablets taken" hint="Iron–folic acid tablets in this pregnancy. 0 if none." inline>
              <NumberInput label="IFA tablets" unit="tablets" min={0} max={1000} value={mh.ifaTablets} onChange={(v) => setMh({ ifaTablets: v })} />
            </Question>
            <Question label="Calcium tablets given" inline>
              <YesNo label="Calcium given" value={mh.calciumGiven} onChange={(v) => setMh({ calciumGiven: v })} />
            </Question>
            <Question label="Td (tetanus) vaccine">
              <Chips label="Td vaccine" options={TD} value={mh.tdDoses} onChange={(v) => setMh({ tdDoses: v })} />
            </Question>
            <Question label="Mother’s Hb in pregnancy" hint="g/dL, from the MCP card. Enter the ones known.">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {HB_AT.map((h) => (
                  <div key={h.at}>
                    <p className="mb-1 text-xs text-ink-subtle">{h.label}</p>
                    <NumberInput label={`Hb ${h.label}`} unit="g/dL" step="0.1" min={2} max={20} value={hbValue(h.at)} onChange={(v) => setHb(h.at, v)} />
                  </div>
                ))}
              </div>
            </Question>
            {asked('anemia-treatment') && (
              <Question label="Treatment for anaemia" hint="Hb was below 11 g/dL.">
                <MultiChips label="Anaemia treatment" options={ANEMIA_TX} noneLabel="None" value={mh.anemiaTreatment} onChange={(v) => setMh({ anemiaTreatment: v })} />
              </Question>
            )}
            {asked('steroids') && (
              <Question label="Antenatal steroids" hint={mh.antenatalSteroidsGiven === true && mh.steroidDoses === undefined ? 'Recorded as given; the number of doses is not recorded.' : 'Baby born before 34 weeks.'}>
                <Chips
                  label="Antenatal steroids"
                  options={STEROIDS}
                  value={steroidChoice}
                  onChange={(v) => setMh(
                    v === undefined ? { antenatalSteroidsGiven: undefined, steroidDoses: undefined }
                      : v === 'none' ? { antenatalSteroidsGiven: false, steroidDoses: undefined }
                        : v === 'partial' ? { antenatalSteroidsGiven: true, steroidDoses: 1 }
                          : { antenatalSteroidsGiven: true, steroidDoses: Math.max(2, mh.steroidDoses ?? 2) },
                  )}
                />
              </Question>
            )}
            <Question label="HIV test">
              <Chips label="HIV test" options={HIV} value={mh.hiv} onChange={(v) => setMh({ hiv: v })} />
            </Question>
            <Question label="Malaria in this pregnancy" inline>
              <YesNo label="Malaria" value={mh.malaria} onChange={(v) => setMh({ malaria: v })} />
            </Question>
          </>
        ))}

        {render('birth', (
          <>
            {asked('place') && (
              <Question label="Place of birth">
                <Chips label="Place of birth" options={PLACE} value={draft.placeOfDelivery} onChange={(v) => setDraft({ ...draft, placeOfDelivery: v })} />
              </Question>
            )}
            <Question label="Who delivered the baby">
              <Chips label="Birth attendant" options={ATTENDANT} value={draft.birthCare.attendant} onChange={(v) => setBirth({ attendant: v })} />
            </Question>
            {asked('labour') && (
              <Question label="Length of labour" hint="Leave empty for a caesarean before labour." inline>
                <NumberInput label="Length of labour" unit="hours" step="0.5" min={0} max={96} value={draft.birthCare.labourHours} onChange={(v) => setBirth({ labourHours: v })} />
              </Question>
            )}
            <Question label="Kept warm after birth" hint="Dried, wrapped, cap on, bath delayed." inline>
              <YesNo label="Kept warm" value={draft.birthCare.keptWarm} onChange={(v) => setBirth({ keptWarm: v })} />
            </Question>
            <Question label="Skin-to-skin with the mother" inline>
              <YesNo label="Skin-to-skin" value={draft.birthCare.skinToSkin} onChange={(v) => setBirth({ skinToSkin: v })} />
            </Question>
            <Question label="Breastfed in the first hour" inline>
              <YesNo label="Breastfed in the first hour" value={draft.birthCare.breastfedWithin1h} onChange={(v) => setBirth({ breastfedWithin1h: v })} />
            </Question>
            <Question label="Vitamin K given" inline>
              <YesNo label="Vitamin K" value={draft.birthCare.vitaminK} onChange={(v) => setBirth({ vitaminK: v })} />
            </Question>
          </>
        ))}

        {outborn && render('journey', (
          <>
            {facilityReferral && (
              <>
                <Question
                  label="Referring facility"
                  hint={[preview.referringHospital || preview.referredFrom, preview.referringDistrict].filter(Boolean).join(', ') || 'Name not recorded. Add it with Edit.'}
                >
                  <Chips label="Referring facility level" options={FACILITY_LEVELS} value={draft.arrival.fromLevel} onChange={(v) => setArrival({ fromLevel: v })} />
                </Question>
                <Question label="Block of the referring facility">
                  <Input list="bg-from-blocks" value={draft.arrival.fromBlock ?? ''} onChange={(e) => setArrival({ fromBlock: e.target.value })} aria-label="Block of the referring facility" autoComplete="off" />
                  <Datalist id="bg-from-blocks" values={blockSuggestions(preview.referringDistrict)} />
                </Question>
              </>
            )}
            <Question label="On arrival here" hint="The first measurements in this unit.">
              <div className="space-y-2">
                <div className="flex flex-wrap gap-2">
                  <NumberInput label="Temperature on arrival" unit="°C" step="0.1" min={28} max={43} value={draft.arrival.tempC} onChange={(v) => setArrival({ tempC: v })} />
                  <NumberInput label="Blood sugar on arrival" unit="mg/dL" min={5} max={700} value={draft.arrival.glucoseMgDl} onChange={(v) => setArrival({ glucoseMgDl: v })} />
                  <NumberInput label="SpO₂ on arrival" unit="% SpO₂" min={30} max={100} value={draft.arrival.spo2} onChange={(v) => setArrival({ spo2: v })} />
                </div>
                {[measureHint(measures.tempC, ' °C'), measureHint(measures.glucoseMgDl, ' mg/dL'), measureHint(measures.spo2, '%')]
                  .filter(Boolean)
                  .map((h) => <p key={h} className="text-xs text-ink-subtle">{h}</p>)}
              </div>
            </Question>
            <Question label="Time to decide" hint="From noticing the problem to deciding to seek care (or to refer)." inline>
              <NumberInput label="Hours to decide" unit="hours" step="0.25" min={0} max={720} value={draft.arrival.hoursToDecide} onChange={(v) => setArrival({ hoursToDecide: v })} />
            </Question>
            <Question label="Time to reach here" hint={viaNeoLink ? 'From the referral to arrival; filled from the NeoLink referral.' : 'From that decision to arriving here.'} inline>
              <NumberInput label="Hours to reach here" unit="hours" step="0.25" min={0} max={720} value={draft.arrival.hoursToReach} onChange={(v) => setArrival({ hoursToReach: v })} />
            </Question>
            <Question label="Time to first treatment" hint="From arrival to the first treatment here." inline>
              <NumberInput label="Minutes to first treatment" unit="min" min={0} max={1440} value={draft.arrival.minutesToTreatment} onChange={(v) => setArrival({ minutesToTreatment: v })} />
            </Question>
            <Question label="Transport" hint={!draft.arrival.transport && preview.modeOfTransport ? `Admission form: ${preview.modeOfTransport}.` : undefined}>
              <Chips label="Transport" options={TRANSPORT} value={draft.arrival.transport} onChange={(v) => setArrival({ transport: v })} />
            </Question>
            <Question label="This unit was told before arrival" hint={draft.arrival.informedBeforehand === undefined && informedBeforehand(preview) ? 'Came through a NeoLink referral.' : undefined} inline>
              <YesNo label="Told before arrival" value={draft.arrival.informedBeforehand ?? informedBeforehand(preview)} onChange={(v) => setArrival({ informedBeforehand: v })} />
            </Question>
            <Question label="Passed a nearer hospital with a newborn unit" inline>
              <YesNo label="Passed a nearer unit" value={draft.arrival.passedNearerUnit} onChange={(v) => setArrival({ passedNearerUnit: v })} />
            </Question>
            <Question label="Care before and during the transfer">
              <MultiChips label="Care before and during the transfer" options={TRANSFER_CARE} noneLabel="None of these" value={draft.arrival.careOnTransfer} onChange={(v) => setArrival({ careOnTransfer: v })} />
            </Question>
          </>
        ))}

        {render('unit', (
          <Question label="Kangaroo mother care" hint="Low-birth-weight baby.">
            <div className="flex flex-wrap items-center gap-2">
              <Chips
                label="Kangaroo mother care"
                options={[{ value: 'no', label: 'Not given' }, { value: 'yes', label: 'Given' }]}
                value={draft.kmc ? (draft.kmc.given ? 'yes' : 'no') : undefined}
                onChange={(v) => setDraft({ ...draft, kmc: v === undefined ? undefined : { given: v === 'yes', hoursPerDay: v === 'yes' ? draft.kmc?.hoursPerDay : undefined } })}
              />
              {draft.kmc?.given && (
                <NumberInput label="KMC hours a day" unit="h a day" step="0.5" min={0} max={24} value={draft.kmc.hoursPerDay} onChange={(v) => setDraft({ ...draft, kmc: { given: true, hoursPerDay: v } })} />
              )}
            </div>
          </Question>
        ))}

        {error && <Alert tone="critical">{error}</Alert>}
      </div>
    </Dialog>
  );
};

export default BackgroundDialog;
