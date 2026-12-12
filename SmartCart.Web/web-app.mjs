import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import QRCode from 'qrcode';
import { barcodeProduct, identifyWithVision, visionEnabled } from './photo-provider.mjs';
import { searchActiveDeals } from './brochures.mjs';
import { stores } from './comparison.mjs';
import { dataDir, indexBrochures, initializeDatabase, readCatalog, readPortal, saveLocation, saveProduct, submitOffer, verifyOffer } from './database.mjs';
import { compareElectronicsOffers, findElectronicsVariants } from './electronics-matching.mjs';
import { searchElectronicsSource } from './electronics-source.mjs';

function adminAccessKey(hosted) {
  if (process.env.SMARTCART_ADMIN_KEY) return process.env.SMARTCART_ADMIN_KEY;
  if (hosted) return null;
  mkdirSync(dataDir, { recursive: true });
  const keyPath = resolve(dataDir, 'admin.key');
  try { writeFileSync(keyPath, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 }); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  return readFileSync(keyPath, 'utf8').trim();
}
function sameKey(a, b) {
  if (!a || typeof b !== 'string' || b.length < 24) return false;
  return timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());
}
function identify(request, { adminKey, shopKeys }) {
  const token = request.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
  if (sameKey(token, adminKey)) return { role: 'admin' };
  const store = stores.find(item => sameKey(token, shopKeys[item.id]));
  return store ? { role: 'shop', storeId: store.id } : null;
}

const storefront = ['index.html', 'text/html'];
const routes = new Map([
  ['/', storefront], ['/grocery', storefront], ['/phones', storefront], ['/laptops', storefront],
  ['/style.css', ['style.css', 'text/css']], ['/hero-groceries.jpg', ['hero-groceries.jpg', 'image/jpeg']],
  ['/shopping.mjs', ['shopping.mjs', 'text/javascript']], ['/electronics.mjs', ['electronics.mjs', 'text/javascript']],
  ['/app.mjs', ['app.mjs', 'text/javascript']], ['/comparison.mjs', ['comparison.mjs', 'text/javascript']],
  ['/photo-lookup.mjs', ['photo-lookup.mjs', 'text/javascript']], ['/grocery-ranking.mjs', ['grocery-ranking.mjs', 'text/javascript']],
  ['/portal', ['portal.html', 'text/html']], ['/portal.mjs', ['portal.mjs', 'text/javascript']],
]);
function json(response, status, data) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(data));
}

const electronicsCache = new Map();
const electronicsCacheMs = 2 * 60 * 1000;
const electronicsCacheLimit = 64;

async function electronicsSnapshot(category, query, demo) {
  const key = JSON.stringify([category, query, demo]);
  const now = Date.now();
  const cached = electronicsCache.get(key);
  if (cached?.expires > now) {
    const { source, variants, listings } = cached;
    return { source: { ...source, status: source.status === 'live' ? 'cached' : source.status, cached: true }, variants, listings };
  }
  const { source, listings } = await searchElectronicsSource(category, query, {
    demo, approvedFile: resolve(dataDir, 'electronics-offers.json'),
    approvedJson: process.env.SMARTCART_ELECTRONICS_OFFERS_JSON || undefined,
  });
  const snapshot = { source, listings, variants: findElectronicsVariants(category, query, listings) };
  electronicsCache.delete(key);
  if (electronicsCache.size >= electronicsCacheLimit) electronicsCache.delete(electronicsCache.keys().next().value);
  electronicsCache.set(key, { ...snapshot, expires: now + electronicsCacheMs });
  return snapshot;
}

async function electronics(response, url) {
  const category = url.searchParams.get('category');
  const query = (url.searchParams.get('q') ?? '').trim().replace(/\s+/g, ' ');
  const key = url.searchParams.get('variant');
  if (!['phones', 'laptops'].includes(category) || query.length > 100 ||
      (query && !/[\p{L}\p{N}]/u.test(query)) || (key !== null && !/^[\w-]{1,96}$/.test(key))) {
    return json(response, 400, { error: 'Choose Phones or Laptops and enter a valid search.' });
  }
  const { source, variants, listings } = await electronicsSnapshot(category, query, url.searchParams.get('demo') === '1');
  const comparison = variants.some(variant => variant.key === key) ? compareElectronicsOffers(category, key, listings) : null;
  return json(response, 200, { source, variants, comparison });
}

async function requestBody(request, maxBytes = 16384) {
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBytes) throw new Error('Request is too large.');
    chunks.push(chunk);
  }
  const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Expected a JSON object.');
  return body;
}

async function portal(request, response, url, settings) {
  const secure = settings.hosted ? request.headers['x-forwarded-proto'] === 'https' : request.socket.encrypted;
  const local = !settings.hosted && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(request.socket.remoteAddress);
  if (!local && !secure) return json(response, 403, { error: 'Use a trusted HTTPS connection for portal access.' });
  const actor = identify(request, settings);
  if (!actor) return json(response, 401, { error: 'Enter a valid admin or retailer access key.' });
  if (request.method === 'GET' && url.pathname === '/api/portal') {
    await initializeDatabase({ requireRemote: settings.hosted });
    return json(response, 200, await readPortal(actor, url.searchParams.get('q')));
  }
  const action = url.pathname.split('/').at(-1);
  if (request.method !== 'POST' || !['products', 'locations', 'offers', 'verify'].includes(action)) {
    return json(response, 404, { error: 'Unknown portal action.' });
  }
  if (actor.role !== 'admin' && action !== 'offers') return json(response, 403, { error: 'Admin access is required.' });
  await initializeDatabase({ requireRemote: settings.hosted });
  try {
    const data = await requestBody(request);
    if (action === 'products') return json(response, 200, await saveProduct(data));
    if (action === 'locations') return json(response, 200, await saveLocation(data));
    if (action === 'offers') return json(response, 201, await submitOffer(data, actor));
    await verifyOffer(data.id);
    return json(response, 200, { verified: true });
  } catch (error) {
    if (error.code) throw error;
    return json(response, 400, { error: error instanceof SyntaxError ? 'Invalid JSON.' : error.message });
  }
}

async function handle(request, response, settings) {
  const url = new URL(request.url, 'https://smartcart.invalid');
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('X-Frame-Options', 'DENY');
  response.setHeader('Permissions-Policy', 'camera=(self), geolocation=(self), microphone=()');
  if (url.pathname === '/api/portal' || url.pathname.startsWith('/api/portal/')) return portal(request, response, url, settings);
  if (url.pathname === '/api/phone' && request.method === 'GET') {
    const phoneUrl = settings.getPhoneUrl();
    const qr = phoneUrl ? await QRCode.toString(phoneUrl, { type: 'svg', margin: 3, errorCorrectionLevel: 'M' }) : null;
    return json(response, 200, { url: phoneUrl, qr, secure: phoneUrl?.startsWith('https:') ?? false });
  }
  if (url.pathname === '/catalog.json' && request.method === 'GET') {
    try {
      await initializeDatabase({ requireRemote: settings.hosted });
    } catch (error) {
      if (!settings.hosted || error.code !== 'SMARTCART_DATABASE_UNCONFIGURED') throw error;
      const { products } = JSON.parse(await readFile(new URL('catalog.json', import.meta.url), 'utf8'));
      return json(response, 200, { products, offers: [], locations: [] });
    }
    return json(response, 200, await readCatalog());
  }
  if (url.pathname === '/api/photo-options' && request.method === 'GET') {
    return json(response, 200, { googleVision: visionEnabled });
  }
  if (url.pathname === '/api/barcode' && request.method === 'GET') {
    const code = url.searchParams.get('code') || '';
    if (!/^\d{8,14}$/.test(code)) return json(response, 400, { error: 'Enter a valid barcode.' });
    return json(response, 200, await barcodeProduct(code));
  }
  if (url.pathname === '/api/photo-identify' && request.method === 'POST') {
    if (!visionEnabled) return json(response, 503, { error: 'Google Vision is not configured.' });
    const body = await requestBody(request, 1500000).catch(() => null);
    if (typeof body?.image !== 'string' || !/^\/9j\/[A-Za-z0-9+/]+=*$/.test(body.image)) {
      return json(response, 400, { error: 'Choose a valid JPEG photo.' });
    }
    const result = await identifyWithVision(body.image);
    return result.limited ? json(response, 429, { error: 'Photo lookup is busy. Please try again shortly.' }) : json(response, 200, result);
  }
  if (url.pathname === '/api/electronics') {
    if (request.method !== 'GET') return json(response, 405, { error: 'Use GET to search electronics.' });
    return electronics(response, url);
  }
  if (url.pathname === '/api/deals' && request.method === 'GET') {
    const term = url.searchParams.get('q')?.trim().replace(/\s+/g, ' ');
    if (!term || term.length > 100 || !/[\p{L}\p{N}]/u.test(term)) {
      return json(response, 400, { error: 'Enter a product keyword of 1–100 characters.' });
    }
    const result = await searchActiveDeals(term);
    if (result.items.length) {
      try {
        await initializeDatabase({ requireRemote: settings.hosted });
        await indexBrochures(result.items);
      } catch (error) {
        if (error.code !== 'SMARTCART_DATABASE_UNCONFIGURED') {
          console.error('SmartCart could not index brochure results:', error.code ?? error.name);
        }
      }
    }
    return json(response, 200, result);
  }
  const route = routes.get(url.pathname);
  if (!route || !['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(route ? 405 : 404).end();
    return;
  }
  const body = await readFile(new URL(route[0], import.meta.url));
  response.writeHead(200, { 'Content-Type': route[1].startsWith('image/') ? route[1] : route[1] + '; charset=utf-8' })
    .end(request.method === 'HEAD' ? undefined : body);
}

export function createSmartCartHandler({ getPhoneUrl, hosted = false }) {
  const settings = { getPhoneUrl, hosted, adminKey: adminAccessKey(hosted),
    shopKeys: JSON.parse(process.env.SMARTCART_SHOP_KEYS || '{}') };
  return (request, response) => handle(request, response, settings).catch(error => {
    if (hosted && error.code === 'SMARTCART_DATABASE_UNCONFIGURED' && !response.headersSent) {
      return json(response, 503, { error: 'The portal needs a database connection. Complete the Turso setup in Vercel.' });
    }
    console.error('SmartCart request failed:', hosted ? error.code ?? error.name : error.message);
    if (!response.headersSent) json(response, 502, { error: 'SmartCart could not complete this request.' });
    else response.end();
  });
}
