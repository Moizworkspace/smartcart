import assert from 'node:assert/strict';
import test from 'node:test';
import { compareElectronicsOffers, findElectronicsVariants } from './electronics-matching.mjs';

// All listings below are demo data for tests. Their prices, stock and URLs are fictional.
const retrievedAt = '2026-12-11T07:00:00.000Z';
const baseOffer = {
  outlet: 'Demo Outlet A',
  url: 'https://example.test/demo-listing-a',
  price: 3500,
  shipping: 0,
  stock: 'in-stock',
  retrievedAt,
};

function demoPhone(overrides = {}) {
  return {
    ...baseOffer,
    category: 'phones',
    brand: 'Apple',
    model: 'iPhone 15 Pro',
    storageGb: 256,
    color: 'Natural Titanium',
    region: 'Saudi Arabia',
    sim: 'Nano-SIM + eSIM',
    condition: 'new',
    ...overrides,
  };
}

function demoLaptop(overrides = {}) {
  return {
    ...baseOffer,
    category: 'laptops',
    brand: 'Lenovo',
    model: 'ThinkPad T14 Gen 5',
    modelNumber: '21ML',
    cpu: 'Intel Core Ultra 5 125U',
    ramGb: 16,
    storageGb: 512,
    gpu: 'Integrated graphics',
    condition: 'new',
    ...overrides,
  };
}

test('phone comparison separates exact model, capacity, condition, color, region, and SIM', () => {
  const listings = [
    demoPhone(),
    demoPhone({ outlet: 'Demo Outlet B', url: 'https://example.test/demo-listing-b', price: 3400, region: 'KSA' }),
    demoPhone({ model: 'iPhone 15 Pro Max', price: 2000 }),
    demoPhone({ storageGb: 128, price: 1800 }),
    demoPhone({ condition: 'refurbished', price: 1600 }),
    demoPhone({ color: 'Black Titanium', price: 1400 }),
    demoPhone({ region: 'United States', price: 1200 }),
    demoPhone({ sim: 'eSIM only', price: 1000 }),
    demoPhone({ sim: null, price: 800 }),
    demoPhone({ condition: null, price: 600 }),
  ];
  const variants = findElectronicsVariants('phones', 'iPhone', listings);
  assert.equal(variants.length, 7);
  const variant = variants.find(item => item.model === 'iPhone 15 Pro' && item.storageGb === 256 &&
    item.color === 'Natural Titanium' && item.region === 'Saudi Arabia' && item.sim === 'Nano-SIM + eSIM' &&
    item.condition === 'new');
  assert.match(variant.key, /^[A-Za-z0-9_-]{43}$/);
  const comparison = compareElectronicsOffers('phones', variant.key, listings);
  assert.deepEqual(comparison.offers.map(offer => offer.price), [3400, 3500]);
  assert.equal(comparison.offers[0].bestPrice, true);
  assert.equal(comparison.offers[1].bestPrice, false);
});

test('explicit cross-referenced MPN and GTIN join partial listings without accepting contradictions', () => {
  const partNumber = 'DEMO-MTUX3AA/A';
  const gtin = '4006381333931';
  const listings = [
    demoPhone({ partNumber, gtin }),
    demoPhone({ partNumber: partNumber.toLowerCase(), color: null, sim: null, outlet: 'Demo Outlet B' }),
    demoPhone({ gtin: '04006381333931', storageGb: null, color: null, sim: null, outlet: 'Demo Outlet C' }),
    demoPhone({ gtin: '4006381333932', storageGb: null, color: null, sim: null, outlet: 'Demo Outlet D' }),
    demoPhone({ partNumber, gtin, condition: 'refurbished', outlet: 'Demo Refurbisher' }),
  ];
  let variants = findElectronicsVariants('phones', 'iPhone', listings);
  const selected = variants.find(variant => variant.condition === 'new');
  assert.equal(selected.partNumber, partNumber);
  assert.equal(selected.gtin, '04006381333931');
  assert.equal(selected.storageGb, 256);
  assert.deepEqual(compareElectronicsOffers('phones', selected.key, listings).offers.map(offer => offer.outlet),
    ['Demo Outlet A', 'Demo Outlet B', 'Demo Outlet C']);

  variants = findElectronicsVariants('phones', 'iPhone', [...listings, demoPhone({ partNumber, gtin, storageGb: 512 })]);
  assert.equal(variants.some(variant => variant.condition === 'new'), false);
});

test('a complete unnumbered phone cannot bridge two distinct manufacturer part numbers', () => {
  const listings = [
    demoPhone({ partNumber: 'DEMO-A' }),
    demoPhone({ partNumber: 'DEMO-B', outlet: 'Demo Outlet B' }),
    demoPhone({ partNumber: null, outlet: 'Ambiguous Demo Offer', price: 500 }),
  ];
  const variants = findElectronicsVariants('phones', 'Apple', listings);
  assert.equal(variants.length, 2);
  for (const variant of variants) {
    const offers = compareElectronicsOffers('phones', variant.key, listings).offers;
    assert.equal(offers.length, 1);
    assert.equal(offers[0].price, 3500);
  }
});

test('laptop comparison separates model number, CPU, RAM, storage, GPU and condition', () => {
  const listings = [
    demoLaptop(),
    demoLaptop({ outlet: 'Demo Outlet B', price: 3350, gpu: 'Integrated' }),
    demoLaptop({ modelNumber: '21MM', price: 2100 }),
    demoLaptop({ cpu: 'Intel Core Ultra 7 155U', price: 2000 }),
    demoLaptop({ ramGb: 32, price: 1900 }),
    demoLaptop({ storageGb: 1024, price: 1800 }),
    demoLaptop({ gpu: 'NVIDIA RTX 4050', price: 1700 }),
    demoLaptop({ condition: 'used', price: 1600 }),
    demoLaptop({ gpu: null, price: 1500 }),
    demoLaptop({ cpu: 'not specified', price: 1400 }),
  ];
  const variants = findElectronicsVariants('laptops', 'ThinkPad T14', listings);
  assert.equal(variants.length, 7);
  const matches = findElectronicsVariants('laptops', '21ML', listings);
  assert.equal(matches.length, 6);
  const variant = matches.find(item => item.cpu === 'Intel Core Ultra 5 125U' && item.ramGb === 16 &&
    item.storageGb === 512 && item.gpu === 'Integrated graphics' && item.condition === 'new');
  assert.deepEqual(compareElectronicsOffers('laptops', variant.key, listings).offers.map(offer => offer.price), [3350, 3500]);
});

test('manufacturer part number identifies a laptop whose otherwise missing specs cannot be inferred', () => {
  const listings = [
    demoLaptop({ partNumber: 'DEMO-21ML-01' }),
    demoLaptop({ partNumber: 'DEMO-21ML-01', outlet: 'Demo Outlet B', cpu: null, ramGb: null, gpu: null }),
    demoLaptop({ partNumber: 'DEMO-21ML-02', outlet: 'Demo Outlet C', cpu: null, ramGb: null, gpu: null }),
    demoLaptop({ outlet: 'Unspecified Demo Outlet', cpu: null, ramGb: null, gpu: null }),
  ];
  const [variant] = findElectronicsVariants('laptops', 'demo-21ml-01', listings);
  assert.equal(variant.ramGb, 16);
  assert.deepEqual(compareElectronicsOffers('laptops', variant.key, listings).offers.map(offer => offer.outlet),
    ['Demo Outlet A', 'Demo Outlet B']);
});

test('optional model numbers attach only when they identify one full fallback configuration', () => {
  const first = demoLaptop();
  const second = demoLaptop({ modelNumber: '21MM', outlet: 'Demo Outlet B' });
  const unnumbered = demoLaptop({ modelNumber: null, outlet: 'Demo Outlet C' });
  const corroborated = [unnumbered, first];
  const [variant] = findElectronicsVariants('laptops', 'ThinkPad', corroborated);
  assert.equal(compareElectronicsOffers('laptops', variant.key, corroborated).offers.length, 2);

  const ambiguous = [unnumbered, first, second];
  const variants = findElectronicsVariants('laptops', 'ThinkPad', ambiguous);
  assert.equal(variants.length, 2);
  for (const item of variants) assert.equal(compareElectronicsOffers('laptops', item.key, ambiguous).offers.length, 1);
});

test('conflicting unnumbered laptop claims cannot select the metadata for a known part', () => {
  const numbered = demoLaptop({ modelNumber: null, partNumber: 'DEMO-KNOWN' });
  const first = demoLaptop({ modelNumber: '21ML', outlet: 'Demo Outlet B' });
  const second = demoLaptop({ modelNumber: '21MM', outlet: 'Demo Outlet C' });
  for (const listings of [[first, numbered, second], [second, numbered, first]]) {
    const [selected] = findElectronicsVariants('laptops', 'DEMO-KNOWN', listings);
    assert.equal(selected.modelNumber, null);
    assert.deepEqual(compareElectronicsOffers('laptops', selected.key, listings).offers.map(offer => offer.outlet),
      ['Demo Outlet A']);
  }
});

test('delivered totals rank active offers when shipping is known and ignore unavailable stock', () => {
  const listings = [
    demoPhone({ price: 100, shipping: 31 }),
    demoPhone({ outlet: 'Demo Outlet B', price: 110, shipping: 0 }),
    demoPhone({ outlet: 'Demo Outlet C', price: 70, shipping: null, stock: 'out-of-stock' }),
  ];
  const [variant] = findElectronicsVariants('phones', 'apple', listings);
  const comparison = compareElectronicsOffers('phones', variant.key, listings);
  assert.equal(comparison.rankBasis, 'delivered');
  assert.deepEqual(comparison.offers.map(offer => offer.outlet), ['Demo Outlet B', 'Demo Outlet A', 'Demo Outlet C']);
  assert.deepEqual(comparison.offers.map(offer => offer.deliveredTotal), [110, 131, null]);
  assert.deepEqual(comparison.offers.map(offer => offer.bestPrice), [true, false, false]);
});

test('unknown shipping falls back to item price, preserves unknown stock, and deduplicates fresh observations', () => {
  const oldTime = '2026-12-11T06:00:00.000Z';
  const listings = [
    demoPhone({ price: 202, shipping: 20, url: 'https://example.test/demo-listing-a?utm_source=a' }),
    demoPhone({ price: 100, shipping: 20, url: 'https://example.test/demo-listing-a?utm_source=b', retrievedAt: oldTime }),
    demoPhone({ price: 200, shipping: null, stock: null, outlet: 'Demo Outlet B' }),
    demoPhone({ price: 100, url: 'https://credentials@example.test/demo' }),
    demoPhone({ price: 100, currency: 'USD' }),
  ];
  const [variant] = findElectronicsVariants('phones', '15 Pro 256GB', listings);
  const comparison = compareElectronicsOffers('phones', variant.key, listings);
  assert.equal(comparison.rankBasis, 'item');
  assert.deepEqual(comparison.offers.map(offer => offer.price), [200, 202]);
  assert.equal(comparison.offers[0].stock, 'unknown');
  assert.equal(comparison.offers[0].shipping, null);
  assert.equal(comparison.offers[0].bestPrice, true);
  assert.equal(comparison.offers[1].retrievedAt, retrievedAt);
  assert.equal(compareElectronicsOffers('phones', 'unknown-key', listings), null);
});

test('date-only expiry stays eligible through the advertised Riyadh calendar day', () => {
  const listings = [
    demoPhone({ price: 100, shipping: null, expiresOn: '2026-12-11' }),
    demoPhone({ price: 180, shipping: 0, outlet: 'Demo Outlet B' }),
  ];
  const [variant] = findElectronicsVariants('phones', 'iPhone', listings);
  const before = compareElectronicsOffers('phones', variant.key, listings, {
    now: new Date('2026-12-11T20:59:59.999Z'),
  });
  assert.equal(before.rankBasis, 'item');
  assert.equal(before.offers[0].expiresOn, '2026-12-11');
  assert.equal(before.offers[0].expiresAt, null);
  assert.equal(before.offers[0].expired, false);
  assert.equal(before.offers[0].bestPrice, true);

  const after = compareElectronicsOffers('phones', variant.key, listings, {
    now: Date.parse('2026-12-11T21:00:00.000Z'),
  });
  assert.equal(after.rankBasis, 'delivered');
  assert.equal(after.offers[0].outlet, 'Demo Outlet B');
  assert.equal(after.offers[0].bestPrice, true);
  assert.equal(after.offers[1].expired, true);
  assert.equal(after.offers[1].bestPrice, false);
  assert.equal(after.offers[1].stock, 'in-stock');
});

test('timestamp expiry uses its explicit offset and takes effect at the exact cutoff', () => {
  const listings = [demoLaptop({ expiresOn: '2026-12-11', expiresAt: '2026-12-11T16:00:00+03:00' })];
  const [variant] = findElectronicsVariants('laptops', 'ThinkPad', listings);
  const before = compareElectronicsOffers('laptops', variant.key, listings, {
    now: new Date('2026-12-11T12:59:59.999Z'),
  });
  assert.equal(before.offers[0].expired, false);
  assert.equal(before.offers[0].expiresAt, '2026-12-11T13:00:00.000Z');

  const atCutoff = compareElectronicsOffers('laptops', variant.key, listings, {
    now: new Date('2026-12-11T13:00:00.000Z'),
  });
  assert.equal(atCutoff.rankBasis, null);
  assert.equal(atCutoff.offers[0].expired, true);
  assert.equal(atCutoff.offers[0].bestPrice, false);
});

test('unknown, invalid, and timezone-less expiry details remain unknown', () => {
  const listings = [
    demoLaptop({ expiresOn: '2026-02-30', expiresAt: '2026-02-30T09:00:00Z' }),
    demoLaptop({ expiresOn: '12/11/2026', expiresAt: '2026-12-11T09:00:00', outlet: 'Demo Outlet B', stock: 'unknown' }),
    demoLaptop({ expiresOn: null, expiresAt: '2026-12-11T24:00:00+03:00', outlet: 'Demo Outlet C' }),
  ];
  const [variant] = findElectronicsVariants('laptops', 'Lenovo', listings);
  const comparison = compareElectronicsOffers('laptops', variant.key, listings);
  for (const offer of comparison.offers) {
    assert.equal(offer.expiresOn, null);
    assert.equal(offer.expiresAt, null);
    assert.equal(offer.expired, false);
  }
  assert.equal(comparison.offers.find(offer => offer.outlet === 'Demo Outlet B').stock, 'unknown');
});
