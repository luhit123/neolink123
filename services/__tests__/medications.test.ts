import { describe, expect, it } from 'vitest';
import type { Medication } from '../../types';
import { chartAlerts, checkDose, dayOfTherapy, latestWeight, parseDose } from '../medications/doseCheck';
import { lookupDrug, normalizeFrequency } from '../medications/formulary';
import { extractOrdersOnDevice, redactText, validateAIOrders, wordsToDigits } from '../medications/orderExtraction';
import { applyProposals, reconcileOrders } from '../medications/reconcile';
import { pendingNoteOrders, planText } from '../medications/noteOrders';

const NEWBORN = { weightKg: 1.4, newborn: true };
const byDrug = (orders: ReturnType<typeof extractOrdersOnDevice>) => Object.fromEntries(orders.map((o) => [o.drugId ?? o.drugName, o]));

describe('formulary', () => {
  it('finds drugs by the names they are written and spoken as', () => {
    expect(lookupDrug('Inj. Amikacin')?.id).toBe('amikacin');
    expect(lookupDrug('frusemide')?.id).toBe('furosemide');
    expect(lookupDrug('Curosurf')?.id).toBe('poractant');
    expect(lookupDrug('Liposomal amphotericin B')?.id).toBe('liposomal-amphotericin');
    expect(lookupDrug('Double Surface Phototherapy')?.id).toBe('phototherapy-double');
    expect(lookupDrug('Cefoperazone')).toBeUndefined();
  });

  it('reads frequencies however they are written', () => {
    expect(normalizeFrequency('BD')).toBe('q12h');
    expect(normalizeFrequency('8 hourly')).toBe('q8h');
    expect(normalizeFrequency('Q 6 H')).toBe('q6h');
    expect(normalizeFrequency('once daily')).toBe('q24h');
    expect(normalizeFrequency('stat')).toBe('STAT');
  });
});

describe('dose checks', () => {
  it('parses doses with units, per kg and per time', () => {
    expect(parseDose('50 mg/kg')).toEqual({ value: 50, unit: 'mg', perKg: true, per: 'dose' });
    expect(parseDose('10 mcg/kg/min')).toEqual({ value: 10, unit: 'mcg', perKg: true, per: 'min' });
    expect(parseDose('15 ml per kg')).toEqual({ value: 15, unit: 'mL', perKg: true, per: 'dose' });
    expect(parseDose('60 mL/kg/day')).toEqual({ value: 60, unit: 'mL', perKg: true, per: 'day' });
    expect(parseDose('75mg')).toEqual({ value: 75, unit: 'mg', perKg: false, per: 'dose' });
    expect(parseDose('As prescribed')).toBeNull();
  });

  it('accepts a usual dose and works out the amount for the baby', () => {
    const c = checkDose({ name: 'Ampicillin', dose: '50 mg/kg', route: 'IV', frequency: 'q12h' }, NEWBORN);
    expect(c.status).toBe('ok');
    expect(c.forBaby).toBe('70 mg per dose for 1.4 kg');
  });

  it('checks a dose written in mg against the per-kg range using the weight', () => {
    expect(checkDose({ name: 'Gentamicin', dose: '7 mg', route: 'IV' }, NEWBORN).status).toBe('ok'); // 5 mg/kg
    expect(checkDose({ name: 'Gentamicin', dose: '70 mg', route: 'IV' }, NEWBORN).status).toBe('very-high'); // 10x slip
  });

  it('flags a tenfold slip and a mg-for-mcg slip', () => {
    const tenfold = checkDose({ name: 'Caffeine citrate', dose: '200 mg/kg' }, NEWBORN);
    expect(tenfold.status).toBe('very-high');
    expect(tenfold.message).toMatch(/times above/);
    expect(checkDose({ name: 'Dopamine', dose: '10 mg/kg/min' }, NEWBORN).status).toBe('very-high');
    expect(checkDose({ name: 'Dopamine', dose: '10 mcg/kg/min' }, NEWBORN).status).toBe('ok');
  });

  it('uses the route-specific range and leaves non-newborns unchecked', () => {
    expect(checkDose({ name: 'Furosemide', dose: '3 mg/kg', route: 'PO' }, NEWBORN).status).toBe('ok');
    expect(checkDose({ name: 'Furosemide', dose: '3 mg/kg', route: 'IV' }, NEWBORN).status).toBe('high');
    expect(checkDose({ name: 'Ampicillin', dose: '500 mg/kg' }, { weightKg: 20, newborn: false }).status).toBe('unchecked');
  });

  it('converts per-day doses with the frequency', () => {
    // 200 mg/kg/day given every 8 h = 67 mg/kg/dose: inside 25–100.
    expect(checkDose({ name: 'Ampicillin', dose: '200 mg/kg/day', frequency: 'q8h' }, NEWBORN).status).toBe('ok');
  });

  it('takes the latest recorded weight', () => {
    const w = latestWeight({
      birthWeight: 1.2,
      progressNotes: [
        { date: '2026-12-01T08:00:00Z', vitals: { weight: '1250 g' } },
        { date: '2026-12-04T08:00:00Z', vitals: { weight: '1.31 kg' } },
      ],
    } as never);
    expect(w?.kg).toBeCloseTo(1.31);
    expect(latestWeight({ birthWeight: 2.1 } as never)?.source).toBe('birth weight');
  });
});

describe('chart alerts', () => {
  const NOW = Date.parse('2026-12-06T12:00:00Z');
  const med = (name: string, dose: string, extra: Partial<Medication> = {}): Medication =>
    ({ name, dose, route: 'IV', frequency: 'q12h', startDate: '2026-12-06T08:00:00Z', isActive: true, ...extra });

  it('warns about ceftriaxone with calcium and aminoglycoside combinations', () => {
    const ids = chartAlerts([
      med('Ceftriaxone', '50 mg/kg', { frequency: 'q24h' }),
      med('Calcium gluconate 10%', '2 mL/kg', { frequency: 'q6h' }),
      med('Amikacin', '15 mg/kg', { frequency: 'q24h' }),
      med('Vancomycin', '15 mg/kg'),
    ], { newborn: true, weightKg: 1.4, now: NOW }).map((a) => a.id);
    expect(ids[0]).toBe('ceftriaxone-calcium');
    expect(ids).toContain('amino-vanco');
  });

  it('asks for the 48-hour antibiotic review from day 3', () => {
    const a = chartAlerts([med('Ampicillin', '50 mg/kg', { startDate: '2026-12-04T06:00:00Z' })], { newborn: true, weightKg: 1.4, now: NOW });
    expect(a.find((x) => x.id === 'antibiotic-review')?.title).toBe('Antibiotics on day 3: review');
    expect(dayOfTherapy(med('X', '1 mg', { startDate: '2026-12-06T01:00:00Z' }), NOW)).toBe(1);
  });

  it('flags duplicates, out-of-range doses and missing details', () => {
    const ids = chartAlerts([
      med('Gentamicin', '5 mg/kg', { frequency: 'q24h' }),
      med('Inj Gentamicin', '4 mg/kg', { frequency: 'q24h' }),
      med('Phenobarbitone', '200 mg/kg', { frequency: 'STAT' }),
      med('Zinc', '', { frequency: undefined }),
    ], { newborn: true, weightKg: 1.4, now: NOW }).map((a) => a.id);
    expect(ids).toEqual(expect.arrayContaining(['duplicate-gentamicin', 'dose-range', 'missing-details']));
  });
});

describe('reading orders on the device', () => {
  it('turns spoken numbers into digits', () => {
    expect(wordsToDigits('fifty milligrams per kilo twelve hourly')).toBe('50 milligrams per kilo 12 hourly');
    expect(wordsToDigits('zero point five mg')).toBe('0.5 mg');
    expect(wordsToDigits('one hundred and twenty ml')).toBe('120 ml');
  });

  it('reads a dictated start, stop and change in one go', () => {
    const o = byDrug(extractOrdersOnDevice(
      'Stop amikacin and start meropenem 20 mg per kg IV eight hourly. Increase dopamine from 5 to 10 mcg per kg per minute.',
    ));
    expect(o.amikacin.action).toBe('stop');
    expect(o.meropenem).toMatchObject({ action: 'start', dose: '20 mg/kg', route: 'IV', frequency: 'q8h', confidence: 'high' });
    expect(o.dopamine).toMatchObject({ action: 'change', dose: '10 mcg/kg/min', frequency: 'Continuous' });
  });

  it('carries the verb across "and", and reads spoken numbers', () => {
    const o = byDrug(extractOrdersOnDevice('Start ampicillin fifty mg per kg IV twelve hourly and gentamicin four mg per kg IV every 24 hours'));
    expect(o.ampicillin).toMatchObject({ action: 'start', dose: '50 mg/kg', frequency: 'q12h' });
    expect(o.gentamicin).toMatchObject({ action: 'start', dose: '4 mg/kg', route: 'IV', frequency: 'q24h', confidence: 'high' });
  });

  it('reads a written plan with Inj. prefixes, treatments and stops', () => {
    const o = byDrug(extractOrdersOnDevice([
      'PLAN:',
      '- Inj. Cefotaxime 50 mg/kg i.v. q12h',
      '- Caffeine citrate 5 mg/kg PO OD',
      '- IV fluids at 80 ml/kg/day',
      '- Give PRBC 15 ml/kg over 3 hours',
      '- Start double surface phototherapy',
      '- Inj. Gentamicin stopped',
      '- Inj Cefoperazone 50 mg/kg IV q12h',
    ].join('\n')));
    expect(o.cefotaxime).toMatchObject({ dose: '50 mg/kg', route: 'IV', frequency: 'q12h' });
    expect(o.caffeine).toMatchObject({ dose: '5 mg/kg', route: 'PO', frequency: 'q24h' });
    expect(o['iv-fluids']).toMatchObject({ dose: '80 mL/kg/day', route: 'IV', frequency: 'Continuous' });
    expect(o.prbc).toMatchObject({ action: 'start', dose: '15 mL/kg', frequency: 'STAT' });
    expect(o['phototherapy-double']).toMatchObject({ action: 'start', frequency: 'Continuous' });
    expect(o.gentamicin.action).toBe('stop');
    expect(o.Cefoperazone).toMatchObject({ confidence: 'low', dose: '50 mg/kg' });
  });

  it('ends a sentence after a number, and quotes the words each order came from', () => {
    const o = byDrug(extractOrdersOnDevice('Plan: stop ampicillin and gentamicin. Increase caffeine to 10. Give PRBC 15 ml per kg over 3 hours.'));
    expect(o.caffeine).toMatchObject({ action: 'change', doseNumber: 10, evidence: 'Increase caffeine to 10' });
    expect(o.prbc).toMatchObject({ action: 'start', dose: '15 mL/kg' });
    expect(o.ampicillin.evidence).toBe('stop ampicillin');
    expect(o.gentamicin).toMatchObject({ action: 'stop', evidence: 'stop ampicillin and gentamicin' });
  });

  it('ignores drugs that are negated', () => {
    const names = extractOrdersOnDevice('No antibiotics needed. Not on caffeine. Ceftriaxone not given.').map((o) => o.drugId);
    expect(names).toEqual([]);
  });

  it('marks a start without a dose for review', () => {
    const [o] = extractOrdersOnDevice('Start vancomycin');
    expect(o).toMatchObject({ drugId: 'vancomycin', action: 'start', confidence: 'medium', caveat: 'No dose was said.' });
  });
});

describe('checking AI orders against the text', () => {
  const text = 'Plan: stop amikacin. Start meropenem 20 mg/kg IV q8h for culture-positive sepsis.';

  it('keeps orders found in the text and drops invented ones', () => {
    const { orders, dropped } = validateAIOrders([
      { drug: 'Meropenem', action: 'start', dose: '20 mg/kg', route: 'IV', frequency: 'q8h', indication: 'sepsis', evidence: 'Start meropenem 20 mg/kg IV q8h' },
      { drug: 'Amikacin', action: 'stop', evidence: 'stop amikacin' },
      { drug: 'Vancomycin', action: 'start', dose: '15 mg/kg', evidence: 'start vancomycin 15 mg/kg' },
    ], text);
    expect(dropped).toBe(1);
    expect(orders.map((o) => o.drugId)).toEqual(['meropenem', 'amikacin']);
    expect(orders[0]).toMatchObject({ confidence: 'high', indication: 'sepsis' });
  });

  it('clears a dose whose number is not in the text', () => {
    const { orders } = validateAIOrders([{ drug: 'Meropenem', action: 'start', dose: '40 mg/kg', evidence: 'Start meropenem 20 mg/kg IV q8h' }], text);
    expect(orders[0].dose).toBeUndefined();
    expect(orders[0].caveat).toMatch(/enter it/);
  });

  it('blanks names before text leaves the device', () => {
    expect(redactText('Baby of Anjali Baruah: start ampicillin', ['Anjali', 'Baruah'])).toBe('Baby of [name] [name]: start ampicillin');
  });
});

describe('reconciling with the chart', () => {
  const chart: Medication[] = [
    { name: 'Amikacin', dose: '15 mg/kg', route: 'IV', frequency: 'q24h', isActive: true, startDate: '2026-12-04T08:00:00Z' },
    { name: 'Dopamine', dose: '5 mcg/kg/min', route: 'IV', frequency: 'Continuous', isActive: true, startDate: '2026-12-05T08:00:00Z' },
    { name: 'Caffeine citrate', dose: '5 mg/kg', route: 'PO', frequency: 'q24h', isActive: true },
  ];

  it('proposes start, change, stop and leaves charted drugs alone', () => {
    const orders = extractOrdersOnDevice('Stop amikacin. Start meropenem 20 mg/kg IV q8h. Dopamine increased to 10. Continue caffeine 5 mg/kg PO OD. Stop vancomycin.');
    const p = Object.fromEntries(reconcileOrders(orders, chart).map((x) => [x.order.drugId, x]));
    expect(p.amikacin).toMatchObject({ kind: 'stop', existingIndex: 0, selected: true });
    expect(p.meropenem).toMatchObject({ kind: 'start', selected: true });
    expect(p.dopamine).toMatchObject({ kind: 'change', changes: ['Dose 5 mcg/kg/min → 10 mcg/kg/min'] });
    expect(p.caffeine).toMatchObject({ kind: 'already', selected: false });
    expect(p.vancomycin).toMatchObject({ kind: 'not-on-chart', selected: false });
  });

  it('applies only the ticked proposals, with an audit trail', () => {
    const orders = extractOrdersOnDevice('Stop amikacin. Start meropenem 20 mg/kg IV q8h. Dopamine increased to 10.');
    const proposals = reconcileOrders(orders, chart);
    const next = applyProposals(chart, proposals, 'Dr Test', 'voice', '2026-12-06T12:00:00Z');
    expect(next[0]).toMatchObject({ isActive: false, stoppedBy: 'Dr Test' });
    expect(next[1]).toMatchObject({ dose: '10 mcg/kg/min', startDate: '2026-12-05T08:00:00Z' });
    expect(next[1].history?.[0].change).toMatch(/dose 5 mcg\/kg\/min → 10 mcg\/kg\/min/);
    expect(next[3]).toMatchObject({ name: 'Meropenem', dose: '20 mg/kg', route: 'IV', frequency: 'q8h', source: 'voice', addedBy: 'Dr Test' });
    expect(next).toHaveLength(4);
  });
});

describe('orders in recent notes', () => {
  const now = Date.parse('2026-12-06T12:00:00Z');
  const standard = 'OBJECTIVE\nFeeds and fluids\nEBM 20 mL every 2 hours.\nRespiratory support\nCPAP PEEP 6.\n\nPLAN\n1. Sepsis: stop ampicillin. Start meropenem 20 mg/kg IV every 8 hours.\n\nAuthor: Dr Test\nWritten from voice dictation with AI assistance.';

  it('reads only the plan of a standard note', () => {
    expect(planText(standard)).toBe('1. Sepsis: stop ampicillin. Start meropenem 20 mg/kg IV every 8 hours.');
    expect(planText('Day 3. Plan: stop ampicillin.')).toBe('Day 3. Plan: stop ampicillin.');
    const r = pendingNoteOrders(
      { progressNotes: [{ date: '2026-12-06T10:00:00Z', note: standard }] } as never,
      [{ name: 'Ampicillin', dose: '50 mg/kg', route: 'IV', frequency: 'q12h', isActive: true }],
      '',
      now,
    );
    expect(r?.pending.map((p) => `${p.kind}:${p.order.drugId}`)).toEqual(['stop:ampicillin', 'start:meropenem']);
  });
});
