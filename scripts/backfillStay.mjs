/**
 * Fills in `patients/{id}.stay` (see functions/src/stay.ts) and turns on the
 * by-period patient lists, one hospital at a time.
 *
 * Dry run by default: reads every record and reports what would change.
 *
 *   node --no-warnings scripts/backfillStay.mjs --project <id> [--database neolink]
 *        [--institution <institutionId>]   only this hospital
 *        [--write]                         write the missing / wrong values
 *        [--enable]                        then, for each hospital whose records
 *                                          are ALL correct, set
 *                                          institutions/{id}.patientQueryMode = 'bounded'
 *        [--disable]                       set patientQueryMode = 'full' (switch back)
 *
 * Emulator: FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node --no-warnings scripts/backfillStay.mjs --project demo-neolink --write --enable
 * Production needs `gcloud auth application-default login` and explicit approval.
 *
 * Needs Node 22.18+ (reads the TypeScript calculator directly).
 * Cost: one read per record; one write per record that changes. Writes only if
 * the record has not changed since it was read (a newer save is handled by the
 * syncPatientStay function). Prints counts only, no patient details.
 */
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore, FieldPath } from 'firebase-admin/firestore';
import { computeStay, sameStay } from '../functions/src/stay.ts';

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(`--${name}`);
const arg = (name) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
};

const projectId = arg('project');
if (!projectId) {
  console.error('Usage: node --no-warnings scripts/backfillStay.mjs --project <id> [--database neolink] [--institution <id>] [--write] [--enable | --disable]');
  process.exit(1);
}
const databaseId = arg('database') || 'neolink';
const onlyInstitution = arg('institution');
const write = flag('write');
const enable = flag('enable');
const disable = flag('disable');
if (enable && disable) {
  console.error('Choose --enable or --disable, not both.');
  process.exit(1);
}

const app = initializeApp(process.env.FIRESTORE_EMULATOR_HOST ? { projectId } : { projectId, credential: applicationDefault() });
const db = getFirestore(app, databaseId);
const MODE_FIELD = 'patientQueryMode';
const PAGE = 300;

if (disable) {
  const ids = onlyInstitution ? [onlyInstitution] : (await db.collection('institutions').select().get()).docs.map((d) => d.id);
  let done = 0;
  for (const id of ids) {
    try { await db.doc(`institutions/${id}`).update({ [MODE_FIELD]: 'full' }); done++; } catch { console.log(`  ${id}: no such hospital record, skipped.`); }
  }
  console.log(`Switched ${done} hospital(s) back to loading every record.`);
  process.exit(0);
}

const perInst = new Map();
const entry = (id) => {
  if (!perInst.has(id)) perInst.set(id, { records: 0, ok: 0, missing: 0, wrong: 0, written: 0, skipped: 0, open: 0 });
  return perInst.get(id);
};

const writer = db.bulkWriter();
writer.onWriteError((err) => {
  // 9 = FAILED_PRECONDITION: the record changed after it was read; its own save fixes it.
  if (err.code === 9) return false;
  return err.failedAttempts < 5;
});

let last = null;
let read = 0;
for (;;) {
  let q = db.collection('patients');
  if (onlyInstitution) q = q.where('institutionId', '==', onlyInstitution);
  q = q.orderBy(FieldPath.documentId()).limit(PAGE);
  if (last) q = q.startAfter(last);
  const snap = await q.get();
  if (snap.empty) break;
  for (const d of snap.docs) {
    const data = d.data();
    const e = entry(String(data.institutionId || '(none)'));
    e.records++;
    const next = computeStay(data);
    if (next.active || next.endKey.startsWith('9999')) e.open++;
    if (sameStay(data.stay, next)) { e.ok++; continue; }
    if (data.stay === undefined) e.missing++; else e.wrong++;
    if (write) {
      writer.update(d.ref, { stay: next }, { lastUpdateTime: d.updateTime })
        .then(() => { e.written++; })
        .catch(() => { e.skipped++; });
    }
  }
  read += snap.size;
  last = snap.docs[snap.docs.length - 1];
  process.stderr.write(`\rread ${read} records…`);
}
await writer.close();
process.stderr.write('\n');

console.log(`${write ? 'WRITE' : 'DRY RUN'} · database ${databaseId}${onlyInstitution ? ` · hospital ${onlyInstitution}` : ''}`);
console.log('  hospital'.padEnd(34) + 'records'.padStart(9) + 'correct'.padStart(9) + 'missing'.padStart(9) + 'wrong'.padStart(7) + 'written'.padStart(9) + 'skipped'.padStart(9) + 'open'.padStart(7));
for (const [id, e] of [...perInst.entries()].sort((a, b) => b[1].records - a[1].records)) {
  console.log(`  ${id.slice(0, 30).padEnd(32)}${String(e.records).padStart(9)}${String(e.ok).padStart(9)}${String(e.missing).padStart(9)}${String(e.wrong).padStart(7)}${String(e.written).padStart(9)}${String(e.skipped).padStart(9)}${String(e.open).padStart(7)}`);
}

if (enable) {
  // Turn a hospital on only when a fresh read finds every record correct.
  const ids = onlyInstitution ? [onlyInstitution] : [...perInst.keys()].filter((id) => id !== '(none)');
  for (const id of ids) {
    const snap = await db.collection('patients').where('institutionId', '==', id).get();
    const bad = snap.docs.filter((d) => !sameStay(d.get('stay'), computeStay(d.data()))).length;
    if (bad) {
      console.log(`  ${id}: NOT switched on, ${bad} record(s) still without a correct stay (run --write again).`);
      continue;
    }
    try {
      // update(), not set(): never create a hospital record that does not exist.
      await db.doc(`institutions/${id}`).update({ [MODE_FIELD]: 'bounded' });
      console.log(`  ${id}: switched on (${snap.size} records checked).`);
    } catch {
      console.log(`  ${id}: no such hospital record, not switched on.`);
    }
  }
}
process.exit(0);
