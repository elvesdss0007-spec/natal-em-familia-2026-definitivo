import { firebaseConfig, firebaseConfigured } from "./firebase-config.js";

const loginButton = document.getElementById("google-login");
const logoutButton = document.getElementById("google-logout");
const authStatus = document.getElementById("auth-status");
let authInstance = null;
let GoogleAuthProvider = null;
let signInWithPopup = null;
let signOut = null;

function showStatus(message, kind = "info") {
  authStatus.textContent = message;
  authStatus.dataset.kind = kind;
}

function friendlyError(error) {
  const code = typeof error?.code === "string" ? error.code : "";
  const messages = {
    "auth/popup-blocked": "O navegador bloqueou a janela de login. Permita a janela e tente novamente.",
    "auth/popup-closed-by-user": "O login foi cancelado antes de terminar.",
    "auth/cancelled-popup-request": "Já existe uma tentativa de login em andamento.",
    "auth/network-request-failed": "Falha de rede ao tentar entrar. Confira a conexão e tente novamente.",
    "auth/unauthorized-domain": "Este domínio ainda não está autorizado no projeto Firebase.",
    "auth/operation-not-allowed": "A entrada com Google não está habilitada no projeto Firebase."
  };
  return messages[code] || "Não foi possível concluir a autenticação. Verifique a configuração do app Firebase.";
}

loginButton.addEventListener("click", async () => {
  loginButton.disabled = true;
  showStatus("Abrindo a entrada segura do Google…");
  try {
    await signInWithPopup(authInstance, new GoogleAuthProvider());
    // Somente o estado conectado é usado; nenhum dado de perfil é lido ou exibido.
  } catch (error) {
    showStatus(friendlyError(error), "error");
    loginButton.disabled = false;
  }
});

logoutButton.addEventListener("click", async () => {
  logoutButton.disabled = true;
  try {
    await signOut(authInstance);
    showStatus("Você saiu da conta neste teste.");
  } catch (error) {
    showStatus(friendlyError(error), "error");
    logoutButton.disabled = false;
  }
});

if (!firebaseConfigured) {
  loginButton.disabled = true;
  logoutButton.hidden = true;
  showStatus("Login não ativado: falta a configuração pública real do app Firebase.", "error");
} else {
  (async () => {
    try {
      const [{ initializeApp }, authSdk] = await Promise.all([
        import("https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js"),
        import("https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js")
      ]);
      const app = initializeApp(firebaseConfig);
      const auth = authSdk.getAuth(app);
      GoogleAuthProvider = authSdk.GoogleAuthProvider;
      signInWithPopup = authSdk.signInWithPopup;
      signOut = authSdk.signOut;
      authInstance = auth;
      await authSdk.setPersistence(auth, authSdk.browserLocalPersistence);
      authSdk.onAuthStateChanged(auth, (user) => {
        if (user) {
          loginButton.disabled = true;
          logoutButton.hidden = false;
          logoutButton.disabled = false;
          showStatus("Conta conectada. Nenhum dado pessoal é exibido.", "success");
        } else {
          loginButton.disabled = false;
          logoutButton.hidden = true;
          showStatus("Você não está conectado.");
        }
      }, () => {
        loginButton.disabled = true;
        showStatus("Não foi possível verificar o estado de autenticação.", "error");
      });
    } catch (error) {
      loginButton.disabled = true;
      showStatus(friendlyError(error), "error");
    }
  })();
}
