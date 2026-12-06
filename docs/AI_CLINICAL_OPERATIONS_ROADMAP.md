# NeoLink clinical operations intelligence

## Purpose

NeoLink should improve the reliability of care delivery, not simply produce attractive summaries. The primary outcomes are fewer preventable deaths, less avoidable morbidity, faster recognition of deterioration, safer referrals, better use of beds, and a closed learning loop after deaths and near misses.

The product therefore separates three layers:

1. **Recorded evidence** — structured observations, progress notes, admissions, outcomes, bed capacity, referrals, death certificates, and review actions.
2. **Deterministic surveillance** — transparent rules that surface stale observations, concerning changes, data gaps, capacity pressure, and documentation coverage. These are screening signals, not diagnoses or validated early-warning scores.
3. **AI synthesis** — an optional, aggregate-only assistant that explains patterns and proposes verifiable operational actions. It must not diagnose, prescribe, calculate a clinical score, or close a review autonomously.

This separation follows the safety direction in the WHO guidance on ethics and governance of AI for health and the FDA clinical decision support guidance. A language model can produce a plausible but wrong answer; clinical users must be able to inspect the source facts and remain responsible for decisions.

## Current implementation

- `services/operationsIntelligenceService.ts` calculates current occupancy, admissions rhythm, a transparent baseline for the next 24 hours, structured observation signals, data-quality gaps, and selected newborn-care documentation indicators.
- `services/operationsAiService.ts` sends aggregate metrics only to the authenticated AI proxy. It has a deterministic fallback, a short output contract, and explicit limitations.
- `components/ClinicalCommandCenter.tsx` is the focused landing view for “what needs attention now?”
- `components/AnalyticsPage.tsx` (Unit performance) provides the quality scorecard, gaps and mortality views without removing the detailed report builder (see `docs/INSIGHTS_INDICATORS.md`).
- `services/deathReviewService.ts` distinguishes a legal certificate from a completed mortality review.
- `DeathCertificateModal` now captures a review status, action owner, due date, modifiable factors, and a verified improvement action.

The current oxygen, capillary-refill, temperature, trend, and keyword thresholds are **provisional screening heuristics**. They are not PEWS, PRISM, sepsis criteria, or a mortality model. They must be validated against local practice, age-specific targets, oxygen context, device accuracy, and a clinician-labelled retrospective dataset before they are used for alerting or performance claims.

## KPI framework

Every dashboard metric should show its denominator, date window, unit, and data-quality caveat.

### Safety and deterioration

- Active patients with a current structured observation.
- Active patients with an observation older than the local policy interval.
- Urgent and priority review signals, with time from signal to documented human review.
- Deterioration signal → escalation decision → referral/transfer/resuscitation timestamps.
- Unexpected PICU transfer, cardiac arrest, emergency intubation, and near-miss counts.
- False-positive rate, missed-event rate, and alarm burden after local validation.

The key measure is not “how many alerts AI generated.” It is whether a reliable signal led to timely human assessment and an appropriate documented response.

### Capacity and flow

- Occupied beds / staffed beds, separately for NICU inborn, NICU outborn, PICU, SNCU, HDU, and general ward where configured.
- Admissions in the last 24 hours, 7 days, and 28 days.
- Admission peak hour and day-of-week pattern.
- Median length of stay, discharge-ready patients, step-down candidates, referral turnaround, and bed-blocking reasons.
- A baseline admissions forecast with its lookback window. It must be labelled as a baseline until a locally validated forecasting model exists.

Capacity alerts should trigger a human flow huddle: expected discharges, equipment, staffing, transfer readiness, referral acceptance, and safety constraints.

### Outcomes and quality

- Deaths, discharges, referrals, and completed outcomes, with a clearly named denominator.
- Case fatality among outcomes in the same 28-day admission window. Do not call this a population mortality rate.
- Neonatal documentation indicators such as antenatal steroid exposure in eligible preterm records, antibiotic documentation, CPAP documentation, and late-sepsis language after 48 hours. These are documentation/surveillance signals, not proof of treatment quality or diagnosis.
- Missing admission date, missing outcome, missing progress note, and incomplete death-review fields.

### Death review and learning loop

For every death, the system should make visible:

- exact date and time of death;
- admission-to-death chronology and terminal events;
- immediate, antecedent, underlying, and contributing causes where applicable;
- resuscitation attempt, response, duration, and stopping decision;
- death classification and NHM/child-death category;
- CDR status and required notification trail;
- modifiable factors, a verified improvement action, named owner, due date, status, and closure evidence.

“Certificate saved” and “review complete” must remain different states. AI-generated cause suggestions or summaries may help a clinician draft, but they are not evidence of review completion.

## Recommended improvement loop

1. **Detect:** a structured signal, adverse event, death, near miss, capacity bottleneck, or documentation gap appears.
2. **Verify:** a clinician or designated reviewer checks the source record and labels the event as valid, invalid, or data-quality related.
3. **Understand:** the team records chronology, contributing factors, service barriers, and whether any factor was modifiable.
4. **Act:** an improvement action is assigned to a named owner with a due date and measurable completion criterion.
5. **Close:** the owner records the response; a reviewer verifies completion; the next dashboard cycle checks whether the gap recurs.

This is aligned with WHO maternal/perinatal death surveillance and response materials and the India NHM child-death review mechanism: identification and notification are only the beginning; review, action, ownership, and follow-up are required to strengthen care.

## AI roadmap

### Phase 1 — safe operational assistance

- Aggregate shift briefs with source metrics.
- Admission and occupancy pattern summaries.
- Documentation-gap prioritisation.
- Mortality-review queue summarisation without patient identifiers.

### Phase 2 — validated longitudinal analytics

- Locally labelled deterioration episodes using vital trends, respiratory support, escalation, and outcomes.
- Calibration and subgroup performance by age band, unit, birth weight, gestation, and admission type.
- Human-review latency and alarm burden dashboards.
- Capacity forecasting evaluated prospectively against a simple baseline.

### Phase 3 — decision-support evaluation

- Only after retrospective and silent prospective validation should a signal be considered for workflow notification.
- Every notification needs a visible evidence trace, a suppression/acknowledgement path, an audit log, a safety owner, and a rollback plan.
- No autonomous diagnosis, treatment, referral acceptance, discharge, death certification, or resuscitation decision.

## Validation gates before clinical use

- Clinician-approved label definitions and local thresholds.
- Retrospective test set with missing-data handling and clear inclusion/exclusion rules.
- Sensitivity, specificity, positive predictive value, negative predictive value, calibration, and alert-rate reporting.
- Subgroup and unit-level equity checks.
- Human-factors testing for alarm fatigue and actionability.
- Prospective silent run before any interruptive alert.
- Named clinical owner, versioned model/rules, audit trail, monitoring, and rollback.

## Evidence and reference material

- [WHO: Ethics and governance of artificial intelligence for health](https://www.who.int/publications/i/item/9789240029200)
- [WHO: Calls for safe and ethical AI for health](https://www.who.int/news/item/16-05-2023-who-calls-for-safe-and-ethical-ai-for-health)
- [FDA: Clinical Decision Support Software guidance](https://www.fda.gov/regulatory-information/search-fda-guidance-documents/clinical-decision-support-software)
- [ILCOR systematic review of pediatric early warning systems](https://pubmed.ncbi.nlm.nih.gov/35801231/)
- [Multicentre validation of a pediatric deep-learning early warning system](https://pubmed.ncbi.nlm.nih.gov/36442471/)
- [WHO: Quality measurement and improvement guide](https://www.who.int/publications/i/item/9789240105737)
- [WHO: Maternal and perinatal death surveillance and response](https://www.who.int/teams/maternal-newborn-child-adolescent-health-and-ageing/maternal-health/maternal-and-perinatal-death-surveillance-and-response)
- [WHO: Pediatric mortality audit operational guide](https://www.who.int/publications/i/item/9789241515184)
- [NHM India: Child Death Review Mechanism](https://nhm.gov.in/index1.php?lang=1&level=0&lid=762&linkid=489)
- [NHM India: Facility Based Newborn Care Operational Guidelines 2025](https://nhm.gov.in/images/pdf/programmes/CH-Programmes/FBNC/FBNC%20Operational%20Guidelines%202025.pdf)
