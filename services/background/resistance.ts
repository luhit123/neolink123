/** Drug classes AI Analysis needs to call an organism multidrug-resistant. */
export const AMINOGLYCOSIDES = ['Gentamicin', 'Amikacin', 'Netilmicin'];
export const THIRD_GEN_CEPHALOSPORINS = ['Cefotaxime', 'Ceftriaxone', 'Ceftazidime', 'Cefoperazone–sulbactam'];
export const CARBAPENEMS = ['Meropenem', 'Imipenem'];

/**
 * Resistant to the first two lines of newborn sepsis treatment (an
 * aminoglycoside and a third-generation cephalosporin), or to carbapenems.
 */
export const isMultidrugResistant = (resistantTo: string[] = []): boolean =>
  (resistantTo.some((d) => AMINOGLYCOSIDES.includes(d)) && resistantTo.some((d) => THIRD_GEN_CEPHALOSPORINS.includes(d)))
  || resistantTo.some((d) => CARBAPENEMS.includes(d));
