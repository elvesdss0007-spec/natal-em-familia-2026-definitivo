import { firebaseConfig, firebaseConfigured, FIRESTORE_EVENT_ID, FIRESTORE_RULES_COMPATIBLE } from "./firebase-config.js?v=20261202";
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

function cleanUserEnteredName(value) {
  return typeof value === "string"
    ? value.normalize("NFC").replace(/[\\<>]/g, "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().replace(/\s+/g, " ").slice(0, 60)
    : "";
}
function updateLoginAvailability() {
  login.disabled = !authReady || Boolean(auth?.currentUser) || !cleanUserEnteredName(nameInput?.value);
}
nameInput?.addEventListener("input", updateLoginAvailability);

login.onclick = async () => {
  const enteredName = cleanUserEnteredName(nameInput?.value);
  if (!enteredName) {
    show(authStatus, "Digite seu nome para exibição antes de entrar com Google.", "error");
    updateLoginAvailability();
    return;
  }
  login.disabled = true;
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
  if (!firebaseConfigured) {
    show(authStatus, "Login indisponível: configuração incompleta.", "error");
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
      if (!user) {
        sessionDisplayName = "";
        updateLoginAvailability();
        show(authStatus, "Você não está conectado.");
        show(privateStatus, "Área do evento bloqueada até iniciar sessão.");
        setPanelSession({ user: null });
        return;
      }

      login.disabled = true;
      if (!sessionDisplayName) {
        const blocked = "Nome não confirmado: informe seu nome, saia desta sessão e entre novamente. O nome da conta Google não será usado.";
        show(authStatus, blocked, "error");
        show(privateStatus, "Cadastro bloqueado até você informar um nome para exibição.", "error");
        setPanelSession({ user, error: blocked });
        return;
      }
      const displayName = sessionDisplayName;
      show(authStatus, "Conta autenticada com o nome digitado por você.");
      if (!FIRESTORE_RULES_COMPATIBLE) {
        const blocked = "Leitura e gravação compartilhadas bloqueadas: as regras ainda não foram verificadas e autorizadas para uso.";
        show(privateStatus, blocked, "error");
        setPanelSession({ user, displayName, error: blocked });
        return;
      }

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
          writesAllowed: () => FIRESTORE_RULES_COMPATIBLE,
        });
        show(privateStatus, "Conectando ao evento; acesso e gravações continuam sujeitos às regras do servidor.");
        setPanelSession({ user, store, canWrite: FIRESTORE_RULES_COMPATIBLE, displayName });
      } catch (error) {
        if (stateVersion !== authStateSequence) return;
        const explanation = friendly(error);
        show(privateStatus, explanation, "error");
        setPanelSession({ user, error: explanation });
      }
    });
  } catch (error) {
    login.disabled = true;
    show(authStatus, friendly(error), "error");
    show(privateStatus, "Área do evento indisponível. Nenhuma operação de dados foi iniciada.", "error");
  }
})();
