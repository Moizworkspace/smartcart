import { createHash } from 'node:crypto';
import { secureUrl } from './comparison.mjs';

const requiredSpecs = {
  phones: ['storageGb', 'color', 'region', 'sim'],
  laptops: ['cpu', 'ramGb', 'storageGb', 'gpu'],
};
const conditions = {
  new: 'New',
  refurbished: 'Refurbished',
  used: 'Used',
  'open-box': 'Open box',
};
const textSpecs = {
  phones: ['modelNumber', 'color', 'region', 'sim'],
  laptops: ['modelNumber', 'cpu', 'gpu', 'storageType', 'ramType', 'display'],
};
const riyadhDay = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit',
});

function knownText(value) {
  if (typeof value !== 'string') return null;
  const text = value.normalize('NFKC').trim().replace(/\s+/g, ' ');
  return text && !/^(?:unknown|unspecified|not (?:specified|provided|available)|n\/?a|[-–—]+)$/i.test(text) ? text : null;
}

function normalizedText(value) {
  return value?.toLowerCase().replace(/[‐‑‒–—]/g, '-').replace(/\s*([+/-])\s*/g, '$1') ?? null;
}

function positiveInteger(value) {
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

function amount(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  const halalas = Math.round(value * 100);
  return Number.isSafeInteger(halalas) ? halalas : null;
}

function normalizeGtin(value) {
  const digits = knownText(value)?.replace(/[\s-]/g, '');
  if (!digits || !/^(?:\d{8}|\d{12,14})$/.test(digits) || /^0+$/.test(digits)) return null;
  const checksum = [...digits].reverse().reduce((sum, digit, index) => sum + Number(digit) * (index % 2 ? 3 : 1), 0);
  return checksum % 10 === 0 ? digits.padStart(14, '0') : null;
}

function isoDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const time = Date.parse(value + 'T00:00:00.000Z');
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value ? value : null;
}

function isoTimestamp(value) {
  if (typeof value !== 'string' || !isoDay(value.slice(0, 10)) ||
      !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(value)) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

function normalizeListing(category, listing) {
  if (listing?.category !== category) return null;
  const brand = knownText(listing.brand);
  const model = knownText(listing.model);
  const condition = normalizedText(knownText(listing.condition))?.replaceAll(' ', '-');
  const outlet = knownText(listing.outlet);
  const url = secureUrl(listing.url);
  const price = amount(listing.price);
  const currency = listing.currency ?? 'SAR';
  const time = typeof listing.retrievedAt === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(listing.retrievedAt)
    ? Date.parse(listing.retrievedAt) : NaN;
  if (!brand || !model || !Object.hasOwn(conditions, condition) || !outlet || !url ||
      !price || currency !== 'SAR' || !Number.isFinite(time)) return null;

  const displaySpecs = Object.fromEntries(textSpecs[category].map(field => [field, knownText(listing[field])]));
  const specs = Object.fromEntries(textSpecs[category].map(field => [field, normalizedText(displaySpecs[field])]));
  const storageGb = positiveInteger(listing.storageGb);
  const ramGb = positiveInteger(listing.ramGb);
  Object.assign(displaySpecs, { storageGb, ramGb });
  Object.assign(specs, { storageGb, ramGb });

  if (['sa', 'ksa', 'saudi arabia'].includes(specs.region)) specs.region = 'saudi arabia';
  if (/^(?:integrated(?: graphics)?|uma)$/.test(specs.gpu ?? '')) specs.gpu = 'integrated';

  const brandKey = normalizedText(brand);
  const modelKey = normalizedText(model);
  const base = [category, brandKey, modelKey.startsWith(brandKey + ' ') ? modelKey.slice(brandKey.length + 1) : modelKey, condition];
  const stock = normalizedText(knownText(listing.stock))?.replaceAll(' ', '-');
  return {
    base,
    brand,
    model,
    condition,
    displaySpecs,
    specs,
    partNumber: knownText(listing.partNumber),
    partKey: normalizedText(knownText(listing.partNumber)),
    gtin: normalizeGtin(listing.gtin),
    offer: {
      sourceId: knownText(listing.id ?? listing.sourceOfferId),
      outlet,
      url,
      price,
      shipping: amount(listing.shipping),
      stock: stock === 'in-stock' || stock === 'out-of-stock' ? stock : 'unknown',
      retrievedAt: new Date(time).toISOString(),
      expiresOn: isoDay(listing.expiresOn),
      expiresAt: isoTimestamp(listing.expiresAt),
    },
  };
}

function fullSpecsKey(category, specs) {
  const values = requiredSpecs[category].map(field => specs[field]);
  return values.every(value => value !== null) ? JSON.stringify(values) : null;
}

function conflicts(left, right) {
  return Object.keys(left).some(field => left[field] !== null && right[field] !== null && left[field] !== right[field]);
}

function addToGroup(group, row) {
  if (conflicts(group.specs, row.specs)) group.conflicting = true;
  for (const field of Object.keys(group.specs)) {
    if (group.specs[field] === null && row.specs[field] !== null) {
      group.specs[field] = row.specs[field];
      group.displaySpecs[field] = row.displaySpecs[field];
    }
  }
  group.partNumber ??= row.partNumber;
  group.rows.push(row);
}

function startGroup(row, identity, gtin = row.gtin) {
  return {
    identity,
    brand: row.brand,
    model: row.model,
    condition: row.condition,
    specs: { ...row.specs },
    displaySpecs: { ...row.displaySpecs },
    partNumber: row.partNumber,
    gtin,
    conflicting: false,
    rows: [row],
  };
}

function collectUnnumberedGroups(rows) {
  const specificity = row => Object.values(row.specs).filter(value => value !== null).length;
  const groups = [];
  for (const row of rows.sort((left, right) => specificity(right) - specificity(left))) {
    const candidates = groups.filter(group => Object.entries(row.specs).every(([field, value]) =>
      value === null || value === group.specs[field]));
    if (candidates.length === 1) addToGroup(candidates[0], row);
    if (candidates.length === 0) groups.push(startGroup(row, JSON.stringify(['specs', row.specs])));
  }
  return groups;
}

function collectGroups(category, bucket) {
  const paired = bucket.filter(row => row.partKey && row.gtin);
  const gtinsByPart = Map.groupBy(paired, row => row.partKey);
  const partsByGtin = Map.groupBy(paired, row => row.gtin);
  const identifiers = new Map();

  for (const row of bucket.filter(item => item.partKey || item.gtin)) {
    const gtins = new Set(gtinsByPart.get(row.partKey)?.map(item => item.gtin));
    const parts = new Set(partsByGtin.get(row.gtin)?.map(item => item.partKey));
    if ((!row.gtin && gtins.size > 1) || (!row.partKey && parts.size > 1)) continue;
    const part = row.partKey ?? parts.values().next().value ?? null;
    const gtin = row.gtin ?? gtins.values().next().value ?? null;
    const identity = JSON.stringify(['identifier', part, gtin]);
    if (identifiers.has(identity)) addToGroup(identifiers.get(identity), row);
    else identifiers.set(identity, startGroup(row, identity, gtin));
  }

  const confirmed = [...identifiers.values()].filter(group => !group.conflicting);
  const matched = new Map();
  const unnumbered = [];
  const fullRows = bucket.filter(row => !row.partKey && !row.gtin && fullSpecsKey(category, row.specs));
  for (const row of fullRows) {
    const specsKey = fullSpecsKey(category, row.specs);
    const candidates = confirmed.filter(group => fullSpecsKey(category, group.specs) === specsKey && !conflicts(group.specs, row.specs));
    if (candidates.length === 1) {
      const group = candidates[0];
      if (!matched.has(group)) matched.set(group, []);
      matched.get(group).push(row);
    } else if (candidates.length === 0) {
      unnumbered.push(row);
    }
  }

  const numbered = confirmed.map(group => {
    const matches = matched.get(group);
    if (!matches) return group;
    const combined = { ...group, specs: { ...group.specs }, displaySpecs: { ...group.displaySpecs }, rows: [...group.rows] };
    for (const row of matches) addToGroup(combined, row);
    if (!combined.conflicting) return combined;
    unnumbered.push(...matches);
    return group;
  });
  return [...numbered, ...collectUnnumberedGroups(unnumbered)];
}

function variantFor(category, base, group) {
  const { brand, model, condition, partNumber, gtin, displaySpecs } = group;
  const name = normalizedText(model).startsWith(normalizedText(brand) + ' ') ? model : brand + ' ' + model;
  const storage = displaySpecs.storageGb && displaySpecs.storageGb + ' GB';
  const ram = displaySpecs.ramGb && [displaySpecs.ramGb + ' GB RAM', displaySpecs.ramType].filter(Boolean).join(' ');
  const details = category === 'phones'
    ? [storage, ram, displaySpecs.color, displaySpecs.region, displaySpecs.sim]
    : [displaySpecs.cpu, ram, storage && storage + ' ' + (displaySpecs.storageType ?? 'storage'), displaySpecs.gpu, displaySpecs.display];
  const label = [name, ...details, conditions[condition], partNumber ?? displaySpecs.modelNumber, gtin].filter(Boolean).join(' / ');
  const key = createHash('sha256').update(JSON.stringify([base, group.identity])).digest('base64url');
  return { key, label, category, brand, model, condition, partNumber, gtin, ...displaySpecs };
}

function collectVariants(category, listings) {
  if (!Object.hasOwn(requiredSpecs, category) || !Array.isArray(listings)) return [];
  const rows = listings.map(listing => normalizeListing(category, listing)).filter(Boolean);
  const buckets = Map.groupBy(rows, row => JSON.stringify(row.base));
  return [...buckets.values()].flatMap(bucket => collectGroups(category, bucket).map(group => ({
    variant: variantFor(category, bucket[0].base, group),
    offers: group.rows.map(row => row.offer),
  })));
}

function searchTerms(text) {
  return (normalizedText(knownText(text)) ?? '').replace(/(\d)\s+(gb|tb)\b/g, '$1$2')
    .split(/[^\p{L}\p{N}+/.-]+/u).filter(Boolean);
}

export function findElectronicsVariants(category, query, listings) {
  const terms = searchTerms(query);
  if (!terms.length) return [];
  return collectVariants(category, listings).map(group => group.variant).filter(variant => {
    const haystack = searchTerms([variant.label, variant.modelNumber, variant.storageGb === 1024 ? '1tb' : null]
      .filter(Boolean).join(' '));
    return terms.every(term => haystack.some(value => value.includes(term)));
  }).sort((left, right) => left.label.localeCompare(right.label));
}

function offerIdentity(offer) {
  const url = new URL(offer.url);
  for (const key of [...url.searchParams.keys()]) {
    if (/^(?:utm_.*|gclid|fbclid)$/i.test(key)) url.searchParams.delete(key);
  }
  url.searchParams.sort();
  const outlet = normalizedText(offer.outlet);
  return [JSON.stringify([outlet, url.href]),
    offer.sourceId && JSON.stringify([outlet, 'id', offer.sourceId])].filter(Boolean);
}

function rankOffers(offers, variant, now) {
  const parsedClock = now instanceof Date ? now.getTime() : typeof now === 'number' ? new Date(now).getTime() : NaN;
  const time = Number.isFinite(parsedClock) ? parsedClock : Date.now();
  const today = riyadhDay.format(time);
  const seen = new Set();
  const unique = [...offers].sort((left, right) => right.retrievedAt.localeCompare(left.retrievedAt))
    .filter(offer => {
      const keys = offerIdentity(offer);
      if (keys.some(key => seen.has(key))) return false;
      keys.forEach(key => seen.add(key));
      return true;
    }).map(offer => ({
      ...offer,
      expired: offer.expiresAt ? time >= Date.parse(offer.expiresAt) : Boolean(offer.expiresOn && offer.expiresOn < today),
    }));
  const canRank = offer => !offer.expired && offer.stock !== 'out-of-stock';
  const stateOrder = offer => offer.expired ? 2 : offer.stock === 'out-of-stock' ? 1 : 0;
  const eligible = unique.filter(canRank);
  const rankBasis = !eligible.length ? null : eligible.every(offer => offer.shipping !== null) ? 'delivered' : 'item';
  const rankedAmount = offer => offer.price + (rankBasis === 'delivered' ? offer.shipping ?? 0 : 0);
  const minimum = Math.min(...eligible.map(rankedAmount));
  const sorted = unique.sort((left, right) =>
    stateOrder(left) - stateOrder(right) ||
    rankedAmount(left) - rankedAmount(right) ||
    left.outlet.localeCompare(right.outlet));

  return {
    variant,
    rankBasis,
    offers: sorted.map(offer => ({
      key: createHash('sha256').update(offerIdentity(offer)[0]).digest('base64url'),
      outlet: offer.outlet,
      variant,
      price: offer.price / 100,
      shipping: offer.shipping === null ? null : offer.shipping / 100,
      deliveredTotal: offer.shipping === null ? null : (offer.price + offer.shipping) / 100,
      stock: offer.stock,
      url: offer.url,
      retrievedAt: offer.retrievedAt,
      expiresOn: offer.expiresOn,
      expiresAt: offer.expiresAt,
      expired: offer.expired,
      bestPrice: canRank(offer) && rankedAmount(offer) === minimum,
    })),
  };
}

export function compareElectronicsOffers(category, variantKey, listings, { now = Date.now() } = {}) {
  const selected = collectVariants(category, listings).find(group => group.variant.key === variantKey);
  return selected ? rankOffers(selected.offers, selected.variant, now) : null;
}
