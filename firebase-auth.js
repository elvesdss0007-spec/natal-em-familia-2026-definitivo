import { firebaseConfig, firebaseAuthConfigured } from "./firebase-config.js";
import { setPanelSession } from "./panel.js";

const login = document.getElementById("google-login");
const logout = document.getElementById("google-logout");
const authStatus = document.getElementById("auth-status");
const privateStatus = document.getElementById("private-status");
const LOCKED_MESSAGE = "Autenticado apenas no Google. Painel, escolhas e histórico permanecem bloqueados; nenhuma leitura ou gravação Firestore é feita nesta versão.";

const show = (element, text, kind = "info") => {
  element.textContent = text;
  element.dataset.kind = kind;
};
const friendly = (error) => {
  const messages = {
    "auth/popup-blocked": "O navegador bloqueou a janela de login.",
    "auth/popup-closed-by-user": "O login foi cancelado.",
    "auth/network-request-failed": "Falha de rede durante a autenticação.",
    "auth/unauthorized-domain": "Este domínio ainda não está autorizado no Firebase Authentication.",
    "auth/operation-not-allowed": "A entrada com Google não está habilitada no Firebase Authentication.",
  };
  return messages[error?.code] || "Não foi possível concluir o login com Google.";
};

let auth;
let GoogleAuthProvider;
let signInWithPopup;
let signOut;
let authReady = false;
let signInPending = false;

function updateLoginAvailability() {
  login.disabled = !authReady || signInPending || Boolean(auth?.currentUser);
}

login.onclick = async () => {
  if (!authReady || signInPending || auth?.currentUser) return;
  signInPending = true;
  updateLoginAvailability();
  try {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters?.({ prompt: "select_account" });
    await signInWithPopup(auth, provider);
  } catch (error) {
    show(authStatus, friendly(error), "error");
    signInPending = false;
    updateLoginAvailability();
  }
};

logout.onclick = async () => {
  if (!auth || !auth.currentUser) return;
  logout.disabled = true;
  try {
    await signOut(auth);
  } catch (error) {
    show(authStatus, friendly(error), "error");
    logout.disabled = false;
  }
};

(async () => {
  if (!firebaseAuthConfigured) {
    show(authStatus, "Login indisponível: configuração Auth do Firebase incompleta.", "error");
    show(privateStatus, "Painel, escolhas e histórico continuam bloqueados.", "error");
    return;
  }
  try {
    const [appSdk, authSdk] = await Promise.all([
      import("https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js"),
      import("https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js"),
    ]);
    const app = appSdk.initializeApp(firebaseConfig);
    auth = authSdk.getAuth(app);
    GoogleAuthProvider = authSdk.GoogleAuthProvider;
    signInWithPopup = authSdk.signInWithPopup;
    signOut = authSdk.signOut;
    await authSdk.setPersistence(auth, authSdk.browserLocalPersistence);
    authReady = true;
    updateLoginAvailability();

    authSdk.onAuthStateChanged(auth, (user) => {
      logout.hidden = !user;
      logout.disabled = !user;
      if (user) {
        show(authStatus, "Login com Google confirmado.");
        show(privateStatus, LOCKED_MESSAGE);
        // Keep the panel explicitly signed out. Auth identity never enters its
        // data session, so choices, history, shared view and admin stay locked.
        setPanelSession({ user: null, error: LOCKED_MESSAGE });
      } else {
        show(authStatus, "Você não está conectado.");
        show(privateStatus, "Painel, escolhas e histórico bloqueados; nenhuma leitura ou gravação Firestore é feita nesta versão.");
        setPanelSession({ user: null });
      }
      signInPending = false;
      updateLoginAvailability();
    });
  } catch (error) {
    authReady = false;
    login.disabled = true;
    show(authStatus, friendly(error), "error");
    show(privateStatus, "Área do evento bloqueada. Nenhuma operação Firestore foi iniciada.", "error");
    setPanelSession({ user: null, error: "A autenticação não foi inicializada." });
  }
})();
