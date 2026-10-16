/**
 * Assam's 35 districts for the AI Analysis map: canonical names, common
 * spellings (patient records hold free text), and a position on a tile map.
 *
 * The tile map is a simplified picture: each district is one square placed
 * roughly where it lies (north bank on top, Barak valley at the bottom). It is
 * not to scale and needs no map data or internet map service.
 */

export interface AssamDistrict {
  id: string;
  name: string;
  /** Three-letter label for the tile. */
  short: string;
  col: number;
  row: number;
  aliases: string[];
}

export const ASSAM_DISTRICTS: AssamDistrict[] = [
  // North bank
  { id: 'kokrajhar', name: 'Kokrajhar', short: 'KOK', col: 1, row: 0, aliases: [] },
  { id: 'chirang', name: 'Chirang', short: 'CHI', col: 2, row: 0, aliases: [] },
  { id: 'baksa', name: 'Baksa', short: 'BAK', col: 3, row: 0, aliases: ['baska'] },
  { id: 'tamulpur', name: 'Tamulpur', short: 'TAM', col: 4, row: 0, aliases: [] },
  { id: 'udalguri', name: 'Udalguri', short: 'UDL', col: 5, row: 0, aliases: [] },
  { id: 'sonitpur', name: 'Sonitpur', short: 'SON', col: 6, row: 0, aliases: ['tezpur'] },
  { id: 'biswanath', name: 'Biswanath', short: 'BIS', col: 7, row: 0, aliases: ['biswanath chariali'] },
  { id: 'lakhimpur', name: 'Lakhimpur', short: 'LAK', col: 8, row: 0, aliases: ['north lakhimpur'] },
  { id: 'dhemaji', name: 'Dhemaji', short: 'DHE', col: 9, row: 0, aliases: [] },
  // Lower Assam and upper Assam (south bank, east)
  { id: 'dhubri', name: 'Dhubri', short: 'DHU', col: 0, row: 1, aliases: [] },
  { id: 'bongaigaon', name: 'Bongaigaon', short: 'BON', col: 1, row: 1, aliases: [] },
  { id: 'barpeta', name: 'Barpeta', short: 'BAR', col: 2, row: 1, aliases: [] },
  { id: 'bajali', name: 'Bajali', short: 'BAJ', col: 3, row: 1, aliases: ['pathsala'] },
  { id: 'nalbari', name: 'Nalbari', short: 'NAL', col: 4, row: 1, aliases: [] },
  { id: 'darrang', name: 'Darrang', short: 'DAR', col: 5, row: 1, aliases: ['mangaldoi'] },
  { id: 'majuli', name: 'Majuli', short: 'MAJ', col: 7, row: 1, aliases: [] },
  { id: 'dibrugarh', name: 'Dibrugarh', short: 'DIB', col: 9, row: 1, aliases: [] },
  { id: 'tinsukia', name: 'Tinsukia', short: 'TIN', col: 10, row: 1, aliases: [] },
  // South bank
  { id: 'south-salmara-mankachar', name: 'South Salmara-Mankachar', short: 'SSM', col: 0, row: 2, aliases: ['south salmara', 'mankachar', 'south salmara mankachar'] },
  { id: 'goalpara', name: 'Goalpara', short: 'GOA', col: 1, row: 2, aliases: [] },
  { id: 'kamrup', name: 'Kamrup', short: 'KAM', col: 2, row: 2, aliases: ['kamrup rural', 'kamrup r'] },
  { id: 'kamrup-metropolitan', name: 'Kamrup Metropolitan', short: 'KMM', col: 3, row: 2, aliases: ['kamrup metro', 'kamrup m', 'kamrup metropolitan', 'guwahati'] },
  { id: 'morigaon', name: 'Morigaon', short: 'MOR', col: 4, row: 2, aliases: ['marigaon'] },
  { id: 'nagaon', name: 'Nagaon', short: 'NAG', col: 5, row: 2, aliases: ['nowgong'] },
  { id: 'golaghat', name: 'Golaghat', short: 'GOL', col: 6, row: 2, aliases: [] },
  { id: 'jorhat', name: 'Jorhat', short: 'JOR', col: 7, row: 2, aliases: [] },
  { id: 'sivasagar', name: 'Sivasagar', short: 'SIV', col: 8, row: 2, aliases: ['sibsagar'] },
  { id: 'charaideo', name: 'Charaideo', short: 'CHA', col: 9, row: 2, aliases: ['sonari'] },
  // Hills
  { id: 'west-karbi-anglong', name: 'West Karbi Anglong', short: 'WKA', col: 4, row: 3, aliases: ['hamren'] },
  { id: 'hojai', name: 'Hojai', short: 'HOJ', col: 5, row: 3, aliases: ['sankardev nagar'] },
  { id: 'karbi-anglong', name: 'Karbi Anglong', short: 'KAA', col: 6, row: 3, aliases: ['diphu', 'east karbi anglong'] },
  { id: 'dima-hasao', name: 'Dima Hasao', short: 'DIM', col: 6, row: 4, aliases: ['north cachar hills', 'n c hills', 'haflong'] },
  // Barak valley
  { id: 'sribhumi', name: 'Sribhumi (Karimganj)', short: 'SRI', col: 4, row: 5, aliases: ['karimganj', 'sribhumi'] },
  { id: 'hailakandi', name: 'Hailakandi', short: 'HAI', col: 5, row: 5, aliases: [] },
  { id: 'cachar', name: 'Cachar', short: 'CAC', col: 6, row: 5, aliases: ['silchar'] },
];

export const MAP_COLS = 11;
export const MAP_ROWS = 6;

const norm = (s: string) => s.toLowerCase().replace(/\(.*?\)/g, (m) => ` ${m.slice(1, -1)} `).replace(/[^a-z]+/g, ' ').replace(/\bdistrict\b/g, '').trim();

const LOOKUP = new Map<string, AssamDistrict>();
for (const d of ASSAM_DISTRICTS) {
  for (const key of [d.id.replace(/-/g, ' '), d.name, ...d.aliases]) LOOKUP.set(norm(key), d);
}

/** The Assam district a free-text name refers to, or null (outside Assam / not recognised). */
export const matchAssamDistrict = (name?: string | null): AssamDistrict | null => {
  if (!name) return null;
  const n = norm(name);
  if (!n) return null;
  if (LOOKUP.has(n)) return LOOKUP.get(n)!;
  // "Kamrup Metro District, Assam" and similar: try the longest known name inside the text.
  let best: AssamDistrict | null = null;
  let bestLen = 0;
  for (const [key, d] of LOOKUP) {
    if (key.length > bestLen && new RegExp(`\\b${key}\\b`).test(n)) { best = d; bestLen = key.length; }
  }
  return best;
};
