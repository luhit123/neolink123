/**
 * App side of the `stay` field (see functions/src/stay.ts, shared with the
 * Cloud Function that keeps it correct). The app sets it when it creates or
 * changes a record, so a new admission shows on bounded screens at once, even
 * offline; the server corrects anything the app could not.
 */
import { computeStay, sameStay } from '../functions/src/stay';

export {
  STAY_OPEN_END,
  STAY_QUERY_SLACK_MS,
  STAY_VERSION,
  computeStay,
  parseStayDate,
  sameStay,
  stayKeyFor,
  stayQueryStartKey,
} from '../functions/src/stay';
export type { PatientStay } from '../functions/src/stay';

/** A new record with its `stay` field set. */
export const withStay = <T extends object>(record: T): T & { stay: ReturnType<typeof computeStay> } => {
  const { stay: _ignored, ...rest } = record as T & { stay?: unknown };
  return { ...(rest as T), stay: computeStay(rest) };
};

/** The `stay` to write with a change, or null when the stored one is still right. */
export const stayChange = (merged: Record<string, unknown>) => {
  const next = computeStay(merged);
  return sameStay(merged.stay, next) ? null : next;
};
