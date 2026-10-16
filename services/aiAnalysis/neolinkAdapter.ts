/**
 * Turns NeoLink admissions into AI Analysis cases, so real hospital records can
 * be analysed with the same engine as the sample districts.
 *
 * What hospital records can and cannot answer:
 *  - They describe babies who were ADMITTED, not every birth in an area, so
 *    population rates (NMR, IMR, stillbirth rate) cannot be computed from them.
 *    The analysis uses deaths among admitted babies instead.
 *  - Anything not recorded stays undefined ("not known"), never "no".
 *  - No names, phone numbers or addresses are copied; only the home district.
 *
 * Included: every NICU / SNCU admission, and PICU / HDU / ward admissions of
 * children under one year (AI Analysis covers newborn and infant deaths).
 */
import type { Patient, Institution, MaternalHistory } from '../../types';
import { AdmissionType, MaternalRiskFactor, ModeOfDelivery, PlaceOfDelivery, Unit } from '../../types';
import { matchAssamDistrict } from './assamDistricts';
import type {
  AnalysisCase, Area, CauseOfDeath, DeliveryDetails, Facility, MotherDetails, PlaceOfBirth, ReferralJourney,
  SteroidCoverage, UnitOutcome, UnitStay,
} from './types';

// ------------------------------------------------------------------ cause of death

const ICD_RULES: Array<[RegExp, CauseOfDeath]> = [
  [/^Q/, 'congenital-anomaly'],
  [/^P2[01]|^P91\.6|^P24\.0/, 'birth-asphyxia'],
  [/^P0[57]|^P22|^P52|^P77/, 'prematurity'],
  [/^P36|^A4[01]|^G0[0-3]|^P39/, 'sepsis'],
  [/^P23|^J1[2-8]|^J2[0-2]/, 'pneumonia'],
  [/^P80/, 'hypothermia'],
  [/^P5[5-9]/, 'neonatal-jaundice'],
  [/^A0[89]|^E86/, 'diarrhoea'],
  [/^E4[0-6]/, 'malnutrition'],
  [/^P24|^J69/, 'aspiration'],
];

/** Order matters: the first match is the main cause. */
const TEXT_RULES: Array<[RegExp, CauseOfDeath]> = [
  [/congenital|anomal|malformation|\bchd\b|cyanotic heart|tracheo.?oesophageal|\btef\b|gastroschisis|omphalocele|diaphragmatic hernia|hydroceph|meningomyelocele|trisomy|down.?s? syndrome|atresia/i, 'congenital-anomaly'],
  [/asphyxia|\bhie\b|hypoxic.?ischa?emic|encephalopathy|perinatal depression|meconium aspiration|\bmas\b/i, 'birth-asphyxia'],
  [/prematur|preterm|\brds\b|respiratory distress syndrome|\bhmd\b|hyaline membrane|\b(e|v)lbw\b|very low birth weight|extremely low birth weight|\bivh\b|intraventricular|\bnec\b|necroti[sz]ing/i, 'prematurity'],
  [/sepsis|septic|septica?emia|meningitis/i, 'sepsis'],
  [/pneumonia|\blrti\b|bronchiolitis/i, 'pneumonia'],
  [/hypotherm/i, 'hypothermia'],
  [/jaundice|hyperbilirubin|kernicterus/i, 'neonatal-jaundice'],
  [/diarrh|gastroenteritis|dehydration/i, 'diarrhoea'],
  [/malnutrition|\bsam\b|severe wasting/i, 'malnutrition'],
  [/aspiration/i, 'aspiration'],
];

const fromIcd = (code?: string): CauseOfDeath | null => {
  const c = (code ?? '').trim().toUpperCase();
  if (!c) return null;
  return ICD_RULES.find(([re]) => re.test(c))?.[1] ?? null;
};

const fromText = (text?: string): CauseOfDeath[] => {
  const t = text ?? '';
  return TEXT_RULES.filter(([re]) => re.test(t)).map(([, cause]) => cause);
};

/**
 * Main cause and contributing causes. Uses the death certificate's underlying
 * cause (lowest filled line of Part I, by ICD-10 code first, then wording),
 * otherwise the diagnosis written at death.
 */
export const classifyDeath = (p: Patient): { main: CauseOfDeath; contributing: CauseOfDeath[] } => {
  const part1 = p.savedDeathCertificate?.causeOfDeathPartI;
  const lines = part1
    ? [
      [part1.additionalCauseICD10, part1.additionalCause],
      [part1.underlyingCauseICD10, part1.underlyingCause],
      [part1.antecedentCauseICD10, part1.antecedentCause],
      [part1.immediateCauseICD10, part1.immediateCause],
    ].filter(([code, text]) => code || text)
    : [];
  const found: CauseOfDeath[] = [];
  for (const [code, text] of lines) {
    const c = fromIcd(code) ?? fromText(text)[0];
    if (c) found.push(c);
  }
  const written = [p.diagnosisAtDeath, p.aiInterpretedDeathDiagnosis, p.finalDiagnosis].filter(Boolean).join('; ');
  found.push(...fromText(written));
  const unique = [...new Set(found)];
  const anyText = lines.length > 0 || written.trim().length > 0 || !!p.diagnosis;
  const main = unique[0] ?? (fromText(p.diagnosis)[0] ?? (anyText ? 'other' : 'unknown'));
  return { main, contributing: unique.filter((c) => c !== main) };
};

// ------------------------------------------------------------------ helpers

const HOURS_PER: Record<string, number> = { hours: 1, days: 24, weeks: 24 * 7, months: 24 * 30.44, years: 24 * 365.25 };
const ageHours = (value?: number, unit?: string): number | undefined =>
  value === undefined || value === null || !unit || !(unit in HOURS_PER) ? undefined : value * HOURS_PER[unit];

/** ISO string from a string, Date or Firestore Timestamp; undefined if not a real date. */
const validIso = (v?: unknown): string | undefined => {
  if (!v) return undefined;
  let t = NaN;
  if (typeof v === 'string') t = Date.parse(v);
  else if (v instanceof Date) t = v.getTime();
  else if (typeof (v as { seconds?: unknown }).seconds === 'number') t = (v as { seconds: number }).seconds * 1000;
  return Number.isFinite(t) ? new Date(t).toISOString() : undefined;
};

const NEWBORN_UNITS: string[] = [Unit.NICU, Unit.SNCU];
const UNIT_SHORT: Record<string, string> = {
  [Unit.NICU]: 'NICU', [Unit.SNCU]: 'SNCU', [Unit.PICU]: 'PICU', [Unit.HDU]: 'HDU', [Unit.GENERAL_WARD]: 'Ward',
};

const slug = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Canonical Assam district id; everything else (outside Assam, misspelt, blank) is "other". */
export const OTHER_DISTRICT_ID = 'district:other';
export const districtIdFor = (name?: string): string => {
  const d = matchAssamDistrict(name);
  return d ? `district:${d.id}` : OTHER_DISTRICT_ID;
};

const parseApgar = (v?: string | number): { apgar1?: number; apgar5?: number } => {
  if (v === undefined || v === null || v === '') return {};
  if (typeof v === 'number') return Number.isFinite(v) ? { apgar1: v } : {};
  const nums = (v.match(/\d+(\.\d+)?/g) ?? []).map(Number).filter((n) => n >= 0 && n <= 10);
  if (nums.length >= 2) return { apgar1: nums[0], apgar5: nums[1] };
  return nums.length === 1 ? { apgar1: nums[0] } : {};
};

const steroids = (mh?: MaternalHistory): SteroidCoverage | undefined => {
  if (!mh || mh.antenatalSteroidsGiven === undefined) return undefined;
  if (!mh.antenatalSteroidsGiven) return 'none';
  return (mh.steroidDoses ?? 0) >= 2 ? 'complete' : 'partial';
};

const motherFrom = (p: Patient): MotherDetails => {
  const mh = p.maternalHistory;
  if (!mh) return {};
  // A ticked list means "these, and not the others"; no list means "not recorded".
  const rf = mh.riskFactors;
  const has = (...f: MaternalRiskFactor[]): boolean | undefined => (rf ? f.some((x) => rf.includes(x)) : undefined);
  const orFlag = (flag: boolean | undefined, listed: boolean | undefined) =>
    flag === true || listed === true ? true : flag === false || listed === false ? false : undefined;
  return {
    ageYears: mh.maternalAge,
    gravida: mh.gravida,
    ancVisits: mh.ancVisits ?? (mh.ancReceived === false ? 0 : undefined),
    antenatalSteroids: steroids(mh),
    hypertension: has(MaternalRiskFactor.PIH, MaternalRiskFactor.Preeclampsia, MaternalRiskFactor.Eclampsia),
    preEclampsia: has(MaternalRiskFactor.Preeclampsia, MaternalRiskFactor.Eclampsia),
    diabetes: has(MaternalRiskFactor.GDM),
    thyroidDisorder: has(MaternalRiskFactor.Hypothyroidism, MaternalRiskFactor.Hyperthyroidism),
    uti: has(MaternalRiskFactor.UTI),
    anemiaReported: has(MaternalRiskFactor.Anemia),
    feverInLabour: orFlag(mh.maternalFever, has(MaternalRiskFactor.Chorioamnionitis)),
    syphilis: mh.vdrl === 'Positive' ? true : mh.vdrl === 'Negative' ? false : undefined,
    previousStillbirth: mh.previousStillbirths === undefined ? undefined : mh.previousStillbirths > 0,
    previousNeonatalDeath: mh.previousNeonatalDeaths === undefined ? undefined : mh.previousNeonatalDeaths > 0,
    hb: [],
  };
};

const placeFrom = (p: Patient): PlaceOfBirth | undefined => {
  switch (p.placeOfDelivery) {
    case PlaceOfDelivery.Home: return 'home';
    case PlaceOfDelivery.Ambulance: return 'transit';
    case PlaceOfDelivery.PrivateHospital: return 'Private';
    case PlaceOfDelivery.GovernmentHospital: return 'facility';
    default: return p.admissionType === AdmissionType.Inborn ? 'facility' : undefined;
  }
};

const modeFrom = (m?: ModeOfDelivery): DeliveryDetails['mode'] =>
  m === ModeOfDelivery.Cesarean ? 'caesarean'
    : m === ModeOfDelivery.Forceps || m === ModeOfDelivery.Vacuum ? 'assisted'
      : m === ModeOfDelivery.Normal || m === ModeOfDelivery.VBAC ? 'normal' : undefined;

const inbornFrom = (p: Patient): boolean | undefined => {
  if (p.admissionType === AdmissionType.Inborn) return true;
  if (p.admissionType) return false; // any Outborn variant
  if (p.birthType) return /^inborn/i.test(p.birthType);
  return undefined;
};

const outcomeFrom = (p: Patient): UnitOutcome | undefined => {
  switch (p.outcome) {
    case 'Deceased': return 'died';
    case 'Discharged': return 'discharged';
    case 'Referred': return 'referred';
    case 'Step Down': return p.finalDischargeDate ? 'discharged' : undefined;
    default: return undefined; // still admitted
  }
};

/** Weight in kg, or grams for some legacy imports. */
const gramsFrom = (w?: number): number | undefined =>
  w === undefined || w === null || !Number.isFinite(w) || w <= 0 ? undefined : w > 20 ? w : Math.round(w * 1000);

// ------------------------------------------------------------------ conversion

export const isInScope = (p: Patient): boolean => {
  const unit = p.currentUnit ?? p.unit;
  if (NEWBORN_UNITS.includes(p.unit) || NEWBORN_UNITS.includes(unit)) return true;
  const hours = ageHours(p.ageOnAdmission ?? p.age, p.ageOnAdmissionUnit ?? p.ageUnit);
  return hours !== undefined && hours < 365.25 * 24;
};

export const patientToCase = (p: Patient): AnalysisCase | null => {
  if (!isInScope(p) || p.isDraft) return null;
  const admittedAt = validIso(p.admissionDateTime) ?? validIso(p.admissionDate) ?? validIso(p.dateOfAdmission);
  if (!admittedAt) return null;

  // Exact age in hours when date/time of birth is recorded; otherwise from the age field (often whole days).
  const dob = validIso(p.dateOfBirth);
  const ageAtAdmission = dob && Date.parse(dob) <= Date.parse(admittedAt)
    ? (Date.parse(admittedAt) - Date.parse(dob)) / 3600_000
    : ageHours(p.ageOnAdmission ?? p.age, p.ageOnAdmissionUnit ?? p.ageUnit);
  const birthAt = dob
    ?? (ageAtAdmission !== undefined ? new Date(Date.parse(admittedAt) - ageAtAdmission * 3600_000).toISOString() : admittedAt);
  const outcome = outcomeFrom(p);
  const inborn = inbornFrom(p);
  const mh = p.maternalHistory;

  const delivery: DeliveryDetails = {
    birthAt,
    place: placeFrom(p),
    mode: modeFrom(p.modeOfDelivery),
    prom: mh ? (mh.prolongedRupture ?? (mh.riskFactors ? mh.riskFactors.some((f) => f === MaternalRiskFactor.PROM || f === MaternalRiskFactor.PPROM) : undefined)) : undefined,
    meconium: mh?.meconiumStainedLiquor,
    multiple: p.multipleBirthType ? !/single/i.test(String(p.multipleBirthType)) : undefined,
    gestationalWeeks: p.gestationalAgeWeeks ?? p.gestationalAge,
    birthWeightG: gramsFrom(p.birthWeight ?? p.weight),
    sex: p.gender === 'Male' ? 'male' : p.gender === 'Female' ? 'female' : p.gender === 'Ambiguous' ? 'ambiguous' : undefined,
    ...parseApgar(p.apgarScore),
    resuscitated: p.resuscitationRequired,
  };

  // Outborn babies: what is known about how they reached the unit.
  const journey: ReferralJourney | undefined = inborn === false
    ? {
      visits: [{ facilityId: p.institutionId, arrivedAt: admittedAt }],
      transport: p.modeOfTransport === 'Government Provided' ? 'ambulance-108'
        : p.modeOfTransport === 'Self Arranged' ? 'private-vehicle' : undefined,
      fromFacilityName: (p.referringHospital || p.referredFrom || '').trim() || undefined,
      fromDistrictId: p.referringDistrict ? districtIdFor(p.referringDistrict) : undefined,
      referralType: p.admissionType === AdmissionType.OutbornHealthFacility ? 'facility'
        : p.admissionType === AdmissionType.OutbornCommunity ? 'community' : undefined,
    }
    : undefined;

  const unitStay: UnitStay = {
    facilityId: p.institutionId,
    unitName: UNIT_SHORT[p.unit] ?? undefined,
    inborn,
    admittedAt,
    ageAtAdmissionHours: ageAtAdmission,
    diagnoses: [p.diagnosis, ...(p.indicationsForAdmission ?? []), p.customIndication].filter((x): x is string => !!x),
    outcome,
    endedAt: validIso(p.dateOfDeath) ?? validIso(p.dischargeDateTime) ?? validIso(p.releaseDate) ?? validIso(p.finalDischargeDate),
    referredTo: outcome === 'referred' ? p.referredTo?.trim() || undefined : undefined,
    referralReason: outcome === 'referred' ? p.referralReason?.trim() || undefined : undefined,
  };

  let death: AnalysisCase['death'];
  if (p.outcome === 'Deceased') {
    const diedAt = validIso(p.dateOfDeath) ?? validIso(p.timeOfDeath) ?? validIso(p.releaseDate) ?? unitStay.endedAt ?? admittedAt;
    const cause = classifyDeath(p);
    death = {
      diedAt,
      ageHours: Math.max(0, (Date.parse(diedAt) - Date.parse(birthAt)) / 3600_000),
      place: 'facility',
      facilityId: p.institutionId,
      mainCause: cause.main,
      contributingCauses: cause.contributing,
      verbalAutopsyDone: false,
      certified: !!p.savedDeathCertificate,
    };
  }

  const districtId = districtIdFor(p.district);
  return {
    id: `neolink-${p.id}`,
    dataset: 'live',
    origin: 'neolink-admission',
    reportingInstitutionId: p.institutionId,
    pregnancyId: `neolink-${p.multipleBirthId ?? p.id}`,
    stateId: p.state ? `state:${slug(p.state)}` : 'state:unknown',
    districtId,
    blockId: '',
    villageId: '',
    status: 'delivered',
    outcome: p.outcome === 'Deceased' ? 'died' : 'alive',
    mother: motherFrom(p),
    delivery,
    journey,
    unitStay,
    death,
    neolinkPatientId: p.id,
    displayRef: p.ntid || p.ipNumber || p.sncuRegNo || undefined,
    createdAt: p.createdAt ?? admittedAt,
    updatedAt: p.lastEditedAt ?? p.createdAt ?? admittedAt,
  };
};

/** Home districts that appear in the cases, as areas for the area view. */
export const districtsFromPatients = (patients: Patient[]): Area[] => {
  const names = new Map<string, string>();
  for (const p of patients) {
    const d = matchAssamDistrict(p.district);
    names.set(d ? `district:${d.id}` : OTHER_DISTRICT_ID, d ? d.name : 'Outside Assam or not recorded');
  }
  return [...names.entries()].map(([id, name]) => ({
    id, dataset: 'live', level: 'district', name, parentId: null, stateId: 'state:unknown',
    districtId: id, blockId: null, lat: 0, lng: 0,
  }));
};

/** NeoLink institutions as facilities. Level is unknown unless the type says so. */
export const facilitiesFromInstitutions = (institutions: Institution[]): Facility[] =>
  institutions.map((i): Facility => ({
    id: i.id,
    dataset: 'live',
    name: i.name,
    level: /medical college|\bmc\b|aiims/i.test(`${i.institutionType ?? ''} ${i.name}`) ? 'MC'
      : /private|nursing home/i.test(i.institutionType ?? '') ? 'Private'
        : /\bchc\b|community health/i.test(`${i.institutionType ?? ''} ${i.name}`) ? 'CHC'
          : /\bphc\b|primary health/i.test(`${i.institutionType ?? ''} ${i.name}`) ? 'PHC'
            : 'DH',
    areaId: districtIdFor(i.district),
    districtId: districtIdFor(i.district),
    blockId: null,
    lat: 0,
    lng: 0,
    hasSNCU: (i.facilities ?? []).includes(Unit.SNCU),
    hasNBSU: false,
    hasNICU: (i.facilities ?? []).includes(Unit.NICU),
    sncuFunctional: (i.facilities ?? []).includes(Unit.SNCU) || (i.facilities ?? []).includes(Unit.NICU),
    newbornBeds: (i.bedCapacity?.NICU ?? 0) + (i.bedCapacity?.SNCU ?? 0) + (i.bedCapacity?.NICU_INBORN ?? 0) + (i.bedCapacity?.NICU_OUTBORN ?? 0),
    radiantWarmers: 0,
    cpapMachines: 0,
    ventilators: 0,
    nursesPerShift: 0,
    doctorsPerShift: 0,
    institutionId: i.id,
  }));
