import {
  EmailAuthProvider,
  browserLocalPersistence,
  browserSessionPersistence,
  onAuthStateChanged,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
  User,
} from 'firebase/auth';
import { clearIndexedDbPersistence, terminate } from 'firebase/firestore';
import { auth, authReady, db } from '../firebaseConfig';
import { updateUserConsent } from './firestoreService';

/** 'personal' = stay signed in on this device; 'shared' = ward computer (session ends
 *  when the browser closes, 30-minute idle logout). */
export type SessionMode = 'personal' | 'shared';
const SESSION_MODE_KEY = 'neolink_session_mode';

export const getSessionMode = (): SessionMode => {
  try {
    return localStorage.getItem(SESSION_MODE_KEY) === 'personal' ? 'personal' : 'shared';
  } catch {
    return 'shared';
  }
};

/** Minimum length for a password a user chooses (matches staff-account creation). */
export const MIN_PASSWORD_LENGTH = 12;

const getAuthErrorMessage = (error: any): string => {
  if (error?.code === 'auth/too-many-requests') return 'Too many attempts. Please try again later.';
  return 'Authentication failed. Check your email and password.';
};

const getPasswordResetErrorMessage = (error: any): string => {
  if (error?.code === 'auth/too-many-requests') {
    return 'Too many reset requests. Please wait a few minutes before trying again.';
  }
  if (error?.code === 'auth/operation-not-allowed') {
    return 'Password reset is temporarily unavailable. Please contact your institution administrator.';
  }
  if (error?.code === 'auth/invalid-continue-uri' || error?.code === 'auth/unauthorized-continue-uri') {
    return 'Password reset is not configured for this website. Please contact your administrator.';
  }
  return 'We could not send the reset email right now. Check the address and try again.';
};

const getPasswordResetActionCodeSettings = () => {
  if (typeof window === 'undefined') return undefined;

  const supportedHosts = new Set([
    'localhost',
    '127.0.0.1',
    'medilink-f2b56.firebaseapp.com',
    'medilink-f2b56.web.app',
    'neolinkassam.firebaseapp.com',
    'neolinkassam.web.app',
  ]);

  if (!supportedHosts.has(window.location.hostname)) return undefined;

  return {
    url: `${window.location.origin}/`,
    handleCodeInApp: false,
  };
};

/**
 * Email/password login for the three supported account classes.
 * `rememberMe` keeps the session on this device; otherwise it ends when the browser
 * closes and after 30 idle minutes (shared ward computers).
 */
export const signInWithEmailPassword = async (
  email: string,
  password: string,
  options: { rememberMe?: boolean } = {}
): Promise<User> => {
  const normalizedEmail = email.trim().toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(normalizedEmail)) {
    throw new Error('Enter a valid email address.');
  }
  if (!password) {
    throw new Error('Enter your password.');
  }

  await authReady;
  const mode: SessionMode = options.rememberMe ? 'personal' : 'shared';
  await setPersistence(auth, mode === 'personal' ? browserLocalPersistence : browserSessionPersistence);
  try {
    localStorage.setItem(SESSION_MODE_KEY, mode);
  } catch {
    /* storage unavailable (private mode): defaults to shared */
  }
  try {
    const credential = await signInWithEmailAndPassword(auth, normalizedEmail, password);
    return credential.user;
  } catch (error: any) {
    throw new Error(getAuthErrorMessage(error));
  }
};

/**
 * Sign out and wipe this device's offline copy of Firestore data (it contains
 * patient records), then reload into a clean app.
 */
export const logout = async (): Promise<void> => {
  try {
    await signOut(auth);
  } finally {
    try {
      await terminate(db);
      await clearIndexedDbPersistence(db);
    } catch (error) {
      console.warn('Could not clear the offline data cache');
    }
    try {
      localStorage.removeItem(SESSION_MODE_KEY);
    } catch {
      /* ignore */
    }
    window.location.replace('/');
  }
};

/**
 * Replace the admin-issued password with one the user chooses.
 * Firebase requires proof of the current password for this.
 */
export const changeTemporaryPassword = async (currentPassword: string, newPassword: string): Promise<void> => {
  const user = auth.currentUser;
  if (!user?.email) throw new Error('Please sign in again.');
  if (newPassword.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`Choose a password of at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
  if (newPassword === currentPassword) {
    throw new Error('Choose a password different from the one your administrator gave you.');
  }

  try {
    await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, currentPassword));
  } catch (error: any) {
    if (error?.code === 'auth/too-many-requests') throw new Error('Too many attempts. Please try again later.');
    throw new Error('The password from your administrator is incorrect.');
  }

  try {
    await updatePassword(user, newPassword);
  } catch (error: any) {
    if (error?.code === 'auth/weak-password') throw new Error('That password is too weak. Choose a longer one.');
    if (error?.code === 'auth/requires-recent-login') throw new Error('Please sign out and sign in again, then retry.');
    throw new Error('Could not change the password. Please try again.');
  }
  // Fresh token so the server sees the change on the next profile load.
  await user.getIdToken(true);
};

export const onAuthChange = (callback: (user: User | null) => void) => {
  return onAuthStateChanged(auth, callback);
};

export const getCurrentUser = (): User | null => auth.currentUser;

export const sendPasswordReset = async (email: string): Promise<void> => {
  const normalizedEmail = email.trim().toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(normalizedEmail)) {
    throw new Error('Enter a valid email address.');
  }

  await authReady;
  try {
    const actionCodeSettings = getPasswordResetActionCodeSettings();
    if (actionCodeSettings) {
      await sendPasswordResetEmail(auth, normalizedEmail, actionCodeSettings);
    } else {
      await sendPasswordResetEmail(auth, normalizedEmail);
    }
  } catch (error: any) {
    // Keep account existence and provider details private while still returning
    // a useful operational message for configuration and throttling failures.
    if (error?.code === 'auth/user-not-found') return;
    throw new Error(getPasswordResetErrorMessage(error));
  }
};

export const recordConsent = async (
  userId: string,
  aiConsentAccepted = false
): Promise<boolean> => {
  await updateUserConsent(userId, {
    consentAccepted: true,
    consentTimestamp: new Date().toISOString(),
    consentVersion: '1.0.0',
    legitimateUseClauseAccepted: true,
    aiConsentAccepted,
    aiConsentTimestamp: aiConsentAccepted ? new Date().toISOString() : undefined,
  });
  return true;
};
