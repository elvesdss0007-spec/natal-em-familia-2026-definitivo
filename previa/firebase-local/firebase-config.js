// A configuração preview abaixo continua isolada; o painel definitivo usa apenas
// definitiveFirebaseConfig, do projeto existente, no domínio e caminho aprovados.
// Configuração Firebase Web (inclui API key pública de cliente), nunca tokens,
// chaves privadas ou credenciais de usuário. O evento definitivo é natal-2026.
// Auth e leituras hospedadas usam gates explícitos; gravações seguem no adaptador bloqueadas.
export const deploymentMode = "hosted";
export const hostedConnectionEnabled = false; // FAIL-CLOSED; não acessar Auth/Firestore.

export const firebaseConfig = Object.freeze({
  apiKey: "AIzaSyA3Kf_RwONSiAw0N_DLZOIrASASDa6gDs0",
  authDomain: "previa-natal-elves.firebaseapp.com",
  projectId: "previa-natal-elves",
  appId: "1:742364264210:web:2972bbaf8afaa25d3465cb",
});
export const hostedExpectedProjectId = "previa-natal-elves";
export const eventId = "preview-natal-isolado";
// Banco definitivo existente. Leitura preparada; escrita continua bloqueada.
export const definitiveProjectId = "natal-em-familia-2026-novo";
export const definitiveEventId = "natal-2026";
export const definitiveHostedConnectionEnabled = true;
export const definitiveFirestoreReadsEnabled = true;
export const definitiveFirebaseConfig = Object.freeze({
  apiKey: "AIzaSyBH-lZNPqizRX5eiVAlB0hIzb0sxg3Of2o",
  authDomain: "natal-em-familia-2026-novo.firebaseapp.com",
  projectId: definitiveProjectId,
  appId: "1:524655795140:web:cc0efae7b5c23cbb972291",
});
// Mantido apenas para que a cópia local continue autoexplicativa; modo hosted
// não conecta aos Emulators.
export const emulator = Object.freeze({ host: "127.0.0.1", authPort: 9099, firestorePort: 8080 });

// Endereço definitivo e uma única subpasta autorizada para a prévia separada.
// Paths distintos no mesmo host não isolam o domínio OAuth nem a origem web.
export const hostedPreviewOrigin = "https://elvesdss0007-spec.github.io";
export const hostedPreviewPath = "/natal-em-familia-2026-definitivo/";
export const hostedPreviewAdditionalPath = "/natal-em-familia-2026-definitivo/previa/";
const approvedHostedPaths = Object.freeze([hostedPreviewPath, hostedPreviewAdditionalPath]);

export function isApprovedHostedPreviewLocation(locationLike) {
  let parsed;
  try { parsed = new URL(hostedPreviewOrigin); } catch { return false; }
  if (parsed.protocol !== "https:" || parsed.origin !== hostedPreviewOrigin || parsed.username || parsed.password
    || parsed.pathname !== "/" || parsed.search || parsed.hash
    || parsed.hostname === "invalid" || parsed.hostname.endsWith(".invalid")) return false;
  if (!approvedHostedPaths.every((path) => typeof path === "string" && path.startsWith("/")
    && path.endsWith("/") && !path.includes("?") && !path.includes("#") && !path.includes("//"))) return false;
  return locationLike?.origin === hostedPreviewOrigin
    && approvedHostedPaths.some((path) => locationLike?.pathname === path
      || locationLike?.pathname === `${path}index.html`);
}
