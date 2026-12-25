// The menu that links the generators. The same file is in every generator's repo, like apps.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { APPS, HOME, WORDMARK, mountAppMenu } from './apps.js';

const page = () => new JSDOM('<header><div id="slot"></div></header><main><button id="away">x</button></main>').window;

test('every generator has an id, a name, a description and a live https address', () => {
  assert.ok(APPS.length >= 2);
  assert.equal(new Set(APPS.map(a => a.id)).size, APPS.length, 'ids are unique');
  for (const a of APPS) {
    assert.ok(a.id && a.name && a.description, JSON.stringify(a));
    assert.match(a.url, /^https:\/\/printerators\.github\.io\/[a-z0-9-]+\/$/, a.url);
  }
});

test('the menu lists every generator and marks the current one', () => {
  const w = page(), d = w.document;
  const menu = mountAppMenu(d.getElementById('slot'), 'desk-hooks');
  const links = [...menu.querySelectorAll('a')];
  assert.deepEqual(links.map(a => a.href), APPS.map(a => a.url));
  assert.deepEqual(links.map(a => a.querySelector('b').textContent), APPS.map(a => a.name));
  const current = links.filter(a => a.getAttribute('aria-current') === 'page');
  assert.equal(current.length, 1);
  assert.equal(current[0].href, APPS.find(a => a.id === 'desk-hooks').url);
  assert.match(current[0].textContent, /You are here/);
  assert.equal(menu.querySelector('summary').textContent, 'Desk Hooks', 'the dropdown is called after the current app');
  const slot = d.getElementById('slot');
  assert.deepEqual([...slot.children].map(e => e.className), ['home', 'sep', 'apps'], 'Printerators / app');
  assert.equal(slot.querySelector('a.home').href, HOME, 'Printerators links to the home page');
  const logo = slot.querySelector('a.home img');
  assert.equal(logo?.src, WORDMARK, 'shown as the Printerators logo');
  assert.equal(WORDMARK, 'https://printerators.github.io/wordmark.png', 'kept on the home page');
  assert.equal(logo.alt, 'Printerators', 'which reads as Printerators to screen readers');
  assert.equal(slot.querySelector('.sep').textContent, '/');
  assert.equal(menu.querySelector('summary h1')?.textContent, 'Desk Hooks', 'the app\'s name is the page\'s heading');
});

test('an unknown current generator marks none, and names are text, not markup', () => {
  const w = page(), d = w.document;
  const menu = mountAppMenu(d.getElementById('slot'), 'nope', [{ id: 'x', name: '<img src=x onerror=alert(1)>', description: 'd', url: 'https://printerators.github.io/x/' }]);
  assert.equal(menu.querySelectorAll('[aria-current]').length, 0);
  assert.equal(menu.querySelector('summary').textContent, 'Generators', 'with no known app the dropdown says Generators');
  assert.equal(menu.querySelector('img'), null);
  assert.equal(menu.querySelector('b').textContent, '<img src=x onerror=alert(1)>');
});

test('the menu closes on a click elsewhere and on Escape, but not on a click inside it', () => {
  const w = page(), d = w.document;
  const menu = mountAppMenu(d.getElementById('slot'), 'drawer-organizer');
  menu.open = true;
  menu.querySelector('ul').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  assert.equal(menu.open, true, 'a click inside keeps it open');
  d.getElementById('away').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  assert.equal(menu.open, false, 'a click elsewhere closes it');
  menu.open = true;
  d.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(menu.open, false, 'Escape closes it');
});
