import { readFile } from 'node:fs/promises';

const riyadhDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Riyadh' });
const demoSnapshotAt = new Date().toISOString();

function datedOffersUrl(category, query) {
  const keyword = query?.trim() || (category === 'phones' ? 'mobile phones' : 'laptop');
  return 'https://ksaprice.com/en/deal/search/q/' + encodeURIComponent(keyword.toLowerCase().replace(/\s+/g, '+'));
}

function demoOffers(variantId, variant, rows) {
  return rows.map(([outlet, price, shipping, stock], index) => Object.freeze({
    ...variant,
    outlet,
    price,
    shipping,
    stock,
    currency: 'SAR',
    retrievedAt: demoSnapshotAt,
    expiresOn: riyadhDate.format(new Date(Date.parse(demoSnapshotAt) + (index + 2) * 86_400_000)),
    url: `https://example.com/smartcart-demo/${variantId}/${index + 1}`,
  }));
}

const phone = {
  category: 'phones', brand: 'Apple', model: 'iPhone 15 Pro', storageGb: 256,
  condition: 'new', color: 'Natural Titanium', region: 'Saudi Arabia', sim: 'Nano-SIM + eSIM',
};
const laptop = {
  category: 'laptops', brand: 'Lenovo', model: 'ThinkPad E14 Gen 5', modelNumber: '21JK',
  cpu: 'Intel Core i5-1335U', ramGb: 16, storageGb: 512, gpu: 'Intel Iris Xe', condition: 'new',
};

// The outlet names, prices, identifiers, and links in this snapshot are fictional.
const demoListings = [
  ...demoOffers('iphone-15-pro-256', { ...phone, partNumber: 'DEMO-IP15P-256-NAT-SA' }, [
    ['Aster Demo Store', 3499, 29, 'in-stock'],
    ['Cedar Demo Store', 3519, 0, 'in-stock'],
    ['Dune Demo Store', 3299, null, 'out-of-stock'],
  ]),
  ...demoOffers('iphone-15-pro-max-256', { ...phone, model: 'iPhone 15 Pro Max' }, [
    ['Aster Demo Store', 3999, 0, 'in-stock'],
  ]),
  ...demoOffers('iphone-15-pro-128', { ...phone, storageGb: 128 }, [
    ['Cedar Demo Store', 3199, 15, 'in-stock'],
  ]),
  ...demoOffers('iphone-15-pro-refurbished', { ...phone, condition: 'refurbished' }, [
    ['Dune Demo Store', 2499, 19, 'unknown'],
  ]),
  ...demoOffers('iphone-15-pro-black', { ...phone, color: 'Black Titanium' }, [
    ['Cedar Demo Store', 3549, 0, 'in-stock'],
  ]),
  ...demoOffers('iphone-15-pro-us', { ...phone, region: 'United States', sim: 'eSIM only' }, [
    ['Dune Demo Store', 3399, 25, 'unknown'],
  ]),
  ...demoOffers('thinkpad-e14-i5-16-512', { ...laptop, partNumber: 'DEMO-21JK-I5-16-512' }, [
    ['Aster Demo Store', 2299, null, 'in-stock'],
    ['Cedar Demo Store', 2349, 0, 'unknown'],
    ['Dune Demo Store', 2149, 35, 'out-of-stock'],
  ]),
  ...demoOffers('thinkpad-e14-i7-16-512', { ...laptop, cpu: 'Intel Core i7-1355U' }, [
    ['Aster Demo Store', 2699, 15, 'in-stock'],
  ]),
  ...demoOffers('thinkpad-e14-i5-24-1024', { ...laptop, ramGb: 24, storageGb: 1024 }, [
    ['Cedar Demo Store', 2599, 0, 'in-stock'],
  ]),
];

export async function searchElectronicsSource(category, query, { demo = false, approvedFile, approvedJson } = {}) {
  const url = datedOffersUrl(category, query);
  if (demo) {
    return {
      listings: demoListings.filter(listing => listing.category === category),
      source: {
        name: 'KSAPrice', url, status: 'demo', retrievedAt: demoSnapshotAt,
        message: 'Demo data. The outlets and prices are fictional.',
      },
    };
  }

  if (approvedFile || approvedJson) {
    try {
      const content = approvedJson ?? await readFile(approvedFile, { encoding: 'utf8', signal: AbortSignal.timeout(3_500) });
      const records = JSON.parse(content);
      if (!Array.isArray(records)) throw new Error('Expected an array of approved electronics offers.');
      const listings = records.filter(listing => listing?.category === category);
      if (listings.length) return {
        listings,
        source: { name: 'Saved offers', url, status: 'manual', retrievedAt: null,
          message: 'These offers come from saved source links. Check the original listing before buying.' },
      };
    } catch (error) {
      if (error.code !== 'ENOENT') return {
        listings: [],
        source: { name: 'KSAPrice', url, status: 'unavailable', retrievedAt: null,
          message: 'SmartCart could not read its saved electronics offers. Browse dated offers on KSAPrice.' },
      };
    }
  }

  // KSAPrice's public pages provide a browsing link. Live reuse requires a documented feed or permission.
  return {
    listings: [],
    source: {
      name: 'KSAPrice', url, status: 'unavailable', retrievedAt: null,
      message: 'A documented feed or permission to reuse KSAPrice listings could not be verified.',
    },
  };
}
