import { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { secureUrl, stores } from './comparison.mjs';
import { openLocalDatabase, openTursoDatabase } from './database-connection.mjs';

export const dataDir = resolve(process.env.SMARTCART_DATA_DIR || fileURLToPath(new URL('.smartcart/', import.meta.url)));
const databasePath = resolve(dataDir, 'smartcart.sqlite');
const schema = `
  CREATE TABLE IF NOT EXISTS stores (id TEXT PRIMARY KEY, name TEXT NOT NULL, brochures_url TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS locations (
    id TEXT PRIMARY KEY, store_id TEXT NOT NULL REFERENCES stores(id),
    name TEXT NOT NULL, area TEXT NOT NULL, lat REAL NOT NULL, lon REAL NOT NULL
  );
  CREATE TABLE IF NOT EXISTS products (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('catalog','brochure')),
    name TEXT NOT NULL, details TEXT NOT NULL, image_url TEXT
  );
  CREATE TABLE IF NOT EXISTS offers (
    id TEXT PRIMARY KEY, product_id TEXT NOT NULL REFERENCES products(id),
    store_id TEXT NOT NULL REFERENCES stores(id), location_id TEXT REFERENCES locations(id),
    status TEXT NOT NULL CHECK(status IN ('pending','verified','indexed')),
    price_cents INTEGER CHECK(price_cents>0), starts_at TEXT NOT NULL, expires_at TEXT NOT NULL,
    observed_at TEXT NOT NULL, verified_at TEXT, source_url TEXT NOT NULL, details TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS offers_status_expiry ON offers(status, expires_at);
  CREATE INDEX IF NOT EXISTS offers_product ON offers(product_id);
  CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY);
`.trim().split(/;\s*/).filter(Boolean);
const putProduct = `INSERT INTO products VALUES (?,?,?,?,?)
  ON CONFLICT(id) DO UPDATE SET name=excluded.name, details=excluded.details, image_url=excluded.image_url`;
const putLocation = `INSERT INTO locations VALUES (?,?,?,?,?,?)
  ON CONFLICT(id) DO UPDATE SET name=excluded.name,area=excluded.area,lat=excluded.lat,lon=excluded.lon
  WHERE locations.store_id=excluded.store_id`;
const putOffer = `INSERT INTO offers VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
  ON CONFLICT(id) DO UPDATE SET observed_at=excluded.observed_at,
    source_url=excluded.source_url, details=excluded.details WHERE offers.status='indexed'`;
const statement = (sql, ...args) => ({ sql, args });
const legacyMarker = "SELECT name FROM settings WHERE name='catalog-import-v1'";
let databaseReady;

class CatalogValidationError extends Error {}

function databaseCredentials(requireRemote) {
  const url = process.env.TURSO_DATABASE_URL?.trim();
  const token = process.env.TURSO_AUTH_TOKEN?.trim();
  if (!(requireRemote || process.env.VERCEL === '1' || url || token)) return null;
  if (!url || !token) {
    throw Object.assign(new Error('Set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN for the durable SmartCart database.'), {
      code: 'SMARTCART_DATABASE_UNCONFIGURED',
    });
  }
  return { url, token };
}

async function applySchema(db) {
  await db.batch([
    ...schema,
    ...stores.map(store => statement('INSERT INTO stores VALUES (?,?,?) ON CONFLICT(id) DO NOTHING',
      store.id, store.name, store.url)),
  ], 'write');
}

export async function initializeDatabase({ requireRemote = false } = {}) {
  const credentials = databaseCredentials(requireRemote);
  databaseReady ??= (async () => {
    const db = credentials ? openTursoDatabase(credentials.url, credentials.token) : openLocalDatabase(databasePath);
    try {
      await applySchema(db);
      const { rows } = await db.execute(legacyMarker);
      if (!rows.length) await db.transaction(importLegacyCatalog);
      return db;
    } catch (error) {
      db.close();
      throw error;
    }
  })().catch(error => {
    databaseReady = undefined;
    throw error;
  });
  return databaseReady;
}

const hash = (...parts) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const text = (value, limit = 140) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
const number = value => value === '' || value == null ? NaN : Number(value);
function cents(value) {
  const amount = Math.round(number(value) * 100);
  return Number.isSafeInteger(amount) && amount > 0 ? amount : null;
}
function stamp(value) {
  if (typeof value !== 'string' || !/(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}
function startOfDay(day) { return Date.parse(day + 'T00:00:00+03:00'); }

export async function indexBrochures(items, now = new Date()) {
  const statements = [];
  for (const item of items) {
    const store = stores.find(entry => entry.name === item.retailer);
    if (!store) continue;
    const productId = 'brochure-' + hash(store.id, item.product, item.detail);
    const source = new URL(item.sourceUrl);
    const id = 'brochure-' + hash(productId, source.hash, item.imageUrl, item.start, item.end, item.priceLabel);
    statements.push(statement(putProduct, productId, 'brochure', item.product, JSON.stringify({ detail: item.detail }), item.imageUrl || null));
    statements.push(statement(putOffer, id, productId, store.id, null, 'indexed', cents(item.price),
      new Date(startOfDay(item.start)).toISOString(), new Date(startOfDay(item.end) + 86400000).toISOString(),
      now.toISOString(), null, source.href, JSON.stringify({ brochure: item.brochure, scope: item.scope })));
  }
  if (statements.length) await (await initializeDatabase()).batch(statements, 'write');
}

async function writeProduct(input, execute) {
  const id = text(input.id, 80) || randomUUID();
  const name = text(input.name);
  if (!name || !/^[\w-]+$/.test(id) || id.startsWith('brochure-')) throw new CatalogValidationError('Enter a product name and a valid catalog ID.');
  const imageUrl = input.imageUrl ? secureUrl(input.imageUrl) : null;
  if (input.imageUrl && !imageUrl) throw new CatalogValidationError('Enter an HTTPS image URL.');
  const barcode = text(input.barcode, 30);
  if (barcode && !/^\d{8,14}$/.test(barcode)) throw new CatalogValidationError('Enter an 8–14 digit barcode.');
  const quantity = number(input.quantity);
  const product = { id, name, brand: text(input.brand), size: text(input.size, 40), arabic: text(input.arabic),
    variant: text(input.variant), unit: text(input.unit, 20), quantity: Number.isFinite(quantity) && quantity > 0 ? quantity : null,
    barcode, aliases: Array.isArray(input.aliases) ? input.aliases.map(alias => text(alias)).filter(Boolean).slice(0, 20) : [],
    imageUrl };
  await execute(statement(putProduct, id, 'catalog', name, JSON.stringify(product), imageUrl));
  return product;
}

export async function saveProduct(input) {
  return writeProduct(input, (await initializeDatabase()).execute);
}

async function writeLocation(input, execute) {
  const id = text(input.id, 80) || randomUUID();
  const name = text(input.name), area = text(input.area), store = text(input.storeId);
  const lat = number(input.lat), lon = number(input.lon);
  if (!name || !area || !stores.some(s => s.id === store) ||
      !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    throw new CatalogValidationError('Enter a retailer, branch, neighbourhood and valid coordinates.');
  }
  const result = await execute(statement(putLocation, id, store, name, area, lat, lon));
  if (!result.rowsAffected) throw new CatalogValidationError('An existing branch cannot change retailers.');
  return { id, name, area, storeId: store, lat, lon };
}

export async function saveLocation(input) {
  return writeLocation(input, (await initializeDatabase()).execute);
}

async function writeOffer(input, actor, execute, trustedImport = false) {
  const store = actor.storeId ?? text(input.storeId);
  const productId = text(input.productId, 80);
  const product = (await execute(statement("SELECT id FROM products WHERE id=? AND kind='catalog'", productId))).rows[0];
  const locationId = text(input.locationId, 80) || null;
  const branch = locationId && (await execute(statement('SELECT id FROM locations WHERE id=? AND store_id=?', locationId, store))).rows[0];
  const price = cents(input.price);
  const startsAt = stamp(input.startsAt), expiresAt = stamp(input.expiresAt);
  const source = secureUrl(input.sourceUrl);
  if (!product || !stores.some(s => s.id === store) || (locationId && !branch) ||
      !price || !startsAt || !expiresAt || startsAt >= expiresAt || !source) {
    throw new CatalogValidationError('Enter a catalog product, retailer, valid branch if applicable, price, dates and HTTPS evidence.');
  }
  const observed = (trustedImport && stamp(input.observedAt)) || new Date().toISOString();
  const id = 'catalog-' + hash(productId, store, locationId, price, startsAt, expiresAt, source);
  await execute(statement(putOffer, id, productId, store, locationId, trustedImport ? 'verified' : 'pending',
    price, startsAt, expiresAt, observed, trustedImport ? observed : null, source,
    JSON.stringify({ conditions: text(input.conditions, 300), scope: locationId ? 'branch' : 'Jeddah' })));
  return { id };
}

export async function submitOffer(input, actor, trustedImport = false) {
  return (await initializeDatabase()).transaction(execute => writeOffer(input, actor, execute, trustedImport));
}

export async function verifyOffer(id) {
  const result = await (await initializeDatabase()).execute(statement(
    "UPDATE offers SET status='verified',verified_at=? WHERE id=? AND status='pending'", new Date().toISOString(), id));
  if (!result.rowsAffected) throw new Error('This submission is no longer pending.');
}

const locations = 'SELECT id,store_id AS storeId,name,area,lat,lon FROM locations ORDER BY area,name';
const catalogProducts = "SELECT details FROM products WHERE kind='catalog' ORDER BY name";
const joined = `SELECT o.*,p.name AS product_name,p.image_url,l.name AS branch_name,l.area,l.lat,l.lon
  FROM offers o JOIN products p ON p.id=o.product_id LEFT JOIN locations l ON l.id=o.location_id`;

function publicOffer(row) {
  return { id: row.id, productId: row.product_id, storeId: row.store_id, productName: row.product_name,
    imageUrl: row.image_url, price: row.price_cents === null ? null : row.price_cents / 100,
    startsAt: row.starts_at, expiresAt: row.expires_at, observedAt: row.observed_at,
    status: row.status, verified: row.status === 'verified', sourceUrl: row.source_url,
    branch: row.location_id ? { name: row.branch_name, area: row.area, lat: row.lat, lon: row.lon } : null,
    ...JSON.parse(row.details) };
}

export async function readCatalog() {
  const [offers, products, branches] = await (await initializeDatabase()).batch([
    statement(joined + " WHERE o.status='verified' AND o.expires_at>?", new Date().toISOString()),
    catalogProducts,
    locations,
  ], 'read');
  return { products: products.rows.map(row => JSON.parse(row.details)),
    offers: offers.rows.map(publicOffer), locations: branches.rows };
}

export async function readPortal(actor, query) {
  const pattern = '%' + text(query, 100).toLowerCase() + '%';
  const scope = actor.storeId ?? null;
  const [offers, products, branches] = await (await initializeDatabase()).batch([
    statement(joined + " WHERE lower(p.name) LIKE ? AND (o.store_id=? OR ? IS NULL) ORDER BY (o.status='pending') DESC, o.observed_at DESC LIMIT 100", pattern, scope, scope),
    catalogProducts,
    locations,
  ], 'read');
  return { role: actor.role, storeId: scope, stores, products: products.rows.map(row => JSON.parse(row.details)),
    locations: branches.rows.filter(location => !scope || location.storeId === scope), offers: offers.rows.map(publicOffer) };
}

async function importLegacyCatalog(execute) {
  const { rows } = await execute(legacyMarker);
  if (rows.length) return;
  const seed = JSON.parse(readFileSync(new URL('catalog.json', import.meta.url), 'utf8'));
  for (const product of seed.products) await writeProduct(product, execute);
  for (const offer of seed.offers) {
    if (!offer.verified || !['branch', 'Jeddah'].includes(offer.scope)) continue;
    try {
      const locationId = offer.scope === 'branch'
        ? (await writeLocation({ ...offer.branch, storeId: offer.storeId, id: hash(offer.storeId, offer.branch?.name, offer.branch?.area) }, execute)).id : null;
      await writeOffer({ ...offer, startsAt: offer.startsAt ?? offer.observedAt, locationId }, {}, execute, true);
    } catch (error) {
      if (!(error instanceof CatalogValidationError)) throw error;
      console.warn('Skipped invalid legacy catalog offer:', error.message);
    }
  }
  await execute("INSERT INTO settings VALUES ('catalog-import-v1')");
}

export async function importLocalDatabase(path = databasePath) {
  const credentials = databaseCredentials(true);
  const local = new DatabaseSync(path, { readOnly: true });
  const tables = {
    stores: ['id', 'name', 'brochures_url'],
    products: ['id', 'kind', 'name', 'details', 'image_url'],
    locations: ['id', 'store_id', 'name', 'area', 'lat', 'lon'],
    offers: ['id', 'product_id', 'store_id', 'location_id', 'status', 'price_cents', 'starts_at', 'expires_at',
      'observed_at', 'verified_at', 'source_url', 'details'],
    settings: ['name'],
  };
  const batchSize = 150;
  const counts = {};
  let db;
  try {
    db = openTursoDatabase(credentials.url, credentials.token);
    await db.batch(schema, 'write');
    local.exec('BEGIN');
    for (const [table, columns] of Object.entries(tables)) {
      const fields = columns.join(',');
      const query = local.prepare(`SELECT ${fields} FROM ${table}`);
      const key = table === 'settings' ? 'name' : 'id';
      const sql = `INSERT INTO ${table} (${fields}) VALUES (${columns.map(() => '?').join(',')}) ON CONFLICT(${key}) DO NOTHING`;
      const batch = [];
      const count = counts[table] = { read: 0, inserted: 0 };
      async function flush() {
        const results = await db.batch(batch.splice(0), 'write');
        count.inserted += results.reduce((sum, result) => sum + result.rowsAffected, 0);
      }
      for (const row of query.iterate()) {
        count.read += 1;
        batch.push(statement(sql, ...columns.map(column => row[column])));
        if (batch.length === batchSize) await flush();
      }
      if (batch.length) await flush();
    }
    return counts;
  } finally {
    local.close();
    db?.close();
  }
}
