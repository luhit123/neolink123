# NeoLink Security Review

Review date: 2026-08-10

Scope: browser application, referral workflow, Firestore/Storage rules,
callable AI/STT boundaries, environment handling, and handover readiness.

## Executive result

The main referral and provider-secret vulnerabilities found during review have
been corrected locally. The code now has a transactional referral write path,
tenant-aware rules, bounded lifecycle transitions, authenticated server-side AI
and STT proxy calls, and emulator coverage for the Firestore authorization
matrix.

Local evidence at the end of this pass:

- `npm run test:run`: unit/component suite passed.
- `npm run build`: Vite production build passed.
- `npm --prefix functions run build`: Functions TypeScript build passed.
- `npm run test:rules`: Firestore emulator rules suite passed.
- `git diff --check`: no whitespace errors.

These results do not prove production deployment, production configuration,
credential rotation, or live-data migration.

## Findings addressed

### Critical: browser/provider credential exposure — fixed

AI, STT, RunPod, and MedGemma calls are routed through authenticated Cloud
Functions. Provider secrets are no longer read from `VITE_*` browser variables.
The browser only receives Firebase web configuration and client feature flags.

### Critical: provider master-key leakage through callable functions — fixed

The streaming-key callables no longer return Deepgram or ElevenLabs master
keys. They fail closed until an ephemeral token or server-side WebSocket relay
exists. Batch transcription uses authenticated server proxies.

### Critical: referral tenant/race vulnerability — fixed

Referral creation is now a Firestore transaction that re-reads the patient and
destination institution, checks the source tenant and active destination, and
writes the referral plus patient outcome atomically. Custom/unverified routing
targets are rejected.

### High: arbitrary referral document mutation — fixed

The UI uses `services/referralService.ts`, which restricts fields, stamps actor
UIDs, caps history, validates text sizes, and enforces the lifecycle. Rules
independently enforce immutable identity fields, institution boundaries, role
checks, allowed status transitions, and status-history structure.

### High: unauthenticated or over-broad data access — fixed

Rules now restrict institution, official, approved-user, super-admin, patient,
and referral access according to authentication, role, and institution. The
institution selector reads only active institution records that do not expose
credential fields.

### High: unbounded AI/STT cost and payload abuse — fixed

Callable proxies enforce authentication, per-user rate limits, model
allowlists, payload limits, message/content validation, audio MIME validation,
and decoded audio size limits. Client-visible errors are generic.

### High: sensitive diagnostics — reduced/fixed in reviewed paths

Reviewed AI/STT paths no longer log transcripts, AI responses, prompts, or raw
provider error bodies. The referral UI also no longer exposes raw Firestore
error messages to end users.

### High: password material rewritten on login — fixed

The existing-user login path no longer writes a supplied password into the
user document. Password verification remains Firebase Authentication's job.

### Critical: plaintext password-reset storage — fixed

The browser no longer looks up credential collections or writes a new password
to Firestore. The custom password-reset approval/request workflow was removed.
Users receive only Firebase's generic email/password reset email, and account
existence is not disclosed by the client error message.

### High: unnecessary login paths and account creation — fixed

Google, OTP, UserID, browser credential lookup, individual departmental account
creation, and legacy password migration paths are no longer active. The
SuperAdmin manages institution accounts, while each institution Admin can now
create, disable, update, and remove individual Doctor, Nurse, and Data Operator
email/password accounts through trusted callables. Passwords remain exclusively
in Firebase Authentication.

## Residual risks and required follow-up

1. The deployed CSP no longer allows `unsafe-eval`. `unsafe-inline` remains in
   `style-src` for the current utility/UI styling stack; replace it with a
   nonce/hash-based style policy after confirming the runtime requirements.
2. Existing ignored local `.env` files may still contain legacy provider-key
   names or values. Inspect and rotate those credentials before handover or
   release. Do not share them with the successor.
3. Legacy institution documents containing credential fields will not be
   readable through the tightened institution selector. Migrate those records
   first; never relax the read rule to accommodate them.
4. Doctor/Admin clinical updates remain intentionally broad in legacy patient
   documents. Nurse and Data Operator writes are now restricted to admission,
   demographic, and bedside-entry fields and cannot add clinical documentation.
   A future pass should move sensitive Doctor/Admin transitions to explicit
   service methods and narrow affected fields by workflow.
5. Storage download-token URLs are bearer credentials. Audit and revoke any
   report URL that was copied outside the intended institution.
6. Live streaming transcription is deliberately unavailable. Implement an
   ephemeral provider token or server relay before re-enabling it; never return
   a provider master key to the browser.
7. The repository contains older, overlapping AI/clinical services. The
   reviewed provider paths are server-backed, but unused duplicates should be
   removed in a separate behavior-tested cleanup.
8. Clinical surveillance thresholds are provisional heuristics, not validated
   pediatric early-warning criteria. Complete local clinical validation,
   calibration, human-factors review, and silent prospective monitoring before
   enabling interruptive alerts or representing them as mortality prediction.

## Handover acceptance criteria

- The successor can run the commands in `docs/HANDOVER.md`.
- Firebase project, database, Functions region, and deployment owner are
  documented and confirmed.
- All production provider credentials are server-only, rotated, and stored in
  the approved secret mechanism.
- Rules tests pass against the intended rules files.
- The referral lifecycle is tested with two institutions and two authenticated
  users, including denied cross-tenant reads/writes.
- A live test confirms create, receive, accept/reject, admit, discharge/death,
  and audit-history behavior without manually editing Firestore documents.
