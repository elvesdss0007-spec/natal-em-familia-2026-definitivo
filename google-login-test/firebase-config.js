// Configuração pública do aplicativo Web do projeto independente.
// Não inclui segredo de servidor nem credencial administrativa.
export const firebaseConfig = Object.freeze({
  "apiKey": "AIzaSyBH-lZNPqizRX5eiVAlB0hIzb0sxg3Of2o",
  "authDomain": "natal-em-familia-2026-novo.firebaseapp.com",
  "projectId": "natal-em-familia-2026-novo",
  "appId": "1:524655795140:web:cc0efae7b5c23cbb972291"
});

export const firebaseConfigured = Object.values(firebaseConfig).every(
  (value) => typeof value === "string" && value.trim().length > 0,
);
