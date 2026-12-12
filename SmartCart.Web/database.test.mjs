import assert from 'node:assert/strict';
import { mkdtemp, readdir, rmdir, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { openTursoDatabase } from './database-connection.mjs';

async function temporaryData(t, hosted = false) {
  const directory = await mkdtemp(join(tmpdir(), 'smartcart-database-test-'));
  const vars = ['SMARTCART_DATA_DIR', 'VERCEL', 'TURSO_DATABASE_URL', 'TURSO_AUTH_TOKEN'];
  const saved = vars.map(name => process.env[name]);
  for (const name of vars) delete process.env[name];
  process.env.SMARTCART_DATA_DIR = directory;
  if (hosted) process.env.VERCEL = '1';
  t.after(async () => {
    for (const [index, name] of vars.entries()) {
      if (saved[index] === undefined) delete process.env[name];
      else process.env[name] = saved[index];
    }
    for (const name of await readdir(directory)) await unlink(join(directory, name));
    await rmdir(directory);
  });
  return directory;
}

test('local catalog, branch and approvals persist across restarts', async t => {
  await temporaryData(t);
  const db = await import('./database.mjs?database-local-test');
  const connection = await db.initializeDatabase();
  const admin = { role: 'admin' };
  const retailer = { role: 'shop', storeId: 'panda' };
  const input = {
    productId: 'database-demo', storeId: 'lulu', locationId: 'demo-branch', price: 7.25,
    startsAt: '2026-01-01T00:00:00Z', expiresAt: '2100-01-01T00:00:00Z',
    sourceUrl: 'https://example.com/demo-offer',
  };
  try {
    await db.saveProduct({ id: input.productId, name: 'Database demo product' });
    const branch = { id: input.locationId, storeId: 'panda', name: 'Demo branch', area: 'Demo area', lat: 21.5, lon: 39.2 };
    await db.saveLocation(branch);
    await assert.rejects(db.saveLocation({ ...branch, storeId: 'lulu' }), /cannot change retailers/);
    await assert.rejects(db.submitOffer(input, admin), /valid branch/);

    const offer = await db.submitOffer(input, retailer);
    assert.deepEqual(await db.submitOffer(input, retailer), offer);
    assert.equal((await db.readPortal(retailer, 'Database demo')).offers[0].status, 'pending');
    assert.equal((await db.readPortal({ role: 'shop', storeId: 'lulu' }, 'Database demo')).offers.length, 0);
    assert.ok(!(await db.readCatalog()).offers.some(item => item.id === offer.id));
    await db.verifyOffer(offer.id);
    await assert.rejects(db.verifyOffer(offer.id), /no longer pending/);
    assert.equal((await db.readCatalog()).offers.find(item => item.id === offer.id).price, input.price);
  } finally {
    connection.close();
  }

  const reopened = await import('./database.mjs?database-reopen-test');
  const reopenedConnection = await reopened.initializeDatabase();
  try {
    const catalog = await reopened.readCatalog();
    assert.ok(catalog.products.some(product => product.id === input.productId));
    assert.ok(catalog.offers.some(offer => offer.productId === input.productId && offer.verified));
    assert.ok(catalog.locations.some(location => location.id === input.locationId && location.storeId === 'panda'));
  } finally {
    reopenedConnection.close();
  }
});

test('hosted boot requires durable credentials without creating a local database', async t => {
  const directory = await temporaryData(t, true);
  const db = await import('./database.mjs?database-hosted-test');
  await assert.rejects(db.initializeDatabase(), /TURSO_DATABASE_URL and TURSO_AUTH_TOKEN/);
  assert.deepEqual(await readdir(directory), []);
});

test('Turso adapter uses authenticated HTTPS libSQL traffic', async t => {
  assert.throws(() => openTursoDatabase('http://smartcart.invalid', 'test-token'), /HTTPS database URL/);
  t.mock.method(globalThis, 'fetch', async request => {
    const url = new URL(request.url);
    assert.equal(url.origin, 'https://smartcart.invalid');
    if (request.method === 'GET') return new Response(null, { status: 404 });
    assert.equal(url.pathname, '/v2/pipeline');
    assert.equal(request.headers.get('authorization'), 'Bearer test-token');
    const { requests } = await request.json();
    assert.equal(requests[0].stmt.sql, 'SELECT ? AS amount');
    assert.deepEqual(requests[0].stmt.args, [{ type: 'float', value: 725 }]);
    return Response.json({ results: requests.map(({ type }) => ({
      type: 'ok', response: type === 'close' ? { type } : { type, result: {
        cols: [{ name: 'amount' }], rows: [[{ type: 'integer', value: '725' }]], affected_row_count: 0,
      } },
    })) });
  });
  const db = openTursoDatabase('libsql://smartcart.invalid', 'test-token');
  try {
    const result = await db.execute({ sql: 'SELECT ? AS amount', args: [725] });
    assert.equal(result.rows[0].amount, 725);
  } finally {
    db.close();
  }
});
