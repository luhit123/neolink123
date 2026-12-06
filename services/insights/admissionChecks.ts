/**
 * Checks shown while a newborn is being admitted, so the gaps the Unit
 * performance scorecard finds later are closed at the bedside instead:
 * missing weight or gestation, steroids not recorded for a preterm baby, and
 * the WHO small-and-sick-newborn care each baby should get.
 */
import { AdmissionType, Patient, Unit } from '../../types';

export type CheckKind = 'record' | 'care';

export interface AdmissionCheck {
  id: string;
  kind: CheckKind;
  /** record = something to fill in; care = something to do for this baby. */
  title: string;
  action: string;
}

const kg = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  if (!Number.isFinite(n) || n <= 0) return null;
  return n > 20 ? n / 1000 : n;
};

export const isNewbornUnit = (unit?: Unit | string) => unit === Unit.NICU || unit === Unit.SNCU;

export const admissionChecks = (p: Partial<Patient>): AdmissionCheck[] => {
  if (!isNewbornUnit(p.unit)) return [];
  const checks: AdmissionCheck[] = [];
  const weight = kg(p.birthWeight);
  const ga = typeof p.gestationalAgeWeeks === 'number' && p.gestationalAgeWeeks > 0 ? p.gestationalAgeWeeks : null;
  const outborn = p.admissionType === AdmissionType.OutbornHealthFacility
    || p.admissionType === AdmissionType.OutbornCommunity || p.admissionType === AdmissionType.Outborn;

  if (weight === null) {
    checks.push({
      id: 'weight', kind: 'record', title: 'Birth weight is not entered',
      action: 'Weigh the baby and record it: it decides feeding, kangaroo care and drug doses, and the unit’s results by weight.',
    });
  }
  if (ga === null) {
    checks.push({
      id: 'gestation', kind: 'record', title: 'Gestational age is not entered',
      action: 'Record it from the LMP, early scan or a newborn assessment.',
    });
  }
  if (ga !== null && ga < 34 && !p.maternalHistory?.antenatalSteroidsGiven) {
    checks.push({
      id: 'steroids', kind: 'record', title: 'Antenatal steroids not recorded for a baby under 34 weeks',
      action: 'Ask the mother or check the referral note and record whether steroids were given. They are one of WHO’s four priority treatments for small newborns.',
    });
  }
  if ((weight !== null && weight < 1.5) || (ga !== null && ga < 32)) {
    checks.push({
      id: 'very-small', kind: 'care', title: 'Very small baby',
      action: 'Keep warm in a warmer or skin-to-skin, check temperature and blood sugar within the first hour, start breast milk early and watch breathing for CPAP.',
    });
  } else if (weight !== null && weight < 2.5) {
    checks.push({
      id: 'lbw', kind: 'care', title: 'Low birth weight',
      action: 'Start kangaroo mother care as soon as the baby is stable (WHO 2025) and give breast milk from day 1.',
    });
  }
  checks.push(outborn
    ? {
      id: 'temperature', kind: 'care', title: 'Born elsewhere: record how the baby arrived',
      action: 'Write the arrival temperature, sugar and SpO₂ in the first note, and whether an ambulance was used. Babies brought in cold are more likely to die.',
    }
    : {
      id: 'temperature', kind: 'care', title: 'Record the temperature within the first hour',
      action: 'Write it in the first note. Keeping every baby at 36.5–37.5 °C is a WHO quality measure.',
    });
  return checks;
};
