// The generators on printerators.github.io, and the menu in each one's header that links them. The same file is in every
// generator's repo: to add a generator, add it to APPS here and copy this file into the other repos.

export const HOME = 'https://printerators.github.io/';

// The Printerators logo, the same as the home page's favicon.svg
const LOGO = '<rect width="100" height="100" rx="22" fill="#2f6f5e"/><g fill="#fffcf7"><rect x="22" y="62" width="56" height="10" rx="3"/><rect x="28" y="49" width="44" height="10" rx="3"/><rect x="34" y="36" width="32" height="10" rx="3"/></g><path d="M50 14 L58 26 L42 26 Z" fill="#c9965b"/>';

export const APPS = [
  {
    id: 'drawer-organizer',
    name: 'Drawer Organizer',
    description: 'Dividers from wooden planks and 3D-printed connectors',
    url: 'https://printerators.github.io/drawer-organizer/',
  },
  {
    id: 'desk-hooks',
    name: 'Desk Hooks',
    description: 'Hooks that clamp over a desk edge, for bags and backpacks',
    url: 'https://printerators.github.io/desk-hooks/',
  },
  {
    id: 'pegboard-hooks',
    name: 'Pegboard Hooks',
    description: 'Hooks, tool holders and shelves for Skådis and pegboard',
    url: 'https://printerators.github.io/pegboard-hooks/',
  },
  {
    id: 'tiny-hooks',
    name: 'Tiny Hooks',
    description: 'Small stick-on hooks for keys, cables and tools',
    url: 'https://printerators.github.io/tiny-hooks/',
  },
];

// Puts the page's title into `root` as a breadcrumb: "[logo] Printerators / Current app", where the logo and Printerators
// link to the home page and the app's name, the page's h1, opens a dropdown listing every generator, with `current`
// marked as the one you're in. With no known `current`, the dropdown is called "Generators". Names are text nodes, so
// they can't inject markup. The dropdown closes on a click elsewhere and on Escape.
export function mountAppMenu(root, current, apps = APPS) {
  const doc = root.ownerDocument;
  const el = (tag, props = {}) => Object.assign(doc.createElement(tag), props);
  const here = apps.find(app => app.id === current);
  const menu = el('details', { className: 'apps' });
  const summary = el('summary', { title: 'Other generators' });
  summary.append(el('h1', { textContent: here ? here.name : 'Generators' }));
  const list = el('ul');
  for (const app of apps) {
    const link = el('a', { href: app.url });
    link.append(el('b', { textContent: app.name }), el('small', { textContent: app.description }));
    if (app.id === current) {
      link.setAttribute('aria-current', 'page');
      link.append(el('em', { textContent: 'You are here' }));
    }
    const item = el('li');
    item.append(link);
    list.append(item);
  }
  menu.append(summary, list);
  const home = el('a', { href: HOME, className: 'home', title: 'All generators' });
  const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('class', 'logo');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = LOGO;
  home.append(svg, 'Printerators');
  root.append(home, el('span', { className: 'sep', textContent: '/', ariaHidden: 'true' }), menu);
  doc.addEventListener('click', e => { if (menu.open && !menu.contains(e.target)) menu.open = false; });
  doc.addEventListener('keydown', e => {
    if (e.key === 'Escape' && menu.open) { menu.open = false; summary.focus(); }
  });
  return menu;
}
