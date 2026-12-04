const cleanName = (value) => typeof value === "string"
  ? value.normalize("NFC").replace(/[\\<>]/g, "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().replace(/\s+/g, " ").slice(0, 60)
  : "";
const isGoogleIdentity = (value) => Boolean(value && typeof value.uid === "string" &&
  /^[A-Za-z0-9_-]{1,128}$/.test(value.uid) && Array.isArray(value.providerData) &&
  value.providerData.some((provider) => provider?.providerId === "google.com"));

/**
 * Google/Firebase auth + first-profile flow. The host must explicitly supply an
 * approved connector. No Firebase SDK, project config, token, or network access
 * is bundled here. Registration writes have a separate fail-closed gate.
 */
export function createGoogleProfileFlow({
  connector = null,
  registrationStoreFor = null,
  registrationWritesAllowed = () => false,
  onState = () => {},
} = {}) {
  let user = null;
  let profile = null;
  let store = null;
  let unsubscribe = null;
  let generation = 0;
  let state = Object.freeze({ phase: "unavailable", uid: null, displayName: "" });
  const approved = connector?.approvedForLocalPreview === true &&
    connector?.auth && typeof connector.auth.signInWithGoogle === "function" &&
    typeof connector.auth.onAuthStateChanged === "function" &&
    typeof connector.auth.signOut === "function";

  const publish = (phase, displayName = "") => {
    state = Object.freeze({ phase, uid: typeof user?.uid === "string" ? user.uid : null, displayName });
    try { onState(state); } catch { /* UI observers cannot affect auth state */ }
    return state;
  };
  const requireApproved = () => {
    if (!approved) throw new Error("Autenticação Google indisponível: conector aprovado não configurado.");
  };
  const inspectUser = async (nextUser) => {
    const check = ++generation;
    user = isGoogleIdentity(nextUser) ? nextUser : null;
    profile = null;
    store = null;
    if (!user) { publish(nextUser ? "blocked" : (approved ? "signed-out" : "unavailable")); return; }
    const checkedUser = user;
    if (typeof registrationStoreFor !== "function") { publish("profile-needed"); return; }
    try {
      const candidateStore = registrationStoreFor(checkedUser);
      if (check !== generation || user?.uid !== checkedUser.uid) return;
      store = candidateStore;
      if (typeof store?.getParticipantProfile !== "function") { publish("profile-needed"); return; }
      const existing = await store.getParticipantProfile();
      if (check !== generation || user?.uid !== checkedUser.uid) return;
      // The service's server-confirmed profile, never Google displayName, is the source.
      if (existing && (existing.uid === undefined || existing.uid === checkedUser.uid) &&
          typeof existing.displayName === "string" && cleanName(existing.displayName)) {
        profile = Object.freeze({ displayName: cleanName(existing.displayName) });
        publish("registered", profile.displayName);
      } else if (existing && existing.uid !== undefined && existing.uid !== checkedUser.uid) {
        publish("blocked");
      } else publish("profile-needed");
    } catch {
      if (check !== generation) return;
      profile = null;
      store = null;
      publish("blocked");
    }
  };

  return Object.freeze({
    get available() { return approved; },
    get state() { return state; },
    async start() {
      if (!approved) return publish("unavailable");
      if (!unsubscribe) unsubscribe = connector.auth.onAuthStateChanged(
        (nextUser) => { void inspectUser(nextUser); },
        () => { generation++; user = null; profile = null; store = null; publish("blocked"); },
      );
      return state;
    },
    async signIn() {
      requireApproved();
      publish("signing-in");
      try {
        // Called only from the explicit login button. Attaching the observer here
        // (not at page load) is the user's consent to resume/check this session.
        await this.start();
        const safeUser = await connector.auth.signInWithGoogle();
        if (safeUser?.uid) await inspectUser(safeUser);
      }
      catch (error) { publish("signed-out"); throw error; }
      return state;
    },
    async register(displayName) {
      requireApproved();
      if (!isGoogleIdentity(user)) throw new Error("Cadastro bloqueado: entre com Google primeiro.");
      const checkedUser = user;
      const check = generation;
      const name = cleanName(displayName);
      if (!name) throw new Error("Cadastro bloqueado: informe um nome de apresentação.");
      if (state.phase !== "profile-needed" || typeof registrationStoreFor !== "function" || !registrationWritesAllowed()) {
        throw new Error("Cadastro bloqueado: escrita de cadastro ainda não verificada ou perfil já existente.");
      }
      const registrationStore = store ?? registrationStoreFor(checkedUser);
      if (typeof registrationStore?.ensureParticipant !== "function") throw new Error("Cadastro indisponível: serviço incompatível.");
      const result = await registrationStore.ensureParticipant(name);
      if (check !== generation || user?.uid !== checkedUser.uid) throw new Error("Cadastro cancelado: a sessão mudou durante a operação.");
      const confirmedName = cleanName(result?.displayName);
      if (!result || (result.uid !== undefined && result.uid !== checkedUser.uid) || !confirmedName || confirmedName !== result.displayName) {
        throw new Error("Cadastro não confirmado pelo serviço.");
      }
      profile = Object.freeze({ displayName: confirmedName });
      store = registrationStore;
      return publish("registered", confirmedName);
    },
    async signOut() {
      if (!approved) return publish("unavailable");
      await connector.auth.signOut();
      generation++; user = null; profile = null; store = null;
      return publish("signed-out");
    },
    dispose() { generation++; if (typeof unsubscribe === "function") unsubscribe(); unsubscribe = null; user = null; profile = null; store = null; },
  });
}
