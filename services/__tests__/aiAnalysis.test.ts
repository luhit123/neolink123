import { describe, expect, it } from 'vitest';
import { rate, relativeRisk, reliabilityOf } from '../aiAnalysis/stats';
import { anemiaClass, deathAgeBand, threeDelays, seasonOf, DEFAULT_SETTINGS } from '../aiAnalysis/derive';
import { coreRates, deathsBySeason, facilityDeathRates } from '../aiAnalysis/metrics';
import { RISK_FACTORS, OUTCOME_BY_ID, RISK_FACTOR_BY_ID } from '../aiAnalysis/riskFactors';
import { analyseAllFactors, analyseFactor, dangerousCombinations, factorPrevalence, makeContext } from '../aiAnalysis/riskAnalysis';
import { generateSampleDataset } from '../aiAnalysis/sampleData';
import type { AnalysisCase } from '../aiAnalysis/types';
import { areaDrivers, areaRates } from '../aiAnalysis/areas';
import { gapsInsight, ratesInsight, zonesInsight } from '../aiAnalysis/insights';

// ---------------------------------------------------------------- statistics
describe('statistics', () => {
  it('rates per 1000 with a 95% range and reliability', () => {
    const r = rate(30, 1000);
    expect(r.value).toBe(30);
    expect(r.low!).toBeLessThan(30);
    expect(r.high!).toBeGreaterThan(30);
    expect(r.reliability).toBe('ok');
    expect(rate(2, 40).reliability).toBe('insufficient');
    expect(rate(5, 400).reliability).toBe('low');
    expect(rate(0, 0).value).toBeNull();
  });

  it('relative risk, attributable fraction and preventable events', () => {
    // 20/100 exposed vs 10/200 unexposed → RR 4; prevalence 1/3
    const r = relativeRisk(20, 100, 10, 200);
    expect(r.relativeRisk).toBeCloseTo(4, 5);
    expect(r.clearlyHigher).toBe(true);
    const p = 1 / 3;
    expect(r.attributableFraction).toBeCloseTo((p * 3) / (1 + p * 3), 5);
    expect(r.preventableEvents).toBeCloseTo(r.attributableFraction! * 30, 5);
    expect(reliabilityOf(3, 25)).toBe('insufficient');
  });
});

// ---------------------------------------------------------------- classifications
describe('classifications', () => {
  it('anemia classes with default and adjusted cut-offs', () => {
    expect(anemiaClass(11.2)).toBe('normal');
    expect(anemiaClass(10.4)).toBe('mild');
    expect(anemiaClass(8.0)).toBe('moderate');
    expect(anemiaClass(6.9)).toBe('severe');
    const stricter = { ...DEFAULT_SETTINGS, hb: { normalFrom: 12, mildFrom: 11, moderateFrom: 8 } };
    expect(anemiaClass(11.2, stricter)).toBe('mild');
    expect(anemiaClass(7.5, stricter)).toBe('severe');
  });

  it('age at death bands and seasons', () => {
    expect(deathAgeBand(5)).toBe('first-24h');
    expect(deathAgeBand(100)).toBe('first-week');
    expect(deathAgeBand(400)).toBe('first-month');
    expect(deathAgeBand(2000)).toBe('first-year');
    expect(seasonOf('2026-01-10T00:00:00Z')).toBe('winter');
    expect(seasonOf('2026-07-10T00:00:00Z')).toBe('monsoon');
  });

  it('three delays from the timed journey', () => {
    const c = {
      journey: {
        recognisedAt: '2026-01-01T00:00:00Z', decisionAt: '2026-01-01T02:00:00Z', // 120 min > 60 → delay 1
        visits: [{ facilityId: 'f', arrivedAt: '2026-01-01T03:00:00Z' }], // 60 min ≤ 120 → no delay 2
        firstTreatmentAt: '2026-01-01T03:45:00Z', // 45 min > 30 → delay 3
        transport: 'ambulance-108', facilitiesSkipped: 0, receivingFacilityInformed: true,
      },
    } as unknown as AnalysisCase;
    const d = threeDelays(c)!;
    expect(d).toMatchObject({ deciding: true, reaching: false, receivingCare: true });
    expect(d.minutes).toEqual({ deciding: 120, reaching: 60, receivingCare: 45 });
  });
});

// ---------------------------------------------------------------- core rates
describe('core rates', () => {
  const born = (outcome: AnalysisCase['outcome'], ageHours?: number): AnalysisCase => ({
    id: Math.random().toString(), dataset: 'sample', reportingInstitutionId: 'x', pregnancyId: 'p', stateId: 's',
    districtId: 'd', blockId: 'b', villageId: 'v', status: 'delivered', outcome,
    mother: { hb: [], anemiaTreatment: [] } as never,
    delivery: { birthAt: '2026-01-01T00:00:00Z', gestationalWeeks: 38, birthWeightG: 3000 } as never,
    death: ageHours === undefined ? undefined : { diedAt: '2026-01-02T00:00:00Z', ageHours } as never,
    createdAt: '', updatedAt: '',
  });

  it('NMR, ENMR, IMR, SBR, PMR and the first-24-hour share', () => {
    const cases = [
      ...Array.from({ length: 96 }, () => born('alive')),
      born('died', 10), born('died', 100), born('died', 600), // neonatal: 3 (2 early, 1 in 24h)
      born('died', 2000), // post-neonatal
      born('stillbirth'), born('stillbirth'),
    ];
    const r = coreRates(cases);
    expect(r.liveBirths).toBe(100);
    expect(r.totalBirths).toBe(102);
    expect(r.nmr.value).toBe(30);
    expect(r.enmr.value).toBe(20);
    expect(r.imr.value).toBe(40);
    expect(r.sbr.value).toBeCloseTo((2 / 102) * 1000, 5);
    expect(r.pmr.value).toBeCloseTo((4 / 102) * 1000, 5);
    expect(r.first24hShare.value).toBeCloseTo(100 / 3, 5);
  });
});

// ---------------------------------------------------------------- all risk factors
describe('risk factor list', () => {
  it('covers every domain with ~60 factors, each with a definition, action and who acts', () => {
    expect(RISK_FACTORS.length).toBeGreaterThanOrEqual(60);
    expect(new Set(RISK_FACTORS.map((f) => f.id)).size).toBe(RISK_FACTORS.length);
    for (const f of RISK_FACTORS) {
      expect(f.definition.length).toBeGreaterThan(10);
      expect(f.action.length).toBeGreaterThan(10);
      expect(f.actors.length).toBeGreaterThan(0);
    }
    const domains = new Set(RISK_FACTORS.map((f) => f.domain));
    for (const d of ['mother', 'pregnancy-care', 'maternal-illness', 'anemia', 'delivery', 'newborn', 'access-referral', 'facility-care', 'labs', 'season']) {
      expect(domains.has(d as never)).toBe(true);
    }
    // anemia is one group among many, not the focus
    expect(RISK_FACTORS.filter((f) => f.domain === 'anemia').length).toBeLessThan(RISK_FACTORS.length / 8);
  });
});

// ---------------------------------------------------------------- sample data
describe('sample data: built-in patterns are found by the analysis', () => {
  const ds = generateSampleDataset();
  const ctx = makeContext(ds.areas);
  const blocks = ds.areas.filter((a) => a.level === 'block');
  const blockByName = (name: string) => blocks.find((b) => b.name === name)!;
  const nmrOf = (blockName: string) => coreRates(ds.cases.filter((c) => c.blockId === blockByName(blockName).id)).nmr.value!;

  it('is deterministic and realistic in size', () => {
    expect(generateSampleDataset().cases.length).toBe(ds.cases.length);
    expect(ds.areas.filter((a) => a.level === 'district')).toHaveLength(3);
    const r = coreRates(ds.cases);
    expect(r.liveBirths).toBeGreaterThan(3500);
    expect(r.nmr.value!).toBeGreaterThan(15);
    expect(r.nmr.value!).toBeLessThan(60);
    expect(ds.cases.some((c) => c.status === 'antenatal')).toBe(true);
  });

  it('1. anemia hotspot: Char Block has far more moderate/severe anemia', () => {
    const rows = factorPrevalence(ds.cases, RISK_FACTOR_BY_ID['moderate-severe-anemia'], (c) => c.blockId, ctx);
    const char = rows.find((r) => r.key === blockByName('Char Block').id)!.share.value!;
    const others = rows.filter((r) => r.key !== blockByName('Char Block').id).map((r) => r.share.value!);
    expect(char).toBeGreaterThan(1.8 * (others.reduce((s, v) => s + v, 0) / others.length));
  });

  it('2. remote block: Hill Block has long travel times, more reaching delays and more deaths', () => {
    const hill = blockByName('Hill Block');
    const villages = ds.areas.filter((a) => a.level === 'village' && a.blockId === hill.id);
    expect(Math.min(...villages.map((v) => v.travelTimeToSncuMin!))).toBeGreaterThanOrEqual(120);
    const reach = factorPrevalence(ds.cases.filter((c) => c.journey), RISK_FACTOR_BY_ID['delay-reaching'], (c) => c.blockId, ctx);
    const hillShare = reach.find((r) => r.key === hill.id)!.share.value!;
    expect(hillShare).toBeGreaterThan(Math.max(...reach.filter((r) => r.key !== hill.id).map((r) => r.share.value!)));
    expect(nmrOf('Hill Block')).toBeGreaterThan(2 * Math.max(nmrOf('Kalapani Sadar'), nmrOf('Borjuri Sadar')));
  });

  it('3. winter: deaths from cold rise in December–February', () => {
    const cold = deathsBySeason(ds.cases, 'hypothermia');
    const otherAvg = (cold['pre-monsoon'] + cold.monsoon + cold['post-monsoon']) / 3;
    expect(cold.winter).toBeGreaterThan(2 * otherAvg);
  });

  it('4. overcrowded unit: Dighalbari SNCU has the highest death rate', () => {
    const rates = facilityDeathRates(ds.cases, ds.facilities);
    expect(rates[0].facility.name).toBe('Dighalbari District Hospital');
  });

  it('every factor is analysed, and the main drivers come out clearly', () => {
    const all = analyseAllFactors(ds.cases, OUTCOME_BY_ID['neonatal-death'], ctx);
    expect(all.length).toBe(RISK_FACTORS.length);
    expect(all.filter((r) => r.exposed.n > 0).length).toBeGreaterThanOrEqual(58);
    for (const id of ['preterm', 'low-birth-weight', 'arrived-cold', 'long-travel-to-sncu', 'fewer-than-4-anc', 'home-birth', 'no-warmth-care', 'low-apgar']) {
      expect(analyseFactor(ds.cases, RISK_FACTOR_BY_ID[id], OUTCOME_BY_ID['neonatal-death'], ctx).clearlyHigher).toBe(true);
    }
  });

  it('finds dangerous combinations without pairing near-duplicates', () => {
    const combos = dangerousCombinations(ds.cases, OUTCOME_BY_ID['neonatal-death'], ctx);
    expect(combos.length).toBeGreaterThan(0);
    expect(combos.some((c) => [c.a.id, c.b.id].sort().join() === 'preterm,very-preterm')).toBe(false);
  });

  it('keeps cases de-identified: names exist only in the identities list', () => {
    const someName = ds.identities[0].motherName;
    expect(JSON.stringify(ds.cases)).not.toContain(someName);
    expect(ds.identities.length).toBe(ds.cases.length);
  });

  it('area view: names the worst blocks and gives reasons from different risk groups', () => {
    const linked = analyseAllFactors(ds.cases, OUTCOME_BY_ID['neonatal-death'], ctx).filter((f) => f.clearlyHigher);
    const zones = areaRates(ds.cases, ds.areas, 'block');
    expect(['Char Block', 'Hill Block']).toContain(zones[0].area.name);
    expect(['Char Block', 'Hill Block']).toContain(zones[1].area.name);
    expect(zones[0].vsRest.clearlyHigher).toBe(true);

    const char = areaDrivers(ds.cases, blockByName('Char Block').id, 'block', linked, ctx);
    expect(char.map((d) => d.factor.id)).toContain('moderate-severe-anemia');
    expect(new Set(char.map((d) => d.factor.domain)).size).toBe(char.length);
    const hill = areaDrivers(ds.cases, blockByName('Hill Block').id, 'block', linked, ctx);
    expect(hill.some((d) => d.factor.domain === 'access-referral')).toBe(true);
  });

  it('writes a plain-language note with numbers, action and who acts', () => {
    const r = coreRates(ds.cases);
    const note = ratesInsight(r, 'Oct 2024 – Sep 2026');
    expect(note.what).toContain(`${r.neonatalDeaths} died`);
    expect(note.basis).toContain('births');
    const linked = analyseAllFactors(ds.cases, OUTCOME_BY_ID['neonatal-death'], ctx).filter((f) => f.clearlyHigher);
    const gaps = gapsInsight(linked, RISK_FACTORS.length, 'Newborn death')!;
    expect(gaps.what).toContain(`All ${RISK_FACTORS.length} risk factors`);
    expect(gaps.caution).toMatch(/not proven causes/);
    const zones = areaRates(ds.cases, ds.areas, 'block');
    const z = zonesInsight(zones, areaDrivers(ds.cases, zones[0].area.id, 'block', linked, ctx), 'Block')!;
    expect(z.what).toContain(zones[0].area.name);
    expect(z.what).toContain('SNCU'); // acronyms are kept
    expect(z.who.length).toBeGreaterThan(3);
  });
});
