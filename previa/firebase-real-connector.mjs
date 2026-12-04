import { initializeApp } from "./firebase-local/firebase-app.js";
import {
  getAuth, GoogleAuthProvider, browserSessionPersistence, setPersistence,
  signInWithPopup, signOut, onAuthStateChanged,
} from "./firebase-local/firebase-auth-sdk.js";
import {
  getFirestore, doc, collection, query, where, getDocFromServer, getDocsFromServer,
  onSnapshot, runTransaction, serverTimestamp,
} from "./firebase-local/firebase-firestore.js";
import {
  definitiveFirebaseConfig, definitiveProjectId, definitiveEventId,
  definitiveHostedConnectionEnabled, definitiveFirestoreReadsEnabled,
  isApprovedHostedPreviewLocation,
} from "./firebase-local/firebase-config.js";
import {
  createDefinitiveCatalogStore,
  createDefinitiveParticipantRegistrationStore,
} from "./firebase-local/test-item-adapter.js";
import { canonicalSource } from "./catalog-reference.mjs";
import { sharedCatalogItemId } from "./catalog-match-adapter.mjs";
import { createFirebaseConnectorCore } from "./firebase-connector-core.mjs";

const firebaseSdk = Object.freeze({ doc, collection, query, where, getDocFromServer, getDocsFromServer, onSnapshot, runTransaction, serverTimestamp });
// Production profile creation remains hard-disabled until Emulator/live-rule review.
export const DEFINITIVE_PARTICIPANT_REGISTRATION_WRITES_ENABLED = false;
const defaultBackendDependencies = Object.freeze({
  initializeApp, getAuth, GoogleAuthProvider, browserSessionPersistence, setPersistence,
  signInWithPopup, signOut, onAuthStateChanged, getFirestore, doc, collection, query, where,
  getDocFromServer, getDocsFromServer, onSnapshot, runTransaction, serverTimestamp,
  createDefinitiveCatalogStore, createDefinitiveParticipantRegistrationStore,
  definitiveFirebaseConfig, definitiveProjectId, definitiveEventId, canonicalSource,
});

// Dependency seam for deterministic tests; production uses the local Firebase
// SDK and the same backend implementation below. Tests inject only in-memory mocks.
function createBackend(deps) {
  const {
    initializeApp: initApp, getAuth: authFor, GoogleAuthProvider: GoogleProvider,
    browserSessionPersistence: sessionPersistence, setPersistence: setAuthPersistence,
    signInWithPopup: signInPopup, signOut: signOutUser, onAuthStateChanged: watchAuth,
    getFirestore: firestoreFor, doc: makeDoc, collection: makeCollection, query: makeQuery,
    where: makeWhere, getDocFromServer: readDocFromServer, getDocsFromServer: readDocsFromServer,
    onSnapshot: watchSnapshot, runTransaction: transact, serverTimestamp: timestamp,
    createDefinitiveCatalogStore: makeCatalogStore,
    createDefinitiveParticipantRegistrationStore: makeRegistrationStore,
    definitiveFirebaseConfig: firebaseConfig, definitiveProjectId: projectId, definitiveEventId: eventId,
    canonicalSource: catalogSource,
  } = deps;
  const firebaseSdk = Object.freeze({ doc: makeDoc, collection: makeCollection, query: makeQuery, where: makeWhere,
    getDocFromServer: readDocFromServer, getDocsFromServer: readDocsFromServer, onSnapshot: watchSnapshot,
    runTransaction: transact, serverTimestamp: timestamp });
  const expectedRows = () => Object.entries(catalogSource.categories).flatMap(([category, labels]) =>
    labels.map((label) => ({ id: sharedCatalogItemId(category, label), category, label })));
  const app = initApp(firebaseConfig);
  const auth = authFor(app);
  const db = firestoreFor(app);
  const requireGoogleUser = (user) => {
    if (!user?.uid || !user.providerData?.some((provider) => provider.providerId === "google.com")) {
      throw new Error("Acesso bloqueado: é necessária uma conta Google.");
    }
    return user;
  };
  const confirmOpenEvent = async () => {
    const eventSnap = await readDocFromServer(makeDoc(db, "events", eventId));
    const event = eventSnap.exists() ? eventSnap.data() : null;
    if (!event || Object.keys(event).sort().join(",") !== "joinOpen" || event.joinOpen !== true) {
      throw new Error("Acesso bloqueado: evento não confirmado aberto no servidor.");
    }
  };
  const readServerCatalog = async () => {
    const expected = expectedRows();
    const snap = await readDocsFromServer(makeQuery(makeCollection(db, "events", eventId, "catalog")));
    const ids = [];
    snap.forEach((entry) => ids.push(entry.id));
    const expectedIds = new Set(expected.map((row) => row.id));
    if (ids.length !== expected.length || new Set(ids).size !== expected.length || ids.some((id) => !expectedIds.has(id))) {
      throw new Error("Catálogo do servidor divergente; leitura compartilhada bloqueada.");
    }
    return expected;
  };
  return {
    projectId, eventId,
    async signInWithGoogle() {
      await setAuthPersistence(auth, sessionPersistence);
      const result = await signInPopup(auth, new GoogleProvider());
      return requireGoogleUser(result?.user);
    },
    onAuthStateChanged(callback, onError) { return watchAuth(auth, callback, onError); },
    signOut: () => signOutUser(auth),
    confirmOpenEvent,
    createProfileReader(uid) {
      const store = makeRegistrationStore({ db, uid, eventId, sdk: firebaseSdk });
      return Object.freeze({ getParticipantProfile: store.getParticipantProfile });
    },
    createParticipantRegistrationWriter(uid) {
      // Keep a narrow registration capability separate from choices and fail
      // closed in production until rules and real integration are approved.
      const store = makeRegistrationStore({ db, uid, eventId, sdk: firebaseSdk });
      return Object.freeze({
        getParticipantProfile: store.getParticipantProfile,
        async ensureParticipant(...args) {
          if (!DEFINITIVE_PARTICIPANT_REGISTRATION_WRITES_ENABLED) {
            throw new Error("Cadastro definitivo bloqueado: Emulator e regras ainda não foram confirmados.");
          }
          return store.ensureParticipant(...args);
        },
      });
    },
    createChoiceReader(uid) { return makeCatalogStore({ db, uid, eventId, sdk: firebaseSdk }); },
    // Runtime-only candidate writer. The definitive adapter still hard-locks
    // writes and its SDK proxy rejects transactions; this does not open either
    // the runtime gate or the adapter's write gate.
    createChoiceWriter(uid) { return makeCatalogStore({ db, uid, eventId, sdk: firebaseSdk }); },
    readServerCatalog,
  };
}

export function createFirebaseBackendForTests(dependencies) {
  const required = [
    "initializeApp", "getAuth", "GoogleAuthProvider", "browserSessionPersistence", "setPersistence",
    "signInWithPopup", "signOut", "onAuthStateChanged", "getFirestore", "doc", "collection", "query", "where",
    "getDocFromServer", "getDocsFromServer", "onSnapshot", "runTransaction", "serverTimestamp",
    "createDefinitiveCatalogStore", "createDefinitiveParticipantRegistrationStore",
    "definitiveFirebaseConfig", "definitiveProjectId", "definitiveEventId", "canonicalSource",
  ];
  if (!dependencies || required.some((key) => !Object.prototype.hasOwnProperty.call(dependencies, key))) {
    throw new Error("Testes do conector exigem mocks explícitos; conexão real bloqueada.");
  }
  return createBackend(dependencies);
}

function makeBackend() { return createBackend(defaultBackendDependencies); }

// Importing this module is inert: app/Auth/Firestore instances are initialized
// lazily after an explicit login click and only on the exact approved HTTPS URL.
export const firebaseConnector = createFirebaseConnectorCore({
  locationLike: typeof window === "undefined" ? null : window.location,
  isApprovedLocation: (locationLike) =>
    definitiveHostedConnectionEnabled === true && definitiveFirestoreReadsEnabled === true &&
    isApprovedHostedPreviewLocation(locationLike),
  backendFactory: makeBackend,
  expectedProjectId: definitiveProjectId,
  expectedEventId: definitiveEventId,
});
