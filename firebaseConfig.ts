import { initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator } from 'firebase/auth';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, connectFirestoreEmulator } from 'firebase/firestore';
import { getFunctions, connectFunctionsEmulator } from 'firebase/functions';

// Firebase configuration for NeoLink PICU/NICU Medical Records System
// Configuration is loaded from environment variables for security
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID
};

// Validate that all required environment variables are present
const requiredEnvVars = [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_STORAGE_BUCKET',
  'VITE_FIREBASE_MESSAGING_SENDER_ID',
  'VITE_FIREBASE_APP_ID'
];

const missingEnvVars = requiredEnvVars.filter(varName => !import.meta.env[varName]);
if (missingEnvVars.length > 0) {
  // Always show this error — missing Firebase config is a hard failure
  throw new Error(
    `Missing required Firebase environment variables: ${missingEnvVars.join(', ')}. ` +
    'Create a .env file based on .env.example and add your Firebase credentials.'
  );
}

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);

// Use the named database "neolink" (asia-south1 Mumbai)
// Your data lives in this database - do not use the default database
// Using the NEW persistence API (not the deprecated enableMultiTabIndexedDbPersistence)
const db = initializeFirestore(app, {
  ignoreUndefinedProperties: true,
  // Modern persistence API - replaces deprecated enableMultiTabIndexedDbPersistence
  localCache: persistentLocalCache({
    tabManager: persistentMultipleTabManager()
  })
}, 'neolink');

// Resolves once Firebase has restored any saved session. Persistence is chosen at
// sign-in (authService.signInWithEmailPassword): local storage for "Remember me",
// session-only for shared ward computers. It is deliberately NOT forced here:
// forcing local persistence on start-up would move a shared-computer session into
// long-lived storage.
export const authReady: Promise<void> = auth.authStateReady();

// Analytics loaded lazily only if needed
import type { Analytics } from 'firebase/analytics';
let analytics: Analytics | null = null;
export const getAnalyticsInstance = async (): Promise<Analytics | null> => {
  if (!analytics && typeof window !== 'undefined') {
    const { getAnalytics } = await import('firebase/analytics');
    analytics = getAnalytics(app);
  }
  return analytics;
};

// Initialize Firebase Functions
// Functions are deployed to asia-southeast1 (Singapore) to match database region
const functions = getFunctions(app, 'asia-southeast1');

// Local development against `firebase emulators:start --project demo-neolink`.
// Dev server only (never in a production build): VITE_USE_EMULATORS=true npm run dev
if (import.meta.env.DEV && import.meta.env.VITE_USE_EMULATORS === 'true') {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  connectFunctionsEmulator(functions, '127.0.0.1', 5001);
}

// Export all Firebase services
export { app, db, auth, functions };
// analytics is exported via getAnalyticsInstance to avoid eager loading

export default app;
