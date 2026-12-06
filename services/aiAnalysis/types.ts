/**
 * AI Analysis (mortality reduction) — data model.
 *
 * One AnalysisCase per baby (twins = two cases sharing a pregnancyId; an ongoing
 * pregnancy = one case with status 'antenatal'). Cases are DE-IDENTIFIED: names,
 * phone numbers and addresses live only in ai_identities, which only the
 * reporting facility's staff and the SuperAdmin can read.
 *
 * Firestore collections (named database "neolink"):
 *   ai_areas        geography (district → block → PHC/CHC → sub-centre → village)
 *   ai_facilities   facility level, newborn-care capacity, staffing
 *   ai_cases        de-identified case records (this file's AnalysisCase)
 *   ai_identities   names / contact for a case (restricted)
 *
 * `dataset` separates the built-in sample data from real ('live') data; the two
 * are never mixed in any calculation.
 */

export type Dataset = 'sample' | 'live';

// ============================================================================
// Geography
// ============================================================================

export type AreaLevel = 'state' | 'district' | 'block' | 'phc' | 'subcentre' | 'village';
export type RoadAccess = 'all-weather' | 'seasonal' | 'poor';
export type Remoteness = 'urban' | 'rural' | 'remote' | 'hard-to-reach';

export interface Area {
  id: string;
  dataset: Dataset;
  level: AreaLevel;
  name: string;
  parentId: string | null;
  stateId: string;
  districtId: string | null;
  blockId: string | null;
  lat: number;
  lng: number;
  population?: number;
  roadAccess?: RoadAccess;
  remoteness?: Remoteness;
  /** Villages: distance and usual travel time to the nearest referral centre and to a working SNCU. */
  distanceToReferralKm?: number;
  distanceToSncuKm?: number;
  travelTimeToSncuMin?: number;
  nearestSncuFacilityId?: string;
}

// ============================================================================
// Facilities
// ============================================================================

export type FacilityLevel = 'SC' | 'PHC' | 'CHC' | 'SDH' | 'DH' | 'MC' | 'Private';

export interface Facility {
  id: string;
  dataset: Dataset;
  name: string;
  level: FacilityLevel;
  areaId: string;
  districtId: string;
  blockId: string | null;
  lat: number;
  lng: number;
  hasSNCU: boolean;
  hasNBSU: boolean;
  hasNICU: boolean;
  /** SNCU present AND currently functional (staffed, equipment working). */
  sncuFunctional: boolean;
  newbornBeds: number;
  radiantWarmers: number;
  cpapMachines: number;
  ventilators: number;
  nursesPerShift: number;
  doctorsPerShift: number;
  /** Link to a NeoLink institution, when this facility uses NeoLink. */
  institutionId?: string;
}

// ============================================================================
// Mother / pregnancy
// ============================================================================

export type Trimester = 'T1' | 'T2' | 'T3' | 'delivery';

export interface HbReading {
  at: Trimester;
  /** g/dL */
  value: number;
}

export type AnemiaTreatment = 'oral-iron' | 'iv-iron' | 'transfusion';
export type Education = 'none' | 'primary' | 'secondary' | 'higher';
export type EconomicStatus = 'BPL' | 'APL';
export type SteroidCoverage = 'none' | 'partial' | 'complete' | 'not-indicated';

/**
 * Any field may be missing (undefined) in real records, e.g. cases built from
 * NeoLink admissions. Missing means "not known", never "no": risk factor tests
 * return null for it and the case is left out of that factor's analysis.
 */
export interface MotherDetails {
  ageYears?: number;
  gravida?: number;
  /** Months since the previous birth; null for a first pregnancy. */
  birthIntervalMonths?: number | null;
  education?: Education;
  economicStatus?: EconomicStatus;
  ancVisits?: number;
  /** Gestational week of the first ANC visit; null if none. */
  firstAncWeek?: number | null;
  ifaTabletsConsumed?: number;
  calciumGiven?: boolean;
  ttGiven?: boolean;
  systolicBp?: number;
  diastolicBp?: number;
  /** Recorded as a diagnosis (PIH / pre-eclampsia) when no BP values exist. */
  hypertension?: boolean;
  preEclampsia?: boolean;
  diabetes?: boolean;
  thyroidDisorder?: boolean;
  malaria?: boolean;
  hiv?: boolean;
  syphilis?: boolean;
  uti?: boolean;
  feverInLabour?: boolean;
  previousStillbirth?: boolean;
  previousNeonatalDeath?: boolean;
  antenatalSteroids?: SteroidCoverage;
  heightCm?: number;
  weightKg?: number;
  muacCm?: number;
  hb?: HbReading[];
  /** "Maternal anemia" ticked in a record that has no Hb values. */
  anemiaReported?: boolean;
  anemiaTreatment?: AnemiaTreatment[];
}

// ============================================================================
// Delivery and newborn at birth
// ============================================================================

/** 'facility' = a health facility of unknown level (hospital records). */
export type PlaceOfBirth = 'home' | 'transit' | 'facility' | FacilityLevel;
export type Attendant = 'doctor' | 'nurse' | 'ANM' | 'TBA' | 'relative' | 'none';
export type DeliveryMode = 'normal' | 'caesarean' | 'assisted';
export type Sex = 'male' | 'female' | 'ambiguous';

/** Only birthAt is always present; anything else may be unknown. */
export interface DeliveryDetails {
  /** ISO date-time of birth. */
  birthAt: string;
  place?: PlaceOfBirth;
  facilityId?: string;
  attendant?: Attendant;
  mode?: DeliveryMode;
  labourHours?: number;
  prom?: boolean;
  meconium?: boolean;
  multiple?: boolean;
  gestationalWeeks?: number;
  birthWeightG?: number;
  sex?: Sex;
  apgar1?: number;
  apgar5?: number;
  resuscitated?: boolean;
  delayedCordClamping?: boolean;
  skinToSkin?: boolean;
  breastfedWithin1h?: boolean;
  vitaminK?: boolean;
  warmthCare?: boolean;
}

// ============================================================================
// Referral journey (each step timed)
// ============================================================================

export type Transport = 'ambulance-108' | 'ambulance-102' | 'other-ambulance' | 'private-vehicle' | 'public-transport' | 'on-foot' | 'none';

/** Care before and during a transfer. */
export type TransferCareGiven = 'warmth' | 'feeds-or-glucose' | 'oxygen' | 'antibiotic' | 'escort';

export interface FacilityVisit {
  facilityId: string;
  arrivedAt: string;
  referredOnAt?: string;
}

export interface ReferralJourney {
  problemStartedAt?: string;
  recognisedAt?: string;
  decisionAt?: string;
  transportArrangedAt?: string;
  departedAt?: string;
  visits: FacilityVisit[];
  firstTreatmentAt?: string;
  /**
   * The three delays as durations, when the record holds how long each step
   * took rather than clock times (used only when the times are missing).
   */
  delayMinutes?: { deciding?: number; reaching?: number; receivingCare?: number };
  transport?: Transport;
  distanceKm?: number;
  travelMinutes?: number;
  facilitiesSkipped?: number;
  receivingFacilityInformed?: boolean;
  arrivalTempC?: number;
  arrivalGlucoseMgDl?: number;
  arrivalSpo2?: number;
  /** Done before and during the transfer; empty = none of these. */
  careOnTransfer?: TransferCareGiven[];
  /** Clinician judgement: could have been managed at the referring facility. */
  couldHaveBeenManagedLocally?: boolean;
  /** Who sent the baby, as written in the record (facility name, not a person). */
  fromFacilityName?: string;
  fromDistrictId?: string;
  /** Level of the facility that sent the baby, when known. */
  fromLevel?: FacilityLevel;
  /** Sent by a health facility, or brought from home / the community. */
  referralType?: 'facility' | 'community';
}

// ============================================================================
// Newborn unit stay
// ============================================================================

export type ConditionAtAdmission = 'stable' | 'sick' | 'critical';
export type FeedingMode = 'breast' | 'expressed-milk' | 'formula' | 'iv-fluids' | 'nil-by-mouth';
export type UnitOutcome = 'discharged' | 'died' | 'referred' | 'left-against-advice';

export interface UnitStay {
  facilityId: string;
  /** Unit within the hospital: NICU, SNCU, PICU, HDU or Ward. */
  unitName?: string;
  inborn?: boolean;
  admittedAt: string;
  ageAtAdmissionHours?: number;
  diagnoses: string[];
  condition?: ConditionAtAdmission;
  oxygen?: boolean;
  cpap?: boolean;
  ventilator?: boolean;
  antibiotics?: boolean;
  /** Minutes from admission to first antibiotic dose. */
  antibioticMinutes?: number;
  phototherapy?: boolean;
  surfactant?: boolean;
  kmcHours?: number;
  /** Kangaroo mother care given (when hours are not recorded). */
  kmc?: boolean;
  feeding?: FeedingMode;
  complications?: string[];
  /** Unit occupancy at admission, % of beds. */
  occupancyPct?: number;
  babiesPerNurse?: number;
  /** Undefined while the baby is still admitted. */
  outcome?: UnitOutcome;
  endedAt?: string;
  /** For babies referred on from this unit. */
  referredTo?: string;
  referralReason?: string;
}

// ============================================================================
// Death and review
// ============================================================================

export type CauseOfDeath =
  | 'prematurity'
  | 'birth-asphyxia'
  | 'sepsis'
  | 'pneumonia'
  | 'hypothermia'
  | 'congenital-anomaly'
  | 'neonatal-jaundice'
  | 'diarrhoea'
  | 'malnutrition'
  | 'aspiration'
  | 'other'
  | 'unknown';

export type PlaceOfDeath = 'home' | 'transit' | 'facility';

export interface DeathDetails {
  diedAt: string;
  ageHours: number;
  place: PlaceOfDeath;
  facilityId?: string;
  mainCause: CauseOfDeath;
  contributingCauses: CauseOfDeath[];
  verbalAutopsyDone: boolean;
  /** A death certificate (MCCD) is saved for this death. */
  certified?: boolean;
  /** Structured death review (three delays, avoidable factors by id). */
  review?: {
    preventable?: 'yes' | 'possibly' | 'no';
    delays: Array<'seeking' | 'reaching' | 'receiving'>;
    factors: string[];
  };
}

// ============================================================================
// Lab findings during the stay
// ============================================================================

export interface CaseLabs {
  /** A blood culture result is recorded. */
  cultureDone?: boolean;
  /** A blood culture grew an organism (contaminants excluded). */
  culturePositive?: boolean;
  /** An organism resistant to aminoglycosides and third-generation cephalosporins, or to carbapenems. */
  resistantOrganism?: boolean;
  organisms?: string[];
  lowestGlucoseMgDl?: number;
  highestBilirubinMgDl?: number;
  highestCrpMgL?: number;
  lowestPlatelets?: number;
}

export interface FollowUp {
  ashaHomeVisits: number;
  adequateWeightGain: boolean | null;
  readmitted: boolean;
}

// ============================================================================
// Case
// ============================================================================

export type CaseOutcome = 'alive' | 'stillbirth' | 'died';

/** Where a case came from: generated sample, a NeoLink admission, or field data entry. */
export type CaseOrigin = 'sample' | 'neolink-admission' | 'field-entry';

export interface AnalysisCase {
  id: string;
  dataset: Dataset;
  origin?: CaseOrigin;
  /** NeoLink institution that entered the case (drives who may see it). */
  reportingInstitutionId: string;
  pregnancyId: string;
  stateId: string;
  districtId: string;
  blockId: string;
  villageId: string;
  status: 'antenatal' | 'delivered';
  /** For antenatal cases: expected date of delivery. */
  expectedDeliveryAt?: string;
  outcome: CaseOutcome;
  mother: MotherDetails;
  delivery?: DeliveryDetails;
  journey?: ReferralJourney;
  unitStay?: UnitStay;
  death?: DeathDetails;
  followUp?: FollowUp;
  labs?: CaseLabs;
  /** Usual travel time from home to the nearest SNCU, as the family reported it. */
  homeTravelMinToSncu?: number;
  /** Home block as written in the record (blockId is its key). */
  blockName?: string;
  /** Link to a NeoLink patient record, when the baby was admitted in NeoLink. */
  neolinkPatientId?: string;
  /** Short reference for lists (NeoLink tracking ID or IP number); never a name. */
  displayRef?: string;
  createdAt: string;
  updatedAt: string;
}

/** Restricted: who the case is about. */
export interface CaseIdentity {
  caseId: string;
  dataset: Dataset;
  reportingInstitutionId: string;
  motherName: string;
  babyName?: string;
  phone?: string;
  address?: string;
}

/** Collection names in one place. */
export const AI_COLLECTIONS = {
  areas: 'ai_areas',
  facilities: 'ai_facilities',
  cases: 'ai_cases',
  identities: 'ai_identities',
} as const;
