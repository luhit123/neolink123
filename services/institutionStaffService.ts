import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebaseConfig';
import { UserRole } from '../types';

export type InstitutionStaffRole = UserRole.Doctor | UserRole.Nurse | UserRole.DataOperator;
/** Roles a login can have; Admin and Official logins can only be managed by the SuperAdmin. */
export type LoginAccountRole = InstitutionStaffRole | UserRole.Admin | UserRole.Official;

/** Where the account record lives: hospital staff/admins, officials, or an older
 *  hospital whose admin is known only by its admin email. */
export type LoginAccountCollection = 'approved_users' | 'officials' | 'institutions';

export interface LoginAccount {
  id: string;
  collection: LoginAccountCollection;
  uid: string;
  email: string;
  displayName: string;
  role: LoginAccountRole;
  institutionId: string | null;
  institutionName: string;
  enabled: boolean;
  createdAt?: string;
  createdBy?: string;
  updatedAt?: string;
  /** Whether the current viewer may manage this login (enforced again by the server). */
  canManage: boolean;
}

export interface InstitutionOption {
  id: string;
  name: string;
  isActive: boolean;
}

const call = <TInput extends Record<string, unknown>, TOutput>(name: string) =>
  httpsCallable<TInput, TOutput>(functions, name);

/** One hospital's logins (Admins + staff). */
export const listInstitutionStaff = async (institutionId: string): Promise<{ staff: LoginAccount[]; viewerIsSuperAdmin: boolean }> => {
  const result = await call<{ institutionId: string }, { staff: LoginAccount[]; viewerIsSuperAdmin?: boolean }>('listInstitutionStaff')({ institutionId });
  return { staff: result.data.staff, viewerIsSuperAdmin: result.data.viewerIsSuperAdmin === true };
};

/** SuperAdmin: every login in NeoLink, plus the hospitals for filtering. */
export const listAllLoginAccounts = async (): Promise<{ accounts: LoginAccount[]; institutions: InstitutionOption[] }> => {
  const result = await call<Record<string, never>, { accounts: LoginAccount[]; institutions: InstitutionOption[] }>('listAllLoginAccounts')({});
  return result.data;
};

/** Creates the login. NeoLink generates the first password and returns it once. */
export const createInstitutionStaffAccount = async (input: {
  institutionId: string;
  email: string;
  displayName: string;
  role: LoginAccountRole;
}): Promise<{ initialPassword: string }> => {
  const result = await call<typeof input, { success: boolean; initialPassword: string }>('createInstitutionStaffAccount')(input);
  return { initialPassword: result.data.initialPassword };
};

export const updateInstitutionStaffAccount = async (input: {
  id: string;
  collection?: LoginAccountCollection;
  displayName?: string;
  role?: LoginAccountRole;
  enabled?: boolean;
}): Promise<void> => {
  await call<typeof input, { success: boolean }>('updateInstitutionStaffAccount')(input);
};

/** Forgot password: NeoLink generates a new password (shown once) and signs the person out everywhere. */
export const resetInstitutionStaffPassword = async (
  id: string,
  collection: LoginAccountCollection = 'approved_users'
): Promise<{ initialPassword: string }> => {
  const result = await call<{ id: string; collection: LoginAccountCollection; generatePassword: true }, { success: boolean; initialPassword: string }>(
    'updateInstitutionStaffAccount'
  )({ id, collection, generatePassword: true });
  return { initialPassword: result.data.initialPassword };
};

/**
 * Remove a login for good: the sign-in account, its access records, profile and
 * password state are erased, so the person cannot sign in or reset the password.
 * Patient records they wrote are kept.
 */
export const deleteInstitutionStaffAccount = async (
  id: string,
  collection: LoginAccountCollection = 'approved_users'
): Promise<void> => {
  await call<{ id: string; collection: LoginAccountCollection }, { success: boolean }>('deleteInstitutionStaffAccount')({ id, collection });
};
