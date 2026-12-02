// Local candidate; configuration present, authentication and Firestore remain blocked.
export const firebaseConfig = Object.freeze({
  // Deliberately nonfunctional placeholders: this isolated preview must never
  // initialize against a real Firebase project, even if a feature flag changes.
  apiKey: "LOCAL_PREVIEW_DISABLED",
  authDomain: "preview-disabled.invalid",
  projectId: "preview-disabled",
  storageBucket: "preview-disabled.invalid",
  messagingSenderId: "000000000000",
  appId: "local-preview-disabled"
});

export const firebaseConfigured = false;
export const FIRESTORE_EVENT_ID = "synthetic-fixture";
export const FIRESTORE_RULES_COMPATIBLE = false;
// Independent, hard fail-closed runtime gate. Do not enable until explicitly authorized and verified.
export const FIREBASE_REMOTE_CONNECTIONS_APPROVED = false;
