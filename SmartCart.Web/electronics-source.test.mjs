import assert from 'node:assert/strict';
import { mkdtemp, rm, rmdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { searchElectronicsSource } from './electronics-source.mjs';

test('default electronics searches show dated KSAPrice results and no fixture offers', async () => {
  const result = await searchElectronicsSource('phones', 'iPhone');
  assert.equal(result.source.status, 'unavailable');
  assert.equal(result.source.url, 'https://ksaprice.com/en/deal/search/q/iphone');
  assert.equal((await searchElectronicsSource('laptops', '')).source.url, 'https://ksaprice.com/en/deal/search/q/laptop');
  assert.equal(result.source.retrievedAt, null);
  assert.deepEqual(result.listings, []);
});

test('demo mode returns isolated category snapshots with fictional listing links and expiry dates', async () => {
  const phones = await searchElectronicsSource('phones', 'iPhone', { demo: true });
  const laptops = await searchElectronicsSource('laptops', 'ThinkPad', { demo: true });
  assert.equal(phones.source.status, 'demo');
  assert.equal(laptops.source.status, 'demo');
  assert.equal(phones.source.retrievedAt, laptops.source.retrievedAt);
  assert.ok(phones.listings.length > 0 && laptops.listings.length > 0);
  assert.ok(phones.listings.every(listing => listing.category === 'phones'));
  assert.ok(laptops.listings.every(listing => listing.category === 'laptops'));
  assert.ok([...phones.listings, ...laptops.listings].every(listing =>
    listing.retrievedAt === phones.source.retrievedAt && new URL(listing.url).hostname === 'example.com' && /^\d{4}-\d{2}-\d{2}$/.test(listing.expiresOn)));
  assert.deepEqual((await searchElectronicsSource('laptops', 'ThinkPad')).listings, []);
});

test('saved-file offers are separated by category and remain distinct from demo data', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'smartcart-source-test-'));
  const approvedFile = join(folder, 'electronics-offers.json');
  t.after(async () => {
    await rm(approvedFile, { force: true });
    await rmdir(folder);
  });
  const fixture = { category: 'phones', brand: 'Demo fixture', url: 'https://example.com/confirmed-phone-fixture', expiresOn: '2030-12-15' };
  await writeFile(approvedFile, JSON.stringify([fixture]));
  const phones = await searchElectronicsSource('phones', '', { approvedFile });
  assert.equal(phones.source.status, 'manual');
  assert.deepEqual(phones.listings, [fixture]);
  assert.equal((await searchElectronicsSource('laptops', '', { approvedFile })).source.status, 'unavailable');
  assert.equal((await searchElectronicsSource('phones', 'iPhone', { demo: true, approvedFile })).source.status, 'demo');
});
