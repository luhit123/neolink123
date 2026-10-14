import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockSignInWithEmailAndPassword,
  mockSignOut,
  mockOnAuthStateChanged,
  mockSendPasswordResetEmail,
  mockUpdateUserConsent,
  mockSetPersistence,
  mockReauthenticate,
  mockUpdatePassword,
  mockTerminate,
  mockClearIndexedDbPersistence,
  mockAuth,
  LOCAL,
  SESSION,
} = vi.hoisted(() => ({
  mockSignInWithEmailAndPassword: vi.fn(),
  mockSignOut: vi.fn(),
  mockOnAuthStateChanged: vi.fn(),
  mockSendPasswordResetEmail: vi.fn(),
  mockUpdateUserConsent: vi.fn(),
  mockSetPersistence: vi.fn(),
  mockReauthenticate: vi.fn(),
  mockUpdatePassword: vi.fn(),
  mockTerminate: vi.fn(),
  mockClearIndexedDbPersistence: vi.fn(),
  mockAuth: { currentUser: null as any },
  LOCAL: { type: 'LOCAL' },
  SESSION: { type: 'SESSION' },
}));

vi.mock('firebase/auth', () => ({
  EmailAuthProvider: { credential: (email: string, password: string) => ({ email, password }) },
  browserLocalPersistence: LOCAL,
  browserSessionPersistence: SESSION,
  setPersistence: (...args: any[]) => mockSetPersistence(...args),
  reauthenticateWithCredential: (...args: any[]) => mockReauthenticate(...args),
  updatePassword: (...args: any[]) => mockUpdatePassword(...args),
  onAuthStateChanged: (...args: any[]) => mockOnAuthStateChanged(...args),
  sendPasswordResetEmail: (...args: any[]) => mockSendPasswordResetEmail(...args),
  signInWithEmailAndPassword: (...args: any[]) => mockSignInWithEmailAndPassword(...args),
  signOut: (...args: any[]) => mockSignOut(...args),
}));

vi.mock('firebase/firestore', () => ({
  terminate: (...args: any[]) => mockTerminate(...args),
  clearIndexedDbPersistence: (...args: any[]) => mockClearIndexedDbPersistence(...args),
}));

vi.mock('../../firebaseConfig', () => ({
  auth: mockAuth,
  authReady: Promise.resolve(),
  db: {},
  functions: {},
}));

const replaceSpy = vi.fn();

vi.mock('../firestoreService', () => ({
  updateUserConsent: (...args: any[]) => mockUpdateUserConsent(...args),
}));

describe('AuthService email/password flow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mockAuth.currentUser = null;
    mockUpdateUserConsent.mockResolvedValue(undefined);
    Object.defineProperty(window, 'location', {
      value: { ...window.location, replace: replaceSpy },
      writable: true,
      configurable: true,
    });
  });

  it('normalizes the email and exchanges the server result for a Firebase session', async () => {
    const user = { uid: 'uid-1', email: 'admin@example.com' };
    mockSignInWithEmailAndPassword.mockResolvedValue({ user });

    const { signInWithEmailPassword } = await import('../authService');
    await expect(signInWithEmailPassword(' Admin@Example.com ', 'secret')).resolves.toEqual(user);

    expect(mockSignInWithEmailAndPassword).toHaveBeenCalledWith(
      expect.objectContaining({ currentUser: null }),
      'admin@example.com',
      'secret'
    );
  });

  it('rejects invalid input before contacting the authentication service', async () => {
    const { signInWithEmailPassword } = await import('../authService');

    await expect(signInWithEmailPassword('not-an-email', 'secret')).rejects.toThrow('valid email');
    await expect(signInWithEmailPassword('admin@example.com', '')).rejects.toThrow('password');
    expect(mockSignInWithEmailAndPassword).not.toHaveBeenCalled();
  });

  it('does not expose provider errors for ordinary authentication failures', async () => {
    mockSignInWithEmailAndPassword.mockRejectedValue({ code: 'auth/too-many-requests' });

    const { signInWithEmailPassword } = await import('../authService');
    await expect(signInWithEmailPassword('admin@example.com', 'secret'))
      .rejects.toThrow('Too many attempts');
  });

  it('supports logout and auth-state subscription', async () => {
    const unsubscribe = vi.fn();
    mockSignOut.mockResolvedValue(undefined);
    mockOnAuthStateChanged.mockReturnValue(unsubscribe);
    const callback = vi.fn();

    const { logout, onAuthChange } = await import('../authService');
    localStorage.setItem('neolink_session_mode', 'personal');
    await logout();
    const result = onAuthChange(callback);

    // Logout wipes the offline patient-data cache and reloads into a clean app.
    expect(mockTerminate).toHaveBeenCalled();
    expect(mockClearIndexedDbPersistence).toHaveBeenCalled();
    expect(localStorage.getItem('neolink_session_mode')).toBeNull();
    expect(replaceSpy).toHaveBeenCalledWith('/');

    expect(mockSignOut).toHaveBeenCalledWith(expect.objectContaining({ currentUser: null }));
    expect(result).toBe(unsubscribe);
    expect(mockOnAuthStateChanged).toHaveBeenCalledWith(
      expect.objectContaining({ currentUser: null }),
      callback
    );
  });

  it('keeps password reset account enumeration private', async () => {
    const { sendPasswordReset } = await import('../authService');

    mockSendPasswordResetEmail.mockRejectedValue({ code: 'auth/user-not-found' });
    await expect(sendPasswordReset('admin@example.com')).resolves.toBeUndefined();

    mockSendPasswordResetEmail.mockRejectedValue({ code: 'auth/operation-not-allowed' });
    await expect(sendPasswordReset('admin@example.com'))
      .rejects.toThrow('temporarily unavailable');
    await expect(sendPasswordReset('not-an-email')).rejects.toThrow('valid email');
  });

  it('records consent against the authenticated Firebase UID', async () => {
    const { recordConsent } = await import('../authService');
    await expect(recordConsent('uid-1', true)).resolves.toBe(true);

    expect(mockUpdateUserConsent).toHaveBeenCalledWith('uid-1', expect.objectContaining({
      consentAccepted: true,
      aiConsentAccepted: true,
    }));
  });

  it('keeps the session on the device only when "Remember me" is checked', async () => {
    mockSignInWithEmailAndPassword.mockResolvedValue({ user: { uid: 'u' } });
    const { signInWithEmailPassword, getSessionMode } = await import('../authService');

    await signInWithEmailPassword('a@b.org', 'secret', { rememberMe: true });
    expect(mockSetPersistence).toHaveBeenLastCalledWith(mockAuth, LOCAL);
    expect(getSessionMode()).toBe('personal');

    await signInWithEmailPassword('a@b.org', 'secret');
    expect(mockSetPersistence).toHaveBeenLastCalledWith(mockAuth, SESSION);
    expect(getSessionMode()).toBe('shared');
  });

  it('replaces a temporary password after proving the current one', async () => {
    const getIdToken = vi.fn();
    mockAuth.currentUser = { email: 'doc@a.org', getIdToken };
    const { changeTemporaryPassword } = await import('../authService');

    await changeTemporaryPassword('TempPassword123', 'MyOwnPassword456');

    expect(mockReauthenticate).toHaveBeenCalledWith(mockAuth.currentUser, { email: 'doc@a.org', password: 'TempPassword123' });
    expect(mockUpdatePassword).toHaveBeenCalledWith(mockAuth.currentUser, 'MyOwnPassword456');
    expect(getIdToken).toHaveBeenCalledWith(true);
  });

  it('refuses a wrong temporary password, a short password, or reusing the temporary one', async () => {
    mockAuth.currentUser = { email: 'doc@a.org', getIdToken: vi.fn() };
    const { changeTemporaryPassword } = await import('../authService');

    await expect(changeTemporaryPassword('TempPassword123', 'short')).rejects.toThrow('at least 12');
    await expect(changeTemporaryPassword('TempPassword123', 'TempPassword123')).rejects.toThrow('different');

    mockReauthenticate.mockRejectedValueOnce({ code: 'auth/invalid-credential' });
    await expect(changeTemporaryPassword('wrong', 'MyOwnPassword456')).rejects.toThrow('from your administrator is incorrect');
    expect(mockUpdatePassword).not.toHaveBeenCalled();
  });
});
