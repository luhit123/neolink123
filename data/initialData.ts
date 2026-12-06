import { Patient, Unit, AgeUnit, AdmissionType } from '../types';
import { generateSeptemberPatients } from './septemberPatients';

// SYNTHETIC DEMO DATA ONLY.
// Every name, date, place and clinical detail in this file is invented and
// does not describe any real patient. Never put real patient records (names,
// dates of birth, addresses, hospital/MRD numbers, case narratives) in this
// repository: use the Firestore emulator seed (scripts/seedEmulatorDemo.mjs).

// Placeholder institution for seed/demo data
const SEED_INSTITUTION = { institutionId: 'demo', institutionName: 'Demo Institution' };

export const initialPatients: Patient[] = [
  // Randomly generated placeholder patients (194 patients)
  ...generateSeptemberPatients(),

  // DETAILED MORTALITY CASES (3 synthetic patients)
  // MORTALITY CASE 1 - Inborn NICU
  {
    id: 'death-001',
    name: 'B/O Demo Mother Alpha',
    age: 3,
    ageUnit: AgeUnit.Days,
    gender: 'Male',
    admissionDate: new Date('2024-03-11T06:40:00+05:30').toISOString(),
    releaseDate: new Date('2024-03-14T02:10:00+05:30').toISOString(),
    diagnosis: 'Term/M/NVD/AGA, Meconium Aspiration Syndrome with Persistent Pulmonary Hypertension (PPHN)',
    progressNotes: [
      {
        date: new Date('2024-03-11T06:15:00+05:30').toISOString(),
        note: 'Birth Details (synthetic): Term male, Birth Weight: 2.9 kg, Mode: NVD, Liquor: thick meconium-stained, Place: Demo Institution, District: Demo District'
      },
      {
        date: new Date('2024-03-11T06:40:00+05:30').toISOString(),
        note: 'Admission: Not vigorous at birth, tracheal suction done, PPV for 60 sec. Examination: Cry-Weak, Color-Central cyanosis, CRT 3 sec, Temp-36.5°C, HR-152/min, RR-74/min, SpO₂-78% (room air), RBS-64 mg/dL, Chest: Coarse crepitations B/L, Downes Score-6/10, CNS-Lethargic. No congenital anomaly.'
      },
      {
        date: new Date('2024-03-11T06:40:00+05:30').toISOString(),
        note: 'Initial Management: CPAP (PEEP 6, FiO₂ 60%), IVF D10, Inj. Ampicillin, Inj. Gentamicin, vitals and RBS monitoring'
      },
      {
        date: new Date('2024-03-11T13:30:00+05:30').toISOString(),
        note: 'Clinical Deterioration: Pre/post-ductal SpO₂ difference 12%, worsening distress. Management: Intubated, MV started (FiO₂ 80%, PEEP 6cmH₂O), NS bolus, Dopamine @10 mcg/kg/min, Inj. Sildenafil started'
      },
      {
        date: new Date('2024-03-12T09:00:00+05:30').toISOString(),
        note: 'Morning Review: HR 140/min, SpO₂ 86% under MV. Antibiotics, inotropes and sedation continued'
      },
      {
        date: new Date('2024-03-13T21:00:00+05:30').toISOString(),
        note: 'Night Assessment: HR 98/min, SpO₂ 70% under MV, BP low. Added Adrenaline @0.3 mcg/kg/min'
      },
      {
        date: new Date('2024-03-14T02:10:00+05:30').toISOString(),
        note: 'Outcome: Bradycardia progressing to cardiac arrest. Resuscitation as per NRP unsuccessful. Declared dead (synthetic case).'
      }
    ],
    outcome: 'Deceased',
    unit: Unit.NICU,
    admissionType: AdmissionType.Inborn,
    ...SEED_INSTITUTION,
  },

  // MORTALITY CASE 2 - Outborn NICU
  {
    id: 'death-002',
    name: 'B/O Demo Mother Beta',
    age: 1,
    ageUnit: AgeUnit.Days,
    gender: 'Female',
    admissionDate: new Date('2024-03-19T15:25:00+05:30').toISOString(),
    releaseDate: new Date('2024-03-21T04:50:00+05:30').toISOString(),
    diagnosis: 'Preterm (32 wk)/F/NVD/AGA, Respiratory Distress Syndrome, Early Onset Neonatal Sepsis',
    progressNotes: [
      {
        date: new Date('2024-03-19T01:30:00+05:30').toISOString(),
        note: 'Birth Details (synthetic): Preterm female, 32 weeks, Birth Weight: 1.6 kg, Mode: NVD, Antenatal steroids: not given, Place: Demo District Hospital, District: Demo District'
      },
      {
        date: new Date('2024-03-19T15:25:00+05:30').toISOString(),
        note: 'Admission (referred): Grunting and retractions since birth, transported without oxygen. Examination: Cry-Weak, Color-Pale, CRT 4 sec, Temp-35.4°C, HR-170/min, SpO₂-81% (room air), Silverman Score-7/10, CNS-Hypotonic'
      },
      {
        date: new Date('2024-03-19T15:25:00+05:30').toISOString(),
        note: 'Initial Management: Rewarming, CPAP (PEEP 6, FiO₂ 50%), Inj. Surfactant (LISA), Inj. Ampicillin, Inj. Gentamicin, IVF D10'
      },
      {
        date: new Date('2024-03-20T08:00:00+05:30').toISOString(),
        note: 'Morning Review: HR 162/min, SpO₂ 90% on CPAP. CRP positive, blood culture sent. Antibiotics escalated to Piperacillin-Tazobactam and Amikacin'
      },
      {
        date: new Date('2024-03-20T19:30:00+05:30').toISOString(),
        note: 'Evening Assessment: Apnoeic episodes, SpO₂ 74%. Intubated, MV started (FiO₂ 70%, PEEP 6cmH₂O), Dopamine @10 mcg/kg/min'
      },
      {
        date: new Date('2024-03-21T03:40:00+05:30').toISOString(),
        note: 'Critical Status: HR 82/min, SpO₂ 62%, prolonged CRT. Dobutamine and Adrenaline added'
      },
      {
        date: new Date('2024-03-21T04:50:00+05:30').toISOString(),
        note: 'Outcome: Cardiac arrest, resuscitation unsuccessful. Declared dead (synthetic case).'
      }
    ],
    outcome: 'Deceased',
    unit: Unit.NICU,
    admissionType: AdmissionType.Outborn,
    referringHospital: 'Demo District Hospital',
    referringDistrict: 'Demo District',
    ...SEED_INSTITUTION,
  },

  // MORTALITY CASE 3 - PICU
  {
    id: 'death-003',
    name: 'Demo Child Gamma',
    age: 10,
    ageUnit: AgeUnit.Months,
    gender: 'Female',
    admissionDate: new Date('2024-03-26T10:05:00+05:30').toISOString(),
    releaseDate: new Date('2024-03-27T01:35:00+05:30').toISOString(),
    diagnosis: 'Severe Pneumonia with Septic Shock and Acute Respiratory Failure',
    progressNotes: [
      {
        date: new Date('2024-03-26T10:05:00+05:30').toISOString(),
        note: 'Patient Details (synthetic): Age: 10 months, District: Demo District. No hospital or record numbers recorded for demo data.'
      },
      {
        date: new Date('2024-03-26T10:05:00+05:30').toISOString(),
        note: 'Chief Complaints: Fever for 4 days, fast breathing for 2 days, poor feeding since 1 day. Birth History: Term, cried at birth. Feeding: Breastfed with complementary feeds. Immunization: Up to date for age.'
      },
      {
        date: new Date('2024-03-26T10:05:00+05:30').toISOString(),
        note: 'Examination: Temp-39.1°C, PR-176/min, RR-68/min, SpO₂-82% (room air), Chest indrawing, B/L crepitations, CRT 4 sec, cold peripheries. Investigations Advised: CBC, CRP, Blood culture, Serum Electrolytes, RFT, Chest X-ray'
      },
      {
        date: new Date('2024-03-26T10:20:00+05:30').toISOString(),
        note: 'Initial Management: HFNC (FiO₂ 60%), NS bolus 20 mL/kg x2, Inj. Ceftriaxone, Inj. Vancomycin, Paracetamol'
      },
      {
        date: new Date('2024-03-26T14:45:00+05:30').toISOString(),
        note: 'Deterioration: Fluid-refractory shock, worsening work of breathing. Intubated, MV started, Adrenaline @0.2 mcg/kg/min'
      },
      {
        date: new Date('2024-03-26T22:30:00+05:30').toISOString(),
        note: 'Critical Status: HR 70/min, SpO₂ 55%, metabolic acidosis on ABG. Noradrenaline added'
      },
      {
        date: new Date('2024-03-27T01:35:00+05:30').toISOString(),
        note: 'Outcome: Cardiopulmonary arrest, no response to resuscitation. Declared dead (synthetic case).'
      }
    ],
    outcome: 'Deceased',
    unit: Unit.PICU,
    ...SEED_INSTITUTION,
  }
];
