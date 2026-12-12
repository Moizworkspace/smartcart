const categorySettings = {
  phones: {
    title: 'Compare phones.',
    intro: 'Search by brand or family, then choose the exact model and variant.',
    placeholder: 'Search iPhone or Samsung',
    examples: ['iPhone', 'Samsung'],
    variantTitle: 'Choose an exact variant',
    variantLabel: 'Model and variant',
    icon: '#icon-phone',
    sourceUrl: 'https://ksaprice.com/en/deal/search/q/iphone',
  },
  laptops: {
    title: 'Compare laptops.',
    intro: 'Search by brand, model or model number, then select a matching configuration.',
    placeholder: 'Search ThinkPad or IdeaPad',
    examples: ['ThinkPad', 'IdeaPad'],
    variantTitle: 'Choose an exact configuration',
    variantLabel: 'Model and configuration',
    icon: '#icon-laptop',
    sourceUrl: 'https://ksaprice.com/en/deal/search/q/laptop',
  },
};

const moneyFormat = new Intl.NumberFormat('en-SA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const retrievalFormat = new Intl.DateTimeFormat('en-SA', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Riyadh',
});
const dateFormat = new Intl.DateTimeFormat('en-SA', { dateStyle: 'medium', timeZone: 'Asia/Riyadh' });
const formatSar = value => 'SAR ' + moneyFormat.format(value);
const states = new Map();
let activeState;
let currentRequest;
let ui;

function byId(id) {
  return document.getElementById('electronics-' + id);
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function httpsUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password) return url.href;
  } catch { /* Invalid or missing provider URL. */ }
  return null;
}

function displayTime(value) {
  return Number.isFinite(Date.parse(value)) ? retrievalFormat.format(new Date(value)) + ' Riyadh time' : 'Unknown';
}

function expiration(offer) {
  const day = offer.expiresOn;
  if (typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day)) {
    const date = new Date(day + 'T12:00:00+03:00');
    if (Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day) {
      const expired = offer.expired ?? Date.now() > Date.parse(day + 'T23:59:59.999+03:00');
      return { label: 'Valid through', text: dateFormat.format(date) + ' (Riyadh)', value: day, expired };
    }
  }
  const instant = offer.expiresAt;
  if (typeof instant === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/.test(instant) && Number.isFinite(Date.parse(instant))) {
    const expired = offer.expired ?? Date.now() >= Date.parse(instant);
    return { label: 'Expires', text: displayTime(instant), value: instant, expired };
  }
  return { label: 'Expires', text: 'Unknown', expired: offer.expired === true };
}

function variantLabel(variant) {
  const label = typeof variant === 'string' ? variant : variant?.label;
  return label ? label.replaceAll(' / ', ' · ') : [variant?.brand, variant?.model].filter(Boolean).join(' ');
}

function stockLabel(stock) {
  if (stock === 'in-stock') return 'In stock';
  if (stock === 'out-of-stock') return 'Out of stock';
  return 'Unknown';
}

function offerDetail(list, label, value) {
  const entry = element('div');
  const detail = element('dd');
  detail.append(value);
  entry.append(element('dt', label), detail);
  list.append(entry);
}

function offerCard(offer, comparison, source) {
  const card = element('article', '', 'electronics-offer');
  const information = element('div');
  const heading = element('div', '', 'electronics-offer-header');
  const stock = stockLabel(offer.stock);
  const demo = source?.status === 'demo';
  const checkedManually = source?.status === 'manual';
  const expiry = expiration(offer);

  heading.append(element('h3', offer.outlet));
  if (offer.bestPrice && stock !== 'Out of stock' && !expiry.expired) {
    card.classList.add('best-offer');
    heading.append(element('span', 'Best price', 'electronics-offer-badge'));
  }
  if (demo) heading.append(element('span', 'Demo offer', 'electronics-offer-badge demo-label'));
  if (checkedManually) heading.append(element('span', 'Manually checked', 'electronics-offer-badge manual-label'));
  if (expiry.expired) heading.append(element('span', 'Expired', 'electronics-offer-badge expired-label'));
  const details = element('dl', '', 'electronics-offer-meta');
  offerDetail(details, 'Stock', stock);
  let shipping = 'Unknown';
  if (Number.isFinite(offer.shipping)) shipping = offer.shipping === 0 ? 'Free' : formatSar(offer.shipping);
  offerDetail(details, 'Shipping', shipping);
  let retrievalLabel = 'Retrieved';
  if (source?.status === 'cached') retrievalLabel = 'Cached retrieval';
  if (checkedManually) retrievalLabel = 'Checked';
  if (demo) retrievalLabel = 'Demo snapshot';
  offerDetail(details, retrievalLabel, displayTime(offer.retrievedAt || source?.retrievedAt));
  const expiryValue = expiry.value ? element('time', expiry.text) : expiry.text;
  if (expiry.value) expiryValue.dateTime = expiry.value;
  offerDetail(details, expiry.label, expiryValue);
  information.append(heading, element('p', variantLabel(offer.variant) || variantLabel(comparison.variant), 'offer-variant'), details);

  const amounts = element('div', '', 'electronics-offer-price');
  const itemPrice = Number.isFinite(offer.price) ? formatSar(offer.price) : 'Price unavailable';
  const deliveredPrice = Number.isFinite(offer.deliveredTotal) ? formatSar(offer.deliveredTotal) : null;
  if (comparison.rankBasis === 'delivered' && deliveredPrice) {
    amounts.append(element('p', deliveredPrice, 'amount'), element('small', itemPrice + ' item price'));
  } else {
    amounts.append(element('p', itemPrice, 'amount'), element('small', deliveredPrice ? deliveredPrice + ' delivered' : 'Item price'));
  }
  const url = !demo && httpsUrl(offer.url);
  if (url) {
    const link = element('a', 'View offer ↗');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    amounts.append(link);
  }
  card.append(information, amounts);
  return card;
}

function statusCopy(state) {
  const { phase, source, variants, comparison, selection } = state;
  if (phase === 'loading') {
    return [state.demo ? 'Searching demo data…' : selection ? 'Finding comparable offers…' : 'Looking for exact matches…', ''];
  }
  if (source?.status === 'unavailable') {
    return ['Live KSAPrice offers are unavailable.', source.message || 'Check KSAPrice directly for current prices.'];
  }
  if (phase === 'error') return ['The search could not load.', state.error];
  if (phase === 'idle') return ['Source · KSAPrice', ''];

  let headline = 'Offers from KSAPrice.';
  if (source?.status === 'demo') headline = 'Demo data. These are fictional offers.';
  if (source?.status === 'manual') headline = 'Offers checked manually.';
  if (source?.status === 'cached') {
    headline = 'Cached KSAPrice data. Retrieved ' + displayTime(source.retrievedAt) + '.';
  }
  if (source?.status === 'partial') headline = 'Partial KSAPrice results.';
  if (!variants.length) {
    return ['No exact matches found.', source?.status === 'demo'
      ? 'The demo has a limited sample. Try the first example search.'
      : [headline, source?.message, 'Try a model number or a more specific name.'].filter(Boolean).join(' ')];
  }
  if (comparison && !comparison.offers.length) return ['No comparable offers for this selection.', source?.message || headline];
  return [headline, source?.status === 'demo' ? '' : source?.message || ''];
}

function renderNotice(state) {
  const [headline, description] = statusCopy(state);
  ui.notice.dataset.tone = state.source?.status === 'unavailable' ? 'unavailable' : state.demo ? 'demo' : 'source';
  ui.status.textContent = headline;
  ui.detail.hidden = !description;
  ui.detail.textContent = description;
  const candidate = httpsUrl(state.source?.url);
  const sourcePage = candidate && new URL(candidate);
  const isKsaPrice = sourcePage && (sourcePage.hostname === 'ksaprice.com' || sourcePage.hostname.endsWith('.ksaprice.com'));
  ui.sourceLink.href = isKsaPrice ? sourcePage.href : categorySettings[state.category].sourceUrl;
  ui.demoButton.hidden = !state.demo && state.source?.status !== 'unavailable';
  ui.demoButton.textContent = state.demo ? 'Return to live search' : 'Try demo prices';
}

function renderVariantSelection(state) {
  const hasVariants = state.variants.length > 0;
  ui.variants.hidden = !hasVariants;
  ui.variant.replaceChildren(new Option(categorySettings[state.category].variantLabel, ''),
    ...state.variants.map(item => new Option(variantLabel(item), item.key)));
  ui.variant.value = state.selection;
  const selected = state.variants.find(item => item.key === state.selection);
  ui.variantSummary.hidden = !selected;
  ui.variantSummary.textContent = selected ? variantLabel(selected) : '';
  ui.compareButton.disabled = state.phase === 'loading' || !selected;
}

function renderComparison(state) {
  const { comparison, source } = state;
  ui.results.hidden = !comparison?.offers.length;
  ui.offers.replaceChildren();
  if (ui.results.hidden) return;
  ui.resultsTitle.textContent = [comparison.variant?.brand, comparison.variant?.model].filter(Boolean).join(' ') || 'Compare offers';
  const basis = comparison.rankBasis === 'delivered'
    ? 'Sorted by delivered total, including shipping.'
    : comparison.rankBasis === 'item'
      ? 'Sorted by item price. Shipping may change the total.'
      : 'No eligible offers for the best-price ranking.';
  const count = comparison.offers.length;
  ui.rankBasis.textContent = count + (count === 1 ? ' offer · ' : ' offers · ') + basis;
  ui.offers.append(...comparison.offers.map(offer => offerCard(offer, comparison, source)));
}

function render(state) {
  ui.searchForm.setAttribute('aria-busy', String(state.phase === 'loading'));
  ui.searchButton.disabled = state.phase === 'loading' && !state.selection;
  renderNotice(state);
  renderVariantSelection(state);
  renderComparison(state);
}

function stopRequest() {
  if (!currentRequest) return;
  currentRequest.controller.abort();
  currentRequest.state.phase = currentRequest.state.variants.length ? 'ready' : 'idle';
  currentRequest = undefined;
}

async function fetchResults(state, compare) {
  stopRequest();
  const controller = new AbortController();
  const request = { controller, state };
  currentRequest = request;
  state.phase = 'loading';
  state.comparison = null;
  if (!compare) {
    state.source = null;
    state.variants = [];
    state.selection = '';
    state.searchedQuery = state.query;
  }
  render(state);
  const parameters = new URLSearchParams({ category: state.category, q: state.searchedQuery });
  if (compare) parameters.set('variant', state.selection);
  if (state.demo) parameters.set('demo', '1');

  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch('/api/electronics?' + parameters, { signal: controller.signal });
    const data = await response.json();
    if (!response.ok && !data.source) throw new Error(data.error || 'Please try again.');
    if (currentRequest !== request) return;
    state.phase = 'ready';
    state.source = data.source;
    if (!compare || data.variants?.length) state.variants = Array.isArray(data.variants) ? data.variants : [];
    state.comparison = data.comparison;
  } catch (error) {
    if (currentRequest !== request) return;
    state.phase = 'error';
    state.error = error.name === 'AbortError'
      ? 'The request timed out. Try again or open KSAPrice.'
      : error instanceof SyntaxError ? 'Try again or open KSAPrice.' : error.message || 'Try again or open KSAPrice.';
  } finally {
    clearTimeout(timeout);
    if (currentRequest === request) {
      currentRequest = undefined;
      render(state);
    }
  }
}

function startSearch() {
  if (!activeState) return;
  const query = ui.query.value.trim().replace(/\s+/g, ' ');
  if (!query || !/[\p{L}\p{N}]/u.test(query)) {
    ui.query.setCustomValidity('Enter a brand, family, or model.');
    ui.query.reportValidity();
    return;
  }
  activeState.query = query;
  ui.query.value = query;
  void fetchResults(activeState, false);
}

function init() {
  ui = {
    category: byId('section'),
    title: byId('title'),
    intro: byId('intro'),
    icon: byId('icon'),
    searchForm: byId('search'),
    query: byId('query'),
    examples: [...document.querySelectorAll('[data-electronics-example]')],
    notice: byId('notice'),
    status: byId('status'),
    detail: byId('detail'),
    sourceLink: byId('source-link'),
    demoButton: byId('demo'),
    variants: byId('variants'),
    variantTitle: byId('variant-title'),
    variantForm: byId('variant-form'),
    variant: byId('variant'),
    variantLabel: byId('variant-label'),
    variantSummary: byId('variant-summary'),
    results: byId('results'),
    resultsTitle: byId('results-title'),
    rankBasis: byId('rank-basis'),
    offers: byId('offers'),
  };
  ui.searchButton = ui.searchForm.querySelector('button[type=submit]');
  ui.compareButton = ui.variantForm.querySelector('button[type=submit]');
  ui.searchForm.addEventListener('submit', event => { event.preventDefault(); startSearch(); });
  ui.query.addEventListener('input', () => {
    ui.query.setCustomValidity('');
    if (activeState) activeState.query = ui.query.value;
  });
  for (const example of ui.examples) {
    example.addEventListener('click', () => {
      ui.query.value = example.textContent;
      ui.query.setCustomValidity('');
      startSearch();
    });
  }
  ui.variant.addEventListener('change', () => {
    if (!activeState) return;
    stopRequest();
    activeState.selection = ui.variant.value;
    activeState.comparison = null;
    render(activeState);
  });
  ui.variantForm.addEventListener('submit', event => {
    event.preventDefault();
    if (activeState?.selection) void fetchResults(activeState, true);
  });
  ui.demoButton.addEventListener('click', () => {
    if (!activeState) return;
    const defaultTerm = categorySettings[activeState.category].examples[0];
    if (!activeState.demo) activeState.liveQuery = activeState.query;
    activeState.demo = !activeState.demo;
    ui.query.value = activeState.demo ? defaultTerm : activeState.liveQuery || defaultTerm;
    ui.query.setCustomValidity('');
    startSearch();
  });
}

export function activateElectronics(category) {
  const config = categorySettings[category];
  if (!config) return;
  if (!ui) init();
  if (activeState?.category !== category) stopRequest();
  if (!states.has(category)) {
    states.set(category, { category, demo: false, phase: 'idle', query: '', selection: '', variants: [] });
  }
  activeState = states.get(category);
  ui.category.dataset.electronicsCategory = category;
  ui.title.textContent = config.title;
  ui.intro.textContent = config.intro;
  ui.icon.setAttribute('href', config.icon);
  ui.query.placeholder = config.placeholder;
  ui.query.setCustomValidity('');
  ui.query.value = activeState.query;
  ui.variantTitle.textContent = config.variantTitle;
  ui.variantLabel.textContent = config.variantLabel;
  ui.examples.forEach((example, index) => { example.textContent = config.examples[index]; });
  render(activeState);
}

export function deactivateElectronics() {
  stopRequest();
  activeState = undefined;
}
