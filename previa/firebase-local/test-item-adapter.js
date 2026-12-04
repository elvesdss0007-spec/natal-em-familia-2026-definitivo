// Isolated adapter for the one synthetic item already validated by test-comida-cafe.js.
// It does not authorize a user: the preview Firestore rules must continue to enforce
// the authorized Google identity and event boundary. The item limit is client-side.
import { createSharedChoiceStore, sharedCatalogItemId } from "./shared-choice-store.js";
import { firebaseConfig, eventId as configuredEventId, definitiveProjectId, definitiveEventId, definitiveFirestoreReadsEnabled } from "./firebase-config.js";
import { categories as CATALOG_CATEGORIES } from "./catalog.js";

export const TEST_EVENT_ID = "preview-natal-isolado";
// Synthetic item is present remotely in the isolated preview. Existence alone
// does not prove Firestore rules, Auth/domain setup, or the live integration.
export const TEST_CATEGORY = "Comida";
export const TEST_LABEL = "Alimento de teste 01";
export const TEST_ITEM_ID = "comida--alimento-de-teste-01";
export const TEST_CATEGORIES = Object.freeze({ [TEST_CATEGORY]: Object.freeze([TEST_LABEL]) });
export const isTestItemId = (id) => id === TEST_ITEM_ID;
export const CATALOG_CANDIDATE_ITEM_COUNT = Object.values(CATALOG_CATEGORIES).reduce((total, labels) => total + labels.length, 0);
const definitiveRegistrationLocks = new WeakMap();

// Integração com o banco definitivo existente. Leitura disponível apenas
// após configuração/login; escolhas e demais gravações seguem bloqueadas.
// O único fluxo de escrita separado é a transação isolada de cadastro abaixo.
export const DEFINITIVE_FIRESTORE_READS_ENABLED = definitiveFirestoreReadsEnabled === true;
export const DEFINITIVE_FIRESTORE_WRITES_ENABLED = false;
// Backwards-compatible summary flag used by prior preflight tests.
export const DEFINITIVE_FIRESTORE_ENABLED = DEFINITIVE_FIRESTORE_READS_ENABLED && DEFINITIVE_FIRESTORE_WRITES_ENABLED;
export function createDefinitiveCatalogStore({ db, uid, eventId: requestedEventId, sdk, trace }) {
  if (db?.app?.options?.projectId !== definitiveProjectId || requestedEventId !== definitiveEventId) {
    throw new Error("Ligação definitiva bloqueada: projeto ou evento divergente.");
  }
  if (CATALOG_CANDIDATE_ITEM_COUNT !== 48) throw new Error("Catálogo alterado; ligação bloqueada para revisão.");
  if (!sdk || typeof sdk !== "object") throw new Error("SDK indisponível; ligação definitiva bloqueada.");
  const guardedSdk = new Proxy({ ...sdk }, {
    get(target, property, receiver) {
      const value = Reflect.get(target, property, receiver);
      if (["getDocFromServer", "getDocsFromServer", "onSnapshot"].includes(property)) {
        return (...args) => {
          if (!DEFINITIVE_FIRESTORE_READS_ENABLED) throw new Error("Leitura Firestore definitiva bloqueada: regras e testes reais ainda não auditados.");
          return value.apply(target, args);
        };
      }
      if (property === "runTransaction") {
        return (...args) => {
          if (!DEFINITIVE_FIRESTORE_WRITES_ENABLED) throw new Error("Escrita Firestore definitiva bloqueada: regras e testes reais ainda não auditados.");
          return value.apply(target, args);
        };
      }
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  return createSharedChoiceStore({
    db, uid, eventId: definitiveEventId, sdk: guardedSdk, categories: CATALOG_CATEGORIES,
    writesAllowed: () => DEFINITIVE_FIRESTORE_WRITES_ENABLED, trace,
  });
}

// Narrow hosted write capability: this facade has only profile reads and the
// create-only registration operation. The session/catalog store above remains
// permanently read-only, and the transaction capability is single-flight scoped.
export function createDefinitiveParticipantRegistrationStore({ db, uid, eventId: requestedEventId, sdk }) {
  if (db?.app?.options?.projectId !== definitiveProjectId || requestedEventId !== definitiveEventId) {
    throw new Error("Cadastro definitivo bloqueado: projeto ou evento divergente.");
  }
  if (!DEFINITIVE_FIRESTORE_READS_ENABLED) throw new Error("Cadastro definitivo bloqueado: configuração de leitura não habilitada.");
  if (CATALOG_CANDIDATE_ITEM_COUNT !== 48) throw new Error("Catálogo alterado; cadastro bloqueado para revisão.");
  if (!sdk || typeof sdk !== "object" || typeof sdk.runTransaction !== "function") throw new Error("SDK indisponível; cadastro definitivo bloqueado.");

  let lock = definitiveRegistrationLocks.get(db);
  if (!lock) { lock = { activePermit: null, inFlight: false }; definitiveRegistrationLocks.set(db, lock); }
  const registrationSdk = new Proxy({ ...sdk }, {
    get(target, property) {
      const value = Reflect.get(target, property, target);
      if (property === "runTransaction") {
        return (...args) => {
          const permit = lock.activePermit;
          if (!permit || args[0] !== db || typeof args[1] !== "function") {
            throw new Error("Transação bloqueada fora do cadastro autorizado.");
          }
          const callback = args[1];
          return value.call(target, db, (tx) => {
            if (lock.activePermit !== permit) throw new Error("Cadastro expirado; transação cancelada.");
            return callback(tx);
          }, ...args.slice(2));
        };
      }
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  const store = createSharedChoiceStore({
    db, uid, eventId: definitiveEventId, sdk: registrationSdk, categories: CATALOG_CATEGORIES,
    writesAllowed: () => false,
    registrationAllowed: () => lock.activePermit !== null,
  });

  return Object.freeze({
    getParticipantProfile: store.getParticipantProfile,
    async ensureParticipant(displayName = "") {
      if (lock.inFlight) throw new Error("Cadastro em andamento; chamada simultânea bloqueada.");
      const permit = Object.freeze({});
      lock.inFlight = true;
      lock.activePermit = permit;
      try { return await store.ensureParticipant(displayName); }
      finally {
        if (lock.activePermit === permit) lock.activePermit = null;
        lock.inFlight = false;
      }
    },
  });
}

function requirePreviewBoundary(requestedEventId) {
  if (firebaseConfig.projectId !== "previa-natal-elves" || configuredEventId !== TEST_EVENT_ID || requestedEventId !== TEST_EVENT_ID) {
    throw new Error("Adaptador bloqueado: projeto/evento não correspondem à prévia isolada.");
  }
}

// Candidate for the complete 48-item catalog only. It is deliberately not wired
// into Auth/UI; writes and participant creation remain closed until remote rules
// and the full integration are independently approved.
export function createCatalogCandidateStore({ db, uid, eventId: requestedEventId, sdk, trace }) {
  requirePreviewBoundary(requestedEventId);
  if (CATALOG_CANDIDATE_ITEM_COUNT !== 48) throw new Error("Catálogo candidato mudou; integração bloqueada para revisão.");
  return createSharedChoiceStore({
    db, uid, eventId: TEST_EVENT_ID, sdk, categories: CATALOG_CATEGORIES,
    writesAllowed: () => false, trace,
  });
}

export function createSyntheticTestStore({ db, uid, eventId: requestedEventId, sdk, writesAllowed, trace }) {
  if (firebaseConfig.projectId !== "previa-natal-elves" || configuredEventId !== TEST_EVENT_ID || requestedEventId !== TEST_EVENT_ID) {
    throw new Error("Adaptador sintético bloqueado: projeto/evento não correspondem à prévia validada.");
  }
  if (sharedCatalogItemId(TEST_CATEGORY, TEST_LABEL) !== TEST_ITEM_ID) {
    throw new Error("ID sintético incompatível; adaptação bloqueada.");
  }
  const store = createSharedChoiceStore({
    db, uid, eventId: TEST_EVENT_ID, sdk, categories: TEST_CATEGORIES,
    writesAllowed: () => Boolean(writesAllowed?.()),
    registrationAllowed: () => Boolean(writesAllowed?.()), trace,
  });
  const requireTestItem = (id) => {
    if (!isTestItemId(id)) throw new Error("Somente o item sintético separado pode ser consultado ou alterado nesta cópia.");
  };
  return Object.freeze({
    ...store,
    supportsItem(id) {
      return isTestItemId(id) && store.supportsItem(id);
    },
    subscribe(ownerUid, onValue, onError) {
      return store.subscribe(ownerUid, onValue, onError);
    },
    verifyChoice(ownerUid, itemId) {
      requireTestItem(itemId);
      return store.verifyChoice(ownerUid, itemId);
    },
    save(ownerUid, itemId, selected, hooks) {
      requireTestItem(itemId);
      return store.save(ownerUid, itemId, selected, hooks);
    },
  });
}
