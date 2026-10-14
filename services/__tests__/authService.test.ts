import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockSignInWithEmailAndPassword,
  mockSignOut,
  mockOnAuthStateChanged,
  mockSendPasswordResetEmail,
  mockUpdateUserConsent,
} = vi.hoisted(() => ({
  mockSignInWithEmailAndPassword: vi.fn(),
  mockSignOut: vi.fn(),
  mockOnAuthStateChanged: vi.fn(),
  mockSendPasswordResetEmail: vi.fn(),
  mockUpdateUserConsent: vi.fn(),
}));

vi.mock('firebase/auth', () => ({
  onAuthStateChanged: (...args: any[]) => mockOnAuthStateChanged(...args),
  sendPasswordResetEmail: (...args: any[]) => mockSendPasswordResetEmail(...args),
  signInWithEmailAndPassword: (...args: any[]) => mockSignInWithEmailAndPassword(...args),
  signOut: (...args: any[]) => mockSignOut(...args),
}));

vi.mock('../../firebaseConfig', () => ({
  auth: { currentUser: null },
  authReady: Promise.resolve(),
  functions: {},
}));

vi.mock('../firestoreService', () => ({
  updateUserConsent: (...args: any[]) => mockUpdateUserConsent(...args),
}));

describe('AuthService email/password flow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateUserConsent.mockResolvedValue(undefined);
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
    await logout();
    const result = onAuthChange(callback);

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
});
