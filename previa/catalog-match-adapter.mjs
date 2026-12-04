const EXPECTED_CATEGORIES = [
  "Comida",
  "Bebidas",
  "Sobremesas",
  "Frutas",
  "Produtos de Limpeza",
  "Descartáveis",
  "Café da manhã",
];
export const CATALOG_ITEM_COUNT = 48;

export class CatalogMatchError extends Error {
  constructor(code) {
    super(`Correspondência de catálogo bloqueada (${code}).`);
    this.name = "CatalogMatchError";
    this.code = code;
  }
}

const fail = (code) => { throw new CatalogMatchError(code); };
const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const slug = (value) => value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** Same slash-free ID contract as firebase-local/shared-choice-store.js. */
export const sharedCatalogItemId = (category, label) => `${slug(category)}--${slug(label)}`;

/** Validate an explicitly supplied canonical source; no filesystem or network access. */
function validateCanonicalRows(source) {
  const categories = source?.categories;
  if (!isRecord(categories) || Object.keys(categories).length !== EXPECTED_CATEGORIES.length ||
      EXPECTED_CATEGORIES.some((name) => !Object.hasOwn(categories, name))) fail("CANONICAL_CATEGORIES_INVALID");
  const rows = [], seen = new Set();
  for (const category of EXPECTED_CATEGORIES) {
    const labels = categories[category];
    if (!Array.isArray(labels)) fail("CANONICAL_CATEGORY_INVALID");
    for (const label of labels) {
      if (typeof label !== "string" || !label.trim() || label !== label.trim()) fail("CANONICAL_LABEL_INVALID");
      const pair = JSON.stringify([category, label]);
      if (seen.has(pair)) fail("CANONICAL_DUPLICATE_LABEL");
      seen.add(pair); rows.push({category, label});
    }
  }
  if (rows.length !== CATALOG_ITEM_COUNT) fail("CANONICAL_COUNT_INVALID");
  return rows;
}

const pairKey = (category, label) => JSON.stringify([category, label]);
const validId = (id) => typeof id === "string" && /^[A-Za-z0-9:_-]{1,160}$/.test(id) && !id.includes("/");

function validateRows(rows, side, canonicalCatalogRows) {
  const prefix = side === "visual" ? "LOCAL" : "SERVER";
  if (!Array.isArray(rows) || rows.length !== CATALOG_ITEM_COUNT) fail(`${prefix}_COUNT_INVALID`);
  const byPair = new Map();
  const ids = new Set();
  for (const row of rows) {
    if (!isRecord(row) || Object.keys(row).sort().join(",") !== "category,id,label" ||
        !validId(row.id) || typeof row.category !== "string" || typeof row.label !== "string") {
      fail(`${prefix}_ROW_INVALID`);
    }
    if (ids.has(row.id)) fail(`${prefix}_DUPLICATE_ID`);
    ids.add(row.id);
    const key = pairKey(row.category, row.label);
    if (byPair.has(key)) fail(`${prefix}_DUPLICATE_LABEL`);
    byPair.set(key, row.id);
  }
  if (byPair.size !== CATALOG_ITEM_COUNT || canonicalCatalogRows.some(({ category, label }) => !byPair.has(pairKey(category, label)))) {
    fail(`${prefix}_CATALOG_MISMATCH`);
  }
  return { byPair, ids };
}

/**
 * Fail-closed, read-only catalog correspondence. Inputs are flat records:
 * canonicalSource: {categories: {category: [labels]}} from the trusted reference;
 * visualItems: {id, category, label} from the local visual catalog;
 * serverItems: {id, category, label} from server-confirmed catalog records.
 * Returns a frozen object keyed by local visual ID. No database access or writes.
 */
export function mapVisualCatalogIds({ canonicalSource, visualItems, serverItems } = {}) {
  const canonicalCatalogRows = validateCanonicalRows(canonicalSource);
  const visual = validateRows(visualItems, "visual", canonicalCatalogRows);
  const server = validateRows(serverItems, "server", canonicalCatalogRows);

  for (const { category, label } of canonicalCatalogRows) {
    const key = pairKey(category, label);
    const remoteId = server.byPair.get(key);
    // An ID that is merely local/visual, or any non-contract ID, cannot stand
    // in for a server document ID. Enforce the deployed deterministic contract.
    if (remoteId !== sharedCatalogItemId(category, label)) fail("SERVER_ID_MISMATCH");
  }

  const mapping = Object.create(null);
  for (const { category, label } of canonicalCatalogRows) {
    const key = pairKey(category, label);
    const localId = visual.byPair.get(key);
    const remoteId = server.byPair.get(key);
    if (localId === remoteId) fail("VISUAL_REMOTE_ID_COLLISION");
    mapping[localId] = remoteId;
  }
  return Object.freeze(mapping);
}
