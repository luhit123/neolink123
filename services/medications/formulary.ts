/**
 * A small built-in neonatal formulary: the drugs and treatments a newborn unit
 * charts most often, with the names they are spoken and written as, their
 * class, usual routes and frequencies, and the usual NEONATAL dose range.
 *
 * The ranges are deliberately wide. They are there to catch clear slips (a
 * missed decimal point, mg written for mcg, a 10x error), not to replace the
 * unit's own protocol. Dose checks are only run for newborn units.
 */

export type DrugClass =
  | 'antimicrobial'
  | 'antifungal-antiviral'
  | 'cardiovascular'
  | 'respiratory'
  | 'neuro'
  | 'analgesia-sedation'
  | 'fluids'
  | 'feeds'
  | 'blood'
  | 'vitamins'
  | 'phototherapy'
  | 'other';

export const CLASS_META: Record<DrugClass, { label: string; order: number }> = {
  phototherapy: { label: 'Phototherapy', order: 0 },
  antimicrobial: { label: 'Antibiotics', order: 1 },
  'antifungal-antiviral': { label: 'Antifungals and antivirals', order: 2 },
  cardiovascular: { label: 'Heart and circulation', order: 3 },
  respiratory: { label: 'Breathing', order: 4 },
  neuro: { label: 'Seizures', order: 5 },
  'analgesia-sedation': { label: 'Pain and sedation', order: 6 },
  fluids: { label: 'IV fluids and electrolytes', order: 7 },
  blood: { label: 'Blood products', order: 8 },
  feeds: { label: 'Feeds', order: 9 },
  vitamins: { label: 'Vitamins and supplements', order: 10 },
  other: { label: 'Other', order: 11 },
};

export type AmountUnit = 'mg' | 'mcg' | 'g' | 'mL' | 'units' | 'mEq';
export type DosePer = 'dose' | 'min' | 'hour' | 'day';

export interface DoseSpec {
  min: number;
  max: number;
  unit: AmountUnit;
  perKg: boolean;
  per: DosePer;
  /** Only for these routes (e.g. oral furosemide). */
  routes?: string[];
  label?: string;
}

export interface FormularyDrug {
  id: string;
  name: string;
  aliases: string[];
  cls: DrugClass;
  routes: string[];
  frequencies: string[];
  doses: DoseSpec[];
  /** Usual dose, written for the clinician. */
  usual?: string;
  /** One safety point worth seeing at the bedside. */
  caution?: string;
  /** Doses commonly chosen, offered as quick picks. */
  quickDoses?: string[];
  /** Treatments (phototherapy, feeds) that have no dose to check. */
  noDose?: boolean;
}

const mgkg = (min: number, max: number, extra: Partial<DoseSpec> = {}): DoseSpec => ({ min, max, unit: 'mg', perKg: true, per: 'dose', ...extra });
const mcgkgmin = (min: number, max: number): DoseSpec => ({ min, max, unit: 'mcg', perKg: true, per: 'min', label: 'infusion' });
const mlkg = (min: number, max: number, per: DosePer = 'dose'): DoseSpec => ({ min, max, unit: 'mL', perKg: true, per });

export const FORMULARY: FormularyDrug[] = [
  // ── Antibiotics ──────────────────────────────────────────────────────────
  { id: 'ampicillin', name: 'Ampicillin', aliases: ['ampicillin', 'ampicilin', 'amp'], cls: 'antimicrobial', routes: ['IV', 'IM'], frequencies: ['q12h', 'q8h'], doses: [mgkg(25, 100)], usual: '50 mg/kg/dose; 100 mg/kg/dose for meningitis', quickDoses: ['50 mg/kg', '100 mg/kg'] },
  { id: 'gentamicin', name: 'Gentamicin', aliases: ['gentamicin', 'gentamycin', 'genta', 'gent'], cls: 'antimicrobial', routes: ['IV', 'IM'], frequencies: ['q24h', 'q36h', 'q48h'], doses: [mgkg(2.5, 5)], usual: '4–5 mg/kg/dose every 24–48 h by gestation', caution: 'Check levels and urine output.', quickDoses: ['4 mg/kg', '5 mg/kg'] },
  { id: 'amikacin', name: 'Amikacin', aliases: ['amikacin', 'amikacine', 'amika'], cls: 'antimicrobial', routes: ['IV', 'IM'], frequencies: ['q24h', 'q36h', 'q48h'], doses: [mgkg(7.5, 20)], usual: '15 mg/kg/dose every 24–48 h by gestation', caution: 'Check levels and urine output.', quickDoses: ['15 mg/kg'] },
  { id: 'cefotaxime', name: 'Cefotaxime', aliases: ['cefotaxime', 'cefotaxim', 'claforan'], cls: 'antimicrobial', routes: ['IV', 'IM'], frequencies: ['q12h', 'q8h', 'q6h'], doses: [mgkg(25, 50)], usual: '50 mg/kg/dose', quickDoses: ['50 mg/kg'] },
  { id: 'ceftriaxone', name: 'Ceftriaxone', aliases: ['ceftriaxone', 'ceftriaxon', 'rocephin'], cls: 'antimicrobial', routes: ['IV', 'IM'], frequencies: ['q24h'], doses: [mgkg(50, 100)], usual: '50 mg/kg/dose once daily; 100 mg/kg for meningitis', caution: 'Avoid in jaundiced or preterm newborns; never with IV calcium.', quickDoses: ['50 mg/kg'] },
  { id: 'ceftazidime', name: 'Ceftazidime', aliases: ['ceftazidime', 'fortum'], cls: 'antimicrobial', routes: ['IV'], frequencies: ['q12h', 'q8h'], doses: [mgkg(25, 50)], usual: '30–50 mg/kg/dose', quickDoses: ['50 mg/kg'] },
  { id: 'cefepime', name: 'Cefepime', aliases: ['cefepime'], cls: 'antimicrobial', routes: ['IV'], frequencies: ['q12h', 'q8h'], doses: [mgkg(30, 50)], usual: '30–50 mg/kg/dose', quickDoses: ['50 mg/kg'] },
  { id: 'meropenem', name: 'Meropenem', aliases: ['meropenem', 'meropenam', 'mero'], cls: 'antimicrobial', routes: ['IV'], frequencies: ['q12h', 'q8h'], doses: [mgkg(20, 40)], usual: '20 mg/kg/dose; 40 mg/kg/dose for meningitis', quickDoses: ['20 mg/kg', '40 mg/kg'] },
  { id: 'piperacillin-tazobactam', name: 'Piperacillin-tazobactam', aliases: ['piperacillin tazobactam', 'piperacillin-tazobactam', 'piperacillin', 'pip taz', 'pip-taz', 'piptaz', 'tazobactam'], cls: 'antimicrobial', routes: ['IV'], frequencies: ['q12h', 'q8h'], doses: [mgkg(50, 100)], usual: '100 mg/kg/dose (as piperacillin)', quickDoses: ['100 mg/kg'] },
  { id: 'vancomycin', name: 'Vancomycin', aliases: ['vancomycin', 'vancomycine', 'vanco'], cls: 'antimicrobial', routes: ['IV'], frequencies: ['q24h', 'q12h', 'q8h'], doses: [mgkg(10, 20)], usual: '10–15 mg/kg/dose', caution: 'Check trough levels.', quickDoses: ['15 mg/kg'] },
  { id: 'cloxacillin', name: 'Cloxacillin', aliases: ['cloxacillin', 'flucloxacillin', 'clox'], cls: 'antimicrobial', routes: ['IV', 'PO'], frequencies: ['q12h', 'q8h', 'q6h'], doses: [mgkg(25, 50)], usual: '25–50 mg/kg/dose', quickDoses: ['50 mg/kg'] },
  { id: 'metronidazole', name: 'Metronidazole', aliases: ['metronidazole', 'metrogyl', 'flagyl', 'metro'], cls: 'antimicrobial', routes: ['IV', 'PO'], frequencies: ['q12h', 'q24h', 'q48h'], doses: [mgkg(7.5, 15)], usual: '15 mg/kg load, then 7.5 mg/kg/dose', quickDoses: ['7.5 mg/kg', '15 mg/kg'] },
  { id: 'azithromycin', name: 'Azithromycin', aliases: ['azithromycin', 'azithro'], cls: 'antimicrobial', routes: ['IV', 'PO'], frequencies: ['q24h'], doses: [mgkg(10, 20)], usual: '10–20 mg/kg/dose once daily', quickDoses: ['10 mg/kg'] },
  { id: 'linezolid', name: 'Linezolid', aliases: ['linezolid'], cls: 'antimicrobial', routes: ['IV', 'PO'], frequencies: ['q12h', 'q8h'], doses: [mgkg(10, 10)], usual: '10 mg/kg/dose', quickDoses: ['10 mg/kg'] },
  { id: 'teicoplanin', name: 'Teicoplanin', aliases: ['teicoplanin'], cls: 'antimicrobial', routes: ['IV'], frequencies: ['q24h'], doses: [mgkg(8, 16)], usual: '16 mg/kg load, then 8 mg/kg once daily', quickDoses: ['8 mg/kg', '16 mg/kg'] },
  { id: 'benzylpenicillin', name: 'Benzylpenicillin', aliases: ['benzylpenicillin', 'benzyl penicillin', 'crystalline penicillin', 'penicillin g', 'crystal penicillin'], cls: 'antimicrobial', routes: ['IV'], frequencies: ['q12h', 'q8h'], doses: [{ min: 25000, max: 150000, unit: 'units', perKg: true, per: 'dose' }], usual: '50,000 units/kg/dose', quickDoses: ['50000 units/kg'] },
  { id: 'colistin', name: 'Colistin', aliases: ['colistin', 'colistimethate'], cls: 'antimicrobial', routes: ['IV'], frequencies: ['q12h', 'q8h'], doses: [] },

  // ── Antifungals and antivirals ───────────────────────────────────────────
  { id: 'fluconazole', name: 'Fluconazole', aliases: ['fluconazole', 'flucon'], cls: 'antifungal-antiviral', routes: ['IV', 'PO'], frequencies: ['q24h', 'q72h', 'Twice weekly'], doses: [mgkg(3, 25)], usual: '6 mg/kg prophylaxis; 12 mg/kg treatment (25 mg/kg load)', quickDoses: ['6 mg/kg', '12 mg/kg'] },
  { id: 'liposomal-amphotericin', name: 'Liposomal amphotericin B', aliases: ['liposomal amphotericin b', 'liposomal amphotericin', 'ambisome'], cls: 'antifungal-antiviral', routes: ['IV'], frequencies: ['q24h'], doses: [mgkg(3, 7)], usual: '3–5 mg/kg/dose once daily', quickDoses: ['5 mg/kg'] },
  { id: 'amphotericin', name: 'Amphotericin B', aliases: ['amphotericin b', 'amphotericin', 'ampho b', 'amphob'], cls: 'antifungal-antiviral', routes: ['IV'], frequencies: ['q24h'], doses: [mgkg(0.5, 1)], usual: '1 mg/kg/dose once daily', quickDoses: ['1 mg/kg'] },
  { id: 'acyclovir', name: 'Acyclovir', aliases: ['acyclovir', 'aciclovir', 'acyclo'], cls: 'antifungal-antiviral', routes: ['IV'], frequencies: ['q8h'], doses: [mgkg(10, 20)], usual: '20 mg/kg/dose every 8 h', quickDoses: ['20 mg/kg'] },
  { id: 'nystatin', name: 'Nystatin', aliases: ['nystatin'], cls: 'antifungal-antiviral', routes: ['PO'], frequencies: ['q6h'], doses: [], usual: '1 mL (100,000 units) every 6 h' },

  // ── Heart and circulation ────────────────────────────────────────────────
  { id: 'dopamine', name: 'Dopamine', aliases: ['dopamine', 'dopa'], cls: 'cardiovascular', routes: ['IV'], frequencies: ['Continuous'], doses: [mcgkgmin(2, 20)], usual: '5–20 mcg/kg/min', quickDoses: ['5 mcg/kg/min', '10 mcg/kg/min'] },
  { id: 'dobutamine', name: 'Dobutamine', aliases: ['dobutamine', 'dobuta', 'dobu'], cls: 'cardiovascular', routes: ['IV'], frequencies: ['Continuous'], doses: [mcgkgmin(2, 20)], usual: '5–20 mcg/kg/min', quickDoses: ['5 mcg/kg/min', '10 mcg/kg/min'] },
  { id: 'adrenaline', name: 'Adrenaline', aliases: ['adrenaline', 'epinephrine', 'adrenalin', 'epi'], cls: 'cardiovascular', routes: ['IV', 'ETT'], frequencies: ['Continuous', 'STAT'], doses: [mcgkgmin(0.05, 1), mgkg(0.01, 0.1, { label: 'bolus' })], usual: 'Infusion 0.05–1 mcg/kg/min; resuscitation 0.01–0.03 mg/kg IV', quickDoses: ['0.1 mcg/kg/min'] },
  { id: 'noradrenaline', name: 'Noradrenaline', aliases: ['noradrenaline', 'norepinephrine', 'noradrenalin', 'norad'], cls: 'cardiovascular', routes: ['IV'], frequencies: ['Continuous'], doses: [mcgkgmin(0.05, 1)], usual: '0.05–1 mcg/kg/min', quickDoses: ['0.1 mcg/kg/min'] },
  { id: 'milrinone', name: 'Milrinone', aliases: ['milrinone'], cls: 'cardiovascular', routes: ['IV'], frequencies: ['Continuous'], doses: [mcgkgmin(0.25, 0.75)], usual: '0.25–0.75 mcg/kg/min', quickDoses: ['0.5 mcg/kg/min'] },
  { id: 'alprostadil', name: 'Alprostadil (PGE1)', aliases: ['alprostadil', 'prostaglandin e1', 'prostaglandin', 'pge1', 'pge 1'], cls: 'cardiovascular', routes: ['IV'], frequencies: ['Continuous'], doses: [mcgkgmin(0.005, 0.1)], usual: '0.05–0.1 mcg/kg/min to open, 0.01 to keep open', caution: 'Watch for apnoea.', quickDoses: ['0.05 mcg/kg/min'] },
  { id: 'hydrocortisone', name: 'Hydrocortisone', aliases: ['hydrocortisone', 'hydrocort', 'solu-cortef'], cls: 'cardiovascular', routes: ['IV', 'PO'], frequencies: ['q8h', 'q6h', 'q12h'], doses: [mgkg(0.5, 2.5)], usual: '1 mg/kg/dose every 8 h for refractory hypotension', quickDoses: ['1 mg/kg'] },
  { id: 'furosemide', name: 'Furosemide', aliases: ['furosemide', 'frusemide', 'lasix', 'furo'], cls: 'cardiovascular', routes: ['IV', 'PO'], frequencies: ['q24h', 'q12h', 'STAT'], doses: [mgkg(0.5, 2, { routes: ['IV', 'IM'] }), mgkg(1, 4, { routes: ['PO', 'NG', 'OG'] })], usual: '1 mg/kg IV; 1–4 mg/kg oral', quickDoses: ['1 mg/kg'] },
  { id: 'ibuprofen', name: 'Ibuprofen', aliases: ['ibuprofen', 'brufen'], cls: 'cardiovascular', routes: ['PO', 'IV'], frequencies: ['q24h'], doses: [mgkg(5, 20)], usual: 'PDA: 10 mg/kg, then 5 mg/kg at 24 and 48 h', quickDoses: ['10 mg/kg', '5 mg/kg'] },
  { id: 'indomethacin', name: 'Indomethacin', aliases: ['indomethacin', 'indometacin', 'indocin'], cls: 'cardiovascular', routes: ['IV'], frequencies: ['q12h', 'q24h'], doses: [mgkg(0.1, 0.25)], usual: '0.1–0.2 mg/kg/dose', quickDoses: ['0.2 mg/kg'] },
  { id: 'sildenafil', name: 'Sildenafil', aliases: ['sildenafil', 'revatio'], cls: 'cardiovascular', routes: ['PO', 'IV'], frequencies: ['q8h', 'q6h'], doses: [mgkg(0.25, 2)], usual: '0.5–2 mg/kg/dose', quickDoses: ['1 mg/kg'] },

  // ── Breathing ─────────────────────────────────────────────────────────────
  { id: 'caffeine', name: 'Caffeine citrate', aliases: ['caffeine citrate', 'caffeine', 'caffiene', 'caff'], cls: 'respiratory', routes: ['IV', 'PO'], frequencies: ['q24h', 'STAT'], doses: [mgkg(5, 20)], usual: '20 mg/kg load, then 5–10 mg/kg once daily', quickDoses: ['20 mg/kg', '5 mg/kg', '10 mg/kg'] },
  { id: 'aminophylline', name: 'Aminophylline', aliases: ['aminophylline', 'aminophyline', 'theophylline', 'deriphylline'], cls: 'respiratory', routes: ['IV', 'PO'], frequencies: ['q8h', 'q12h', 'STAT'], doses: [mgkg(1, 8)], usual: '5 mg/kg load, then 1.5–3 mg/kg every 8–12 h', quickDoses: ['5 mg/kg', '2 mg/kg'] },
  { id: 'poractant', name: 'Poractant alfa (Curosurf)', aliases: ['poractant alfa', 'poractant', 'curosurf'], cls: 'respiratory', routes: ['ETT'], frequencies: ['STAT'], doses: [mgkg(100, 200)], usual: '200 mg/kg first dose, 100 mg/kg repeat', quickDoses: ['200 mg/kg', '100 mg/kg'] },
  { id: 'beractant', name: 'Beractant (Survanta)', aliases: ['beractant', 'survanta'], cls: 'respiratory', routes: ['ETT'], frequencies: ['STAT'], doses: [mgkg(100, 100)], usual: '100 mg/kg (4 mL/kg)', quickDoses: ['100 mg/kg'] },
  { id: 'surfactant', name: 'Surfactant', aliases: ['surfactant', 'neosurf'], cls: 'respiratory', routes: ['ETT'], frequencies: ['STAT'], doses: [mgkg(100, 200)], usual: '100–200 mg/kg via the tube', quickDoses: ['200 mg/kg'] },

  // ── Seizures ──────────────────────────────────────────────────────────────
  { id: 'phenobarbitone', name: 'Phenobarbitone', aliases: ['phenobarbitone', 'phenobarbital', 'phenobarb', 'pheno', 'luminal', 'gardenal'], cls: 'neuro', routes: ['IV', 'PO'], frequencies: ['STAT', 'q24h', 'q12h'], doses: [mgkg(2.5, 20)], usual: '20 mg/kg load (up to 40 total), then 3–5 mg/kg/day', quickDoses: ['20 mg/kg', '5 mg/kg'] },
  { id: 'phenytoin', name: 'Phenytoin', aliases: ['phenytoin', 'eptoin', 'dilantin', 'fosphenytoin'], cls: 'neuro', routes: ['IV', 'PO'], frequencies: ['STAT', 'q12h'], doses: [mgkg(2, 20)], usual: '20 mg/kg load, then 2–4 mg/kg every 12 h', caution: 'Give slowly with monitoring.', quickDoses: ['20 mg/kg'] },
  { id: 'levetiracetam', name: 'Levetiracetam', aliases: ['levetiracetam', 'levetiracitam', 'keppra', 'levipil', 'leve'], cls: 'neuro', routes: ['IV', 'PO'], frequencies: ['q12h', 'STAT'], doses: [mgkg(10, 60)], usual: '40–60 mg/kg load, then 10–30 mg/kg every 12 h', quickDoses: ['40 mg/kg', '20 mg/kg'] },
  { id: 'midazolam', name: 'Midazolam', aliases: ['midazolam', 'midaz'], cls: 'neuro', routes: ['IV'], frequencies: ['STAT', 'Continuous'], doses: [mgkg(0.05, 0.2, { label: 'bolus' }), { min: 0.01, max: 0.3, unit: 'mg', perKg: true, per: 'hour', label: 'infusion' }], usual: '0.05–0.15 mg/kg bolus; 0.01–0.06 mg/kg/h infusion', quickDoses: ['0.1 mg/kg'] },
  { id: 'lorazepam', name: 'Lorazepam', aliases: ['lorazepam', 'ativan'], cls: 'neuro', routes: ['IV'], frequencies: ['STAT'], doses: [mgkg(0.05, 0.1)], usual: '0.05–0.1 mg/kg', quickDoses: ['0.1 mg/kg'] },

  // ── Pain and sedation ─────────────────────────────────────────────────────
  { id: 'morphine', name: 'Morphine', aliases: ['morphine'], cls: 'analgesia-sedation', routes: ['IV', 'PO'], frequencies: ['q4h', 'q6h', 'Continuous'], doses: [mgkg(0.02, 0.2, { label: 'bolus' }), { min: 5, max: 40, unit: 'mcg', perKg: true, per: 'hour', label: 'infusion' }], usual: '0.05–0.1 mg/kg bolus; 10–20 mcg/kg/h infusion', caution: 'Watch breathing.', quickDoses: ['0.05 mg/kg', '10 mcg/kg/h'] },
  { id: 'fentanyl', name: 'Fentanyl', aliases: ['fentanyl', 'fentanil'], cls: 'analgesia-sedation', routes: ['IV'], frequencies: ['STAT', 'Continuous'], doses: [{ min: 0.5, max: 4, unit: 'mcg', perKg: true, per: 'dose', label: 'bolus' }, { min: 0.5, max: 5, unit: 'mcg', perKg: true, per: 'hour', label: 'infusion' }], usual: '1–2 mcg/kg bolus; 0.5–2 mcg/kg/h infusion', caution: 'Give slowly: chest wall rigidity.', quickDoses: ['1 mcg/kg', '1 mcg/kg/h'] },
  { id: 'paracetamol', name: 'Paracetamol', aliases: ['paracetamol', 'acetaminophen', 'pcm', 'calpol', 'tylenol'], cls: 'analgesia-sedation', routes: ['IV', 'PO', 'PR'], frequencies: ['q6h', 'q8h'], doses: [mgkg(7.5, 15, { routes: ['IV', 'PO', 'NG', 'OG'] }), mgkg(10, 30, { routes: ['PR'] })], usual: '7.5–10 mg/kg preterm; 10–15 mg/kg term', quickDoses: ['10 mg/kg', '15 mg/kg'] },

  // ── IV fluids and electrolytes ────────────────────────────────────────────
  { id: 'calcium-gluconate', name: 'Calcium gluconate 10%', aliases: ['calcium gluconate', 'calcium', 'ca gluconate', 'cal gluconate'], cls: 'fluids', routes: ['IV', 'PO'], frequencies: ['STAT', 'q6h', 'q8h', 'Continuous'], doses: [mgkg(100, 200, { label: 'bolus' }), mlkg(1, 2), { min: 200, max: 800, unit: 'mg', perKg: true, per: 'day', label: 'maintenance' }], usual: '1–2 mL/kg (100–200 mg/kg) over 10 min with heart monitoring', caution: 'Never with ceftriaxone; check the IV site.', quickDoses: ['2 mL/kg'] },
  { id: 'sodium-bicarbonate', name: 'Sodium bicarbonate', aliases: ['sodium bicarbonate', 'sodabicarb', 'soda bicarb', 'bicarbonate', 'nahco3'], cls: 'fluids', routes: ['IV'], frequencies: ['STAT'], doses: [{ min: 1, max: 2, unit: 'mEq', perKg: true, per: 'dose' }], usual: '1–2 mEq/kg diluted, slowly', quickDoses: ['1 mEq/kg'] },
  { id: 'dextrose-10', name: 'Dextrose 10%', aliases: ['dextrose 10%', '10% dextrose', '10 percent dextrose', 'dextrose 10', 'd10w', 'd10'], cls: 'fluids', routes: ['IV'], frequencies: ['STAT', 'Continuous'], doses: [mlkg(2, 3), mlkg(40, 180, 'day')], usual: '2 mL/kg bolus for low sugar; 60–150 mL/kg/day', quickDoses: ['2 mL/kg', '60 mL/kg/day'] },
  { id: 'normal-saline', name: 'Normal saline (0.9%)', aliases: ['normal saline', '0.9% saline', '0.9% sodium chloride', 'ns bolus'], cls: 'fluids', routes: ['IV'], frequencies: ['STAT'], doses: [mlkg(10, 20)], usual: '10 mL/kg bolus over 15–30 min', quickDoses: ['10 mL/kg'] },
  { id: 'iv-fluids', name: 'IV fluids', aliases: ['iv fluids', 'iv fluid', 'ivf', 'maintenance fluids', 'isolyte p', 'isolyte-p'], cls: 'fluids', routes: ['IV'], frequencies: ['Continuous'], doses: [mlkg(40, 180, 'day')], usual: '60–80 mL/kg/day on day 1, rising by day', quickDoses: ['60 mL/kg/day', '80 mL/kg/day'] },
  { id: 'potassium-chloride', name: 'Potassium chloride', aliases: ['potassium chloride', 'kcl'], cls: 'fluids', routes: ['IV', 'PO'], frequencies: ['Continuous', 'q12h'], doses: [{ min: 1, max: 4, unit: 'mEq', perKg: true, per: 'day' }], usual: '1–3 mEq/kg/day', caution: 'Never as a bolus.' },
  { id: 'insulin', name: 'Insulin (regular)', aliases: ['insulin', 'actrapid', 'regular insulin'], cls: 'fluids', routes: ['IV'], frequencies: ['Continuous'], doses: [{ min: 0.01, max: 0.1, unit: 'units', perKg: true, per: 'hour' }], usual: '0.01–0.1 units/kg/h', caution: 'Check blood sugar every hour.', quickDoses: ['0.05 units/kg/h'] },
  { id: 'tpn', name: 'Parenteral nutrition (TPN)', aliases: ['parenteral nutrition', 'total parenteral nutrition', 'tpn'], cls: 'fluids', routes: ['IV'], frequencies: ['Continuous'], doses: [], noDose: true },

  // ── Blood products ────────────────────────────────────────────────────────
  { id: 'prbc', name: 'Packed red cells', aliases: ['packed red blood cells', 'packed red cells', 'packed cells', 'prbc', 'prc', 'blood transfusion'], cls: 'blood', routes: ['IV'], frequencies: ['STAT'], doses: [mlkg(10, 20)], usual: '10–20 mL/kg over 3–4 h', quickDoses: ['15 mL/kg'] },
  { id: 'ffp', name: 'Fresh frozen plasma', aliases: ['fresh frozen plasma', 'ffp'], cls: 'blood', routes: ['IV'], frequencies: ['STAT'], doses: [mlkg(10, 20)], usual: '10–20 mL/kg', quickDoses: ['10 mL/kg'] },
  { id: 'platelets', name: 'Platelets', aliases: ['platelet transfusion', 'platelets', 'platelet', 'rdp', 'sdp'], cls: 'blood', routes: ['IV'], frequencies: ['STAT'], doses: [mlkg(10, 20)], usual: '10–20 mL/kg', quickDoses: ['10 mL/kg'] },
  { id: 'ivig', name: 'IV immunoglobulin', aliases: ['iv immunoglobulin', 'immunoglobulin', 'ivig'], cls: 'blood', routes: ['IV'], frequencies: ['STAT', 'q24h'], doses: [{ min: 0.4, max: 1, unit: 'g', perKg: true, per: 'dose' }], usual: '0.5–1 g/kg', quickDoses: ['1 g/kg'] },

  // ── Feeds ─────────────────────────────────────────────────────────────────
  { id: 'ebm', name: 'Expressed breast milk', aliases: ['expressed breast milk', 'breast milk', 'ebm', 'dbm', 'donor milk'], cls: 'feeds', routes: ['OG', 'NG', 'PO'], frequencies: ['q2h', 'q3h'], doses: [mlkg(10, 200, 'day')], usual: 'Start 10–20 mL/kg/day; advance 20–30 mL/kg/day', quickDoses: ['20 mL/kg/day'] },
  { id: 'formula', name: 'Formula feed', aliases: ['formula feed', 'formula', 'preterm formula', 'lactogen', 'nan pro', 'dexolac'], cls: 'feeds', routes: ['OG', 'NG', 'PO'], frequencies: ['q2h', 'q3h'], doses: [mlkg(10, 200, 'day')], usual: 'Only when breast milk is not available' },

  // ── Vitamins and supplements ──────────────────────────────────────────────
  { id: 'vitamin-k', name: 'Vitamin K', aliases: ['vitamin k1', 'vitamin k', 'vit k', 'vitk', 'phytomenadione', 'phytonadione', 'konakion'], cls: 'vitamins', routes: ['IM', 'IV'], frequencies: ['STAT'], doses: [{ min: 0.3, max: 1, unit: 'mg', perKg: false, per: 'dose' }], usual: '1 mg IM at birth (0.5 mg under 1 kg)', quickDoses: ['1 mg', '0.5 mg'] },
  { id: 'vitamin-d', name: 'Vitamin D', aliases: ['vitamin d3', 'vitamin d', 'vit d', 'cholecalciferol'], cls: 'vitamins', routes: ['PO'], frequencies: ['q24h'], doses: [], usual: '400 IU once daily' },
  { id: 'iron', name: 'Iron (elemental)', aliases: ['iron drops', 'iron', 'ferrous sulphate', 'ferrous', 'tonoferon'], cls: 'vitamins', routes: ['PO'], frequencies: ['q24h'], doses: [{ min: 1, max: 4, unit: 'mg', perKg: true, per: 'day' }, mgkg(1, 4)], usual: '2–3 mg/kg/day elemental iron', quickDoses: ['2 mg/kg'] },
  { id: 'multivitamin', name: 'Multivitamin', aliases: ['multivitamin', 'multi vitamin', 'mvi', 'visylac', 'vitcofol'], cls: 'vitamins', routes: ['PO'], frequencies: ['q24h'], doses: [] },

  // ── Phototherapy ──────────────────────────────────────────────────────────
  { id: 'phototherapy-double', name: 'Double surface phototherapy', aliases: ['double surface phototherapy', 'double phototherapy', 'double surface pt', 'intensive phototherapy'], cls: 'phototherapy', routes: ['TOP'], frequencies: ['Continuous'], doses: [], noDose: true },
  { id: 'phototherapy-single', name: 'Single surface phototherapy', aliases: ['single surface phototherapy', 'single phototherapy', 'single surface pt'], cls: 'phototherapy', routes: ['TOP'], frequencies: ['Continuous'], doses: [], noDose: true },
  { id: 'phototherapy', name: 'Phototherapy', aliases: ['phototherapy', 'photo therapy', 'photo-therapy'], cls: 'phototherapy', routes: ['TOP'], frequencies: ['Continuous'], doses: [], noDose: true },
];

const BY_ID = new Map(FORMULARY.map((d) => [d.id, d]));
export const drugById = (id: string | undefined): FormularyDrug | undefined => (id ? BY_ID.get(id) : undefined);

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9%.]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Every alias, longest first, so "liposomal amphotericin" beats "amphotericin". */
export const ALIAS_INDEX: Array<{ alias: string; drug: FormularyDrug }> = FORMULARY
  .flatMap((drug) => [drug.name, ...drug.aliases].map((a) => ({ alias: norm(a), drug })))
  .filter((x, i, all) => x.alias && all.findIndex((y) => y.alias === x.alias) === i)
  .sort((a, b) => b.alias.length - a.alias.length);

/** Find the formulary entry for a charted or spoken drug name. */
export const lookupDrug = (name: string | undefined): FormularyDrug | undefined => {
  if (!name) return undefined;
  const n = ` ${norm(name.replace(/^(inj|tab|syp|cap|drops?|neb)\.?\s+/i, ''))} `;
  for (const { alias, drug } of ALIAS_INDEX) {
    if (alias.length < 3 && n.trim() !== alias) continue; // short aliases must match the whole name
    if (n.includes(` ${alias} `)) return drug;
  }
  return undefined;
};

/** Class for any charted name, including ones outside the formulary. */
export const classOf = (name: string): DrugClass => {
  const d = lookupDrug(name);
  if (d) return d.cls;
  const n = name.toLowerCase();
  if (/cillin|cef|penem|mycin|micin|floxacin|cycline|colistin|polymyxin|sulbactam/.test(n)) return 'antimicrobial';
  if (/azole|fungin|vir\b|virine/.test(n)) return 'antifungal-antiviral';
  if (/feed|milk|formula/.test(n)) return 'feeds';
  if (/fluid|saline|dextrose|ringer|lactate|sodium|potassium|magnesium/.test(n)) return 'fluids';
  if (/vitamin|zinc|iron|folic|calcium carbonate/.test(n)) return 'vitamins';
  if (/photo/.test(n)) return 'phototherapy';
  return 'other';
};

export const ROUTES: Array<{ value: string; label: string }> = [
  { value: 'IV', label: 'IV' },
  { value: 'IM', label: 'IM' },
  { value: 'PO', label: 'Oral (PO)' },
  { value: 'OG', label: 'Orogastric (OG)' },
  { value: 'NG', label: 'Nasogastric (NG)' },
  { value: 'ETT', label: 'Via ET tube' },
  { value: 'INH', label: 'Inhaled / nebulised' },
  { value: 'SC', label: 'Subcutaneous' },
  { value: 'PR', label: 'Rectal (PR)' },
  { value: 'TOP', label: 'Topical / skin' },
];

export const FREQUENCIES: Array<{ value: string; label: string; perDay: number | null }> = [
  { value: 'STAT', label: 'STAT (once now)', perDay: null },
  { value: 'Continuous', label: 'Continuous', perDay: null },
  { value: 'q2h', label: 'Every 2 h', perDay: 12 },
  { value: 'q3h', label: 'Every 3 h', perDay: 8 },
  { value: 'q4h', label: 'Every 4 h', perDay: 6 },
  { value: 'q6h', label: 'Every 6 h', perDay: 4 },
  { value: 'q8h', label: 'Every 8 h', perDay: 3 },
  { value: 'q12h', label: 'Every 12 h', perDay: 2 },
  { value: 'q24h', label: 'Once daily (q24h)', perDay: 1 },
  { value: 'q36h', label: 'Every 36 h', perDay: 2 / 3 },
  { value: 'q48h', label: 'Every 48 h', perDay: 0.5 },
  { value: 'q72h', label: 'Every 72 h', perDay: 1 / 3 },
  { value: 'Twice weekly', label: 'Twice a week', perDay: 2 / 7 },
  { value: 'PRN', label: 'When needed (PRN)', perDay: null },
];

/** Map the many ways a frequency is written to one value from FREQUENCIES. */
export const normalizeFrequency = (raw: string | undefined): string | undefined => {
  if (!raw) return undefined;
  const f = raw.toLowerCase().replace(/\s+/g, ' ').trim();
  const hours = f.match(/^q\s?(\d+)\s?h(?:rs?|ourly)?$|^(\d+)\s?(?:-\s?)?hourly$|^every (\d+) ?h(?:ours?|rs?)?$/);
  if (hours) {
    const h = Number(hours[1] ?? hours[2] ?? hours[3]);
    const known = FREQUENCIES.find((x) => x.value === `q${h}h`);
    return known ? known.value : `q${h}h`;
  }
  if (/^(od|qd|daily|once daily|once a day|q24h|every day)$/.test(f)) return 'q24h';
  if (/^(bd|bid|twice daily|twice a day)$/.test(f)) return 'q12h';
  if (/^(tds|tid|thrice daily|three times a day|three times daily)$/.test(f)) return 'q8h';
  if (/^(qid|qds|four times a day|four times daily)$/.test(f)) return 'q6h';
  if (/^(stat|once|single dose|now|immediately|one dose)$/.test(f)) return 'STAT';
  if (/^(continuous|continuous infusion|infusion|drip)$/.test(f)) return 'Continuous';
  if (/^(prn|sos|as needed|when needed|when required)$/.test(f)) return 'PRN';
  if (/^(twice weekly|twice a week)$/.test(f)) return 'Twice weekly';
  return raw.trim();
};

export const frequencyLabel = (value: string | undefined): string =>
  (value && FREQUENCIES.find((f) => f.value === value)?.label) || value || '';

/** Planned administration times on the 24-hour chart. */
export const doseTimes = (frequency: string | undefined): string[] => {
  const f = normalizeFrequency(frequency);
  const at = (hours: number[]) => hours.map((h) => `${String(h).padStart(2, '0')}:00`);
  switch (f) {
    case 'Continuous': return ['Continuous'];
    case 'STAT': return ['Once'];
    case 'PRN': return ['When needed'];
    case 'q2h': return at([0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22]);
    case 'q3h': return at([0, 3, 6, 9, 12, 15, 18, 21]);
    case 'q4h': return at([2, 6, 10, 14, 18, 22]);
    case 'q6h': return at([0, 6, 12, 18]);
    case 'q8h': return at([6, 14, 22]);
    case 'q12h': return at([8, 20]);
    case 'q24h': return at([8]);
    default: return [];
  }
};
