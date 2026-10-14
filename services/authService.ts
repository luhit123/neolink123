import {
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  User,
} from 'firebase/auth';
import { auth, authReady } from '../firebaseConfig';
import { updateUserConsent } from './firestoreService';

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

/** Email/password login for the three supported account classes. */
export const signInWithEmailPassword = async (email: string, password: string): Promise<User> => {
  const normalizedEmail = email.trim().toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(normalizedEmail)) {
    throw new Error('Enter a valid email address.');
  }
  if (!password) {
    throw new Error('Enter your password.');
  }

  await authReady;
  try {
    const credential = await signInWithEmailAndPassword(auth, normalizedEmail, password);
    return credential.user;
  } catch (error: any) {
    throw new Error(getAuthErrorMessage(error));
  }
};

export const logout = async (): Promise<void> => {
  await signOut(auth);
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
