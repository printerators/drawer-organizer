// The generators on printerators.github.io, and the menu in each one's header that links them. The same file is in every
// generator's repo: to add a generator, add it to APPS here and copy this file into the other repos.

export const HOME = 'https://printerators.github.io/';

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
];

// Puts a breadcrumb into `root`: "Printerators / Current app", where Printerators links to the home page and the app's
// name opens a dropdown listing every generator, with `current` marked as the one you're in. With no known `current`,
// the dropdown is called "Generators". Built from text nodes only, so a name can't inject markup. The dropdown closes
// on a click elsewhere and on Escape.
export function mountAppMenu(root, current, apps = APPS) {
  const doc = root.ownerDocument;
  const el = (tag, props = {}) => Object.assign(doc.createElement(tag), props);
  const here = apps.find(app => app.id === current);
  const menu = el('details', { className: 'apps' });
  const summary = el('summary', { textContent: here ? here.name : 'Generators', title: 'Other generators' });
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
  const home = el('a', { href: HOME, className: 'home', textContent: 'Printerators', title: 'All generators' });
  root.append(home, el('span', { className: 'sep', textContent: '/', ariaHidden: 'true' }), menu);
  doc.addEventListener('click', e => { if (menu.open && !menu.contains(e.target)) menu.open = false; });
  doc.addEventListener('keydown', e => {
    if (e.key === 'Escape' && menu.open) { menu.open = false; summary.focus(); }
  });
  return menu;
}
