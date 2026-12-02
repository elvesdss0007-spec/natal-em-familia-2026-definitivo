// Synthetic local-only configuration. Deliberately unusable against any Firebase project.
export const firebaseConfig = Object.freeze({
  apiKey: "",
  authDomain: "",
  projectId: "",
  appId: "",
});

// Authentication cannot start in this isolated test copy.
export const firebaseConfigured = false;
export const FIRESTORE_EVENT_ID = "synthetic-fixture";

// Fail-closed; never change this flag in the local candidate.
export const FIRESTORE_RULES_COMPATIBLE = false;
