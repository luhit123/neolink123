/**
 * Seeds the LOCAL Firebase emulators with a synthetic hospital, three test
 * logins, ~30 current and ~760 finished made-up stays (15 months) so the UI
 * and the Insights pages can be previewed without real data.
 *
 * Emulator only: refuses to run unless FIRESTORE_EMULATOR_HOST is set.
 *
 *   firebase emulators:start --only auth,firestore,functions --project demo-neolink
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 \
 *     node scripts/seedEmulatorDemo.mjs
 *
 * Then run the web app against the emulators (.env.development.local):
 *   VITE_USE_EMULATORS=true, VITE_FIREBASE_PROJECT_ID=demo-neolink, other VITE_FIREBASE_* = any non-empty value.
 *
 * Test logins (emulator only, all with the password below):
 *   superadmin@neolink.test · admin@neolink.test · doctor@neolink.test
 */
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
  console.error('Refusing to run: set FIRESTORE_EMULATOR_HOST and FIREBASE_AUTH_EMULATOR_HOST (emulators only).');
  process.exit(1);
}

const PASSWORD = 'NeoLink-Demo-2026';
const app = initializeApp({ projectId: 'demo-neolink' });
const auth = getAuth(app);
const db = getFirestore(app, 'neolink');

const INST_ID = 'demo-district-hospital';
const INST_NAME = 'Demo District Hospital';

async function ensureUser(email, displayName) {
  try {
    const u = await auth.getUserByEmail(email);
    return u.uid;
  } catch {
    const u = await auth.createUser({ email, password: PASSWORD, displayName, emailVerified: true });
    return u.uid;
  }
}

const NICU = 'Neonatal Intensive Care Unit';
const PICU = 'Pediatric Intensive Care Unit';
const SNCU = 'Special New Born Care Unit';

const first = ['Aarav', 'Diya', 'Ishaan', 'Ananya', 'Kabir', 'Meera', 'Rohan', 'Saanvi', 'Arjun', 'Tara', 'Vihaan', 'Nila', 'Dev', 'Riya', 'Kiran'];
const mothers = ['Rupa Das', 'Mina Bora', 'Anjali Kalita', 'Pooja Saikia', 'Rekha Gogoi', 'Juri Baruah', 'Nisha Deka', 'Priya Nath'];
const diagnoses = {
  [NICU]: ['Respiratory distress syndrome', 'Neonatal sepsis', 'Birth asphyxia (HIE stage II)', 'Preterm 32 wk, VLBW', 'Neonatal jaundice', 'Meconium aspiration syndrome'],
  [SNCU]: ['Low birth weight', 'Hypothermia', 'Neonatal jaundice', 'Feeding intolerance', 'Late-onset sepsis'],
  [PICU]: ['Severe pneumonia', 'Dengue shock syndrome', 'Status epilepticus', 'Diabetic ketoacidosis', 'Acute gastroenteritis with severe dehydration', 'Snake bite envenomation'],
};
const doctors = ['Dr. A. Sharma', 'Dr. R. Bora', 'Dr. P. Kalita'];

function rand(seed) {
  let s = seed;
  return () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
}
const rnd = rand(42);
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];

function makePatient(i) {
  const unit = i % 5 === 0 ? PICU : i % 3 === 0 ? SNCU : NICU;
  const isNeo = unit !== PICU;
  const daysAgo = Math.floor(rnd() * 40);
  const admit = new Date(Date.now() - daysAgo * 86400000 - Math.floor(rnd() * 86400000));
  const outcomeRoll = rnd();
  const outcome = daysAgo < 6 ? 'In Progress'
    : outcomeRoll < 0.45 ? 'In Progress'
      : outcomeRoll < 0.78 ? 'Discharged'
        : outcomeRoll < 0.86 ? 'Referred'
          : outcomeRoll < 0.92 ? 'Step Down'
            : 'Deceased';
  const release = outcome === 'In Progress' ? undefined : new Date(admit.getTime() + (2 + Math.floor(rnd() * 8)) * 86400000).toISOString();
  const gender = rnd() < 0.52 ? 'Male' : 'Female';
  const mother = pick(mothers);
  const name = isNeo ? `Baby of ${mother}` : pick(first) + ' ' + mother.split(' ')[1];
  const age = isNeo ? 1 + Math.floor(rnd() * 20) : 1 + Math.floor(rnd() * 11);
  const notes = [];
  const noteCount = outcome === 'In Progress' ? 1 + Math.floor(rnd() * 4) : 2;
  for (let n = 0; n < noteCount; n++) {
    const d = new Date(admit.getTime() + n * 86400000 + 3600000 * 4);
    notes.push({
      id: `note-${i}-${n}`,
      date: d.toISOString(),
      timestamp: d.toISOString(),
      note: n === 0 ? 'Admitted. Started on oxygen and IV fluids. Monitoring vitals 2-hourly.' : 'Clinically improving. Feeds being advanced as tolerated.',
      vitals: {
        temperature: (36.4 + rnd() * 1.6).toFixed(1),
        hr: String(isNeo ? 120 + Math.floor(rnd() * 50) : 90 + Math.floor(rnd() * 50)),
        rr: String(isNeo ? 40 + Math.floor(rnd() * 25) : 22 + Math.floor(rnd() * 18)),
        spo2: String(88 + Math.floor(rnd() * 12)),
        crt: '<3',
      },
      examination: { cns: 'Active, alert', cvs: 'S1 S2 normal', chest: 'Bilateral air entry equal', perAbdomen: 'Soft' },
      addedBy: pick(doctors),
      addedByEmail: 'doctor@neolink.test',
    });
  }
  const id = `demo-patient-${String(i).padStart(3, '0')}`;
  const ym = admit.toISOString().slice(0, 7);
  return {
    id,
    ntid: `DDH${ym.replace('-', '')}${String(1000 + i)}`,
    name,
    age,
    ageUnit: isNeo ? 'days' : 'years',
    gender,
    admissionDate: admit.toISOString(),
    admissionDateTime: admit.toISOString(),
    admissionYearMonth: ym,
    ...(release ? { releaseDate: release, dischargeDateTime: release, dischargeYearMonth: release.slice(0, 7) } : {}),
    diagnosis: pick(diagnoses[unit]),
    progressNotes: notes,
    outcome,
    unit,
    currentUnit: unit,
    institutionId: INST_ID,
    institutionName: INST_NAME,
    doctorInCharge: pick(doctors),
    motherName: mother,
    district: pick(['Kamrup', 'Nagaon', 'Barpeta', 'Dibrugarh']),
    state: 'Assam',
    birthWeight: isNeo ? +(1.1 + rnd() * 2.4).toFixed(2) : undefined,
    weightOnAdmission: isNeo ? +(1.1 + rnd() * 2.4).toFixed(2) : +(6 + rnd() * 20).toFixed(1),
    admissionType: isNeo ? pick(['Inborn', 'Outborn (Health Facility Referred)']) : 'Outborn (Health Facility Referred)',
    sncuRegNo: isNeo ? `SN/${ym}/${100 + i}` : undefined,
    createdAt: admit.toISOString(),
    createdBy: 'doctor@neolink.test',
    lastUpdatedBy: 'doctor@neolink.test',
  };
}

// ------------------------------------------------------------------ medication chart demo
// Babies in the unit get a typical newborn chart, and a recent doctor's note
// that changes it, so the Meds tab shows dose checks, the 48-hour antibiotic
// review and the "orders in recent notes" prompt. Every value is made up.
function withDemoMedications(p, i) {
  if (p.outcome !== 'In Progress' || p.unit === PICU) return p;
  const h = (hoursAgo) => new Date(Date.now() - hoursAgo * 3600_000).toISOString();
  const by = 'Dr. A. Sharma';
  const meds = [
    { name: 'Ampicillin', dose: '50 mg/kg', route: 'IV', frequency: 'q12h', startDate: h(60), isActive: true, addedBy: by, addedAt: h(60), indication: 'Suspected sepsis' },
    { name: 'Gentamicin', dose: '5 mg/kg', route: 'IV', frequency: 'q24h', startDate: h(60), isActive: true, addedBy: by, addedAt: h(60), indication: 'Suspected sepsis' },
    { name: 'IV fluids', dose: '80 mL/kg/day', route: 'IV', frequency: 'Continuous', startDate: h(60), isActive: true, addedBy: by, addedAt: h(60) },
    { name: 'Vitamin K', dose: '1 mg', route: 'IM', frequency: 'STAT', startDate: h(62), isActive: false, stopDate: h(61), stoppedAt: h(61), stoppedBy: 'Sr. R. Deka', addedBy: by, addedAt: h(62) },
  ];
  if ((p.birthWeight ?? 3) < 2) {
    // A deliberate slip on some charts, so the dose check can be seen.
    meds.push({ name: 'Caffeine citrate', dose: i % 3 === 1 ? '50 mg/kg' : '5 mg/kg', route: 'PO', frequency: 'q24h', startDate: h(40), isActive: true, addedBy: by, addedAt: h(40), indication: 'Apnoea of prematurity' });
  }
  if (i % 4 === 1) meds.push({ name: 'Double surface phototherapy', dose: 'As per protocol', route: 'TOP', frequency: 'Continuous', startDate: h(20), isActive: true, addedBy: 'Sr. R. Deka', addedAt: h(20) });
  const orderNote = {
    id: `note-${i}-orders`,
    date: h(2),
    timestamp: h(2),
    note: 'Day 3 review. Blood culture grew Klebsiella, resistant to ampicillin and gentamicin, sensitive to meropenem. '
      + 'Plan: stop ampicillin and gentamicin. Start meropenem 20 mg/kg IV 8 hourly. Increase IV fluids to 100 ml/kg/day. Continue other treatment.',
    vitals: { temperature: '36.9', hr: '148', rr: '52', spo2: '96', weight: p.birthWeight ? `${(p.birthWeight * 0.97).toFixed(2)} kg` : undefined },
    addedBy: by,
    addedByEmail: 'doctor@neolink.test',
  };
  // A voice note in the standard layout, with what was said and what to check.
  // Two deliberate slips the check catches: the note's heart rate (148) is not
  // what was said (184), and "Mira penem" was heard for meropenem.
  const dictation = 'Day 4 review. No apnoeas overnight, tolerating feeds. Temp thirty six point nine, heart rate 184, resp rate 52, '
    + 'sats 96 percent in room air. Breastfeeds plus EBM 20 ml two hourly. Active, good cry. S1 S2 normal. Chest clear. Abdomen soft. '
    + 'Klebsiella sepsis, clinically improving. Plan continue Mira penem 20 mg per kg IV 8 hourly, repeat CRP after 48 hours. Mother counselled.';
  const voiceNoteText = [
    'CLINICAL PROGRESS NOTE',
    `Patient: ${p.name} | ${p.unit}`,
    'Date and time: (seeded)',
    '',
    'SUBJECTIVE',
    'No apnoeas overnight. Tolerating feeds.',
    '',
    'OBJECTIVE',
    'Vitals',
    'Temp 36.9 °C; HR 148/min; RR 52/min; SpO2 96%',
    'Respiratory support',
    'Room air.',
    'Feeds and fluids',
    'Breastfeeds with EBM 20 mL every 2 hours.',
    'Examination',
    'CNS: Active, good cry.',
    'CVS: S1 S2 normal.',
    'Chest: Clear.',
    'Abdomen: Soft.',
    '',
    'ASSESSMENT',
    'Impression: Klebsiella sepsis, clinically improving.',
    'Problems:',
    '1. Klebsiella sepsis, improving',
    '',
    'PLAN',
    '1. Klebsiella sepsis: continue meropenem 20 mg/kg IV every 8 hours. Repeat CRP after 48 hours.',
    'Family: mother counselled.',
    '',
    `Author: ${by}`,
    'Written from voice dictation with AI assistance.',
  ].join('\n');
  const voiceNote = {
    id: `note-${i}-voice`,
    date: h(1),
    timestamp: h(1),
    note: voiceNoteText,
    vitals: { temperature: '36.9 °C', hr: '148', rr: '52', spo2: '96' },
    examination: { cns: 'Active, good cry.', cvs: 'S1 S2 normal.', chest: 'Clear.', perAbdomen: 'Soft.' },
    addedBy: by,
    authorName: by,
    authorEmail: 'doctor@neolink.test',
    voice: {
      dictation,
      model: 'gpt-5.6-terra',
      draftedAt: h(1),
      issues: [
        { kind: 'heard-as', text: 'Meropenem', message: 'Heard "Mira penem", written as Meropenem.' },
        { kind: 'number', text: '148', message: '"148" is in the note but was not said.' },
      ],
      fixes: [],
    },
  };
  return { ...p, medications: meds, progressNotes: [...(p.progressNotes || []), orderNote, voiceNote] };
}

// ------------------------------------------------------------------ 15 months of history
// Synthetic, finished newborn stays so the Insights pages have something to show.
// Rates are loosely shaped on published Indian SNCU studies (death risk rises
// steeply below 1.5 kg, outborn and hypothermic babies do worse) and improve
// slowly over time so trends are visible. Every name and number is made up.

const hrnd = rand(7);
const hpick = (arr) => arr[Math.floor(hrnd() * arr.length)];
const between = (a, b) => a + hrnd() * (b - a);
const ASSAM = ['Kamrup', 'Kamrup Metropolitan', 'Nagaon', 'Barpeta', 'Dibrugarh', 'Darrang', 'Morigaon', 'Goalpara', 'Dhubri', 'Sonitpur', 'Jorhat', 'Golaghat', 'Lakhimpur', 'Cachar'];
const HIST_MOTHERS = ['Rupa', 'Mina', 'Anjali', 'Pooja', 'Rekha', 'Juri', 'Nisha', 'Priya', 'Bina', 'Gitali', 'Moni', 'Rumi', 'Jonali', 'Pallavi', 'Dipti', 'Kakoli'];
const SURNAMES = ['Das', 'Bora', 'Kalita', 'Saikia', 'Gogoi', 'Baruah', 'Deka', 'Nath', 'Ali', 'Begum', 'Hazarika', 'Medhi'];
const BANDS = [
  // [share, minKg, maxKg, minGA, maxGA, baseDeathRisk]
  [0.04, 0.70, 0.99, 24, 28, 0.50],
  [0.12, 1.00, 1.49, 28, 32, 0.22],
  [0.20, 1.50, 1.99, 31, 35, 0.09],
  [0.25, 2.00, 2.49, 34, 38, 0.045],
  [0.39, 2.50, 3.80, 37, 41, 0.035],
];
const DEATH_DX = {
  small: ['Extreme prematurity with respiratory distress syndrome', 'Late onset neonatal sepsis', 'Pulmonary haemorrhage in preterm VLBW', 'Necrotising enterocolitis'],
  term: ['Perinatal asphyxia with HIE stage III', 'Meconium aspiration syndrome', 'Neonatal sepsis with septic shock', 'Congenital heart disease (cyanotic)'],
};
const ALIVE_DX = ['Neonatal jaundice', 'Respiratory distress', 'Low birth weight care', 'Suspected neonatal sepsis', 'Birth asphyxia (HIE stage I)', 'Hypoglycaemia', 'Feeding difficulty'];

function makeHistoryStay(i, startMs, spanMs) {
  const admitMs = startMs + hrnd() * spanMs;
  const progress = (admitMs - startMs) / spanMs; // 0 = oldest, 1 = newest
  const unitRoll = hrnd();
  const unit = unitRoll < 0.62 ? NICU : unitRoll < 0.92 ? SNCU : PICU;
  const typeRoll = hrnd();
  const admissionType = typeRoll < 0.48 ? 'Inborn' : typeRoll < 0.85 ? 'Outborn (Health Facility Referred)' : 'Outborn (Community Referred)';
  const outborn = admissionType !== 'Inborn';
  const community = admissionType === 'Outborn (Community Referred)';

  let bandRoll = hrnd();
  let band = BANDS[BANDS.length - 1];
  for (const b of BANDS) { if (bandRoll < b[0]) { band = b; break; } bandRoll -= b[0]; }
  const [, minKg, maxKg, minGA, maxGA, baseRisk] = band;
  const birthWeight = +between(minKg, maxKg).toFixed(2);
  const gaWeeks = Math.round(between(minGA, maxGA));

  const ageHoursAtAdmit = outborn ? between(2, community ? 96 : 48) : between(0.2, 6);
  const admit = new Date(admitMs);
  const dob = new Date(admitMs - ageHoursAtAdmit * 3600_000);

  // Admission temperature: outborn babies arrive cold more often; it improves over time.
  const hypoP = (outborn ? (community ? 0.55 : 0.45) : 0.22) * (1 - 0.35 * progress);
  const tRoll = hrnd();
  const temp = tRoll < hypoP ? between(34.4, 36.4) : tRoll < hypoP + 0.05 ? between(37.6, 38.4) : between(36.5, 37.5);
  const hypothermic = temp < 36.5;

  const preterm34 = gaWeeks < 34;
  const steroidRoll = hrnd();
  const steroids = !preterm34 ? undefined : steroidRoll < 0.18 ? undefined : steroidRoll < (outborn ? 0.42 : 0.62) ? true : false;

  let risk = baseRisk * (outborn ? (community ? 1.7 : 1.4) : 1) * (hypothermic ? 1.5 : 1) * (steroids ? 0.7 : 1) * (1 - 0.2 * progress);
  if (unit === PICU) risk = 0.06;
  risk = Math.min(risk, 0.85);

  const recent = Date.now() - admitMs < 6 * 86400_000;
  const roll = hrnd();
  let outcome = 'Discharged';
  let dischargeType = 'Normal Discharge';
  if (recent && roll < 0.7) outcome = 'In Progress';
  else if (roll < risk) outcome = 'Deceased';
  else if (roll < risk + 0.05) outcome = 'Referred';
  else if (roll < risk + 0.09) { outcome = 'Discharged'; dischargeType = hrnd() < 0.6 ? 'Left Against Medical Advice' : 'Discharge Against Medical Advice'; }
  else if (roll < risk + 0.19 && unit !== PICU) outcome = 'Step Down';

  const losDays = outcome === 'Deceased'
    ? (hrnd() < (outborn ? 0.4 : 0.28) ? between(0.1, 0.95) : between(1, 10))
    : outcome === 'Referred' ? between(0.3, 3)
      : dischargeType !== 'Normal Discharge' ? between(1, 5)
        : birthWeight < 1 ? between(25, 45) : birthWeight < 1.5 ? between(14, 30) : birthWeight < 2 ? between(7, 16) : birthWeight < 2.5 ? between(4, 9) : between(3, 7);
  const endMs = Math.min(admitMs + losDays * 86400_000, Date.now() - 3600_000);
  const end = outcome === 'In Progress' ? undefined : new Date(endMs).toISOString();

  const motherFirst = hpick(HIST_MOTHERS);
  const surname = hpick(SURNAMES);
  const mother = `${motherFirst} ${surname}`;
  const neo = unit !== PICU;
  const id = `demo-hist-${String(i).padStart(4, '0')}`;
  const ym = admit.toISOString().slice(0, 7);
  const tempStr = temp.toFixed(1);
  const deathDx = birthWeight < 2 ? hpick(DEATH_DX.small) : hpick(DEATH_DX.term);
  const deathAt = outcome === 'Deceased' ? end : undefined;

  const patient = {
    id,
    ntid: `DDH${ym.replace('-', '')}${String(5000 + i)}`,
    name: neo ? `Baby of ${mother}` : `${hpick(['Aarav', 'Diya', 'Kabir', 'Meera', 'Rohan', 'Tara'])} ${surname}`,
    age: neo ? Math.max(0, Math.round(ageHoursAtAdmit / 24)) : 1 + Math.floor(hrnd() * 10),
    ageUnit: neo ? 'days' : 'years',
    gender: hrnd() < 0.53 ? 'Male' : 'Female',
    admissionDate: admit.toISOString(),
    admissionDateTime: admit.toISOString(),
    admissionYearMonth: ym,
    diagnosis: outcome === 'Deceased' ? deathDx : hpick(ALIVE_DX),
    progressNotes: [{
      id: `note-h${i}-0`,
      date: new Date(admitMs + 1800_000).toISOString(),
      timestamp: new Date(admitMs + 1800_000).toISOString(),
      note: 'Admission assessment.',
      vitals: { temperature: tempStr, hr: String(120 + Math.floor(hrnd() * 50)), rr: String(40 + Math.floor(hrnd() * 25)), spo2: String(86 + Math.floor(hrnd() * 13)) },
      addedBy: 'Dr. A. Sharma',
      addedByEmail: 'doctor@neolink.test',
    }],
    vitalSigns: { temperature: tempStr },
    outcome,
    unit,
    currentUnit: unit,
    institutionId: INST_ID,
    institutionName: INST_NAME,
    doctorInCharge: hpick(doctors),
    motherName: mother,
    district: hpick(ASSAM),
    state: 'Assam',
    admissionType: neo ? admissionType : 'Outborn (Health Facility Referred)',
    createdAt: admit.toISOString(),
    createdBy: 'doctor@neolink.test',
    lastUpdatedBy: 'doctor@neolink.test',
  };
  if (neo) {
    Object.assign(patient, {
      dateOfBirth: dob.toISOString(),
      birthWeight,
      weightOnAdmission: birthWeight,
      gestationalAgeWeeks: gaWeeks,
      ageOnAdmission: Math.round(ageHoursAtAdmit),
      ageOnAdmissionUnit: 'hours',
      sncuRegNo: `SN/${ym}/${1000 + i}`,
      placeOfDelivery: !outborn ? 'Government Hospital' : community ? 'Home' : hpick(['Government Hospital', 'Government Hospital', 'Private Hospital']),
      ...(outborn ? { modeOfTransport: hrnd() < 0.7 ? 'Government Provided' : 'Self Arranged', referringDistrict: patient.district } : {}),
      maternalHistory: {
        maternalAge: Math.round(between(18, 38)),
        ancVisits: Math.floor(between(0, 6)),
        ...(steroids === undefined ? {} : { antenatalSteroidsGiven: steroids }),
      },
    });
  }
  if (end) Object.assign(patient, { releaseDate: end, dischargeDateTime: end, dischargeYearMonth: end.slice(0, 7) });
  if (outcome === 'Step Down') Object.assign(patient, { stepDownDate: end, stepDownFrom: unit, isStepDown: true, stepDownLocation: 'Mother side (KMC ward)' });
  if (outcome === 'Referred') Object.assign(patient, { referredTo: 'Gauhati Medical College', referralReason: 'Needs ventilation' });
  if (outcome === 'Deceased') {
    Object.assign(patient, { dateOfDeath: deathAt, diagnosisAtDeath: deathDx });
    if (hrnd() < 0.68) {
      patient.savedDeathCertificate = {
        hospitalName: INST_NAME, patientId: id, patientName: patient.name, gender: patient.gender,
        ageAtDeath: `${Math.round((Date.parse(deathAt) - dob.getTime()) / 3600_000)} hours`,
        dateOfAdmission: admit.toISOString(), dateOfDeath: deathAt, timeOfDeath: deathAt.slice(11, 16),
        placeOfDeath: 'Hospital', totalStayDuration: `${Math.round(losDays * 24)} hours`,
        causeOfDeathPartI: { immediateCause: deathDx },
      };
      patient.deathCertificateSavedAt = deathAt;
    }
  }
  if (outcome === 'Discharged' || outcome === 'Step Down') {
    if (hrnd() < 0.88) {
      const ebf = 0.6 + 0.15 * progress;
      const fRoll = hrnd();
      const feedingType = fRoll < ebf ? 'Exclusive Breastfeeding' : fRoll < ebf + 0.1 ? 'Expressed Breast Milk (EBM)' : fRoll < ebf + 0.22 ? 'Mixed Feeding' : 'Formula Feeding';
      patient.savedDischargeSummary = {
        patientId: id, patientName: patient.name, hospitalName: INST_NAME,
        dischargeType, admissionDate: admit.toISOString(), dischargeDate: end, totalStayDays: Math.max(1, Math.round(losDays)),
        gender: patient.gender, primaryDiagnosis: patient.diagnosis, clinicalCourseSummary: 'Uneventful stay.',
        dischargeVitals: { weight: birthWeight }, conditionAtDischarge: 'Stable',
        dischargeFeeding: { feedingType }, dischargeMedications: [], vaccinationsGiven: [],
      };
      patient.dischargeSavedAt = end;
    }
  }
  return patient;
}

// ------------------------------------------------------------------ background for review, labs, death reviews
// Synthetic answers to the stage-1 questions, from their own random stream so
// the stays above stay the same. Deaths lean towards the gaps (cold arrival,
// no ambulance, late antibiotics...) so AI Analysis has patterns to find.
// Some answers are left blank on purpose: real records are never complete.
const brnd = rand(99);
const bpick = (arr) => arr[Math.floor(brnd() * arr.length)];
const bbetween = (a, b) => a + brnd() * (b - a);
const chance = (p) => brnd() < p;
const blocksOf = (district) => [`${district} Sadar`, `${district} North`, `${district} East`];
const BLOCK_TRAVEL = [[20, 60], [60, 150], [90, 240]];

function withBackground(p, { recent = false } = {}) {
  const neo = p.unit !== PICU;
  if (!neo || !chance(recent ? 0.6 : 0.78)) return p;
  const died = p.outcome === 'Deceased';
  const outborn = p.admissionType !== 'Inborn';
  const facilityReferral = p.admissionType === 'Outborn (Health Facility Referred)';
  const home = p.placeOfDelivery === 'Home';
  const lbw = (p.birthWeight ?? 3) < 2.5;
  const admitMs = Date.parse(p.admissionDateTime);
  const at = (minutes) => new Date(admitMs + minutes * 60_000).toISOString();
  const bi = Math.floor(brnd() * 3);
  const out = { ...p, maternalHistory: { ...(p.maternalHistory ?? {}) } };
  const mh = out.maternalHistory;

  out.block = blocksOf(p.district)[bi];
  out.travelToSncuMinutes = Math.round(bbetween(...BLOCK_TRAVEL[bi]) * (died ? 1.3 : 1));

  const gravida = 1 + Math.floor(brnd() * 4);
  Object.assign(mh, {
    gravida,
    ...(gravida > 1 ? { birthIntervalMonths: Math.round(bbetween(died ? 8 : 12, 60)) } : {}),
    education: bpick(died ? ['none', 'none', 'primary', 'secondary'] : ['none', 'primary', 'secondary', 'secondary', 'higher']),
    bplCard: chance(died ? 0.7 : 0.5),
    heightCm: Math.round(bbetween(140, 162)),
    muacCm: +bbetween(died ? 19.5 : 21, 28).toFixed(1),
    ...((mh.ancVisits ?? 1) > 0 ? { firstAncWeek: Math.round(bbetween(6, died ? 26 : 18)) } : {}),
    ifaTablets: Math.round(bbetween(died ? 20 : 60, 200)),
    calciumGiven: chance(died ? 0.45 : 0.7),
    tdDoses: chance(0.08) ? 0 : chance(0.2) ? 1 : 2,
    hiv: chance(0.8) ? 'Negative' : 'Not Done',
    malaria: chance(0.03),
  });
  const t1 = +bbetween(died ? 7.5 : 9, 12.5).toFixed(1);
  const t3 = +(t1 - bbetween(-0.5, died ? 3 : 1.5)).toFixed(1);
  mh.hbReadings = [{ at: 'T1', value: t1 }, { at: 'T3', value: t3 }];
  const lowest = Math.min(t1, t3);
  if (lowest < 10) mh.anemiaTreatment = lowest < 7 && chance(0.5) ? [chance(0.5) ? 'iv-iron' : 'transfusion'] : ['oral-iron'];

  out.birthCare = {
    attendant: home ? bpick(['TBA', 'relative', 'ANM']) : bpick(['doctor', 'nurse', 'nurse', 'ANM']),
    labourHours: Math.round(bbetween(4, died ? 26 : 18)),
    keptWarm: chance(outborn ? (died ? 0.4 : 0.65) : 0.85),
    skinToSkin: chance(outborn ? 0.45 : 0.75),
    breastfedWithin1h: chance(outborn ? 0.4 : 0.7),
    vitaminK: chance(home ? 0.3 : outborn ? 0.75 : 0.95),
  };

  if (outborn) {
    const temp = Number(p.vitalSigns?.temperature);
    const careOnTransfer = [
      chance(died ? 0.4 : 0.65) && 'warmth', chance(died ? 0.25 : 0.45) && 'feeds-or-glucose', chance(0.2) && 'oxygen',
      chance(0.25) && 'antibiotic', facilityReferral && chance(died ? 0.2 : 0.4) && 'escort',
    ].filter(Boolean);
    out.arrival = {
      ...(Number.isFinite(temp) ? { tempC: temp } : {}),
      glucoseMgDl: Math.round(chance(died ? 0.35 : 0.15) ? bbetween(20, 44) : bbetween(50, 110)),
      spo2: Math.round(chance(died ? 0.4 : 0.15) ? bbetween(75, 89) : bbetween(90, 99)),
      hoursToDecide: +bbetween(0.25, facilityReferral ? 3 : 8).toFixed(2),
      hoursToReach: +bbetween(0.5, BLOCK_TRAVEL[bi][1] / 60 + 1).toFixed(2),
      minutesToTreatment: Math.round(bbetween(5, died ? 90 : 40)),
      transport: p.modeOfTransport === 'Government Provided' ? bpick(['ambulance-108', 'ambulance-102']) : bpick(['private-vehicle', 'public-transport', 'other-ambulance']),
      informedBeforehand: chance(died ? 0.25 : 0.45),
      passedNearerUnit: chance(0.15),
      careOnTransfer,
      ...(facilityReferral ? { fromLevel: bpick(['PHC', 'CHC', 'CHC', 'SDH', 'DH', 'Private']), fromBlock: blocksOf(p.district)[bi] } : {}),
    };
    if (chance(0.25)) delete out.arrival.minutesToTreatment; // left blank
  }

  if (lbw && p.outcome !== 'In Progress') out.kmc = chance(died ? 0.3 : 0.8) ? { given: true, hoursPerDay: Math.round(bbetween(3, 14)) } : { given: false };

  // Lab results and the first antibiotic.
  const labs = [];
  const add = (test, minutes, extra) => labs.push({ id: `lab-${p.id}-${labs.length}`, test, takenAt: at(minutes), source: 'entered', addedBy: 'Sr. R. Deka', ...extra });
  add('glucose', 20, { value: Math.round(chance(died ? 0.3 : 0.12) ? bbetween(25, 44) : bbetween(50, 120)) });
  const septic = /sepsis|septic/i.test(p.diagnosis) || chance(0.3);
  if (septic) {
    add('crp', 240, { value: Math.round(chance(died ? 0.7 : 0.35) ? bbetween(12, 96) : bbetween(1, 9)) });
    add('platelets', 240, { value: Math.round(chance(died ? 0.35 : 0.08) ? bbetween(18, 49) : bbetween(90, 320)) });
    if (chance(0.7)) {
      const grew = chance(died ? 0.5 : 0.15);
      const mdr = grew && chance(0.5);
      add('blood-culture', 120, grew
        ? { growth: 'grew', organism: bpick(['Klebsiella pneumoniae', 'Escherichia coli', 'Acinetobacter baumannii', 'Staphylococcus aureus']),
            resistantTo: mdr ? ['Ampicillin', 'Gentamicin', 'Cefotaxime'] : ['Ampicillin'], sensitiveTo: mdr ? ['Meropenem', 'Colistin'] : ['Gentamicin', 'Amikacin'] }
        : { growth: chance(0.1) ? 'contaminant' : 'no-growth' });
    }
    if (!recent) {
      out.medications = [
        { name: 'Ampicillin', dose: '50 mg/kg', route: 'IV', frequency: 'q12h', startDate: at(Math.round(bbetween(10, died ? 200 : 80))), isActive: false, stopDate: at(7 * 1440), addedBy: 'Dr. A. Sharma', addedAt: at(5) },
        { name: 'Gentamicin', dose: '5 mg/kg', route: 'IV', frequency: 'q24h', startDate: at(Math.round(bbetween(10, died ? 200 : 80))), isActive: false, stopDate: at(7 * 1440), addedBy: 'Dr. A. Sharma', addedAt: at(5) },
      ];
    }
  }
  if (/jaundice/i.test(p.diagnosis)) add('bilirubin', 360, { value: +bbetween(12, died ? 26 : 21).toFixed(1) });
  if (recent) out.labResults = [...(p.labResults ?? []), ...labs];
  else out.labResults = labs;

  // A structured review on most certified deaths.
  if (died && p.savedDeathCertificate && chance(0.75)) {
    const factors = [];
    if (outborn && out.arrival?.tempC < 36.5) factors.push('cold-in-transit');
    if (outborn && !String(out.arrival?.transport).includes('ambulance')) factors.push('no-ambulance');
    if (outborn && out.arrival?.informedBeforehand === false) factors.push('not-informed');
    if (facilityReferral && !out.arrival?.careOnTransfer?.includes('escort')) factors.push('no-escort');
    if (['TBA', 'relative', 'none'].includes(out.birthCare.attendant)) factors.push('unskilled-birth');
    if (outborn && chance(0.4)) factors.push('care-sought-late');
    if (chance(0.3)) factors.push(bpick(['triage-delay', 'no-bed-equipment', 'staff-shortage', 'drug-blood-shortage', 'infection-control', 'monitoring-gap', 'treatment-delay']));
    const delays = [outborn && chance(0.5) && 'seeking', outborn && chance(0.6) && 'reaching', chance(0.35) && 'receiving'].filter(Boolean);
    out.savedDeathCertificate = {
      ...p.savedDeathCertificate,
      reviewFindings: { preventable: factors.length >= 2 ? bpick(['yes', 'possibly']) : bpick(['possibly', 'no', 'no']), delays, factors },
    };
  }
  return out;
}

/** One baby in the unit with lab results written in a note but not yet in the list. */
function withLabNote(p) {
  const h = (hoursAgo) => new Date(Date.now() - hoursAgo * 3600_000).toISOString();
  return {
    ...p,
    progressNotes: [...(p.progressNotes ?? []), {
      id: `note-${p.id}-labs`,
      date: h(3),
      timestamp: h(3),
      note: 'Reports: CRP 38 mg/L. Platelets 92,000. TSB 13.8 mg/dL.\nBlood culture: grew Klebsiella pneumoniae, resistant to ampicillin, gentamicin and cefotaxime, sensitive to meropenem.\nPlan: change antibiotics as per sensitivity.',
      addedBy: 'Dr. A. Sharma',
      addedByEmail: 'doctor@neolink.test',
    }],
  };
}

const COLLEGE_ID = 'demo-medical-college';
const COLLEGE_NAME = 'Demo Medical College';

/**
 * Two hospitals referring babies to each other, one referral at each step:
 * waiting for a reply, declined (the baby is still marked referred), admitted
 * at the medical college (discharge it there to see the referral close), and
 * one coming the other way.
 */
async function seedReferrals(doctorUid, collegeUid) {
  const h = (hoursAgo) => new Date(Date.now() - hoursAgo * 3600_000).toISOString();
  const baby = (id, inst, instName, name, mother, extra = {}) => ({
    id, ntid: `REF${id.replace(/\D/g, '')}`, name, age: 3, ageUnit: 'days', gender: 'Female',
    admissionDate: h(70), admissionDateTime: h(70), admissionYearMonth: h(70).slice(0, 7),
    dateOfBirth: h(74), birthWeight: 1.62, weightOnAdmission: 1.6, gestationalAgeWeeks: 33, gestationalAgeDays: 2,
    gestationalAgeCategory: 'Moderate to Late Preterm', modeOfDelivery: 'Normal Vaginal Delivery',
    diagnosis: 'Respiratory distress syndrome', progressNotes: [], outcome: 'In Progress',
    unit: NICU, currentUnit: NICU, institutionId: inst, institutionName: instName,
    admissionType: 'Inborn', motherName: mother, contactNo1: '9864000000', contactRelation1: 'Mother',
    district: 'Kamrup', state: 'Assam', doctorInCharge: 'Dr. A. Sharma',
    medications: [
      { name: 'Caffeine citrate', dose: '5 mg/kg', route: 'PO', frequency: 'q24h', startDate: h(60), isActive: true, addedBy: 'Dr. A. Sharma', addedAt: h(60) },
      { name: 'Ampicillin', dose: '50 mg/kg', route: 'IV', frequency: 'q12h', startDate: h(60), isActive: true, addedBy: 'Dr. A. Sharma', addedAt: h(60) },
    ],
    createdAt: h(70), createdBy: 'doctor@neolink.test',
    ...extra,
  });
  const snapshotOf = (p) => ({
    dateOfBirth: p.dateOfBirth, birthWeight: p.birthWeight, weightOnAdmission: p.weightOnAdmission,
    gestationalAgeWeeks: p.gestationalAgeWeeks, gestationalAgeDays: p.gestationalAgeDays, modeOfDelivery: p.modeOfDelivery,
    motherName: p.motherName, contactNo1: p.contactNo1, contactRelation1: p.contactRelation1, district: p.district, state: p.state,
    activeMedications: p.medications.map((m) => `${m.name} ${m.dose} ${m.route} ${m.frequency}`),
  });
  const update = (status, hoursAgo, by, uid, notes, condition) => ({
    timestamp: h(hoursAgo), updatedBy: by, updatedByEmail: by === 'Dr. A. Sharma' ? 'doctor@neolink.test' : 'college@neolink.test',
    updatedByRole: by === 'Dr. A. Sharma' ? 'Doctor' : 'Admin', updatedByUid: uid, status,
    ...(notes ? { notes } : {}), ...(condition ? { condition } : {}),
  });
  const referral = (p, from, to, status, updates, hoursAgo, extra = {}) => ({
    patientId: p.id, patientName: p.name, patientAge: p.age, patientAgeUnit: p.ageUnit, patientGender: p.gender,
    patientAdmissionDate: p.admissionDate,
    fromInstitutionId: from.id, fromInstitutionName: from.name, fromUnit: NICU,
    referredBy: from.by, referredByEmail: from.email, referredByRole: from.role, referredByUid: from.uid,
    referralDate: h(hoursAgo), toInstitutionId: to.id, toInstitutionName: to.name, toUnit: NICU,
    referralDetails: {
      reasonForReferral: 'Needs mechanical ventilation; no ventilator bed free',
      diagnosisAtReferral: p.diagnosis,
      conditionAtReferral: 'On CPAP 7 cmH2O, FiO2 60%, Silverman score 6, SpO2 89%',
      treatmentsProvided: ['CPAP', 'Caffeine citrate', 'Ampicillin'],
      vitalSignsAtReferral: { temperature: '36.7', hr: '168', rr: '72', spo2: '89' },
      patientSnapshot: snapshotOf(p),
    },
    status, statusUpdates: updates, createdAt: h(hoursAgo), lastUpdatedAt: updates.at(-1).timestamp,
    lastUpdatedByUid: updates.at(-1).updatedByUid, createdByUid: from.uid, isRead: status !== 'Pending', priority: 'High',
    ...extra,
  });
  const district = { id: INST_ID, name: INST_NAME, by: 'Dr. A. Sharma', email: 'doctor@neolink.test', role: 'Doctor', uid: doctorUid };
  const college = { id: COLLEGE_ID, name: COLLEGE_NAME, by: 'Dr. College Admin', email: 'college@neolink.test', role: 'Admin', uid: collegeUid };
  const referredOut = (hoursAgo) => ({ outcome: 'Referred', referredTo: COLLEGE_NAME, releaseDate: h(hoursAgo), referralReason: 'Needs mechanical ventilation; no ventilator bed free' });

  const waiting = baby('ref-src-1', INST_ID, INST_NAME, 'Baby of Bina Kalita', 'Bina Kalita', referredOut(1));
  const declined = baby('ref-src-2', INST_ID, INST_NAME, 'Baby of Gita Bora', 'Gita Bora', referredOut(20));
  const admittedSource = baby('ref-src-3', INST_ID, INST_NAME, 'Baby of Lata Deka', 'Lata Deka', referredOut(40));
  const admittedThere = baby('college-p1', COLLEGE_ID, COLLEGE_NAME, 'Baby of Lata Deka', 'Lata Deka', {
    admissionType: 'Outborn (Health Facility Referred)', referringHospital: INST_NAME, admissionDate: h(37), admissionDateTime: h(37),
    medications: [], doctorInCharge: 'Dr. College Admin', createdBy: 'college@neolink.test',
    metadata: { referralId: 'ref-demo-3', referringPatientId: 'ref-src-3', referredFromInstitutionId: INST_ID, referredFromInstitutionName: INST_NAME },
  });
  const collegeBaby = baby('college-p2', COLLEGE_ID, COLLEGE_NAME, 'Baby of Moni Saikia', 'Moni Saikia', {
    ...referredOut(2), referredTo: INST_NAME, doctorInCharge: 'Dr. College Admin', createdBy: 'college@neolink.test',
    diagnosis: 'Preterm 34 wk, stable, for step-down care near home',
  });

  const docs = [
    [`patients/${waiting.id}`, waiting],
    [`patients/${declined.id}`, declined],
    [`patients/${admittedSource.id}`, admittedSource],
    [`patients/${admittedThere.id}`, admittedThere],
    [`patients/${collegeBaby.id}`, collegeBaby],
    ['referrals/ref-demo-1', referral(waiting, district, college, 'Pending', [update('Referral Created', 1, district.by, doctorUid, 'Patient referral initiated.')], 1)],
    ['referrals/ref-demo-2', referral(declined, district, college, 'Rejected', [
      update('Referral Created', 20, district.by, doctorUid, 'Patient referral initiated.'),
      update('Rejected', 19, college.by, collegeUid, 'No ventilator bed free today. Please try GMCH.'),
    ], 20, { responseNotes: 'No ventilator bed free today. Please try GMCH.' })],
    ['referrals/ref-demo-3', referral(admittedSource, district, college, 'Patient Admitted', [
      update('Referral Created', 40, district.by, doctorUid, 'Patient referral initiated.'),
      update('Accepted', 39, college.by, collegeUid, 'Bed ready.'),
      update('Patient Admitted', 37, college.by, collegeUid, 'Patient arrived and was admitted at the receiving institution.', 'Arrived on CPAP, SpO2 90%'),
    ], 40, { receivingInstitutionPatientId: 'college-p1', acceptedBy: college.by, acceptedByEmail: college.email, acceptedAt: h(39) })],
    ['referrals/ref-demo-4', referral(collegeBaby, college, district, 'Pending', [update('Referral Created', 2, college.by, collegeUid, 'Patient referral initiated.')], 2, {
      referralDetails: { ...referral(collegeBaby, college, district, 'Pending', [update('x', 2, '', '', '')], 2).referralDetails,
        reasonForReferral: 'Stable preterm for step-down care near home', conditionAtReferral: 'Stable in room air, on full feeds' },
    })],
  ];
  // Babies admitted from these referrals on an earlier run are removed, so the
  // referrals can be tried again from the start.
  const earlier = await db.collection('patients').where('metadata.referralId', 'in', ['ref-demo-1', 'ref-demo-2', 'ref-demo-4']).get();
  const batch = db.batch();
  for (const d of earlier.docs) batch.delete(d.ref);
  for (const [path, data] of docs) batch.set(db.doc(path), JSON.parse(JSON.stringify(data)));
  await batch.commit();
}

async function main() {
  const superUid = await ensureUser('superadmin@neolink.test', 'Demo SuperAdmin');
  const adminUid = await ensureUser('admin@neolink.test', 'Dr. Demo Admin');
  const doctorUid = await ensureUser('doctor@neolink.test', 'Dr. A. Sharma');
  const collegeUid = await ensureUser('college@neolink.test', 'Dr. College Admin');

  await db.doc('superAdmins/superadmin@neolink.test').set({
    email: 'superadmin@neolink.test', displayName: 'Demo SuperAdmin', enabled: true, firebaseUid: superUid,
    createdAt: new Date().toISOString(),
  });

  await db.doc(`institutions/${INST_ID}`).set({
    id: INST_ID,
    name: INST_NAME,
    adminEmail: 'admin@neolink.test',
    adminName: 'Dr. Demo Admin',
    firebaseUid: adminUid,
    createdAt: new Date().toISOString(),
    createdBy: 'superadmin@neolink.test',
    isActive: true,
    facilities: [NICU, PICU, SNCU],
    bedCapacity: { NICU: 14, PICU: 10, SNCU: 12 },
    district: 'Kamrup',
    state: 'Assam',
    institutionType: 'District Hospital',
    doctors: doctors,
  });

  await db.doc(`institutions/${COLLEGE_ID}`).set({
    id: COLLEGE_ID,
    name: COLLEGE_NAME,
    adminEmail: 'college@neolink.test',
    adminName: 'Dr. College Admin',
    firebaseUid: collegeUid,
    createdAt: new Date().toISOString(),
    createdBy: 'superadmin@neolink.test',
    isActive: true,
    facilities: [NICU, PICU],
    bedCapacity: { NICU: 40, PICU: 20 },
    district: 'Kamrup Metro',
    state: 'Assam',
    institutionType: 'Medical College',
    doctors: ['Dr. College Admin'],
  });

  await db.doc('approved_users/doctor-demo').set({
    email: 'doctor@neolink.test',
    displayName: 'Dr. A. Sharma',
    role: 'Doctor',
    institutionId: INST_ID,
    institutionName: INST_NAME,
    enabled: true,
    firebaseUid: doctorUid,
    addedBy: 'admin@neolink.test',
    addedAt: new Date().toISOString(),
  });

  const batch = db.batch();
  let labNoteDone = false;
  for (let i = 1; i <= 32; i++) {
    let p = withBackground(withDemoMedications(makePatient(i), i), { recent: true });
    if (!labNoteDone && p.outcome === 'In Progress' && p.unit !== PICU) { p = withLabNote(p); labNoteDone = true; }
    const clean = JSON.parse(JSON.stringify(p));
    batch.set(db.doc(`patients/${p.id}`), clean);
  }
  await batch.commit();

  const HISTORY = 760;
  const span = 450 * 86400_000;
  const start = Date.now() - span;
  for (let from = 1; from <= HISTORY; from += 400) {
    const b = db.batch();
    for (let i = from; i < Math.min(from + 400, HISTORY + 1); i++) {
      const p = withBackground(makeHistoryStay(i, start, span));
      b.set(db.doc(`patients/${p.id}`), JSON.parse(JSON.stringify(p)));
    }
    await b.commit();
  }
  // The app creates this document on first read if it is missing, but the rules
  // only let SuperAdmins write it, so a missing document makes every signed-in
  // client retry the write in a loop. Production has it; seed it here too.
  await seedReferrals(doctorUid, collegeUid);
  await db.doc('globalConfig/clinicalNoteAI').set({ provider: 'gpt4o', updatedAt: new Date().toISOString(), updatedBy: 'system' });
  console.log(`Seeded emulator: 4 logins, 2 hospitals, 32 recent + ${HISTORY} historical synthetic patients, 4 referrals.`);
}

main().catch((e) => { console.error(e); process.exit(1); });
