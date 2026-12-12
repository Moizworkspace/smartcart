import { activateGrocery, deactivateGrocery } from './app.mjs';
import { activateElectronics, deactivateElectronics } from './electronics.mjs';

const pages = {
  chooser: { path: '/', title: 'SmartCart · Compare prices', panel: 'shopping-chooser' },
  grocery: { path: '/grocery', title: 'SmartCart · Jeddah groceries', panel: 'grocery-section' },
  phones: { path: '/phones', title: 'SmartCart · Compare phones', panel: 'electronics-section' },
  laptops: { path: '/laptops', title: 'SmartCart · Compare laptops', panel: 'electronics-section' },
};
const routeAtLocation = () => Object.keys(pages).find(key => pages[key].path === location.pathname) ?? 'chooser';
const panels = [...new Set(Object.values(pages).map(page => page.panel))].map(id => document.getElementById(id));
let current;
let returning = false;

function show(route, focusHeading) {
  if (route === current) return;
  if (current === 'grocery') deactivateGrocery();
  if (current === 'phones' || current === 'laptops') deactivateElectronics();
  current = route;
  const page = pages[route];
  const panel = document.getElementById(page.panel);
  for (const section of panels) section.hidden = section !== panel;
  document.title = page.title;
  if (route === 'grocery') activateGrocery();
  if (route === 'phones' || route === 'laptops') activateElectronics(route);
  if (!focusHeading) return;
  window.scrollTo(0, 0);
  const heading = panel.querySelector('h1');
  heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
}

const initialRoute = routeAtLocation();
if (initialRoute !== 'chooser' && history.state?.smartCartRoute !== initialRoute) {
  // Direct section links also have a chooser entry for Android Back.
  history.replaceState({ smartCartRoute: 'chooser' }, '', pages.chooser.path);
  history.pushState({ smartCartRoute: initialRoute }, '', pages[initialRoute].path);
} else if (initialRoute === 'chooser') {
  history.replaceState({ smartCartRoute: 'chooser' }, '', pages.chooser.path);
}
history.scrollRestoration = 'manual';
show(initialRoute, false);

window.addEventListener('popstate', () => {
  returning = false;
  show(routeAtLocation(), true);
});

document.addEventListener('click', event => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const link = event.target.closest('a[data-shopping-route]');
  if (!link || !Object.hasOwn(pages, link.dataset.shoppingRoute)) return;
  const route = link.dataset.shoppingRoute;
  event.preventDefault();
  if (route === current || returning) return;
  if (route === 'chooser') {
    returning = true;
    history.back();
    return;
  }
  const updateHistory = current === 'chooser' ? 'pushState' : 'replaceState';
  history[updateHistory]({ smartCartRoute: route }, '', pages[route].path);
  show(route, true);
});
