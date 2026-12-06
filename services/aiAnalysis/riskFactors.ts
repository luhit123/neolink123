/**
 * Every risk factor the AI Analysis examines.
 *
 * ALL factors go through the same analysis (riskAnalysis.ts): how common it is by
 * area / trimester / month, how much it raises each outcome (newborn death,
 * stillbirth, low birth weight, prematurity, asphyxia, infection, death in the
 * unit), how many deaths might be prevented if it were removed, and which
 * combinations are especially dangerous. Anemia is one factor among many.
 *
 * `test` returns true / false, or null when the data needed is missing (the
 * case is then left out of that factor's analysis rather than counted as "no").
 */
import type { AnalysisCase, Area, MotherDetails } from './types';
import {
  AnalysisSettings,
  anemiaClass,
  isLiveBirth,
  isStillbirth,
  isNeonatalDeath,
  isEarlyNeonatalDeath,
  isInfantDeath,
  hadAsphyxia,
  hadInfection,
  lowestHb,
  hbChange,
  threeDelays,
  seasonOf,
  isDelivered,
} from './derive';

export type RiskDomain =
  | 'mother'
  | 'pregnancy-care'
  | 'maternal-illness'
  | 'anemia'
  | 'delivery'
  | 'newborn'
  | 'access-referral'
  | 'facility-care'
  | 'labs'
  | 'season';

export type Actor = 'ASHA' | 'ANM' | 'Medical officer' | 'Facility in-charge' | 'District officer';

/** Who the factor applies to (its denominator). */
export type RiskPopulation = 'births' | 'preterm-births' | 'admitted' | 'referred';

export interface RiskFactor {
  id: string;
  label: string;
  domain: RiskDomain;
  population: RiskPopulation;
  /** Plain-language definition shown under charts. */
  definition: string;
  /** What to do about it. */
  action: string;
  actors: Actor[];
  test: (c: AnalysisCase, ctx: FactorContext) => boolean | null;
}

/** What a factor test may look up besides the case itself. */
export interface FactorContext {
  settings: AnalysisSettings;
  /** Village record for a case (travel time to SNCU, remoteness...). */
  village: (villageId: string) => Area | undefined;
}

export const RISK_DOMAINS: Record<RiskDomain, string> = {
  mother: 'Mother',
  'pregnancy-care': 'Care during pregnancy',
  'maternal-illness': "Mother's illnesses",
  anemia: 'Anemia',
  delivery: 'Delivery',
  newborn: 'Newborn at birth',
  'access-referral': 'Distance & referral',
  'facility-care': 'Care in the newborn unit',
  labs: 'Lab findings',
  season: 'Season',
};

const m = (c: AnalysisCase): MotherDetails => c.mother ?? {};
const d = (c: AnalysisCase) => c.delivery;
const u = (c: AnalysisCase) => c.unitStay;
const j = (c: AnalysisCase) => c.journey;
/** Missing data is "not known" (null), never "no". */
const known = <T>(v: T | undefined | null, f: (v: T) => boolean): boolean | null => (v === undefined || v === null ? null : f(v));
const yes = (v: boolean) => v;
const no = (v: boolean) => !v;
const hbOf = (c: AnalysisCase) => c.mother?.hb ?? [];

const isPretermUnder34 = (c: AnalysisCase) => (d(c)?.gestationalWeeks ?? 99) < 34;

export const RISK_FACTORS: RiskFactor[] = [
  // ------------------------------------------------------------------ mother
  { id: 'young-mother', label: 'Mother under 20', domain: 'mother', population: 'births',
    definition: 'Mother was younger than 20 years at delivery.',
    action: 'Delay first pregnancy: adolescent counselling, contraception, early ANC registration.',
    actors: ['ASHA', 'ANM'], test: (c) => known(m(c).ageYears, (v) => v < 20) },
  { id: 'older-mother', label: 'Mother 35 or older', domain: 'mother', population: 'births',
    definition: 'Mother was 35 years or older at delivery.',
    action: 'Mark as high-risk pregnancy; plan delivery at a facility with a newborn unit.',
    actors: ['ANM', 'Medical officer'], test: (c) => known(m(c).ageYears, (v) => v >= 35) },
  { id: 'short-birth-interval', label: 'Birth gap under 18 months', domain: 'mother', population: 'births',
    definition: 'Less than 18 months since the previous birth.',
    action: 'Postpartum family-planning counselling and spacing methods.',
    actors: ['ASHA', 'ANM'], test: (c) => known(m(c).birthIntervalMonths, (v) => v < 18) },
  { id: 'grand-multipara', label: '5th pregnancy or more', domain: 'mother', population: 'births',
    definition: 'Mother has had five or more pregnancies.',
    action: 'High-risk tracking and planned facility delivery.',
    actors: ['ANM', 'Medical officer'], test: (c) => known(m(c).gravida, (v) => v >= 5) },
  { id: 'no-schooling', label: 'Mother never went to school', domain: 'mother', population: 'births',
    definition: "Mother's education: none.",
    action: 'Extra ASHA home visits with picture-based danger-sign counselling.',
    actors: ['ASHA'], test: (c) => known(m(c).education, (v) => v === 'none') },
  { id: 'poor-household', label: 'Below poverty line', domain: 'mother', population: 'births',
    definition: 'Household is below the poverty line (BPL).',
    action: 'Ensure JSY/JSSK entitlements, free transport and free diet are used.',
    actors: ['ASHA', 'District officer'], test: (c) => known(m(c).economicStatus, (v) => v === 'BPL') },
  { id: 'short-stature', label: 'Mother shorter than 145 cm', domain: 'mother', population: 'births',
    definition: 'Maternal height under 145 cm.',
    action: 'Plan delivery where caesarean section is available.',
    actors: ['ANM', 'Medical officer'], test: (c) => known(m(c).heightCm, (v) => v < 145) },
  { id: 'low-muac', label: 'Undernourished mother (MUAC < 23 cm)', domain: 'mother', population: 'births',
    definition: 'Mid-upper arm circumference below 23 cm.',
    action: 'Supplementary nutrition (take-home ration) and weight monitoring.',
    actors: ['ASHA', 'ANM'], test: (c) => known(m(c).muacCm, (v) => v < 23) },
  { id: 'previous-stillbirth', label: 'Previous stillbirth', domain: 'mother', population: 'births',
    definition: 'Mother had a stillbirth before.',
    action: 'High-risk pregnancy follow-up; facility delivery planned in advance.',
    actors: ['ANM', 'Medical officer'], test: (c) => known(m(c).previousStillbirth, yes) },
  { id: 'previous-newborn-death', label: 'Previous newborn death', domain: 'mother', population: 'births',
    definition: 'Mother lost a baby in its first month before.',
    action: 'High-risk follow-up; review the earlier death; plan facility delivery.',
    actors: ['ANM', 'Medical officer'], test: (c) => known(m(c).previousNeonatalDeath, yes) },

  // ------------------------------------------------------- pregnancy care
  { id: 'fewer-than-4-anc', label: 'Fewer than 4 ANC visits', domain: 'pregnancy-care', population: 'births',
    definition: 'Mother had fewer than four antenatal check-ups.',
    action: 'Track missed ANC visits; home visits and VHND reminders.',
    actors: ['ASHA', 'ANM'], test: (c) => known(m(c).ancVisits, (v) => v < 4) },
  { id: 'late-first-anc', label: 'First ANC after 12 weeks', domain: 'pregnancy-care', population: 'births',
    definition: 'First antenatal visit after 12 weeks of pregnancy, or never.',
    action: 'Early pregnancy registration drives by ASHAs.',
    actors: ['ASHA'], test: (c) => (m(c).firstAncWeek === undefined ? null : m(c).firstAncWeek === null || m(c).firstAncWeek! > 12) },
  { id: 'low-ifa', label: 'Fewer than 180 IFA tablets', domain: 'pregnancy-care', population: 'births',
    definition: 'Mother took fewer than 180 iron–folic acid tablets.',
    action: 'Ensure IFA supply and check that tablets are actually taken.',
    actors: ['ASHA', 'ANM'], test: (c) => known(m(c).ifaTabletsConsumed, (v) => v < 180) },
  { id: 'no-calcium', label: 'No calcium supplements', domain: 'pregnancy-care', population: 'births',
    definition: 'Calcium was not given during pregnancy.',
    action: 'Calcium supplementation from the second trimester.',
    actors: ['ANM'], test: (c) => known(m(c).calciumGiven, no) },
  { id: 'no-tt', label: 'No TT/Td vaccine', domain: 'pregnancy-care', population: 'births',
    definition: 'Tetanus vaccine not given in pregnancy.',
    action: 'Td vaccination at ANC.',
    actors: ['ANM'], test: (c) => known(m(c).ttGiven, no) },
  { id: 'no-steroids-preterm', label: 'Preterm without full antenatal steroids', domain: 'pregnancy-care', population: 'preterm-births',
    definition: 'Baby born before 34 weeks without a complete course of antenatal steroids.',
    action: 'Give antenatal corticosteroids in preterm labour before referral.',
    actors: ['Medical officer', 'Facility in-charge'],
    test: (c) => (isPretermUnder34(c) ? known(m(c).antenatalSteroids, (v) => v !== 'complete') : null) },

  // ---------------------------------------------------- maternal illness
  { id: 'high-blood-pressure', label: 'High blood pressure', domain: 'maternal-illness', population: 'births',
    definition: 'Blood pressure 140/90 or higher in pregnancy.',
    action: 'BP check at every ANC; treat and refer hypertension early.',
    actors: ['ANM', 'Medical officer'],
    test: (c) => (m(c).systolicBp === undefined && m(c).diastolicBp === undefined
      ? known(m(c).hypertension, yes) : (m(c).systolicBp ?? 0) >= 140 || (m(c).diastolicBp ?? 0) >= 90) },
  { id: 'pre-eclampsia', label: 'Pre-eclampsia', domain: 'maternal-illness', population: 'births',
    definition: 'Pre-eclampsia or eclampsia diagnosed.',
    action: 'Magnesium sulphate, timely delivery at a facility with a newborn unit.',
    actors: ['Medical officer', 'Facility in-charge'], test: (c) => known(m(c).preEclampsia, yes) },
  { id: 'diabetes', label: 'Diabetes in pregnancy', domain: 'maternal-illness', population: 'births',
    definition: 'Gestational or pre-existing diabetes.',
    action: 'Glucose screening at ANC; plan delivery and newborn sugar checks.',
    actors: ['ANM', 'Medical officer'], test: (c) => known(m(c).diabetes, yes) },
  { id: 'thyroid', label: 'Thyroid disorder', domain: 'maternal-illness', population: 'births',
    definition: 'Hypo- or hyperthyroidism in pregnancy.',
    action: 'Screen and treat thyroid disease in pregnancy.',
    actors: ['Medical officer'], test: (c) => known(m(c).thyroidDisorder, yes) },
  { id: 'malaria', label: 'Malaria in pregnancy', domain: 'maternal-illness', population: 'births',
    definition: 'Malaria during pregnancy.',
    action: 'Bed nets, testing and treatment in endemic areas.',
    actors: ['ASHA', 'ANM'], test: (c) => known(m(c).malaria, yes) },
  { id: 'hiv', label: 'HIV', domain: 'maternal-illness', population: 'births',
    definition: 'Mother living with HIV.',
    action: 'PPTCT: antiretroviral therapy and infant prophylaxis.',
    actors: ['Medical officer'], test: (c) => known(m(c).hiv, yes) },
  { id: 'syphilis', label: 'Syphilis', domain: 'maternal-illness', population: 'births',
    definition: 'Syphilis in pregnancy.',
    action: 'Point-of-care syphilis test at first ANC and same-day treatment.',
    actors: ['ANM', 'Medical officer'], test: (c) => known(m(c).syphilis, yes) },
  { id: 'uti', label: 'Urine infection', domain: 'maternal-illness', population: 'births',
    definition: 'Urinary tract infection in pregnancy.',
    action: 'Urine test at ANC and treatment.',
    actors: ['ANM'], test: (c) => known(m(c).uti, yes) },
  { id: 'fever-in-labour', label: 'Fever in labour', domain: 'maternal-illness', population: 'births',
    definition: 'Mother had fever during labour.',
    action: 'Antibiotics for mother; watch the newborn closely for sepsis.',
    actors: ['Medical officer', 'Facility in-charge'], test: (c) => known(m(c).feverInLabour, yes) },

  // ---------------------------------------------------------------- anemia
  { id: 'any-anemia', label: 'Anemia (any)', domain: 'anemia', population: 'births',
    definition: 'Lowest Hb in pregnancy below the normal cut-off (default 11 g/dL).',
    action: 'IFA compliance, deworming, diet counselling; repeat Hb.',
    actors: ['ASHA', 'ANM'],
    test: (c, ctx) => (lowestHb(hbOf(c)) === null ? known(m(c).anemiaReported, yes) : anemiaClass(lowestHb(hbOf(c))!, ctx.settings) !== 'normal') },
  { id: 'moderate-severe-anemia', label: 'Moderate or severe anemia', domain: 'anemia', population: 'births',
    definition: 'Lowest Hb below the mild cut-off (default 10 g/dL).',
    action: 'IV iron for moderate anemia in the second/third trimester.',
    actors: ['ANM', 'Medical officer'],
    test: (c, ctx) => known(lowestHb(hbOf(c)), (v) => ['moderate', 'severe'].includes(anemiaClass(v, ctx.settings))) },
  { id: 'severe-anemia', label: 'Severe anemia', domain: 'anemia', population: 'births',
    definition: 'Lowest Hb below the severe cut-off (default 7 g/dL).',
    action: 'Urgent referral: IV iron or blood transfusion; plan facility delivery.',
    actors: ['Medical officer', 'Facility in-charge'],
    test: (c, ctx) => known(lowestHb(hbOf(c)), (v) => anemiaClass(v, ctx.settings) === 'severe') },
  { id: 'untreated-severe-anemia', label: 'Severe anemia not treated', domain: 'anemia', population: 'births',
    definition: 'Severe anemia with no IV iron or transfusion recorded.',
    action: 'Line-list severely anemic mothers and track each to treatment.',
    actors: ['ANM', 'Medical officer', 'District officer'],
    test: (c, ctx) => known(lowestHb(hbOf(c)), (v) => anemiaClass(v, ctx.settings) === 'severe'
      && !(m(c).anemiaTreatment ?? []).some((t) => t === 'iv-iron' || t === 'transfusion')) },
  { id: 'hb-worsened', label: 'Hb fell during pregnancy', domain: 'anemia', population: 'births',
    definition: 'Last Hb in pregnancy lower than the first.',
    action: 'Check IFA compliance and escalate to IV iron.',
    actors: ['ANM', 'Medical officer'], test: (c) => known(hbChange(hbOf(c)), (v) => v < 0) },

  // --------------------------------------------------------------- delivery
  { id: 'home-birth', label: 'Born at home or on the way', domain: 'delivery', population: 'births',
    definition: 'Delivery at home or in transit.',
    action: 'Birth preparedness, birth-waiting homes, 102/108 ambulance access.',
    actors: ['ASHA', 'District officer'], test: (c) => known(d(c)?.place, (v) => v === 'home' || v === 'transit') },
  { id: 'unskilled-attendant', label: 'No skilled birth attendant', domain: 'delivery', population: 'births',
    definition: 'Delivered by a traditional birth attendant, relative, or nobody.',
    action: 'Promote institutional delivery; train and link TBAs to ASHAs.',
    actors: ['ASHA', 'ANM'], test: (c) => known(d(c)?.attendant, (v) => ['TBA', 'relative', 'none'].includes(v)) },
  { id: 'prolonged-labour', label: 'Labour over 18 hours', domain: 'delivery', population: 'births',
    definition: 'Labour lasted more than 18 hours.',
    action: 'Partograph use and timely referral for prolonged labour.',
    actors: ['ANM', 'Medical officer'], test: (c) => known(d(c)?.labourHours, (v) => v > 18) },
  { id: 'prom', label: 'Waters broke early (PROM)', domain: 'delivery', population: 'births',
    definition: 'Premature rupture of membranes.',
    action: 'Antibiotics for the mother; newborn sepsis watch.',
    actors: ['Medical officer'], test: (c) => known(d(c)?.prom, yes) },
  { id: 'meconium', label: 'Meconium-stained liquor', domain: 'delivery', population: 'births',
    definition: 'Meconium in the amniotic fluid.',
    action: 'Skilled resuscitation at birth; staff trained in NRP.',
    actors: ['Facility in-charge'], test: (c) => known(d(c)?.meconium, yes) },
  { id: 'twins', label: 'Twins or more', domain: 'delivery', population: 'births',
    definition: 'Multiple pregnancy.',
    action: 'Plan delivery at a facility with an SNCU.',
    actors: ['ANM', 'Medical officer'], test: (c) => known(d(c)?.multiple, yes) },

  // ---------------------------------------------------------------- newborn
  { id: 'preterm', label: 'Preterm (< 37 weeks)', domain: 'newborn', population: 'births',
    definition: 'Born before 37 completed weeks.',
    action: 'Kangaroo mother care, warmth, early breastfeeding; steroids before birth.',
    actors: ['ANM', 'Facility in-charge'], test: (c) => known(d(c)?.gestationalWeeks, (v) => v < 37) },
  { id: 'very-preterm', label: 'Very preterm (< 32 weeks)', domain: 'newborn', population: 'births',
    definition: 'Born before 32 weeks.',
    action: 'In-utero transfer to an SNCU; antenatal steroids; CPAP availability.',
    actors: ['Medical officer', 'District officer'], test: (c) => known(d(c)?.gestationalWeeks, (v) => v < 32) },
  { id: 'low-birth-weight', label: 'Low birth weight (< 2.5 kg)', domain: 'newborn', population: 'births',
    definition: 'Birth weight below 2,500 g.',
    action: 'Kangaroo mother care, warmth, exclusive breastfeeding, extra home visits.',
    actors: ['ASHA', 'Facility in-charge'], test: (c) => known(d(c)?.birthWeightG, (v) => v < 2500) },
  { id: 'very-low-birth-weight', label: 'Very low birth weight (< 1.5 kg)', domain: 'newborn', population: 'births',
    definition: 'Birth weight below 1,500 g.',
    action: 'SNCU care; KMC; feeding support.',
    actors: ['Facility in-charge'], test: (c) => known(d(c)?.birthWeightG, (v) => v < 1500) },
  { id: 'low-apgar', label: 'Low APGAR at 5 minutes (< 7)', domain: 'newborn', population: 'births',
    definition: '5-minute APGAR score below 7.',
    action: 'Neonatal resuscitation training (NSSK) and equipment at every delivery point.',
    actors: ['Facility in-charge', 'District officer'], test: (c) => known(d(c)?.apgar5, (v) => v < 7) },
  { id: 'needed-resuscitation', label: 'Needed resuscitation', domain: 'newborn', population: 'births',
    definition: 'Baby needed resuscitation at birth.',
    action: 'Bag-and-mask at every delivery point; staff refresher training.',
    actors: ['Facility in-charge'], test: (c) => known(d(c)?.resuscitated, yes) },
  { id: 'no-skin-to-skin', label: 'No skin-to-skin contact', domain: 'newborn', population: 'births',
    definition: 'Baby not placed skin-to-skin with the mother after birth.',
    action: 'Immediate skin-to-skin as routine in labour rooms.',
    actors: ['Facility in-charge', 'ANM'], test: (c) => known(d(c)?.skinToSkin, no) },
  { id: 'no-early-breastfeeding', label: 'Not breastfed within 1 hour', domain: 'newborn', population: 'births',
    definition: 'Breastfeeding not started within one hour of birth.',
    action: 'Early initiation of breastfeeding counselling and support.',
    actors: ['ASHA', 'ANM', 'Facility in-charge'], test: (c) => known(d(c)?.breastfedWithin1h, no) },
  { id: 'no-vitamin-k', label: 'No vitamin K', domain: 'newborn', population: 'births',
    definition: 'Vitamin K not given at birth.',
    action: 'Vitamin K to every newborn.',
    actors: ['Facility in-charge'], test: (c) => known(d(c)?.vitaminK, no) },
  { id: 'no-warmth-care', label: 'Not kept warm after birth', domain: 'newborn', population: 'births',
    definition: 'Warm chain not followed (dry, wrap, cap, delayed bath).',
    action: 'Warm chain: dry, wrap, cap, skin-to-skin, delay bathing.',
    actors: ['ASHA', 'ANM', 'Facility in-charge'], test: (c) => known(d(c)?.warmthCare, no) },

  // ------------------------------------------------------ access & referral
  { id: 'long-travel-to-sncu', label: 'Lives over 1 hour from an SNCU', domain: 'access-referral', population: 'births',
    definition: 'Usual travel time from home to a working SNCU above the "long" threshold (default 60 min).',
    action: 'Better ambulance placement; birth-waiting homes; stabilise before transfer.',
    actors: ['District officer'],
    test: (c, ctx) => known(c.homeTravelMinToSncu ?? ctx.village(c.villageId)?.travelTimeToSncuMin, (v) => v > ctx.settings.travel.longMin) },
  { id: 'outborn', label: 'Brought from outside (outborn)', domain: 'access-referral', population: 'admitted',
    definition: 'Baby born elsewhere and brought to the newborn unit.',
    action: 'Promote delivery at SNCU facilities for high-risk mothers; safe transport.',
    actors: ['District officer', 'Facility in-charge'], test: (c) => known(u(c)?.inborn, no) },
  { id: 'arrived-cold', label: 'Arrived cold (< 36.5 °C)', domain: 'access-referral', population: 'referred',
    definition: 'Temperature on arrival below 36.5 °C.',
    action: 'Kangaroo transport, warm wrapping and pre-warmed ambulances.',
    actors: ['ASHA', 'Facility in-charge', 'District officer'], test: (c) => known(j(c)?.arrivalTempC, (v) => v < 36.5) },
  { id: 'arrived-low-sugar', label: 'Arrived with low sugar (< 45 mg/dL)', domain: 'access-referral', population: 'referred',
    definition: 'Blood glucose on arrival below 45 mg/dL.',
    action: 'Feed or give glucose before and during transfer.',
    actors: ['Medical officer', 'Facility in-charge'], test: (c) => known(j(c)?.arrivalGlucoseMgDl, (v) => v < 45) },
  { id: 'arrived-low-oxygen', label: 'Arrived with low oxygen (SpO₂ < 90%)', domain: 'access-referral', population: 'referred',
    definition: 'Oxygen saturation on arrival below 90%.',
    action: 'Oxygen during transport; stabilise before referral.',
    actors: ['Medical officer', 'District officer'], test: (c) => known(j(c)?.arrivalSpo2, (v) => v < 90) },
  { id: 'not-informed', label: 'Receiving unit not told in advance', domain: 'access-referral', population: 'referred',
    definition: 'Receiving facility not informed before the baby arrived.',
    action: 'Phone ahead for every referral; use the NeoLink referral form.',
    actors: ['Medical officer', 'Facility in-charge'], test: (c) => known(j(c)?.receivingFacilityInformed, no) },
  { id: 'no-ambulance', label: 'No ambulance used', domain: 'access-referral', population: 'referred',
    definition: 'Travelled by private vehicle, public transport or on foot.',
    action: 'Improve 102/108 availability and awareness.',
    actors: ['District officer', 'ASHA'],
    test: (c) => known(j(c)?.transport, (v) => !['ambulance-108', 'ambulance-102', 'other-ambulance'].includes(v)) },
  { id: 'not-stabilised', label: 'Not kept warm and fed on the way', domain: 'access-referral', population: 'referred',
    definition: 'Before and during the transfer the baby was not both kept warm and given feeds or IV glucose.',
    action: 'Before every transfer: warmth (KMC or wrapping) and feeds or IV glucose; check temperature and sugar.',
    actors: ['Medical officer', 'Facility in-charge', 'ASHA'],
    test: (c) => known(j(c)?.careOnTransfer, (v) => !(v.includes('warmth') && v.includes('feeds-or-glucose'))) },
  { id: 'no-escort', label: 'No health worker came along', domain: 'access-referral', population: 'referred',
    definition: 'Sent by a facility without a health worker travelling with the baby.',
    action: 'A trained health worker travels with every sick newborn referred between facilities.',
    actors: ['Medical officer', 'Facility in-charge'],
    test: (c) => (j(c)?.referralType === 'facility' ? known(j(c)?.careOnTransfer, (v) => !v.includes('escort')) : null) },
  { id: 'skipped-facility', label: 'Bypassed a nearer facility', domain: 'access-referral', population: 'referred',
    definition: 'One or more facilities were skipped on the way.',
    action: 'Strengthen first-level newborn care so families trust nearer facilities.',
    actors: ['District officer'], test: (c) => known(j(c)?.facilitiesSkipped, (v) => v > 0) },
  { id: 'delay-deciding', label: 'Delay 1: deciding to seek care', domain: 'access-referral', population: 'referred',
    definition: 'More than the set time (default 60 min) from noticing the problem to deciding to seek care.',
    action: 'Danger-sign education for families; ASHA home visits in the first week.',
    actors: ['ASHA'], test: (c, ctx) => threeDelays(c, ctx.settings)?.deciding ?? null },
  { id: 'delay-reaching', label: 'Delay 2: reaching the facility', domain: 'access-referral', population: 'referred',
    definition: 'More than the set time (default 120 min) from deciding to reaching the treating facility.',
    action: 'Ambulance placement and response times; birth-waiting homes.',
    actors: ['District officer'], test: (c, ctx) => threeDelays(c, ctx.settings)?.reaching ?? null },
  { id: 'delay-care', label: 'Delay 3: receiving proper care', domain: 'access-referral', population: 'referred',
    definition: 'More than the set time (default 30 min) from arrival to first treatment.',
    action: 'Triage at the door; emergency drills; staff on every shift.',
    actors: ['Facility in-charge'], test: (c, ctx) => threeDelays(c, ctx.settings)?.receivingCare ?? null },

  // -------------------------------------------------- care in the unit
  { id: 'overcrowded-unit', label: 'Unit over 100% full', domain: 'facility-care', population: 'admitted',
    definition: 'Newborn unit occupancy above 100% at admission.',
    action: 'Add beds or step-down/KMC beds; review admission criteria.',
    actors: ['Facility in-charge', 'District officer'], test: (c) => known(u(c)?.occupancyPct, (v) => v > 100) },
  { id: 'nurse-overload', label: 'More than 4 babies per nurse', domain: 'facility-care', population: 'admitted',
    definition: 'Each nurse caring for more than four babies.',
    action: 'Fill nursing posts; rationalise duty rosters.',
    actors: ['District officer', 'Facility in-charge'], test: (c) => known(u(c)?.babiesPerNurse, (v) => v > 4) },
  { id: 'late-antibiotics', label: 'Antibiotics after 1 hour', domain: 'facility-care', population: 'admitted',
    definition: 'First antibiotic more than 60 minutes after admission (babies given antibiotics).',
    action: 'Sepsis protocol: first dose within the first hour.',
    actors: ['Facility in-charge'],
    test: (c) => (u(c)?.antibiotics ? known(u(c)?.antibioticMinutes, (v) => v > 60) : null) },
  { id: 'no-kmc', label: 'No kangaroo mother care (LBW babies)', domain: 'facility-care', population: 'admitted',
    definition: 'Low-birth-weight baby with no KMC hours recorded.',
    action: 'KMC for every eligible LBW baby; KMC chairs and space.',
    actors: ['Facility in-charge', 'ASHA'],
    test: (c) => {
      if ((d(c)?.birthWeightG ?? 9999) >= 2500 || !u(c)) return null;
      const s = u(c)!;
      return known(s.kmcHours !== undefined ? s.kmcHours > 0 : s.kmc, no);
    } },

  // ----------------------------------------------------------------- labs
  { id: 'culture-positive', label: 'Blood culture grew an organism', domain: 'labs', population: 'admitted',
    definition: 'A blood culture grew an organism (contaminants not counted). Babies with a culture result only.',
    action: 'Send a blood culture before the first antibiotic; review which organisms grow in this unit every month.',
    actors: ['Facility in-charge', 'Medical officer'],
    test: (c) => (c.labs?.cultureDone ? !!c.labs.culturePositive : null) },
  { id: 'resistant-organism', label: 'Multidrug-resistant infection', domain: 'labs', population: 'admitted',
    definition: 'Blood culture organism resistant to gentamicin or amikacin and to cefotaxime, ceftriaxone or ceftazidime, or to carbapenems.',
    action: 'Match the first-line antibiotic policy to recent cultures; hand hygiene and infection-control audit.',
    actors: ['Facility in-charge', 'District officer'],
    test: (c) => (c.labs?.cultureDone ? !!c.labs.resistantOrganism : null) },
  { id: 'low-sugar-in-unit', label: 'Low blood sugar (< 45 mg/dL)', domain: 'labs', population: 'admitted',
    definition: 'Any blood sugar below 45 mg/dL recorded during the stay.',
    action: 'Early feeds or IV glucose, sugar checks on a schedule for small and sick babies.',
    actors: ['Facility in-charge'],
    test: (c) => known(c.labs?.lowestGlucoseMgDl, (v) => v < 45) },
  { id: 'high-bilirubin', label: 'Bilirubin 20 mg/dL or more', domain: 'labs', population: 'admitted',
    definition: 'A total serum bilirubin of 20 mg/dL or more during the stay.',
    action: 'Jaundice checks before discharge and at home visits; phototherapy started early.',
    actors: ['ASHA', 'Facility in-charge'],
    test: (c) => known(c.labs?.highestBilirubinMgDl, (v) => v >= 20) },
  { id: 'raised-crp', label: 'CRP above 10 mg/L', domain: 'labs', population: 'admitted',
    definition: 'A CRP above 10 mg/L during the stay (a sign of infection).',
    action: 'Sepsis screen and timely antibiotics; look for infection sources in the unit.',
    actors: ['Facility in-charge', 'Medical officer'],
    test: (c) => known(c.labs?.highestCrpMgL, (v) => v > 10) },
  { id: 'low-platelets', label: 'Platelets below 50,000', domain: 'labs', population: 'admitted',
    definition: 'A platelet count below 50 ×10³/µL during the stay (often severe infection).',
    action: 'Watch for bleeding; platelets available; treat the infection behind it.',
    actors: ['Facility in-charge'],
    test: (c) => known(c.labs?.lowestPlatelets, (v) => v < 50) },

  // ----------------------------------------------------------------- season
  { id: 'winter-birth', label: 'Born in winter (Dec–Feb)', domain: 'season', population: 'births',
    definition: 'Birth in December, January or February.',
    action: 'Winter plan: warm chain campaigns, KMC, heated transport, room warmers.',
    actors: ['District officer', 'ASHA'],
    test: (c) => known(d(c)?.birthAt, (v) => seasonOf(v) === 'winter') },
];

export const RISK_FACTOR_BY_ID: Record<string, RiskFactor> =
  Object.fromEntries(RISK_FACTORS.map((f) => [f.id, f]));

// ============================================================================
// Outcomes a factor can be analysed against
// ============================================================================

export type OutcomePopulation = 'births' | 'live-births' | 'admitted';

export interface OutcomeDef {
  id: string;
  label: string;
  population: OutcomePopulation;
  test: (c: AnalysisCase) => boolean;
}

export const OUTCOMES: OutcomeDef[] = [
  { id: 'neonatal-death', label: 'Newborn death (first 28 days)', population: 'live-births', test: isNeonatalDeath },
  { id: 'early-neonatal-death', label: 'Death in the first week', population: 'live-births', test: isEarlyNeonatalDeath },
  { id: 'infant-death', label: 'Infant death (first year)', population: 'live-births', test: isInfantDeath },
  { id: 'stillbirth', label: 'Stillbirth', population: 'births', test: isStillbirth },
  { id: 'perinatal-death', label: 'Stillbirth or first-week death', population: 'births', test: (c) => isStillbirth(c) || isEarlyNeonatalDeath(c) },
  { id: 'low-birth-weight', label: 'Low birth weight', population: 'live-births', test: (c) => (c.delivery?.birthWeightG ?? 9999) < 2500 },
  { id: 'preterm', label: 'Preterm birth', population: 'births', test: (c) => (c.delivery?.gestationalWeeks ?? 99) < 37 },
  { id: 'asphyxia', label: 'Birth asphyxia', population: 'live-births', test: hadAsphyxia },
  { id: 'infection', label: 'Newborn infection', population: 'live-births', test: hadInfection },
  { id: 'death-in-unit', label: 'Death in the newborn unit', population: 'admitted', test: (c) => c.unitStay?.outcome === 'died' },
  {
    id: 'death-within-24h-of-arrival', label: 'Death within 24 h of arrival', population: 'admitted',
    test: (c) => {
      if (c.unitStay?.outcome !== 'died') return false;
      const h = (Date.parse(c.death?.diedAt ?? c.unitStay.endedAt ?? '') - Date.parse(c.unitStay.admittedAt)) / 3600_000;
      return Number.isFinite(h) && h < 24;
    },
  },
];

export const OUTCOME_BY_ID: Record<string, OutcomeDef> = Object.fromEntries(OUTCOMES.map((o) => [o.id, o]));

/** Cases belonging to an outcome's population. */
export const outcomePopulation = (cases: AnalysisCase[], population: OutcomePopulation): AnalysisCase[] =>
  population === 'births' ? cases.filter(isDelivered)
    : population === 'live-births' ? cases.filter(isLiveBirth)
      // Admitted babies whose stay has ended (still-admitted babies have no outcome yet).
      : cases.filter((c) => isLiveBirth(c) && !!c.unitStay?.outcome);
