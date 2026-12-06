/**
 * Read-only scale report for the `patients` collection.
 *
 * Prints, per institution: number of records, number in care, and record
 * sizes (median, 95th percentile, largest, how many are near the 1 MiB
 * Firestore limit), plus how much data one dashboard downloads today.
 * It prints numbers only: no names, notes or other patient details.
 *
 * Emulator:
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node scripts/measureScale.mjs --project demo-neolink
 * Production (read-only; needs `gcloud auth application-default login`):
 *   node scripts/measureScale.mjs --project medilink-f2b56
 *
 * Cost: one read per patient record (records are read 300 at a time).
 */
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore, FieldPath } from 'firebase-admin/firestore';

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const projectId = arg('project');
if (!projectId) {
  console.error('Usage: node scripts/measureScale.mjs --project <project-id> [--database neolink]');
  process.exit(1);
}
const databaseId = arg('database') || 'neolink';
const app = initializeApp(process.env.FIRESTORE_EMULATOR_HOST ? { projectId } : { projectId, credential: applicationDefault() });
const db = getFirestore(app, databaseId);

// Firestore storage-size rules: https://firebase.google.com/docs/firestore/storage-size
const enc = new TextEncoder();
const sizeOf = (v) => {
  if (v === null || v === undefined) return 1;
  if (typeof v === 'boolean') return 1;
  if (typeof v === 'number') return 8;
  if (typeof v === 'string') return enc.encode(v).length + 1;
  if (typeof v.toMillis === 'function') return 8; // Timestamp
  if (typeof v.latitude === 'number' && typeof v.longitude === 'number') return 16;
  if (typeof v.path === 'string' && typeof v.firestore === 'object') return enc.encode(v.path).length + 16;
  if (v instanceof Uint8Array || Buffer.isBuffer(v)) return v.length;
  if (Array.isArray(v)) return v.reduce((s, x) => s + sizeOf(x), 0);
  if (typeof v === 'object') {
    let s = 0;
    for (const [k, x] of Object.entries(v)) s += enc.encode(k).length + 1 + sizeOf(x);
    return s;
  }
  return 8;
};
const docSize = (id, data) => enc.encode('patients').length + 1 + enc.encode(id).length + 1 + 16 + sizeOf(data) + 32;

const HEAVY = ['progressNotes', 'medications', 'editHistory', 'savedDischargeSummary', 'savedDeathCertificate', 'deletedDeathCertificates', 'labResults'];
const isActive = (o) => !o || o === 'In Progress' || o === 'Step Down';
const pct = (arr, p) => (arr.length ? arr[Math.min(arr.length - 1, Math.floor((p / 100) * arr.length))] : 0);
const kb = (b) => `${(b / 1024).toFixed(1)} KB`;
const mb = (b) => `${(b / 1024 / 1024).toFixed(1)} MB`;

const perInst = new Map();
const heavyBytes = Object.fromEntries(HEAVY.map((f) => [f, 0]));
let all = [];
let totalBytes = 0;
let maxNotes = 0;
let last = null;
let read = 0;

for (;;) {
  let q = db.collection('patients').orderBy(FieldPath.documentId()).limit(300);
  if (last) q = q.startAfter(last);
  const snap = await q.get();
  if (snap.empty) break;
  for (const d of snap.docs) {
    const data = d.data();
    const bytes = docSize(d.id, data);
    const inst = String(data.institutionId || '(none)');
    const e = perInst.get(inst) || { count: 0, active: 0, bytes: 0, sizes: [] };
    e.count++;
    if (isActive(data.outcome)) e.active++;
    e.bytes += bytes;
    e.sizes.push(bytes);
    perInst.set(inst, e);
    all.push(bytes);
    totalBytes += bytes;
    for (const f of HEAVY) if (data[f] !== undefined) heavyBytes[f] += sizeOf(data[f]);
    if (Array.isArray(data.progressNotes)) maxNotes = Math.max(maxNotes, data.progressNotes.length);
  }
  read += snap.size;
  last = snap.docs[snap.docs.length - 1];
  process.stderr.write(`\rread ${read} records…`);
}
process.stderr.write('\n');

all.sort((a, b) => a - b);
console.log(`\nPatients: ${all.length} records, ${mb(totalBytes)} in total`);
console.log(`Record size: median ${kb(pct(all, 50))}, p95 ${kb(pct(all, 95))}, largest ${kb(all.at(-1) || 0)}`);
console.log(`Near the 1 MiB limit: ${all.filter((b) => b > 500_000).length} over 500 KB, ${all.filter((b) => b > 800_000).length} over 800 KB`);
console.log(`Most progress notes in one record: ${maxNotes}`);
console.log('\nShare of bytes by heavy field:');
for (const f of HEAVY) console.log(`  ${f.padEnd(26)} ${totalBytes ? ((heavyBytes[f] / totalBytes) * 100).toFixed(1) : '0.0'}%`);

console.log('\nPer institution (what one dashboard downloads on a cold start today):');
console.log('  institutionId'.padEnd(34) + 'records'.padStart(9) + 'in care'.padStart(9) + 'download'.padStart(12) + 'p95 rec'.padStart(11) + 'largest'.padStart(11));
for (const [inst, e] of [...perInst.entries()].sort((a, b) => b[1].bytes - a[1].bytes)) {
  e.sizes.sort((a, b) => a - b);
  console.log(`  ${inst.slice(0, 30).padEnd(32)}${String(e.count).padStart(9)}${String(e.active).padStart(9)}${mb(e.bytes).padStart(12)}${kb(pct(e.sizes, 95)).padStart(11)}${kb(e.sizes.at(-1)).padStart(11)}`);
}
process.exit(0);
