import { canonicalSource } from "./catalog-reference.mjs";
import { firebaseConnector } from "./firebase-real-connector.mjs";
import { createGoogleProfileFlow } from "./google-auth-registration.mjs";
import { createSharedChoiceProjection } from "./shared-choice-projection.mjs";

/**
 * Attach the visual-1 panel to its existing connector. The exported factory is
 * also exercised with in-memory mocks; production still uses the lazy connector
 * and cannot initialize Firebase before an explicit, approved login gesture.
 */
export function createNatalIntegrationRuntime({
  connector = firebaseConnector,
  windowLike = globalThis.window,
  documentLike = globalThis.document,
  // Release gates are deliberately closed by default; tests may inject true
  // with in-memory writer facades, never with the real connector.
  registrationWritesAllowed = false,
  choiceWritesAllowed = false,
  registrationStoreFor: registrationStoreOverride = null,
  choiceStoreFor: choiceStoreOverride = null,
} = {}) {
  if (!windowLike || !documentLike) throw new Error("Interface do painel indisponível.");
  const byId = (id) => documentLike.getElementById(id);
  const authStatus = byId("auth-status");
  const privateStatus = byId("private-status");
  const login = byId("google-login");
  const logout = byId("google-logout");
  const profileForm = byId("profile-form");
  const profileName = byId("display-name");
  const profileSubmit = byId("profile-submit");

  let activeStore = null;
  let hydratingUid = null;
  const visualItems = Array.isArray(windowLike.__natalVisualItems) ? windowLike.__natalVisualItems : [];
  const registrationStoreFor = (user) => {
    if (typeof registrationStoreOverride === "function") return registrationStoreOverride(user);
    if (typeof connector?.registrationWriterFor === "function") {
      const writer = connector.registrationWriterFor(user);
      if (writer) return writer;
    }
    if (typeof connector?.registrationStoreFor === "function") return connector.registrationStoreFor(user);
    if (typeof connector?.choices?.storeFor === "function") return connector.choices.storeFor(user);
    return null;
  };
  const choiceStoreFor = (user) => {
    if (typeof choiceStoreOverride === "function") return choiceStoreOverride(user);
    if (typeof connector?.choiceWriterFor === "function") return connector.choiceWriterFor(user);
    return typeof connector?.choices?.storeFor === "function" ? connector.choices.storeFor(user) : null;
  };
  // Production registration is deliberately impossible to enable through the
  // runtime options. Only explicitly injected non-production test facades may
  // open this gate; real-rule/emulator approval is still outstanding.
  const registrationGateOpen = () => connector !== firebaseConnector &&
    typeof registrationStoreOverride === "function" && registrationWritesAllowed === true;
  const choiceGateOpen = () => choiceWritesAllowed === true;
  let stopChoiceObserver = null;
  const dispatchView = (detail) => {
    const EventCtor = windowLike.CustomEvent || globalThis.CustomEvent;
    if (typeof EventCtor !== "function") throw new Error("Eventos de interface indisponíveis.");
    windowLike.dispatchEvent(new EventCtor("natal:shared-read-view", { detail }));
    refreshChoiceControls();
  };

  const flow = createGoogleProfileFlow({
    connector,
    registrationStoreFor,
    registrationWritesAllowed: registrationGateOpen,
    onState(state) {
      if (authStatus) authStatus.textContent = state.phase === "registered"
        ? "Google conectado; perfil confirmado pelo serviço."
        : state.phase === "profile-needed"
          ? "Google conectado. Informe seu nome para concluir o cadastro."
          : state.phase === "blocked"
            ? "Acesso fechado: o perfil não pôde ser confirmado."
            : state.phase === "signing-in"
              ? "Aguardando confirmação do Google…"
              : "Autenticação Google ainda não conectada nesta prévia local.";
      if (profileForm) profileForm.hidden = state.phase !== "profile-needed";
      if (login) {
        login.hidden = state.phase === "registered" || state.phase === "profile-needed";
        login.disabled = !flow.available || ["signing-in", "registered", "profile-needed"].includes(state.phase);
      }
      if (logout) logout.hidden = !["registered", "profile-needed", "blocked"].includes(state.phase);
      if (profileSubmit) profileSubmit.disabled = !registrationGateOpen() || state.phase !== "profile-needed";
      if (privateStatus) privateStatus.textContent = state.phase === "registered"
        ? `Perfil confirmado: ${state.displayName}. Carregando escolhas em modo somente leitura…`
        : state.phase === "profile-needed" && registrationGateOpen()
          ? "Digite seu nome e confirme o cadastro; a integração está explicitamente autorizada para este ambiente."
          : "Cadastro e escolhas permanecem desativados até a validação da integração.";
      if (state.phase === "registered" && state.uid) void hydrateSharedChoices(state);
      else {
        activeStore = null;
        hydratingUid = null;
        try { dispatchView({ items: [], history: [], historyAvailable: false, error: null }); } catch { /* UI reset is best-effort */ }
      }
    },
  });

  const readServerCatalogIds = async () => {
    const readCatalog = connector?.choices?.readServerCatalog;
    if (typeof readCatalog !== "function") throw new Error("Leitura de IDs do catálogo remoto indisponível.");
    // The connector returns canonical-shaped rows only after checking the server
    // document IDs. Its category/label fields are built locally; consume IDs only.
    const rows = await readCatalog.call(connector.choices);
    if (!Array.isArray(rows)) throw new Error("Resposta do catálogo remoto inválida.");
    return rows.map((row) => row?.id);
  };
  const choices = createSharedChoiceProjection({
    canonicalSource,
    visualItems,
    readServerCatalogIds,
    store: () => activeStore,
    ownerUid: () => flow.state.uid,
    // Closed unless the caller supplies the explicit boolean gate. The store
    // writer remains a separate required capability and must enforce its own gate.
    writesAllowed: choiceGateOpen,
  });
  const refreshChoiceControls = () => {
    const enabled = choiceGateOpen() && flow.state.phase === "registered" &&
      choices.status.catalogVerified && typeof activeStore?.save === "function";
    const items = byId("items");
    if (!items || typeof items.querySelectorAll !== "function") return;
    for (const input of items.querySelectorAll('input[type="checkbox"]')) {
      const fixed = typeof input.closest === "function" && input.closest(".permanent-fixed");
      if (!fixed) input.disabled = !enabled;
    }
  };
  const itemsRoot = byId("items");
  const MutationObserverCtor = windowLike.MutationObserver || globalThis.MutationObserver;
  if (itemsRoot && typeof MutationObserverCtor === "function") {
    const observer = new MutationObserverCtor(refreshChoiceControls);
    observer.observe(itemsRoot, { childList: true, subtree: true });
    stopChoiceObserver = () => observer.disconnect();
  }

  async function hydrateSharedChoices(state) {
    if (hydratingUid === state.uid) return;
    hydratingUid = state.uid;
    try {
      const user = { uid: state.uid, providerData: [{ providerId: "google.com" }] };
      activeStore = choiceStoreFor(user);
      if (!activeStore || typeof activeStore.loadSharedView !== "function") throw new Error("Leitura compartilhada indisponível.");
      await choices.verifyServerCatalogIds();
      const items = await choices.readSharedView();
      let history = [];
      let historyAvailable = true;
      try { history = await choices.readHistory(); }
      catch { historyAvailable = false; }
      if (flow.state.uid !== state.uid || flow.state.phase !== "registered") return;
      dispatchView({ items, history, historyAvailable, error: null });
      if (privateStatus) privateStatus.textContent = historyAvailable
        ? "Escolhas e histórico recebidos. A prévia está somente para leitura."
        : "Escolhas recebidas em modo somente leitura; o histórico está indisponível.";
    } catch {
      if (flow.state.uid === state.uid && flow.state.phase === "registered") {
        try { dispatchView({ items: [], history: [], historyAvailable: false, error: "read-failed" }); } catch { /* preserve fail-closed status */ }
        if (privateStatus) privateStatus.textContent = "Perfil confirmado; leitura compartilhada indisponível. Nenhuma alteração foi feita.";
      }
    } finally {
      if (hydratingUid === state.uid) hydratingUid = null;
    }
  }

  const saveFromUi = async (visualId, selected, targetUid) => {
    if (!choiceGateOpen()) throw new Error("Gravação bloqueada: gate da integração permanece fechado.");
    if (flow.state.phase !== "registered" || !activeStore || typeof activeStore.save !== "function") {
      throw new Error("Gravação bloqueada: sessão e capacidade de escrita não confirmadas.");
    }
    const result = await choices.saveVisualChoice(visualId, selected, targetUid);
    await hydrateSharedChoices(flow.state);
    return result;
  };
  const choiceFacade = Object.freeze({
    verifyServerCatalogIds: (...args) => choices.verifyServerCatalogIds(...args),
    readSharedView: (...args) => choices.readSharedView(...args),
    readHistory: (...args) => choices.readHistory(...args),
    saveChoice: saveFromUi,
    saveVisualChoice: saveFromUi,
    get status() { return choices.status; },
  });

  if (login) {
    login.disabled = !flow.available;
    login.addEventListener("click", async () => {
      login.disabled = true;
      try { await flow.signIn(); }
      catch { if (authStatus) authStatus.textContent = "Login Google não concluído; tente novamente quando a integração estiver disponível."; }
      finally { login.disabled = !flow.available || ["signing-in", "registered", "profile-needed"].includes(flow.state.phase); }
    });
  }
  if (logout) logout.addEventListener("click", async () => { try { await flow.signOut(); } catch { if (authStatus) authStatus.textContent = "Não foi possível encerrar a sessão."; } });
  if (profileSubmit) profileSubmit.addEventListener("click", async () => {
    profileSubmit.disabled = true;
    if (!registrationGateOpen() || flow.state.phase !== "profile-needed") {
      if (privateStatus) privateStatus.textContent = "Cadastro bloqueado: gate fechado ou perfil ainda não confirmado como ausente.";
      return;
    }
    try { await flow.register(profileName?.value ?? ""); }
    catch (error) { if (privateStatus) privateStatus.textContent = error instanceof Error ? error.message : "Cadastro ainda bloqueado."; }
  });

  // Never attach an auth observer at page load: even a persisted-session check
  // initializes Firebase and contacts the service before explicit user consent.
  if (!flow.available) {
    if (authStatus) authStatus.textContent = "Autenticação Google ainda não conectada nesta prévia local.";
    if (login) login.disabled = true;
    if (profileSubmit) profileSubmit.disabled = true;
  }
  let runtime;
  runtime = Object.freeze({
    auth: flow,
    choices: choiceFacade,
    hydrateSharedChoices,
    dispose() {
      stopChoiceObserver?.();
      flow.dispose();
      activeStore = null;
      hydratingUid = null;
      if (windowLike?.natalPanelIntegration === runtime) delete windowLike.natalPanelIntegration;
    },
  });
  if (windowLike && !windowLike.natalPanelIntegration) windowLike.natalPanelIntegration = runtime;
  return runtime;
}

// Production page entry point. Import remains inert until the explicit login click.
if (globalThis.window && globalThis.document) {
  globalThis.window.natalPanelIntegration = createNatalIntegrationRuntime();
}
