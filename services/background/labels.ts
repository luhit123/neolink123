/** Display names for the background answers, shared by forms and summaries. */
import type { ArrivalTransport, BirthAttendant, FacilityLevelCode, TransferCare } from '../../types';

export const FACILITY_LEVEL_LABEL: Record<FacilityLevelCode, string> = {
  SC: 'Sub-centre',
  PHC: 'PHC',
  CHC: 'CHC',
  SDH: 'Sub-district hospital',
  DH: 'District hospital',
  MC: 'Medical college',
  Private: 'Private',
};

export const TRANSPORT_LABEL: Record<ArrivalTransport, string> = {
  'ambulance-108': '108 ambulance',
  'ambulance-102': '102 ambulance',
  'other-ambulance': 'Other ambulance',
  'private-vehicle': 'Private vehicle',
  'public-transport': 'Public transport',
  'on-foot': 'On foot',
};

export const TRANSFER_CARE_LABEL: Record<TransferCare, string> = {
  warmth: 'Kept warm (KMC or wrapped)',
  'feeds-or-glucose': 'Fed or IV glucose',
  oxygen: 'Oxygen',
  antibiotic: 'Antibiotic dose',
  escort: 'Health worker came along',
};

export const ATTENDANT_LABEL: Record<BirthAttendant, string> = {
  doctor: 'Doctor',
  nurse: 'Nurse',
  ANM: 'ANM',
  TBA: 'Traditional birth attendant',
  relative: 'Relative',
  none: 'No one',
};

/** Facility level from a facility's name, when the name says it plainly. */
export const levelFromName = (name?: string): FacilityLevelCode | undefined => {
  const n = (name ?? '').toLowerCase();
  if (!n.trim()) return undefined;
  if (/medical college|\bmch\b|\bgmch\b|\bamch\b|\bsmch\b|\baiims\b/.test(n)) return 'MC';
  if (/private|nursing home|\bclinic\b/.test(n)) return 'Private';
  if (/sub[-\s]?divisional|sub[-\s]?district|\bsdch\b|\bsdh\b/.test(n)) return 'SDH';
  if (/district hospital|civil hospital|\bdh\b/.test(n)) return 'DH';
  if (/\bfru\b|\bchc\b|community health/.test(n)) return 'CHC';
  if (/(?:^|[^b])phc\b|primary health|state dispensary/.test(n) && !/\bbphc\b|block primary/.test(n)) return 'PHC';
  if (/sub[-\s]?cent(?:re|er)|\bsc\b|health and wellness|\bhwc\b/.test(n)) return 'SC';
  return undefined;
};

/** Pre-transfer care named in the referral's treatment list (only what is written). */
export const transferCareFromText = (items: string[] = []): TransferCare[] => {
  const t = items.join(' ; ').toLowerCase();
  const found: TransferCare[] = [];
  if (/\bkmc\b|kangaroo|warm|radiant|wrapp/.test(t)) found.push('warmth');
  if (/feed|\bebm\b|breast|dextrose|\bd10\b|\bd5\b|glucose|iv fluid|ivf/.test(t)) found.push('feeds-or-glucose');
  if (/oxygen|\bo2\b|cpap|nasal prong|hood/.test(t)) found.push('oxygen');
  if (/antibiotic|ampicillin|gentamicin|cefotaxime|amikacin|ceftriaxone|meropenem|piperacillin/.test(t)) found.push('antibiotic');
  return found;
};
