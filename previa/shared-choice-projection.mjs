import { sharedCatalogItemId } from "./catalog-match-adapter.mjs";

const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const rowKey = (category, label) => JSON.stringify([category, label]);
const cleanName = (value) => typeof value === "string" && value.length > 0 && value.length <= 60 && value === value.trim() && !/[\u0000-\u001f\u007f]/.test(value);
const validVisualId = (value) => typeof value === "string" && /^[A-Za-z0-9:_-]{1,160}$/.test(value) && !value.includes("/");
const validUid = (value) => typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const exactKeys = (value, expected) => isRecord(value) && Object.keys(value).sort().join(",") === expected.slice().sort().join(",");

function canonicalRows(source) {
  const categories = source?.categories;
  if (!isRecord(categories) || Object.keys(categories).length !== 7) throw new Error("Referência local do catálogo inválida.");
  const rows = [];
  const pairs = new Set();
  for (const [category, labels] of Object.entries(categories)) {
    if (!category || !Array.isArray(labels)) throw new Error("Categoria local inválida.");
    for (const label of labels) {
      if (typeof label !== "string" || !label.trim() || label !== label.trim()) throw new Error("Rótulo local inválido.");
      const key = rowKey(category, label);
      if (pairs.has(key)) throw new Error("Rótulo local duplicado.");
      pairs.add(key);
      rows.push({ category, label, remoteId: sharedCatalogItemId(category, label) });
    }
  }
  if (rows.length !== 48 || new Set(rows.map((row) => row.remoteId)).size !== rows.length) throw new Error("Referência local não contém exatamente 48 IDs únicos.");
  return rows;
}

function visualRows(items, canonical) {
  if (!Array.isArray(items) || items.length !== canonical.length) throw new Error("Catálogo visual inválido.");
  const byPair = new Map();
  const ids = new Set();
  for (const row of items) {
    if (!exactKeys(row, ["id", "category", "label"]) || !validVisualId(row.id) || typeof row.category !== "string" || typeof row.label !== "string") throw new Error("Linha visual inválida.");
    const key = rowKey(row.category, row.label);
    if (ids.has(row.id) || byPair.has(key)) throw new Error("IDs ou rótulos visuais duplicados.");
    ids.add(row.id);
    byPair.set(key, row.id);
  }
  if (canonical.some(({ category, label }) => !byPair.has(rowKey(category, label)))) throw new Error("Catálogo visual diverge da referência local.");
  return byPair;
}

/**
 * Read-only bridge for the existing local visual-1 base.
 * `readServerCatalogIds` must return only server-confirmed Firestore document IDs;
 * no server category/name fields are inferred or synthesized here. All writes
 * remain closed by default and the underlying store retains its own independent gate.
 */
export function createSharedChoiceProjection({ canonicalSource, visualItems, readServerCatalogIds, store, ownerUid, writesAllowed = () => false } = {}) {
  const canonical = canonicalRows(canonicalSource);
  const visualByPair = visualRows(visualItems, canonical);
  const activeStore = () => typeof store === "function" ? store() : store;
  const activeOwnerUid = () => typeof ownerUid === "function" ? ownerUid() : ownerUid;
  let mapping = null;
  let verified = false;
  const status = () => Object.freeze({ catalogVerified: verified, writesEnabled: Boolean(writesAllowed()) });
  const requireVerified = () => { if (!verified || !mapping) throw new Error("Operação bloqueada: IDs do catálogo remoto ainda não foram confirmados."); };

  async function verifyServerCatalogIds() {
    mapping = null;
    verified = false;
    if (typeof readServerCatalogIds !== "function") throw new Error("Leitura de IDs do catálogo remoto indisponível.");
    const ids = await readServerCatalogIds();
    if (!Array.isArray(ids) || ids.length !== canonical.length || ids.some((id) => typeof id !== "string")) throw new Error("Catálogo remoto inválido: esperados somente 48 IDs confirmados.");
    const idSet = new Set(ids);
    const expected = new Set(canonical.map((row) => row.remoteId));
    if (idSet.size !== canonical.length || idSet.size !== expected.size || [...expected].some((id) => !idSet.has(id))) throw new Error("IDs remotos não correspondem integralmente aos IDs determinísticos confirmados.");
    const next = Object.create(null);
    for (const row of canonical) next[visualByPair.get(rowKey(row.category, row.label))] = row.remoteId;
    mapping = Object.freeze(next);
    verified = true;
    return status();
  }

  function projectSharedView(rows) {
    requireVerified();
    if (!Array.isArray(rows)) throw new Error("Visão compartilhada inválida.");
    const seenMembers = new Set();
    const selectedByRemote = new Map(canonical.map((row) => [row.remoteId, []]));
    for (const member of rows) {
      if (!isRecord(member) || typeof member.shareId !== "string" || !member.shareId || member.shareId.includes("/") || !cleanName(member.displayName) || !isRecord(member.choices)) throw new Error("Participante compartilhado não confirmado.");
      if (seenMembers.has(member.shareId)) throw new Error("Participante repetido na visão compartilhada.");
      seenMembers.add(member.shareId);
      for (const [remoteId, selected] of Object.entries(member.choices)) {
        if (!selectedByRemote.has(remoteId) || typeof selected !== "boolean") throw new Error("Escolha fora do catálogo confirmado.");
        if (selected) selectedByRemote.get(remoteId).push(Object.freeze({ displayName: member.displayName }));
      }
    }
    return canonical.map(({ category, label, remoteId }) => {
      const selectedBy = selectedByRemote.get(remoteId).slice();
      return Object.freeze({
        id: visualByPair.get(rowKey(category, label)), category, label,
        selected: selectedBy.length > 0,
        selectedCount: selectedBy.length,
        selectedBy: Object.freeze(selectedBy),
      });
    });
  }

  async function readSharedView() {
    requireVerified();
    const service = activeStore();
    if (!service || typeof service.loadSharedView !== "function") throw new Error("Leitura compartilhada indisponível.");
    return projectSharedView(await service.loadSharedView());
  }

  function subscribeSharedView(onValue, onError = () => {}) {
    requireVerified();
    const service = activeStore();
    if (!service || typeof service.subscribeSharedView !== "function") throw new Error("Assinatura compartilhada indisponível.");
    if (typeof onValue !== "function" || typeof onError !== "function") throw new Error("Callbacks de assinatura inválidos.");
    return service.subscribeSharedView((rows) => {
      try { onValue(projectSharedView(rows)); } catch (error) { onError(error); }
    }, onError);
  }

  async function readHistory(targetUid = activeOwnerUid()) {
    requireVerified();
    const service = activeStore();
    if (!service || typeof service.listHistory !== "function" || typeof service.getRole !== "function" || typeof service.getParticipantProfile !== "function") throw new Error("Leitura de histórico/autoria indisponível.");
    const [role, ownProfile] = await Promise.all([service.getRole(), service.getParticipantProfile()]);
    if (role !== "admin" && targetUid !== activeOwnerUid()) throw new Error("Histórico de outro participante não autorizado.");
    if (!ownProfile || !validUid(ownProfile.uid) || !cleanName(ownProfile.displayName)) throw new Error("Nome do participante atual não foi confirmado.");
    const confirmedNames = new Map([[ownProfile.uid, ownProfile.displayName]]);
    if (role === "admin") {
      if (typeof service.listMembers !== "function") throw new Error("Lista administrativa de nomes confirmados indisponível.");
      const members = await service.listMembers();
      if (!Array.isArray(members)) throw new Error("Lista administrativa inválida.");
      for (const member of members) {
        if (!isRecord(member) || !validUid(member.uid) || !cleanName(member.displayName)) throw new Error("Nome de participante não confirmado.");
        const previous = confirmedNames.get(member.uid);
        if (previous && previous !== member.displayName) throw new Error("Nomes confirmados divergentes para a mesma identidade.");
        confirmedNames.set(member.uid, member.displayName);
      }
    }
    const entries = await service.listHistory(targetUid);
    if (!Array.isArray(entries)) throw new Error("Histórico remoto inválido.");
    return entries.map((entry) => {
      if (!isRecord(entry) || typeof entry.itemId !== "string" || typeof entry.selected !== "boolean" || !validUid(entry.actorUid)) throw new Error("Evento histórico incompatível com IDs confirmados.");
      const row = canonical.find((item) => item.remoteId === entry.itemId);
      if (!row) throw new Error("Evento histórico incompatível com IDs confirmados.");
      const authorName = confirmedNames.get(entry.actorUid) ?? null;
      return Object.freeze({
        id: entry.id, visualItemId: visualByPair.get(rowKey(row.category, row.label)), category: row.category, label: row.label,
        selected: entry.selected, at: entry.at,
        actorDisplayName: authorName,
        authorConfirmed: authorName !== null,
      });
    });
  }

  async function saveVisualChoice(visualId, selected, targetUid = activeOwnerUid()) {
    if (!writesAllowed()) throw new Error("Gravação bloqueada: gate da integração permanece fechado.");
    requireVerified();
    if (typeof selected !== "boolean") throw new Error("Escolha inválida.");
    if (typeof targetUid !== "string" || !targetUid) throw new Error("Participante de destino não confirmado.");
    const remoteId = mapping[visualId];
    if (!remoteId) throw new Error("ID visual fora do catálogo confirmado.");
    const service = activeStore();
    if (!service || typeof service.save !== "function") throw new Error("Gravação indisponível.");
    return service.save(targetUid, remoteId, selected);
  }

  return Object.freeze({ verifyServerCatalogIds, projectSharedView, readSharedView, subscribeSharedView, readHistory, saveVisualChoice, get status() { return status(); } });
}
