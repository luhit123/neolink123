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

export const createInstitutionStaffAccount = async (input: {
  institutionId: string;
  email: string;
  password: string;
  displayName: string;
  role: InstitutionStaffRole;
}): Promise<void> => {
  await call<typeof input, { success: boolean }>('createInstitutionStaffAccount')(input);
};

export const updateInstitutionStaffAccount = async (input: {
  id: string;
  displayName?: string;
  role?: InstitutionStaffRole;
  enabled?: boolean;
  newPassword?: string;
}): Promise<void> => {
  await call<typeof input, { success: boolean }>('updateInstitutionStaffAccount')(input);
};

export const deleteInstitutionStaffAccount = async (id: string): Promise<void> => {
  await call<{ id: string }, { success: boolean }>('deleteInstitutionStaffAccount')({ id });
};
