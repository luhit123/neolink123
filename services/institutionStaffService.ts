import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebaseConfig';
import { UserRole } from '../types';

export type InstitutionStaffRole = UserRole.Doctor | UserRole.Nurse | UserRole.DataOperator;

export interface InstitutionStaffAccount {
  id: string;
  uid: string;
  email: string;
  displayName: string;
  role: InstitutionStaffRole;
  institutionId: string;
  institutionName?: string;
  enabled: boolean;
  createdAt?: string;
  createdBy?: string;
  updatedAt?: string;
}

const call = <TInput extends Record<string, unknown>, TOutput>(name: string) =>
  httpsCallable<TInput, TOutput>(functions, name);

export const listInstitutionStaff = async (institutionId: string): Promise<InstitutionStaffAccount[]> => {
  const result = await call<{ institutionId: string }, { staff: InstitutionStaffAccount[] }>('listInstitutionStaff')({ institutionId });
  return result.data.staff;
};

/** Creates the login. NeoLink generates the first password and returns it once. */
export const createInstitutionStaffAccount = async (input: {
  institutionId: string;
  email: string;
  displayName: string;
  role: InstitutionStaffRole;
}): Promise<{ initialPassword: string }> => {
  const result = await call<typeof input, { success: boolean; initialPassword: string }>('createInstitutionStaffAccount')(input);
  return { initialPassword: result.data.initialPassword };
};

export const updateInstitutionStaffAccount = async (input: {
  id: string;
  displayName?: string;
  role?: InstitutionStaffRole;
  enabled?: boolean;
}): Promise<void> => {
  await call<typeof input, { success: boolean }>('updateInstitutionStaffAccount')(input);
};

/** Forgot password: NeoLink generates a new password (shown once) and signs the person out everywhere. */
export const resetInstitutionStaffPassword = async (id: string): Promise<{ initialPassword: string }> => {
  const result = await call<{ id: string; generatePassword: true }, { success: boolean; initialPassword: string }>(
    'updateInstitutionStaffAccount'
  )({ id, generatePassword: true });
  return { initialPassword: result.data.initialPassword };
};

export const deleteInstitutionStaffAccount = async (id: string): Promise<void> => {
  await call<{ id: string }, { success: boolean }>('deleteInstitutionStaffAccount')({ id });
};
