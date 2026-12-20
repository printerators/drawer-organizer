// The generators on pavelmakhov.com, and the menu in each one's header that links them. The same file is in every
// generator's repo: to add a generator, add it to APPS here and copy this file into the other repos.

export const APPS = [
  {
    id: 'drawer-organizer',
    name: 'Printable Drawer Organizer',
    description: 'Wooden dividers held by 3D-printed connectors',
    url: 'https://pavelmakhov.com/printable-drawer-organizer/',
  },
  {
    id: 'backpack-hook',
    name: 'Backpack Hook Generator',
    description: 'A hook that clamps over a table edge',
    url: 'https://pavelmakhov.com/backpack-hook-generator/',
  },
  {
    id: 'pegboard-hook',
    name: 'Pegboard Hook Generator',
    description: 'Hooks, tool holders and shelves for Skådis and pegboard',
    url: 'https://pavelmakhov.com/pegboard-hook-generator/',
  },
];

// Puts a "Generators" dropdown into `root`, listing every generator and marking `current` as the one you're in.
// Built from text nodes only, so a name can't inject markup. Closes on a click elsewhere and on Escape.
export function mountAppMenu(root, current, apps = APPS) {
  const doc = root.ownerDocument;
  const el = (tag, props = {}) => Object.assign(doc.createElement(tag), props);
  const menu = el('details', { className: 'apps' });
  const summary = el('summary', { textContent: 'Generators', title: 'Other generators' });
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
  root.append(menu);
  doc.addEventListener('click', e => { if (menu.open && !menu.contains(e.target)) menu.open = false; });
  doc.addEventListener('keydown', e => {
    if (e.key === 'Escape' && menu.open) { menu.open = false; summary.focus(); }
  });
  return menu;
}
