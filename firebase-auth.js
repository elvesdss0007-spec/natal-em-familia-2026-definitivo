import { firebaseConfig, firebaseConfigured, FIRESTORE_EVENT_ID, FIRESTORE_RULES_COMPATIBLE, FIREBASE_REMOTE_CONNECTIONS_APPROVED } from "./firebase-config.js";
import { setPanelSession } from "./panel.js";
import { categories } from "./catalog.js";
import { createSharedChoiceStore } from "./shared-choice-store.js";

const login = document.getElementById("google-login");
const logout = document.getElementById("google-logout");
const authStatus = document.getElementById("auth-status");
const privateStatus = document.getElementById("private-status");
const nameInput = document.getElementById("participant-name");
const show = (element, text, kind = "info") => {
  element.textContent = text;
  element.dataset.kind = kind;
};
const friendly = (error) => {
  const messages = {
    "auth/popup-blocked": "O navegador bloqueou a janela de login.",
    "auth/popup-closed-by-user": "O login foi cancelado.",
    "auth/network-request-failed": "Falha de rede durante a autenticação.",
    "auth/unauthorized-domain": "Este domínio ainda não está autorizado.",
    "auth/operation-not-allowed": "A entrada com Google não está habilitada.",
    "permission-denied": "O servidor negou o acesso. Confira participação e regras; nenhum dado foi alterado.",
    "unavailable": "O serviço está indisponível. Tente novamente quando a conexão voltar.",
  };
  return messages[error?.code] || error?.message || "Não foi possível autenticar/conectar; nenhuma escolha foi alterada.";
};

let auth;
let Provider;
let signIn;
let signOut;
let authStateSequence = 0;
let authReady = false;
let sessionDisplayName = "";
let activeStore = null;
let registrationRequired = false;

function cleanUserEnteredName(value) {
  return typeof value === "string"
    ? value.normalize("NFC").replace(/[\\<>]/g, "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().replace(/\s+/g, " ").slice(0, 60)
    : "";
}
function updateLoginAvailability() {
  const hasUser = Boolean(auth?.currentUser);
  login.disabled = !authReady || (hasUser ? !registrationRequired || !cleanUserEnteredName(nameInput?.value) : !cleanUserEnteredName(nameInput?.value));
}
nameInput?.addEventListener("input", updateLoginAvailability);

login.onclick = async () => {
  const enteredName = cleanUserEnteredName(nameInput?.value);
  if (!enteredName) {
    show(authStatus, auth?.currentUser ? "Digite um nome para exibição que você escolheu." : "Digite seu nome para exibição antes de entrar com Google.", "error");
    updateLoginAvailability();
    return;
  }
  login.disabled = true;
  if (auth?.currentUser) {
    if (!registrationRequired || !activeStore) {
      updateLoginAvailability();
      return;
    }
    if (!FIRESTORE_RULES_COMPATIBLE) {
      show(privateStatus, "Cadastro bloqueado: regras compartilhadas ainda não foram verificadas e autorizadas.", "error");
      updateLoginAvailability();
      return;
    }
    try {
      const registration = await activeStore.ensureParticipant(enteredName);
      sessionDisplayName = registra'tion.displayName;
      registrationRequired = false;
      show(authStatus, "Cadastro confirmado com o nome digitado por você.");
      show(privateStatus, "Conectando ao evento; acesso e gravações continuam sujeitos às regras do servidor.");
      setPanelSession({ user: auth.currentUser, store: activeStore, canWrite: FIRESTORE_RULES_COMPATIBLE, displayName: registration.displayName });
    } catch (error) {
      show(privateStatus, friendly(error), "error");
      login.disabled = false;
    }
    updateLoginAvailability();
    return;
  }
  sessionDisplayName = enteredName;
  try {
    await signIn(auth, new Provider());
  } catch (error) {
    sessionDisplayName = "";
    show(authStatus, friendly(error), "error");
    updateLoginAvailability();
  }
};
logout.onclick = async () => {
  logout.disabled = true;
  try {
    await signOut(auth);
  } catch (error) {
    show(authStatus, friendly(error), "error");
    logout.disabled = false;
  }
};

(async () => {
  if (!FIREBASE_REMOTE_CONNECTIONS_APPROVED || !firebaseConfigured) {
    show(authStatus, "Login remoto bloqueado nesta preparação isolada.", "error");
    show(privateStatus, "Conexões reais desativadas; nenhuma leitura ou gravação remota foi iniciada.", "error");
    return;
  }
  try {
    const [appSdk, authSdk] = await Promise.all([
      import("https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js"),
      import("https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js"),
    ]);
    const app = appSdk.initializeApp(firebaseConfig);
    auth = authSdk.getAuth(app);
    Provider = authSdk.GoogleAuthProvider;
    signIn = authSdk.signInWithPopup;
    signOut = authSdk.signOut;
    await authSdk.setPersistence(auth, authSdk.browserLocalPersistence);
    authReady = true;
    updateLoginAvailability();

    authSdk.onAuthStateChanged(auth, async (user) => {
      const stateVersion = ++authStateSequence;
      logout.hidden = !user;
      logout.disabled = !user;
      activeStore = null;
      registrationRequired = false;
      // Clear any previous account'"'"'s private data immediately, before waiting
      // for the new user'"'"'s server-confirmed profile and projection.
      setPanelSession({ user, error: user ? "Verificando a sessão e a participação no servidor." : null });
      if (!user) {
        sessionDisplayName = "";
        updateLoginAvailability();
        show(authStatus, "Você não está conectado.");
        show(privateStatus, "Área do evento bloqueada até iniciar sessão.");
        setPanelSession({ user: null });
        return;
      }

      login.disabled = true;
      try {
        const firestore = await import("https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js");
        if (stateVersion !== authStateSequence) return;
        const db = firestore.getFirestore(app);
        const store = createSharedChoiceStore({
          db,
          uid: user.uid,
          eventId: FIRESTORE_EVENT_ID,
          sdk: firestore,
          categories,
 '         writesAllowed: () => FIRESTORE_RULES_COMPATIBLE,
        });
        activeStore = store;
        show(privateStatus, "Verificando o cadastro de participante no servidor.");
        const profile = await store.getParticipantProfile();
        if (stateVersion !== authStateSequence) return;

        if (profile) {
          // A resumed session trusts only the server-validated Firestore profile, never Google profile fields.
          sessionDisplayName = profile.displayName;
          show(authStatus, "Sessão restaurada com o nome já cadastrado no evento.");
          if (!FIRESTORE_RULES_COMPATIBLE) {
            const blocked = "Leitura e gravação compartilhadas bloqueadas: as regras ainda não foram verificadas e autorizadas para uso.";
            show(privateStatus, blocked, "error");
            setPanelSession({ user, displayName: profile.displayName, error: blocked });
            return;
          }
          show(privateStatus, "Conectando ao evento; acesso e gravações continuam sujeitos às regras do servidor.");
          setPanelSession({ user, store, canWrite: FIRESTORE_RULES_COMPATIBLE, displayName: profile.displayName });
          return;
        }

        const explicitlyEnteredName = cleanUserEnteredName(sessionDisplayName);
        if (explicitlyEnteredName) {
          sessionDisplayName = explicitlyEnteredName;
          show(authStatus, "Conta autenticada com o nome digitado por você.");
          if (!FIRESTORE_RULES_COMPATIBLE) {
            const blocked = "Cadastro bloqueado: regras compartilhadas ainda não foram verificadas e autorizadas.";
            show(privateStatus, blocked, "error");
            setPanelSession({ user, displayName: explicitlyEnteredName, error: blocked });
            return;
          }
          show(privateStatus, "Conectando ao evento; o cadastro será feito com o nome que você digitou.");
          setPanelSession({ user, store, canWrite: FIRESTORE_RULES_COMPATIBLE, displayName: explicitlyEnteredName });
          return;
        }

        registrationRequired = true;
        sessionDisplayName = "";
        updateLoginAvailability();
        show(authStatus, "Sessão autenticada, mas não há cadastro de participante.");
        show(privateStatus, "Digite explicitamente um nome para exibição e use o botão para concluir o cadastro.", "error");
        setPanelSession({ user, error: "Cadastro bloqueado até você informar explicitamente um nome para exibição." });
      } catch (error) {
        if (stateVersion !== authStateSequence) return;
        activeStore = null;
        registrationRequired = false;
        const explanation = friendly(error);
        show(authStatus, "Não foi possível confirmar o cadastro de participante.", "error");
        show(privateStatus, explanation, "error");
        setPanelSession({ user, error: explanation });
        updateLoginAvailability();
      }
    });
  } catch (error) {
    login.disabled = true;
    show(authStatus, friendly(error), "error");
    show(privateStatus, "Área do evento indisponível. Nenhuma operação de dados foi iniciada.", "error");
  }
})();
