# NeoLink Handover Guide

Status: local hardening and verification completed on 2026-08-10. Production
deployment has not been performed by this handover.

## What the system is

NeoLink is a React/Vite/TypeScript clinical-records application backed by:

- Firebase Authentication for identity.
- Firestore database `neolink` for clinical and referral records.
- Firebase Storage for generated reports and temporary audio.
- Cloud Functions in `asia-southeast1` for privileged integrations and AI/STT.
- Firebase Hosting for the web build.

The browser Firebase configuration is intentionally public. Authorization and
tenant isolation are enforced by Authentication, Firestore Rules, Storage
Rules, and server-side callable functions.

## Account model

There are exactly three active login classes, all using email and password:

- `SuperAdmin`: creates institutions, shared Institution Admin accounts, and
  Official accounts; manages global configuration and oversight.
- `Admin`: one shared account for each institution. This is the only
  institution login and is responsible for the institution workspace.
- `Official`: read/oversight access according to the assigned institution
  scope.

Department staff are metadata records used in clinical forms and reports. They
do not receive accounts, passwords, OTPs, UserIDs, or separate departmental
logins. The Institution Admin manages those records. Do not reintroduce
individual Doctor, Nurse, or departmental authentication without redesigning
the authorization model and rules.

Passwords are verified and stored only by Firebase Authentication. Account
metadata contains no password or password hash. The login screen supports
email/password sign-in and Firebase's generic password-reset email; it does
not support Google, OTP, UserID, browser credential lookup, or custom
password-reset approval flows.

## Referral workflow

The supported referral path is:

1. The signed-in shared Institution Admin opens `ReferralForm` for a patient
   belonging to the current institution.
2. The destination is selected from active, verified institution records.
   Arbitrary/custom destination IDs are rejected.
3. `services/referralService.ts` creates the referral and marks the source
   patient `Referred` in one Firestore transaction. The transaction rechecks
   the patient tenant and destination institution, preventing stale-screen and
   duplicate-routing races.
4. The referral carries a `referralDetails.patientSnapshot` (birth date,
   birth weight, gestation, family contact, address, drugs running at
   referral), because the receiving hospital cannot read the source record.
   A baby with a referral in progress (Pending, Accepted, Patient Admitted)
   cannot be referred again; after a decline or a no-show it can.
5. The receiving institution sees the referral in `ReferralManagementPage`
   and may accept it, decline it with a reason, mark that the baby did not
   arrive, or admit the baby.
6. Admitting (`ReferralAdmissionForm` → `services/referralAdmission.ts` →
   `admitReferral`) creates a new patient at the receiving hospital: outcome
   In Progress, admission type Outborn (Health Facility Referred), the
   snapshot's birth details and contact, weight on arrival, and
   `metadata.referralId`. The referral becomes `Patient Admitted` and is
   linked by `receivingInstitutionPatientId`. Drugs running at referral are
   shown but not added to the chart; the receiving doctor prescribes.
7. The receiving hospital discharges, records a death, or refers on in the
   patient record as usual. `hooks/useReferralOutcomeSync.ts` (Dashboard,
   doctors and admins) then moves the referral to `Patient Discharged` or
   `Patient Deceased`, so the referring hospital can follow the baby. Only
   outcomes from the last 60 days are checked.
8. After a decline or a no-show, the referring hospital can choose "Keep baby
   here" (`keepPatientAfterClosedReferral`): the baby goes back to In Progress
   and the referral history records "Kept at Referring Hospital".
9. Both patient records show `components/referrals/ReferralTrailCard.tsx`:
   where the baby came from, and each referral sent with its timeline.
10. Every mutation appends a bounded, actor-stamped status history entry.

The emulator seed has two hospitals (`college@neolink.test` is the second)
and one referral at each step; re-running the seed resets them.

The allowed lifecycle is:

```text
Pending -> Accepted -> Patient Admitted -> Patient Discharged
       \-> Rejected                  \-> Patient Deceased
```

Referral UI code must use the shared service. Do not add direct `addDoc`,
`updateDoc`, or patient side-effect writes to referral components. The rules
are the final authorization boundary even if a malicious client bypasses the
UI.

## Repository map

- `components/ReferralForm.tsx`: source-institution referral creation UI.
- `components/ReferralManagementPage.tsx`: current management/inbox UI.
- `components/ReferralInbox.tsx`: legacy-compatible inbox UI using the same
  service and rules.
- `components/ReferralStatusUpdate.tsx`: lifecycle update UI.
- `services/referralService.ts`: transactional referral write boundary.
- `firestore.rules`: tenant, role, schema, and lifecycle authorization.
- `storage.rules`: institution-scoped report access and user-scoped temporary
  audio access.
- `functions/src/aiProxy.ts`: server-side Gemini/OpenAI proxy.
- `functions/src/sttProxy.ts`: server-side Deepgram/ElevenLabs batch proxy.
- `functions/src/medGemmaProxy.ts`: server-side MedGemma proxy.
- `test/rules/firestore.rules.test.ts`: emulator-backed rules tests.
- `components/ClinicalCommandCenter.tsx`: focused operational landing view for
  structured review signals, bed pressure, admissions rhythm, quality gaps,
  and aggregate shift briefs.
- `components/AnalyticsPage.tsx` ("Unit performance") and
  `services/insights/`: MusQan/WHO quality scorecard, top gaps with actions,
  deaths by weight/origin/cause/timing, AI case-mix adjusted deaths vs
  expected. Definitions and sources: `docs/INSIGHTS_INDICATORS.md`. The
  detailed report builder remains available for formal/custom reports.
- `services/operationsIntelligenceService.ts`: deterministic, auditable
  surveillance and operations metrics. It is not a validated PEWS/PRISM or
  mortality model.
- `services/deathReviewService.ts`: separates certificate completion from
  mortality-review completion and action closure.
- `docs/AI_CLINICAL_OPERATIONS_ROADMAP.md`: KPI definitions, AI safety
  boundaries, death-review loop, validation gates, and evidence links.

## Local setup

```bash
npm install
npm --prefix functions install
cp .env.example .env
npm run dev
```

The root `.env` may contain browser Firebase/Supabase configuration and client
feature flags only. Configure provider credentials as server-only Functions
secrets/environment variables. Existing ignored `.env` files are not safe to
share automatically: inspect them before handover and remove/rotate any old
`VITE_*` provider key values.

## Verification

Run before handover or deployment:

```bash
npm run build
npm run test:run
npm run test:rules
npm --prefix functions run build
git diff --check
```

`npm run test:rules` starts a local Firestore emulator and uses the explicit
`127.0.0.1:8080` emulator host. It must be allowed to bind a local port.

## Deployment checklist

Deployment is a separate action from a local build. Before deploying:

1. Confirm the target Firebase project and Firestore database.
2. Rotate any provider key that was ever placed in a browser bundle or shared
   `.env` file.
3. Configure server-only Functions secrets, including AI/STT/MedGemma values.
4. Review Firestore indexes and run the rules suite against the target rules.
5. Deploy deliberately, for example:

   ```bash
   firebase deploy --only firestore:rules,storage,functions,hosting
   ```

6. If the target project still has retired legacy functions from an earlier
   release, delete them deliberately after confirming they are unused:
   `authenticateUser`, `migrateAllUsersToLookup`, `onOfficialWrite`,
   `onApprovedUserWrite`, `onInstitutionWrite`, `onDistrictAdminWrite`,
   `onSuperAdminWrite`, and `verifyAuthMode`.
7. Verify the exact Firebase deploy output, live callable functions, Hosting
   HTTP response, Firestore rules, Storage rules, and client referral flow.
8. Record the deployed function revision and Hosting URL for the next owner.

No production deployment, key rotation, or live-data migration is implied by
this local handover.

## Required data cleanup before enabling the tightened rules

- Institution documents used by the referral selector must be active and must
  not contain `password`, `passwordHash`, `adminPassword`, or
  `initialPassword` fields. Move credentials out of institution documents.
- Legacy referral documents should be migrated to the current status spelling,
  actor UID fields, bounded `statusUpdates`, and required referral fields
  before users attempt to update them.
- Review existing Storage download-token URLs. A URL containing a download
  token can bypass an SDK rules check; revoke/reissue exposed report URLs.
- Live Deepgram/ElevenLabs WebSocket transcription is intentionally disabled
  until an ephemeral-token or server-side relay design is implemented. Batch
  transcription remains available through authenticated callables.

## Operating principles

- Never log patient names, transcripts, clinical prompts, AI responses, or raw
  provider error payloads.
- Never trust institution IDs, roles, email addresses, status, or audit fields
  supplied by the browser; rules and callable code must derive or validate
  them.
- Treat a successful deterministic Firestore write as the primary operation.
  Non-critical integrations must not turn a saved clinical record into a
  false failure.
- Keep the generated `functions/lib` directory out of source control; the
  Functions predeploy hook builds it from `functions/src`.

## Clinical AI and mortality-review operating note

The default Analytics landing surface is the Clinical Command Center. It uses
structured patient observations and recorded operational data first; the
optional AI brief receives aggregate metrics without patient identifiers. The
brief is an operational aid and cannot diagnose, prescribe, calculate a
validated early-warning score, authorize escalation, or close a death review.

Current observation thresholds are provisional screening heuristics and must
be validated against local age-specific targets and an approved clinical
escalation pathway before interruptive alerts or outcome claims are enabled.
For every death, the certificate and the mortality learning loop are separate:
chronology, cause sequence, resuscitation detail, notification, modifiable
factors, owner, due date, action, and closure should be completed and verified.

## Medication chart and AI order reading

The Meds tab (`components/medications/`) is a structured chart: active orders
grouped by class with dose, the amount for the baby's latest recorded weight,
route, frequency, dosing times and day of therapy; a stopped list; and a
change history on each order.

- **Built-in neonatal formulary** (`services/medications/formulary.ts`): about
  70 drugs and treatments with their spoken and written names, usual routes,
  frequencies and wide neonatal dose ranges. The ranges exist to catch slips
  (decimal point, mg for mcg), not to replace the unit protocol, and are only
  applied to NICU and SNCU patients. Clinical leads should review the list
  against the unit formulary before go-live.
- **Safety checks** (`doseCheck.ts`): ceftriaxone with IV calcium, ceftriaxone
  in jaundice, aminoglycoside with vancomycin or furosemide, two
  aminoglycosides, duplicates, doses outside range, missing dose or frequency,
  and the 48-hour antibiotic review from day 3.
- **AI order reading** (`orderExtraction.ts`): dictated orders (ElevenLabs
  speech-to-text) and recent clinical notes are read into structured orders.
  The AI (OpenAI via `openaiProxy`, only for users who turned AI on, names
  removed first) is checked against the text: an order whose drug or words are
  not in the text is dropped and a dose whose number is not in the text is
  cleared. An on-device reader is used when AI is off, offline or fails.
- **Nothing changes the chart without the clinician**: every start, change and
  stop is shown against the chart, editable, and applied only when ticked
  (`reconcile.ts`). Applied orders keep the source words for audit. The voice
  note's own auto-apply (`ENABLE_AI_MEDICATION_AUTO_APPLY`) stays off; orders
  in notes surface on the Meds tab (badge and prompt) instead.

No Firestore rules changed: `medications` was already in the fields nurses may
update.

## Voice notes: standard layout and dictation check

- **Layout.** Notes are problem-oriented SOAP: SUBJECTIVE; OBJECTIVE (Vitals, Respiratory support, Feeds and fluids, Examination, Investigations); ASSESSMENT (impression and numbered problems); PLAN (numbered to match). The server (`generateFastClinicalNote`) adds the patient line, the date and time (24-hour, IST) and the author from the record; the AI writes only the body.
- **Wording.** `services/clinicalNote/noteStandards.ts` applies The Joint Commission "Do Not Use" list and ISMP error-prone abbreviations (U/IU → units, QD → daily, trailing and leading zeros, MS/MSO4/MgSO4, cc, µg, OD in a dose, SQ) and flags "D/C".
- **Check.** `services/clinicalNote/noteCheck.ts` compares the note with the dictation on the device: a number or a known drug in the note that was not said is listed on the note ("Check N items against the dictation"), and so is a drug name the AI corrected from what speech-to-text heard. The dictation is kept on the note (`note.voice`, capped at 8,000 characters) and shown under "What was said".
- **Speed.** The voice screen sends a warm-up call when it opens (at most once a minute); the server runs the rate limit and the access check together and reuses its connection to OpenAI. On the patient page the screen closes as soon as Done is tapped; the note is written and saved in the background. If the AI is unavailable, the dictation is saved as spoken rather than lost.
- **Orders from notes.** For notes with a PLAN heading, the medication chart reads orders only from the plan.
- **Deploy.** The server part needs `firebase deploy --only functions:generateFastClinicalNote` as well as hosting. Until then the old server prompt keeps working with the new app (the checks still run).
