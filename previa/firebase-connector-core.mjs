const isGoogleAccount = (user) => Boolean(
  user && typeof user.uid === "string" && user.uid.length > 0 &&
  Array.isArray(user.providerData) && user.providerData.some((provider) => provider?.providerId === "google.com"),
);

/**
 * Lazy, location-bound Firebase connector. Nothing is initialized until an
 * explicit Google-login action starts the auth observer or popup. The backend
 * contract is injected so the exact same session/read path can be tested with
 * deterministic local mocks without contacting Firebase.
 */
export function createFirebaseConnectorCore({
  locationLike,
  isApprovedLocation,
  backendFactory,
  expectedProjectId,
  expectedEventId,
} = {}) {
  const approved = typeof isApprovedLocation === "function" && isApprovedLocation(locationLike) === true;
  let backend = null;
  let currentUid = null;

  const requireApproved = () => {
    if (!approved) throw new Error("Conexão bloqueada: endereço seguro/aprovado não confirmado.");
  };
  const ensureBackend = () => {
    requireApproved();
    if (!backend) {
      if (typeof backendFactory !== "function") throw new Error("Conector Firebase indisponível.");
      const candidate = backendFactory();
      if (!candidate || candidate.projectId !== expectedProjectId || candidate.eventId !== expectedEventId) {
        throw new Error("Conexão bloqueada: projeto ou evento fora da configuração aprovada.");
      }
      for (const method of ["signInWithGoogle", "onAuthStateChanged", "signOut", "confirmOpenEvent", "createProfileReader", "createChoiceReader", "readServerCatalog"]) {
        if (typeof candidate[method] !== "function") throw new Error("Conector Firebase incompatível.");
      }
      backend = candidate;
    }
    return backend;
  };
  const checkedIdentity = async (user, activeBackend) => {
    if (!user) { currentUid = null; return null; }
    if (!isGoogleAccount(user)) throw new Error("Acesso bloqueado: é necessária uma conta Google.");
    await activeBackend.confirmOpenEvent();
    currentUid = user.uid;
    // Deliberately expose only UID and provider marker; never the Firebase User/token.
    return Object.freeze({ uid: user.uid, providerData: Object.freeze([Object.freeze({ providerId: "google.com" })]) });
  };
  const requireCurrentUser = (user) => {
    requireApproved();
    if (!isGoogleAccount(user) || user.uid !== currentUid) {
      throw new Error("Acesso bloqueado: sessão Google não confirmada para esta conta.");
    }
    return ensureBackend();
  };

  const auth = Object.freeze({
    async signInWithGoogle() {
      const activeBackend = ensureBackend();
      const user = await activeBackend.signInWithGoogle();
      if (!user) throw new Error("Login Google não retornou uma sessão.");
      return checkedIdentity(user, activeBackend);
    },
    onAuthStateChanged(callback, onError = () => {}) {
      if (typeof callback !== "function") throw new TypeError("Callback de sessão inválido.");
      const activeBackend = ensureBackend();
      let active = true;
      const unsubscribe = activeBackend.onAuthStateChanged((user) => {
        void checkedIdentity(user, activeBackend).then((safeUser) => {
          if (active) callback(safeUser);
        }).catch((error) => {
          currentUid = null;
          if (active) onError(error);
        });
      }, (error) => {
        currentUid = null;
        if (active) onError(error);
      });
      return () => { active = false; if (typeof unsubscribe === "function") unsubscribe(); };
    },
    async signOut() {
      if (!backend) { currentUid = null; return; }
      await backend.signOut();
      currentUid = null;
    },
  });

  const connector = {
    approvedForLocalPreview: approved,
    auth,
    registrationStoreFor(user) {
      const activeBackend = requireCurrentUser(user);
      const reader = activeBackend.createProfileReader(user.uid);
      if (!reader || typeof reader.getParticipantProfile !== "function") throw new Error("Leitura de perfil indisponível.");
      return Object.freeze({ getParticipantProfile: reader.getParticipantProfile.bind(reader) });
    },
    registrationWriterFor(user) {
      const activeBackend = requireCurrentUser(user);
      if (typeof activeBackend.createParticipantRegistrationWriter !== "function") return null;
      const writer = activeBackend.createParticipantRegistrationWriter(user.uid);
      if (!writer || typeof writer.getParticipantProfile !== "function" || typeof writer.ensureParticipant !== "function") {
        throw new Error("Gravador de cadastro incompatível.");
      }
      // Expose only self-profile read + create-only registration, and re-check
      // the authenticated Google UID immediately before each service operation.
      return Object.freeze({
        getParticipantProfile: (...args) => { requireCurrentUser(user); return writer.getParticipantProfile(...args); },
        ensureParticipant: (...args) => { requireCurrentUser(user); return writer.ensureParticipant(...args); },
      });
    },
    choiceWriterFor(user) {
      const activeBackend = requireCurrentUser(user);
      if (typeof activeBackend.createChoiceWriter !== "function") {
        throw new Error("Gravador transacional de escolhas indisponível.");
      }
      const writer = activeBackend.createChoiceWriter(user.uid);
      if (!writer || typeof writer.save !== "function") {
        throw new Error("Gravador transacional incompatível.");
      }
      const facade = {};
      for (const method of ["getParticipantProfile", "getRole", "listMembers", "loadSharedView", "subscribeSharedView", "load", "subscribe", "listHistory"]) {
        if (typeof writer[method] === "function") facade[method] = writer[method].bind(writer);
      }
      // Tie this client capability to the current Google UID; Firestore rules
      // remain the authorization boundary for every actual transaction.
      facade.save = (...args) => {
        requireCurrentUser(user);
        return writer.save(...args);
      };
      if (typeof facade.loadSharedView !== "function") throw new Error("Leitura compartilhada indisponível.");
      return Object.freeze(facade);
    },
    choices: Object.freeze({
      storeFor(user) {
        const activeBackend = requireCurrentUser(user);
        const reader = activeBackend.createChoiceReader(user.uid);
        const readOnly = {};
        for (const method of ["getParticipantProfile", "getRole", "listMembers", "loadSharedView", "subscribeSharedView", "load", "subscribe", "listHistory"]) {
          if (typeof reader?.[method] === "function") readOnly[method] = reader[method].bind(reader);
        }
        if (typeof readOnly.loadSharedView !== "function") throw new Error("Leitura compartilhada indisponível.");
        return Object.freeze(readOnly);
      },
      async readServerCatalog() {
        requireApproved();
        if (!backend || !currentUid) throw new Error("Leitura bloqueada: autentique-se explicitamente primeiro.");
        return backend.readServerCatalog();
      },
    }),
  };
  return Object.freeze(connector);
}
