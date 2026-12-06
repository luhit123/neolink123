/**
 * Place names for quick entry: Assam's districts, and the blocks this device
 * has seen for each district. NeoLink holds no official block list yet, so
 * suggestions come from what staff have typed before (never invented).
 */
import { ASSAM_DISTRICTS, matchAssamDistrict } from '../aiAnalysis/assamDistricts';

export const DISTRICT_NAMES = ASSAM_DISTRICTS.map((d) => d.name).sort((a, b) => a.localeCompare(b));

const KEY = 'neolink.blocksByDistrict';

const read = (): Record<string, string[]> => {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}') as Record<string, string[]>; } catch { return {}; }
};

const districtKey = (district?: string) => matchAssamDistrict(district)?.id ?? (district ?? '').trim().toLowerCase();

/** Blocks typed before for this district on this device, most recent first. */
export const blockSuggestions = (district?: string): string[] => read()[districtKey(district)] ?? [];

/** Remember a block for its district (kept to the 40 most recent). */
export const rememberBlock = (district: string | undefined, block: string | undefined) => {
  const name = (block ?? '').trim().replace(/\s+/g, ' ');
  const k = districtKey(district);
  if (!name || !k) return;
  const all = read();
  const list = [name, ...(all[k] ?? []).filter((b) => b.toLowerCase() !== name.toLowerCase())].slice(0, 40);
  try { localStorage.setItem(KEY, JSON.stringify({ ...all, [k]: list })); } catch { /* private mode: no suggestions */ }
};
