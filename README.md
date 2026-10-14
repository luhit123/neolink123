<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://github.com/user-attachments/assets/0aa67016-6eaf-458a-adb2-6e31a0763ed6" />
</div>

# NeoLink PICU/NICU Medical Records

NeoLink is a Firebase-backed clinical records application for PICU/NICU teams.
The operational and security handover documentation is in
[`docs/HANDOVER.md`](docs/HANDOVER.md) and [`docs/SECURITY_REVIEW.md`](docs/SECURITY_REVIEW.md).

The product has three email/password login classes: one SuperAdmin, one shared
Admin account per institution, and Official accounts. Departmental staff are
metadata only and never receive individual logins. The referral workflow is
transactional and tenant-scoped; the shared Institution Admin sends and
receives referrals for the institution.

## Run Locally

**Prerequisites:** Node.js 20+ and access to the Firebase project.


1. Install dependencies: `npm install`
2. Copy `.env.example` to `.env` and fill only browser Firebase/Supabase
   configuration. Never place provider credentials in a `VITE_*` variable.
3. Configure AI/STT credentials in Cloud Functions using the server-only
   variables documented in [`ENVIRONMENT_SETUP.md`](ENVIRONMENT_SETUP.md).
4. Run the app: `npm run dev`

Useful verification commands:

```bash
npm run build
npm run test:run
npm run test:rules
npm --prefix functions run build
```
