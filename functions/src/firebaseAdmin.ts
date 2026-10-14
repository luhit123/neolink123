import * as admin from 'firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';

// Keep Admin SDK initialization in one dependency-safe module. Cloud Functions
// analyzes the module graph before running the body of index.ts, so modules
// that call getFirestore() at import time must initialize the app themselves.
if (admin.apps.length === 0) {
  admin.initializeApp();
}

export const db = getFirestore('neolink');
export const auth = admin.auth();
