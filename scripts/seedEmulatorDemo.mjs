/**
 * Seeds the LOCAL Firebase emulators with a synthetic hospital, three test
 * logins and ~30 made-up patients so the UI can be previewed without real data.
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

async function main() {
  const superUid = await ensureUser('superadmin@neolink.test', 'Demo SuperAdmin');
  const adminUid = await ensureUser('admin@neolink.test', 'Dr. Demo Admin');
  const doctorUid = await ensureUser('doctor@neolink.test', 'Dr. A. Sharma');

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
    bedCapacity: { NICU: 20, PICU: 10, SNCU: 16 },
    district: 'Kamrup',
    state: 'Assam',
    institutionType: 'District Hospital',
    doctors: doctors,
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
  for (let i = 1; i <= 32; i++) {
    const p = makePatient(i);
    const clean = JSON.parse(JSON.stringify(p));
    batch.set(db.doc(`patients/${p.id}`), clean);
  }
  await batch.commit();
  console.log('Seeded emulator: 3 logins, 1 hospital, 32 synthetic patients.');
}

main().catch((e) => { console.error(e); process.exit(1); });
