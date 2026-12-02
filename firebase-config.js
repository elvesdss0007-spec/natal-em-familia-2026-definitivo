// Authentication-only preview uses the existing public Web app configuration.
// This module never authorizes or configures Firestore access.
import { firebaseConfig as stagedFirebaseConfig } from "./firebase-public-config.js";

export const firebaseConfig = stagedFirebaseConfig;
export const firebaseAuthConfigured = Boolean(
  firebaseConfig?.apiKey &&
  firebaseConfig?.authDomain &&
  firebaseConfig?.projectId &&
  firebaseConfig?.appId
);

// Deliberately blocked: this preview must not connect to Firestore.
export const FIRESTORE_EVENT_ID = "synthetic-fixture";
export const FIRESTORE_RULES_COMPATIBLE = false;
export const FIREBASE_REMOTE_CONNECTIONS_APPROVED = false;
