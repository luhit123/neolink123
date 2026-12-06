# Insights: what is measured and why

The Insights screens show a small set of measures that India's newborn programmes and WHO use to judge a newborn unit. Each one shows where care can stop babies from dying. Every number on screen comes from routine NeoLink records. There is no extra data entry.

| Screen | Question it answers |
|---|---|
| **Unit performance** (`components/AnalyticsPage.tsx`) | How is the unit doing, what should we fix first, and where are babies dying? |
| **Mortality review** (`components/DeathAnalyticsPage.tsx`) | For the death review meeting: why and when babies died, which avoidable factors were present, and which deaths still need their paperwork. |
| **AI Analysis** (`components/aiAnalysis/`) | Deeper patterns: risk factors, districts, referral delays, facilities, and the risk watchlist. |
| **Report builder** (`AIReportsPage.tsx`) | Formal printable reports. |

The calculations are in `services/insights/unitPerformance.ts`, with tests. The case-mix adjustment is in `services/insights/caseMix.ts`.

## Counting rules

- **Rates count stays that finished in the period.** A stay finishes when the baby goes home, steps down, is referred out, leaves against advice, or dies.
- **Admissions** count stays that started in the period.
- **Too few to judge.** A measure is coloured only when at least 10 babies are counted. With fewer, the number is shown in grey. Bed occupancy is the exception: it is always coloured.
- **Comparisons:**
  - "vs previous" compares against the period of the same length just before.
  - Baseline targets use the 12 months before the period.
- **Temperatures** above 45 are read as °F and converted. Values outside 30–43 °C are ignored. The admission temperature is the admission vital sign, or the first note within 6 hours of admission.

## The scorecard

| Measure | Definition | Target | Kind | Source |
|---|---|---|---|---|
| Babies who died | Deaths ÷ finished stays | 20% below own previous 12 months | Baseline | MusQan KPI |
| Babies under 2.5 kg who went home alive | Alive home ÷ finished stays < 2500 g | ≥ 75% | Official | MusQan KPI |
| Left against advice | LAMA + DAMA + discharge on request ÷ finished stays | 20% below baseline | Baseline | MusQan KPI |
| Referred out | Referred ÷ finished stays | 20% below baseline | Baseline | MusQan KPI |
| Warm on arrival | First temperature 36.5–37.5 °C ÷ admissions with a temperature | ≥ 80% | Working (no national target) | WHO SSNB indicator (2025) |
| Steroids before preterm birth | Mother got antenatal steroids ÷ admissions < 34 weeks with it recorded | ≥ 80% | Working | WHO SSNB indicator; ENAP priority |
| Only breast milk at discharge | Breastfeeding or expressed breast milk only ÷ discharged alive with feeding recorded | ≥ 80% | Official | MusQan KPI; WHO |
| Deaths documented | Deaths with a saved death certificate ÷ deaths | 100% (every death) | Official | MoHFW Child Death Review |
| Bed occupancy | Inpatient days × 100 ÷ (beds × days) | ≤ 100% | Official | SUMAN formula |
| Key details recorded | Admissions with birth weight, gestation and admission temperature all recorded | ≥ 95% | Working | WHO (case-note completeness) |

**Status colours:**
- Green means on target.
- Amber means within a margin of the target.
- Red means "act now".

For baseline measures:
- Green means at or below the 20%-reduction target.
- Amber means between the target and the old baseline.
- Red means worse than the baseline.

## "Where to focus"

These are at most three gaps.
- Ranking is by roughly how many babies each gap affects, weighted so that deaths count most.
- Each gap carries one action and the evidence behind it.
- An extra gap appears when babies born elsewhere die at least 1.3× as often as babies born in the unit, with at least 30 babies in each group.

## Deaths against expected (AI)

Observed deaths ÷ expected deaths is the standard way to compare fairly when the case mix changes.
- **Where "expected" comes from:** the AI Analysis risk model, a penalised logistic regression on recorded risk factors.
- **How it is trained:** on the unit's own finished stays from the 12 months before the period.
- **How it is applied:** to the stays that finished in the period.
- **The 95% range:** Byar's approximation for a Poisson count.
- **When it is withheld:**
  - the model fails its own accuracy check;
  - or there are fewer than 20 finished stays in the period.

The result is a guide for review, not a verdict on care. Risk scores built in low- and middle-income settings are rarely validated outside the place they were built.

## Not measured yet

**Kangaroo mother care** is a key MusQan and WHO measure. MusQan tracks it as median KMC hours; WHO tracks it as KMC started for babies < 2500 g. NeoLink has no field for it yet, so the page says so instead of guessing.

## Sources

- **MusQan:** NHSRC/MoHFW, *MusQan: Ensuring Child-Friendly Services in Public Health Facilities*, KPIs for SNCU (2022). https://qps.nhsrcindia.org/sites/default/files/2022-07/MusQan_for_Quality_Nodal%20_20July2022.pdf
- **WHO SSNB quality indicators:** Day LT et al., *Prioritised quality-of-care indicators for small and sick newborns*, BMJ Open 2025. https://pmc.ncbi.nlm.nih.gov/articles/PMC12542562/
- **WHO standards:** *Standards for improving the quality of care for small and sick newborns in health facilities* (2020). https://www.who.int/publications/i/item/9789240010765
- **SUMAN:** NHSRC, *SUMAN guidelines* (2020): bed-occupancy formula. https://nhsrcindia.org/sites/default/files/2021-06/2.SUMAN%20Guidelines_2020.pdf
- **Child Death Review:** MoHFW, *Child Death Review operational guidelines*: facility review form within 48 hours. https://www.nhsrcindia.org/sites/default/files/2021-06/15.CDR%20Operational%20Guidelines.pdf
- **INAP:** *India Newborn Action Plan*: single-digit NMR by 2030. https://nhm.gov.in/images/pdf/programmes/INAP-progress_card_2020.pdf
- **Hypothermia on admission and death:**
  - 21 Kenyan units, OR 1.35: https://www.ncbi.nlm.nih.gov/pmc/articles/PMC12374117/
  - Ethiopia, about 2×: https://doi.org/10.3389/fped.2024.1272104
- **KMC:** WHO (Nov 2025), KMC immediately after birth for all preterm and low-birth-weight babies. https://www.who.int/news/item/14-11-2025-who-promotes-lifesaving-intervention-for-small-and-preterm-babies-on-first-official-world-prematurity-day
- **Inborn vs outborn mortality in Indian SNCUs:** https://pmc.ncbi.nlm.nih.gov/articles/PMC11927861/
- **Case-mix adjusted (standardised) mortality:** https://www.ncbi.nlm.nih.gov/pmc/articles/PMC3618107/
- **Validity of LMIC risk scores:** https://pmc.ncbi.nlm.nih.gov/articles/PMC7237621/
