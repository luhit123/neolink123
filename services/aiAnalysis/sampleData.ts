/**
 * TEST DATA ONLY: not used by the app (AI Analysis shows real NeoLink patients).
 * The automated tests use it to check that the analysis finds known patterns.
 *
 * Three fictional districts, ~3,300 births over 24 months.
 *
 * Outcomes come from a risk model in which every risk factor plays a part, so the
 * analysis can rediscover each one. Patterns deliberately built in (and checked by
 * tests) so the charts can be verified:
 *   1. Anemia hotspot     — Char Block (Dighalbari): low IFA intake, low Hb.
 *   2. Remote block       — Hill Block (Kalapani): 2–4 h to the SNCU, seasonal
 *                           roads, few ambulances → long delays, babies arrive cold.
 *   3. Winter cold deaths — Dec–Feb: more hypothermia deaths, worse at home births.
 *   4. Overcrowded unit   — Dighalbari District Hospital SNCU: >100% occupancy,
 *                           6–8 babies per nurse, slower antibiotics.
 *
 * Deterministic (seeded), so every chart shows the same numbers on every load.
 * All names and places are fictional.
 */
import type {
  AnalysisCase, Area, CaseIdentity, CauseOfDeath, DeliveryDetails, Facility, FacilityLevel,
  HbReading, MotherDetails, ReferralJourney, UnitStay, DeathDetails, Transport, Attendant, PlaceOfBirth,
} from './types';

export interface SampleDataset {
  areas: Area[];
  facilities: Facility[];
  cases: AnalysisCase[];
  identities: CaseIdentity[];
  /** Period covered (ISO dates). */
  from: string;
  to: string;
}

// ============================================================================
// Seeded randomness
// ============================================================================

const mulberry32 = (seed: number) => () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

class Rng {
  private next: () => number;
  constructor(seed: number) { this.next = mulberry32(seed); }
  u() { return this.next(); }
  chance(p: number) { return this.next() < p; }
  between(a: number, b: number) { return a + (b - a) * this.next(); }
  int(a: number, b: number) { return Math.floor(this.between(a, b + 1)); }
  normal(mean: number, sd: number) {
    const u1 = Math.max(this.next(), 1e-12);
    const u2 = this.next();
    return mean + sd * Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  }
  pick<T>(items: T[]): T { return items[Math.floor(this.next() * items.length)]; }
  weighted<T extends string>(weights: Partial<Record<T, number>>): T {
    const entries = Object.entries(weights) as [T, number][];
    const total = entries.reduce((s, [, w]) => s + w, 0);
    let r = this.next() * total;
    for (const [k, w] of entries) { r -= w; if (r <= 0) return k; }
    return entries[entries.length - 1][0];
  }
}

const logistic = (x: number) => 1 / (1 + Math.exp(-x));
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const round1 = (v: number) => Math.round(v * 10) / 10;
const addMinutes = (iso: string, min: number) => new Date(Date.parse(iso) + min * 60000).toISOString();

// ============================================================================
// Geography and facilities
// ============================================================================

type BlockKind = 'sadar' | 'normal' | 'remote' | 'anemia-hotspot';

interface BlockSpec { name: string; kind: BlockKind; dLat: number; dLng: number }
interface DistrictSpec { id: string; name: string; lat: number; lng: number; overcrowdedSncu: boolean; blocks: BlockSpec[] }

const DISTRICTS: DistrictSpec[] = [
  { id: 'kalapani', name: 'Kalapani', lat: 26.95, lng: 94.1, overcrowdedSncu: false, blocks: [
    { name: 'Kalapani Sadar', kind: 'sadar', dLat: 0, dLng: 0 },
    { name: 'Hill Block', kind: 'remote', dLat: 0.55, dLng: 0.45 },
    { name: 'Riverside Block', kind: 'normal', dLat: -0.25, dLng: -0.3 },
  ] },
  { id: 'dighalbari', name: 'Dighalbari', lat: 26.3, lng: 91.0, overcrowdedSncu: true, blocks: [
    { name: 'Dighalbari Sadar', kind: 'sadar', dLat: 0, dLng: 0 },
    { name: 'Char Block', kind: 'anemia-hotspot', dLat: 0.2, dLng: -0.35 },
    { name: 'Tea Garden Block', kind: 'normal', dLat: -0.3, dLng: 0.3 },
  ] },
  { id: 'borjuri', name: 'Borjuri', lat: 26.65, lng: 92.75, overcrowdedSncu: false, blocks: [
    { name: 'Borjuri Sadar', kind: 'sadar', dLat: 0, dLng: 0 },
    { name: 'North Block', kind: 'normal', dLat: 0.3, dLng: 0.2 },
    { name: 'South Block', kind: 'normal', dLat: -0.3, dLng: -0.15 },
  ] },
];

const VILLAGE_NAMES = ['Ahatguri', 'Bamunpara', 'Chakhola', 'Dolabari', 'Gahorigaon', 'Jamuguri', 'Kathalbari', 'Laukhowa',
  'Moinapara', 'Nalbari Gaon', 'Pubthoria', 'Rongpur', 'Sialmari', 'Tamulbari', 'Uriamghat', 'Bhelaguri', 'Dhekiajuli',
  'Garumara', 'Hatisal', 'Kordoiguri', 'Lalpul', 'Mohkhuti', 'Naharbari', 'Pathorighat'];

const STATE_ID = 'sample-state';

/** Typical travel time (min) from a village to the district SNCU, by block kind. */
const travelRange: Record<BlockKind, [number, number]> = {
  sadar: [10, 40], normal: [40, 95], 'anemia-hotspot': [55, 100], remote: [120, 240],
};

// ============================================================================
// People
// ============================================================================

const FIRST = ['Anjali', 'Rina', 'Mousumi', 'Bornali', 'Jyoti', 'Rupali', 'Nilima', 'Gitanjali', 'Priyanka', 'Rekha',
  'Mamoni', 'Pallavi', 'Dipika', 'Sunita', 'Mridula', 'Rashmi', 'Hasina', 'Rumi', 'Jonali', 'Kabita', 'Lakhi', 'Puja'];
const LAST = ['Das', 'Bora', 'Gogoi', 'Saikia', 'Kalita', 'Deka', 'Nath', 'Ali', 'Begum', 'Barman', 'Rabha', 'Munda',
  'Tanti', 'Ahmed', 'Hazarika', 'Baruah', 'Khatun', 'Boro', 'Sonowal', 'Tirkey'];

// ============================================================================
// Generator
// ============================================================================

export const SAMPLE_PERIOD = { from: '2024-10-01T00:00:00.000Z', to: '2026-09-30T23:59:59.000Z' };

export const generateSampleDataset = (seed = 20261015): SampleDataset => {
  const rng = new Rng(seed);
  const areas: Area[] = [];
  const facilities: Facility[] = [];
  const cases: AnalysisCase[] = [];
  const identities: CaseIdentity[] = [];
  const now = new Date('2026-10-15T00:00:00.000Z').toISOString();

  areas.push({ id: STATE_ID, dataset: 'sample', level: 'state', name: 'Sample State', parentId: null,
    stateId: STATE_ID, districtId: null, blockId: null, lat: 26.5, lng: 92.5 });

  interface VillageInfo { area: Area; kind: BlockKind; district: DistrictSpec; blockId: string; chc: Facility; phc: Facility; sncu: Facility }
  const villages: VillageInfo[] = [];
  let villageNameIdx = 0;

  for (const dist of DISTRICTS) {
    const districtId = `sample-${dist.id}`;
    areas.push({ id: districtId, dataset: 'sample', level: 'district', name: dist.name, parentId: STATE_ID,
      stateId: STATE_ID, districtId, blockId: null, lat: dist.lat, lng: dist.lng, population: 900000 });

    const dh: Facility = {
      id: `${districtId}-dh`, dataset: 'sample', name: `${dist.name} District Hospital`, level: 'DH',
      areaId: districtId, districtId, blockId: null, lat: dist.lat, lng: dist.lng,
      hasSNCU: true, hasNBSU: true, hasNICU: false, sncuFunctional: true,
      newbornBeds: dist.overcrowdedSncu ? 12 : 20, radiantWarmers: dist.overcrowdedSncu ? 8 : 14,
      cpapMachines: dist.overcrowdedSncu ? 1 : 4, ventilators: dist.overcrowdedSncu ? 0 : 1,
      nursesPerShift: dist.overcrowdedSncu ? 2 : 5, doctorsPerShift: dist.overcrowdedSncu ? 1 : 2,
    };
    facilities.push(dh);

    dist.blocks.forEach((block, bi) => {
      const blockId = `${districtId}-b${bi + 1}`;
      const bLat = dist.lat + block.dLat;
      const bLng = dist.lng + block.dLng;
      areas.push({ id: blockId, dataset: 'sample', level: 'block', name: block.name, parentId: districtId,
        stateId: STATE_ID, districtId, blockId, lat: bLat, lng: bLng, population: 300000,
        remoteness: block.kind === 'remote' ? 'hard-to-reach' : block.kind === 'sadar' ? 'urban' : 'rural',
        roadAccess: block.kind === 'remote' ? 'seasonal' : 'all-weather' });

      const chc: Facility = {
        id: `${blockId}-chc`, dataset: 'sample', name: `${block.name} CHC`, level: 'CHC', areaId: blockId, districtId, blockId,
        lat: bLat + 0.01, lng: bLng + 0.01, hasSNCU: false, hasNBSU: block.kind !== 'remote', hasNICU: false, sncuFunctional: false,
        newbornBeds: 4, radiantWarmers: block.kind === 'remote' ? 1 : 3, cpapMachines: 0, ventilators: 0,
        nursesPerShift: block.kind === 'remote' ? 1 : 2, doctorsPerShift: 1,
      };
      facilities.push(chc);

      for (let p = 0; p < 2; p++) {
        const phcAreaId = `${blockId}-phc${p + 1}`;
        const pLat = bLat + rng.between(-0.12, 0.12);
        const pLng = bLng + rng.between(-0.12, 0.12);
        areas.push({ id: phcAreaId, dataset: 'sample', level: 'phc', name: `${block.name.split(' ')[0]} PHC ${p + 1}`,
          parentId: blockId, stateId: STATE_ID, districtId, blockId, lat: pLat, lng: pLng });
        const phc: Facility = {
          id: `${phcAreaId}-fac`, dataset: 'sample', name: `${block.name.split(' ')[0]} PHC ${p + 1}`, level: 'PHC',
          areaId: phcAreaId, districtId, blockId, lat: pLat, lng: pLng,
          hasSNCU: false, hasNBSU: false, hasNICU: false, sncuFunctional: false,
          newbornBeds: 0, radiantWarmers: 1, cpapMachines: 0, ventilators: 0, nursesPerShift: 1, doctorsPerShift: 1,
        };
        facilities.push(phc);

        for (let s = 0; s < 2; s++) {
          const scId = `${phcAreaId}-sc${s + 1}`;
          const sLat = pLat + rng.between(-0.06, 0.06);
          const sLng = pLng + rng.between(-0.06, 0.06);
          areas.push({ id: scId, dataset: 'sample', level: 'subcentre', name: `Sub-centre ${p + 1}${String.fromCharCode(65 + s)}`,
            parentId: phcAreaId, stateId: STATE_ID, districtId, blockId, lat: sLat, lng: sLng });
          for (let v = 0; v < 2; v++) {
            const villageId = `${scId}-v${v + 1}`;
            const [tLo, tHi] = travelRange[block.kind];
            const travel = Math.round(rng.between(tLo, tHi));
            const name = `${VILLAGE_NAMES[villageNameIdx % VILLAGE_NAMES.length]}${villageNameIdx >= VILLAGE_NAMES.length ? ` ${Math.floor(villageNameIdx / VILLAGE_NAMES.length) + 1}` : ''}`;
            villageNameIdx++;
            const village: Area = {
              id: villageId, dataset: 'sample', level: 'village', name, parentId: scId,
              stateId: STATE_ID, districtId, blockId,
              lat: sLat + rng.between(-0.03, 0.03), lng: sLng + rng.between(-0.03, 0.03),
              population: rng.int(1500, 4500),
              roadAccess: block.kind === 'remote' ? (rng.chance(0.6) ? 'seasonal' : 'poor') : block.kind === 'anemia-hotspot' && rng.chance(0.4) ? 'seasonal' : 'all-weather',
              remoteness: block.kind === 'remote' ? 'hard-to-reach' : block.kind === 'sadar' ? 'urban' : rng.chance(0.3) ? 'remote' : 'rural',
              distanceToReferralKm: Math.round(travel * 0.35),
              distanceToSncuKm: Math.round(travel * (block.kind === 'remote' ? 0.45 : 0.6)),
              travelTimeToSncuMin: travel,
              nearestSncuFacilityId: dh.id,
            };
            areas.push(village);
            villages.push({ area: village, kind: block.kind, district: dist, blockId, chc, phc, sncu: dh });
          }
        }
      }
    });
  }

  // ---------------------------------------------------------------- births
  const start = Date.parse(SAMPLE_PERIOD.from);
  const end = Date.parse(SAMPLE_PERIOD.to);
  const months = 24;
  let caseNo = 0;

  const makeIdentity = (caseId: string, reportingInstitutionId: string, village: Area): CaseIdentity => {
    const mother = `${rng.pick(FIRST)} ${rng.pick(LAST)}`;
    return {
      caseId, dataset: 'sample', reportingInstitutionId, motherName: mother, babyName: `Baby of ${mother}`,
      phone: `9${rng.int(100000000, 999999999)}`, address: `${village.name} (sample)`,
    };
  };

  const makeMother = (v: VillageInfo, kind: BlockKind): MotherDetails => {
    const hotspot = kind === 'anemia-hotspot';
    const remote = kind === 'remote';
    const ageYears = rng.chance(0.06) ? rng.int(35, 43) : Math.round(clamp(rng.normal(hotspot ? 22.5 : 24, 4.4), 15, 34));
    const gravida = 1 + Math.min(7, Math.floor(-Math.log(Math.max(rng.u(), 1e-9)) * (hotspot || remote ? 1.6 : 1.1)));
    const birthIntervalMonths = gravida > 1 ? Math.round(clamp(rng.normal(hotspot ? 22 : 30, 11), 9, 96)) : null;
    const education = rng.weighted({ none: hotspot ? 30 : remote ? 22 : 12, primary: 30, secondary: 46, higher: hotspot ? 4 : 12 });
    const economicStatus = rng.chance(hotspot || remote ? 0.65 : 0.4) ? 'BPL' : 'APL';
    const ancVisits = clamp(Math.round(rng.normal(remote ? 2.6 : hotspot ? 3.0 : 4.3, 1.6)), 0, 9);
    const firstAncWeek = ancVisits === 0 ? null : Math.round(clamp(rng.normal(remote ? 17 : 12, 5), 5, 34));
    const ifaTabletsConsumed = ancVisits === 0 ? rng.int(0, 30)
      : Math.round(clamp(rng.normal(hotspot ? 70 : 145, hotspot ? 45 : 50), 0, 200));
    const systolic = Math.round(rng.normal(116, 12));
    const preEclampsia = rng.chance(0.04);
    const muacCm = round1(clamp(rng.normal(hotspot ? 22.4 : 24, 2.2), 17, 32));

    // Hb (g/dL) through pregnancy: low baseline in the hotspot; IFA ≥ 180 helps.
    const base = clamp(rng.normal(hotspot ? 9.7 : 11.1, hotspot ? 1.4 : 1.2), 4.5, 14.5);
    const t2 = base - 0.4 + rng.normal(0, 0.4);
    let t3 = t2 + (ifaTabletsConsumed >= 180 ? 0.7 : ifaTabletsConsumed >= 90 ? 0.1 : -0.4) + rng.normal(0, 0.4);
    const lowest = Math.min(base, t2, t3);
    const anemiaTreatment: MotherDetails['anemiaTreatment'] = [];
    if (ifaTabletsConsumed > 0) anemiaTreatment.push('oral-iron');
    if (lowest < 7) {
      if (rng.chance(hotspot ? 0.3 : 0.6)) { anemiaTreatment.push('iv-iron'); t3 += 1.6; }
      if (rng.chance(hotspot ? 0.1 : 0.2)) { anemiaTreatment.push('transfusion'); t3 += 1.4; }
    } else if (lowest < 9 && rng.chance(hotspot ? 0.15 : 0.35)) {
      anemiaTreatment.push('iv-iron'); t3 += 1.0;
    }
    const delivery = t3 + rng.normal(-0.2, 0.3);
    const hb: HbReading[] = [];
    if (rng.chance(remote ? 0.5 : 0.75)) hb.push({ at: 'T1', value: round1(clamp(base, 3.5, 15)) });
    if (rng.chance(0.8)) hb.push({ at: 'T2', value: round1(clamp(t2, 3.5, 15)) });
    if (rng.chance(0.75)) hb.push({ at: 'T3', value: round1(clamp(t3, 3.5, 15)) });
    if (rng.chance(0.85)) hb.push({ at: 'delivery', value: round1(clamp(delivery, 3.5, 15)) });

    return {
      ageYears, gravida, birthIntervalMonths, education, economicStatus, ancVisits, firstAncWeek, ifaTabletsConsumed,
      calciumGiven: ancVisits >= 2 && rng.chance(0.72), ttGiven: ancVisits >= 1 && rng.chance(0.92),
      systolicBp: preEclampsia ? Math.max(systolic, 145) : systolic,
      diastolicBp: Math.round(preEclampsia ? rng.normal(98, 6) : rng.normal(74, 9)),
      preEclampsia, diabetes: rng.chance(0.03), thyroidDisorder: rng.chance(0.04),
      malaria: rng.chance(remote ? 0.07 : 0.015), hiv: rng.chance(0.002), syphilis: rng.chance(0.006),
      uti: rng.chance(0.08), feverInLabour: rng.chance(0.04),
      previousStillbirth: gravida > 1 && rng.chance(0.06), previousNeonatalDeath: gravida > 1 && rng.chance(0.06),
      antenatalSteroids: 'not-indicated',
      heightCm: Math.round(clamp(rng.normal(152, 6), 135, 175)),
      weightKg: Math.round(clamp(rng.normal(52, 8), 35, 90)),
      muacCm, hb, anemiaTreatment,
    };
  };

  const totalPerMonthPerBlock = 19;
  const villagesByBlock = new Map<string, VillageInfo[]>();
  villages.forEach((v) => villagesByBlock.set(v.blockId, [...(villagesByBlock.get(v.blockId) ?? []), v]));

  for (let mIdx = 0; mIdx < months; mIdx++) {
    for (const [, blockVillages] of villagesByBlock) {
      const births = Math.max(0, Math.round(rng.normal(totalPerMonthPerBlock, 3)));
      for (let b = 0; b < births; b++) {
        const v = rng.pick(blockVillages);
        const birthTs = start + (mIdx + rng.u()) * ((end - start) / months);
        const isTwin = rng.chance(0.012);
        const mother = makeMother(v, v.kind);
        const pregnancyId = `sample-preg-${++caseNo}`;
        for (let t = 0; t < (isTwin ? 2 : 1); t++) {
          const built = buildBirth(rng, v, mother, new Date(birthTs + t * 15 * 60000).toISOString(), isTwin, pregnancyId);
          cases.push(built);
          identities.push(makeIdentity(built.id, built.reportingInstitutionId, v.area));
        }
      }
    }
  }

  // ------------------------------------------------------ ongoing pregnancies
  for (let i = 0; i < 240; i++) {
    const v = rng.pick(villages);
    const mother = makeMother(v, v.kind);
    // Only readings up to the current trimester are known.
    const weeks = rng.int(14, 38);
    mother.hb = mother.hb.filter((r) => r.at === 'T1' || (r.at === 'T2' && weeks >= 14) || (r.at === 'T3' && weeks >= 28));
    const edd = new Date(Date.parse(now) + (40 - weeks) * 7 * 86400000).toISOString();
    const id = `sample-anc-${i + 1}`;
    const c: AnalysisCase = {
      id, dataset: 'sample', reportingInstitutionId: v.chc.id, pregnancyId: `sample-preg-anc-${i + 1}`,
      stateId: STATE_ID, districtId: v.district.id === 'kalapani' ? 'sample-kalapani' : `sample-${v.district.id}`,
      blockId: v.blockId, villageId: v.area.id, status: 'antenatal', expectedDeliveryAt: edd, outcome: 'alive',
      mother, createdAt: now, updatedAt: now,
    };
    cases.push(c);
    identities.push(makeIdentity(id, c.reportingInstitutionId, v.area));
  }

  return { areas, facilities, cases, identities, from: SAMPLE_PERIOD.from, to: SAMPLE_PERIOD.to };

  // ==========================================================================
  // One birth: delivery → (referral) → newborn unit → outcome
  // ==========================================================================
  function buildBirth(r: Rng, v: VillageInfo, mother: MotherDetails, birthAt: string, twin: boolean, pregnancyId: string): AnalysisCase {
    const id = `sample-case-${cases.length + 1}`;
    const kind = v.kind;
    const winter = [12, 1, 2].includes(new Date(birthAt).getUTCMonth() + 1);
    const lowestHb = mother.hb.length ? Math.min(...mother.hb.map((h) => h.value)) : 11;
    const severeAnemia = lowestHb < 7;
    const moderateAnemia = lowestHb >= 7 && lowestHb < 10;

    // Place of birth and attendant
    const homeP = kind === 'remote' ? 0.26 : kind === 'anemia-hotspot' ? 0.15 : kind === 'normal' ? 0.07 : 0.03;
    const place = r.weighted<PlaceOfBirth>({
      home: homeP, transit: 0.02, SC: 0.03, PHC: 0.14, CHC: kind === 'sadar' ? 0.15 : 0.36, DH: kind === 'sadar' ? 0.6 : 0.3, Private: 0.05,
    });
    const atFacility = place !== 'home' && place !== 'transit';
    const attendant: Attendant = atFacility
      ? r.weighted<Attendant>({ doctor: place === 'DH' || place === 'Private' ? 0.6 : 0.2, nurse: 0.5, ANM: place === 'SC' ? 0.8 : 0.2 })
      : r.weighted<Attendant>({ ANM: place === 'home' ? 0.15 : 0, TBA: 0.45, relative: 0.35, none: place === 'transit' ? 0.4 : 0.1 });
    const facility = place === 'DH' ? v.sncu : place === 'CHC' ? v.chc : place === 'PHC' ? v.phc : undefined;

    // Gestation: a preterm model fed by many maternal factors
    const pretermLogit = -2.55 + 0.95 * +severeAnemia + 0.45 * +moderateAnemia + 0.8 * +mother.preEclampsia
      + 0.4 * +(mother.ageYears < 20) + 0.3 * +(mother.ageYears >= 35) + 0.45 * +((mother.muacCm ?? 24) < 23)
      + 1.7 * +twin + 0.4 * +mother.uti + 0.5 * +mother.malaria + 0.35 * +(mother.ancVisits < 4)
      + 0.45 * +mother.previousStillbirth + 0.3 * +((mother.birthIntervalMonths ?? 99) < 18) + 0.3 * +mother.syphilis;
    const preterm = r.chance(logistic(pretermLogit));
    const gestationalWeeks = preterm
      ? Math.round(clamp(36.5 - Math.abs(r.normal(0, 3.2)), 25, 36))
      : Math.round(clamp(r.normal(38.8, 1.2), 37, 42));
    if (gestationalWeeks < 34) {
      mother.antenatalSteroids = r.weighted({ none: kind === 'remote' ? 0.6 : 0.35, partial: 0.25, complete: kind === 'sadar' ? 0.55 : 0.3 });
    }

    // Birth weight from gestation, mother's nutrition and anemia
    const bwMean = 3050 - Math.max(0, 39 - gestationalWeeks) * 210 - (severeAnemia ? 280 : moderateAnemia ? 120 : 0)
      - ((mother.muacCm ?? 24) < 23 ? 160 : 0) - (twin ? 420 : 0) - (mother.preEclampsia ? 200 : 0) + (mother.diabetes ? 250 : 0);
    const birthWeightG = Math.round(clamp(r.normal(bwMean, 330), 550, 4600) / 10) * 10;

    // Labour and birth
    const labourHours = round1(clamp(r.normal(10, 5), 1, 40));
    const prom = r.chance(0.08);
    const meconium = r.chance(gestationalWeeks >= 41 ? 0.2 : 0.09);
    const asphyxiaLogit = -3.3 + 1.0 * +(labourHours > 18) + 0.9 * +meconium + 0.7 * +!atFacility
      + 0.8 * +(gestationalWeeks < 32) + 0.5 * +mother.preEclampsia + 0.45 * +severeAnemia + 0.3 * +(attendant === 'none');
    const asphyxia = r.chance(logistic(asphyxiaLogit));
    const apgar5 = asphyxia ? r.int(2, 6) : r.int(7, 10);
    const crowdedDh = v.district.overcrowdedSncu && place === 'DH';
    const warmthCare = r.chance(atFacility ? 0.86 : winter ? 0.35 : 0.5);
    const delivery: DeliveryDetails = {
      birthAt, place, facilityId: facility?.id, attendant,
      mode: atFacility && (place === 'DH' || place === 'Private') && r.chance(0.22) ? 'caesarean' : r.chance(0.03) ? 'assisted' : 'normal',
      labourHours, prom, meconium, multiple: twin, gestationalWeeks, birthWeightG,
      sex: r.chance(0.515) ? 'male' : 'female', apgar1: Math.max(1, apgar5 - r.int(0, 2)), apgar5,
      resuscitated: asphyxia ? r.chance(0.85) : r.chance(0.04), delayedCordClamping: atFacility ? r.chance(0.7) : undefined,
      skinToSkin: r.chance(atFacility ? 0.74 : 0.3), breastfedWithin1h: r.chance(atFacility ? (crowdedDh ? 0.55 : 0.72) : 0.42),
      vitaminK: r.chance(atFacility ? 0.9 : 0.1), warmthCare,
    };

    // Stillbirth model (many maternal factors)
    const stillLogit = -4.75 + 1.05 * +severeAnemia + 0.45 * +moderateAnemia + 0.95 * +mother.preEclampsia + 0.8 * +mother.previousStillbirth
      + 0.65 * +mother.syphilis + 0.5 * +mother.malaria + 0.55 * +(mother.ancVisits < 2) + 0.45 * +!atFacility
      + 0.6 * +(labourHours > 18) + 0.35 * +(mother.ageYears >= 35) + 0.5 * +(gestationalWeeks < 32) + 0.3 * +mother.diabetes;
    const stillbirth = r.chance(logistic(stillLogit));

    const base: AnalysisCase = {
      id, dataset: 'sample', reportingInstitutionId: facility?.id ?? v.chc.id, pregnancyId,
      stateId: STATE_ID, districtId: `sample-${v.district.id}`, blockId: v.blockId, villageId: v.area.id,
      status: 'delivered', outcome: stillbirth ? 'stillbirth' : 'alive', mother, delivery,
      createdAt: birthAt, updatedAt: birthAt,
    };
    if (stillbirth) return base;

    // Does the baby need newborn-unit care?
    const infectionRisk = mother.feverInLabour || prom || (mother.uti && r.chance(0.3));
    const sick = gestationalWeeks < 34 || birthWeightG < 1800 || asphyxia || (infectionRisk && r.chance(0.5)) || r.chance(0.05);
    let journey: ReferralJourney | undefined;
    let unitStay: UnitStay | undefined;
    let reachedUnit = false;
    const travel = v.area.travelTimeToSncuMin ?? 60;

    if (sick) {
      const inborn = place === 'DH';
      if (!inborn) {
        // Referral journey from home / lower facility to the district SNCU
        const problemStartedAt = addMinutes(birthAt, r.int(0, 180));
        const recogniseMin = !atFacility ? r.int(20, 240) : r.int(5, 40);
        const decisionMin = !atFacility
          ? (mother.education === 'none' ? r.int(60, 300) : r.int(20, 150)) * (winter ? 1.2 : 1)
          : r.int(10, 60);
        const ambulance = r.chance(kind === 'remote' ? 0.35 : 0.65);
        const transport: Transport = ambulance ? r.weighted<Transport>({ 'ambulance-108': 0.7, 'ambulance-102': 0.3 })
          : r.weighted<Transport>({ 'private-vehicle': 0.6, 'public-transport': 0.3, 'on-foot': 0.1 });
        const arrangeMin = ambulance ? r.int(15, kind === 'remote' ? 120 : 45) : r.int(20, 90);
        const roadPenalty = v.area.roadAccess === 'seasonal' && (winter || r.chance(0.3)) ? 1.3 : v.area.roadAccess === 'poor' ? 1.4 : 1;
        const travelMinutes = Math.round(travel * roadPenalty * r.between(0.9, 1.25));
        const viaChc = !atFacility && r.chance(kind === 'remote' ? 0.6 : 0.35);
        const recognisedAt = addMinutes(problemStartedAt, recogniseMin);
        const decisionAt = addMinutes(recognisedAt, decisionMin);
        const transportArrangedAt = addMinutes(decisionAt, arrangeMin);
        const departedAt = addMinutes(transportArrangedAt, r.int(5, 25));
        const visits = [];
        let t = departedAt;
        if (viaChc) {
          const chcArrive = addMinutes(t, Math.round(travelMinutes * 0.35));
          const referredOn = addMinutes(chcArrive, r.int(30, 150));
          visits.push({ facilityId: v.chc.id, arrivedAt: chcArrive, referredOnAt: referredOn });
          t = addMinutes(referredOn, r.int(10, 40));
        }
        const arrive = addMinutes(t, viaChc ? Math.round(travelMinutes * 0.75) : travelMinutes);
        visits.push({ facilityId: v.sncu.id, arrivedAt: arrive });
        const careDelay = v.district.overcrowdedSncu ? r.int(15, 90) : r.int(5, 35);
        const totalTransit = Math.max(0, (Date.parse(arrive) - Date.parse(departedAt)) / 60000);
        const arrivalTempC = round1(clamp(36.9 - 0.0045 * totalTransit - (winter ? 1.0 : 0) - (ambulance ? 0 : 0.35)
          - (warmthCare ? 0 : 0.4) - (birthWeightG < 2000 ? 0.4 : 0) + r.normal(0, 0.35), 32, 38));
        journey = {
          problemStartedAt, recognisedAt, decisionAt, transportArrangedAt, departedAt, visits,
          firstTreatmentAt: addMinutes(arrive, careDelay), transport,
          distanceKm: v.area.distanceToSncuKm, travelMinutes: Math.round(totalTransit),
          facilitiesSkipped: !atFacility && !viaChc && r.chance(0.4) ? 1 : 0,
          receivingFacilityInformed: r.chance(ambulance ? 0.65 : 0.3),
          arrivalTempC,
          arrivalGlucoseMgDl: Math.round(clamp(62 - 0.07 * totalTransit - (birthWeightG < 2000 ? 8 : 0) + r.normal(0, 10), 15, 120)),
          arrivalSpo2: Math.round(clamp(95 - (asphyxia ? 5 : 0) - (gestationalWeeks < 32 ? 4 : 0) - 0.01 * totalTransit + r.normal(0, 2.5), 60, 100)),
          couldHaveBeenManagedLocally: gestationalWeeks >= 35 && birthWeightG >= 2000 && !asphyxia && r.chance(0.45),
        };
        // Some babies never reach the unit (died at home or on the way)
        const reachP = clamp(0.97 - 0.0012 * Math.max(0, totalTransit - 60) - (!atFacility ? 0.05 : 0), 0.6, 0.98);
        reachedUnit = r.chance(reachP);
      } else {
        reachedUnit = true;
      }

      if (reachedUnit) {
        const admittedAt = inborn ? addMinutes(birthAt, r.int(10, 90)) : journey!.visits[journey!.visits.length - 1].arrivedAt;
        const crowded = v.district.overcrowdedSncu;
        const antibiotics = !!infectionRisk || asphyxia || gestationalWeeks < 34 || r.chance(0.4);
        const diagnoses = [
          gestationalWeeks < 37 ? 'Prematurity' : null, birthWeightG < 2500 ? 'Low birth weight' : null,
          asphyxia ? 'Perinatal asphyxia' : null, infectionRisk ? 'Suspected sepsis' : null,
          r.chance(0.15) ? 'Neonatal jaundice' : null, gestationalWeeks < 34 && r.chance(0.6) ? 'Respiratory distress' : null,
        ].filter(Boolean) as string[];
        unitStay = {
          facilityId: v.sncu.id, inborn, admittedAt,
          ageAtAdmissionHours: Math.max(0, Math.round((Date.parse(admittedAt) - Date.parse(birthAt)) / 3600000)),
          diagnoses: diagnoses.length ? diagnoses : ['Observation'],
          condition: asphyxia || gestationalWeeks < 30 ? 'critical' : gestationalWeeks < 34 || (journey?.arrivalTempC ?? 37) < 36 ? 'sick' : 'stable',
          oxygen: gestationalWeeks < 34 || asphyxia, cpap: gestationalWeeks < 32 && !crowded ? r.chance(0.7) : r.chance(0.15),
          ventilator: !crowded && (asphyxia || gestationalWeeks < 29) && r.chance(0.3), antibiotics,
          antibioticMinutes: antibiotics ? Math.round(crowded ? r.between(40, 180) : r.between(15, 75)) : undefined,
          phototherapy: r.chance(0.2), surfactant: gestationalWeeks < 30 && !crowded && r.chance(0.4),
          kmcHours: birthWeightG < 2500 ? (r.chance(crowded ? 0.5 : 0.8) ? r.int(4, 120) : 0) : 0,
          feeding: gestationalWeeks < 30 ? 'iv-fluids' : r.weighted({ breast: 0.6, 'expressed-milk': 0.3, formula: 0.1 }),
          complications: [],
          occupancyPct: crowded ? r.int(95, 165) : r.int(55, 108),
          babiesPerNurse: crowded ? r.int(3, 8) : r.int(2, 6),
          outcome: 'discharged',
        };
      }
    }

    // ---------------------------------------------------------------- death
    const transit = journey?.travelMinutes ?? 0;
    const cold = (journey?.arrivalTempC ?? 37) < 36.5;
    const lowSugar = (journey?.arrivalGlucoseMgDl ?? 70) < 45;
    const lowO2 = (journey?.arrivalSpo2 ?? 98) < 90;
    const lateAbx = !!unitStay?.antibiotics && (unitStay.antibioticMinutes ?? 0) > 60;
    const delayDecide = journey ? (Date.parse(journey.decisionAt!) - Date.parse(journey.recognisedAt!)) / 60000 > 60 : false;
    const lastVisit = journey?.visits[journey.visits.length - 1];
    const delayReach = journey ? (Date.parse(lastVisit!.arrivedAt) - Date.parse(journey.decisionAt!)) / 60000 > 120 : false;
    const delayCare = journey ? (Date.parse(journey.firstTreatmentAt!) - Date.parse(lastVisit!.arrivedAt)) / 60000 > 30 : false;
    const noSteroids = gestationalWeeks < 34 && mother.antenatalSteroids !== 'complete';

    const deathLogit = -6.7
      + 2.3 * +(gestationalWeeks < 28) + 1.5 * +(gestationalWeeks >= 28 && gestationalWeeks < 32) + 0.75 * +(gestationalWeeks >= 32 && gestationalWeeks < 37)
      + 1.0 * +(birthWeightG < 1500) + 0.5 * +(birthWeightG >= 1500 && birthWeightG < 2500)
      + 1.7 * +asphyxia + 0.4 * +severeAnemia + 0.2 * +moderateAnemia
      + 0.45 * +mother.preEclampsia + 0.6 * +mother.feverInLabour + 0.45 * +prom + 0.4 * +mother.syphilis + 0.6 * +mother.hiv
      + 0.5 * +!atFacility + 0.35 * +['TBA', 'relative', 'none'].includes(attendant)
      + 0.35 * +!delivery.breastfedWithin1h + 0.4 * +!warmthCare + (winter ? 0.4 + 0.75 * +!warmthCare : 0) + 0.2 * +!delivery.vitaminK
      + 0.35 * +(mother.ancVisits < 4) + 0.15 * +!mother.ttGiven
      + 0.0025 * Math.max(0, transit - 30) + 0.8 * +cold + 0.6 * +lowSugar + 0.7 * +lowO2
      + 0.3 * +delayDecide + 0.45 * +delayReach + 0.55 * +delayCare
      + 0.45 * +(unitStay ? unitStay.occupancyPct > 100 : false) + 0.3 * +(unitStay ? unitStay.babiesPerNurse > 4 : false) + 0.5 * +lateAbx
      + 0.6 * +noSteroids + 0.25 * +(mother.ageYears < 20) + 0.2 * +(mother.ageYears >= 35)
      + 0.2 * +((mother.birthIntervalMonths ?? 99) < 18) + 0.2 * +((mother.muacCm ?? 24) < 23) + 0.15 * +(mother.economicStatus === 'BPL')
      + 0.2 * +(mother.education === 'none') + 0.4 * +mother.previousNeonatalDeath + 0.35 * +twin + 0.3 * +mother.malaria
      + (sick && !reachedUnit ? 1.2 : 0);
    const diesNeonatal = r.chance(logistic(deathLogit));

    let death: DeathDetails | undefined;
    if (diesNeonatal) {
      // Main cause from the baby's picture; cold deaths rise in winter.
      const causeWeights: Partial<Record<CauseOfDeath, number>> = {
        prematurity: gestationalWeeks < 32 || birthWeightG < 1500 ? 6 : gestationalWeeks < 37 ? 2 : 0.2,
        'birth-asphyxia': asphyxia ? 6 : 0.2,
        sepsis: (infectionRisk ? 3 : 0.6) + (lateAbx ? 1.5 : 0),
        hypothermia: (cold ? 1.2 : 0.1) + (!warmthCare ? 0.4 : 0) + (winter ? 3.6 : 0),
        'congenital-anomaly': 0.5,
        pneumonia: 0.3, aspiration: 0.25, 'neonatal-jaundice': 0.15, other: 0.2,
      };
      const mainCause = r.weighted(causeWeights as Record<CauseOfDeath, number>);
      const ageHours = mainCause === 'birth-asphyxia' ? (r.chance(0.8) ? r.int(1, 23) : r.int(24, 96))
        : mainCause === 'prematurity' ? (r.chance(0.65) ? r.int(1, 23) : r.int(24, 400))
          : mainCause === 'hypothermia' ? (r.chance(0.35) ? r.int(4, 23) : r.int(24, 200))
            : mainCause === 'sepsis' ? r.int(48, 600) : r.int(2, 640);
      const diedAt = addMinutes(birthAt, ageHours * 60);
      const placeOfDeath = unitStay ? 'facility' : journey ? (r.chance(0.5) ? 'transit' : 'home') : atFacility ? 'facility' : 'home';
      const contributing = ([
        birthWeightG < 2500 && mainCause !== 'prematurity' ? 'prematurity' : null,
        cold && mainCause !== 'hypothermia' ? 'hypothermia' : null,
        infectionRisk && mainCause !== 'sepsis' ? 'sepsis' : null,
      ].filter(Boolean) as CauseOfDeath[]);
      death = {
        diedAt, ageHours, place: placeOfDeath, facilityId: placeOfDeath === 'facility' ? (unitStay?.facilityId ?? facility?.id) : undefined,
        mainCause, contributingCauses: contributing, verbalAutopsyDone: placeOfDeath === 'facility' ? false : r.chance(0.7),
        review: r.chance(0.8) ? {
          preventable: delayDecide || delayReach || delayCare || cold || lateAbx ? (r.chance(0.6) ? 'yes' : 'possibly') : r.chance(0.3) ? 'possibly' : 'no',
          delays: [
            ...(delayDecide ? ['seeking' as const] : []),
            ...(delayReach ? ['reaching' as const] : []),
            ...(delayCare ? ['receiving' as const] : []),
          ],
          factors: [
            ...(delayDecide ? ['care-sought-late'] : []),
            ...(!atFacility && !delivery.warmthCare ? ['cold-in-transit'] : []),
            ...(journey && !journey.receivingFacilityInformed ? ['not-informed'] : []),
            ...(lateAbx ? ['treatment-delay'] : []),
            ...((unitStay?.occupancyPct ?? 0) > 100 ? ['no-bed-equipment'] : []),
          ],
        } : undefined,
      };
      if (unitStay) { unitStay.outcome = 'died'; unitStay.endedAt = diedAt; }
    } else if (unitStay) {
      unitStay.endedAt = addMinutes(unitStay.admittedAt, r.int(2, 14) * 1440);
      unitStay.outcome = r.chance(0.04) ? 'left-against-advice' : 'discharged';
    }

    // Post-neonatal infant deaths (28 days – 1 year), only if observable in the period
    let postNeonatal = false;
    if (!diesNeonatal) {
      const ageAvailableDays = (end - Date.parse(birthAt)) / 86400000;
      const piLogit = -4.75 + 0.9 * +(birthWeightG < 2000) + 0.4 * +(mother.economicStatus === 'BPL')
        + 0.5 * +(kind === 'remote') + 0.3 * +(mother.education === 'none');
      if (ageAvailableDays > 60 && r.chance(logistic(piLogit))) {
        const ageDays = r.int(29, Math.min(364, Math.floor(ageAvailableDays)));
        postNeonatal = true;
        const mainCause = r.weighted<CauseOfDeath>({ pneumonia: 4, diarrhoea: 3, malnutrition: 1.5, sepsis: 1, other: 0.8 } as Record<CauseOfDeath, number>);
        death = { diedAt: addMinutes(birthAt, ageDays * 1440), ageHours: ageDays * 24, place: r.chance(0.6) ? 'home' : 'facility',
          mainCause, contributingCauses: birthWeightG < 2500 ? ['malnutrition'] : [], verbalAutopsyDone: r.chance(0.6) };
      }
    }

    return {
      ...base,
      outcome: diesNeonatal || postNeonatal ? 'died' : 'alive',
      journey,
      unitStay,
      death,
      followUp: !diesNeonatal ? {
        ashaHomeVisits: r.int(kind === 'remote' ? 0 : 2, kind === 'remote' ? 4 : 7),
        adequateWeightGain: birthWeightG < 2500 ? r.chance(0.7) : r.chance(0.9),
        readmitted: r.chance(birthWeightG < 2500 ? 0.09 : 0.03),
      } : undefined,
    };
  }
};
