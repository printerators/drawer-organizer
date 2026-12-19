// Run with: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLength, formatField, formatLength, formatSize, formatCut, formatCoord, formatDecimal, formatArea, unitName } from './units.js';

const near = (a, b, tolerance = 1e-9) => assert.ok(Math.abs(a - b) <= tolerance, `expected ${b}, got ${a}`);

test('typing lengths in inches, the way wood is measured', () => {
  near(parseLength('1/4', 'in'), 6.35);                // quarter inch plywood
  near(parseLength('0.25', 'in'), 6.35);
  near(parseLength('3 1/2', 'in'), 88.9);
  near(parseLength('3-1/2', 'in'), 88.9);
  near(parseLength('12 3/4', 'in'), 323.85);
  near(parseLength('16.5', 'in'), 419.1);
  near(parseLength(' 1 / 4 ', 'in'), 6.35);
});

test('a unit typed after the number wins over the unit selected', () => {
  near(parseLength('1/4"', 'mm'), 6.35);
  near(parseLength('1/4 in', 'mm'), 6.35);
  near(parseLength('0.25 inch', 'mm'), 6.35);
  near(parseLength('6 mm', 'in'), 6);
  near(parseLength('2.5cm', 'in'), 25);
});

test('typing millimetres', () => {
  near(parseLength('420', 'mm'), 420);
  near(parseLength('1,6', 'mm'), 1.6);                 // a decimal comma
  near(parseLength('.5', 'mm'), 0.5);
  near(parseLength('0', 'mm'), 0);
});

test('things that are not a length are refused', () => {
  for (const bad of ['', '   ', 'abc', '1/', '/4', '1/0x', '--3', '3..4', '1 2', '-5', '1/4/2', null, undefined]) {
    assert.ok(Number.isNaN(parseLength(bad, 'mm')), `"${bad}" should not parse`);
  }
  assert.ok(Number.isNaN(parseLength('1/0', 'in')) || !Number.isFinite(parseLength('1/0', 'in')));
});

test('what a length box shows', () => {
  assert.equal(formatField(420, 'mm'), '420');
  assert.equal(formatField(66.6, 'mm'), '66.6');
  assert.equal(formatField(1.6, 'mm'), '1.6');
  assert.equal(formatField(6.35, 'in'), '1/4');         // quarter inch plywood comes back as 1/4
  assert.equal(formatField(88.9, 'in'), '3 1/2');
  assert.equal(formatField(25.4, 'in'), '1');
  assert.equal(formatField(0, 'in'), '0');
  assert.equal(formatField(420, 'in'), '16.535');       // not a fraction of an inch: decimals
  assert.equal(formatField(0.2, 'in'), '0.008');
  assert.equal(formatField(9.525, 'in'), '3/8');
});

test('typing and showing agree', () => {
  for (const [mm, unit] of [[6.35, 'in'], [88.9, 'in'], [420, 'mm'], [1.6, 'mm'], [323.85, 'in']]) {
    near(parseLength(formatField(mm, unit), unit), mm, 1e-9);
  }
});

test('labels on the plan', () => {
  assert.equal(formatLength(208, 'mm'), '208');
  assert.equal(formatLength(197.34, 'mm'), '197.3');
  assert.equal(formatLength(208, 'in'), '8.19');
  assert.equal(formatLength(25.4, 'in'), '1');
});

test('sizes worked out on the plan are whole millimetres or sixteenths of an inch', () => {
  assert.equal(formatSize(202.3, 'mm'), '202');
  assert.equal(formatSize(244.6, 'mm'), '245');
  assert.equal(formatSize(208, 'in'), '8 3/16');        // 8.189 in: 131.02 sixteenths
  assert.equal(formatSize(25.4 * 2.5, 'in'), '2 1/2');
  assert.equal(formatSize(1, 'in'), '1/16');            // 0.039 in: 0.63 sixteenths
});

test('a length to saw goes to the nearest sixteenth of an inch', () => {
  assert.equal(formatCut(282, 'mm'), '282');
  assert.equal(formatCut(197.3, 'mm'), '197.3');
  assert.equal(formatCut(197.3, 'in'), '7 3/4');        // 7.768 in: 7 3/4 is 0.018 away, 7 13/16 is 0.044 away
  assert.equal(formatCut(254, 'in'), '10');
  assert.equal(formatCut(0.5, 'in'), '0');
});

test('positions, spreadsheets, areas and unit names', () => {
  assert.equal(formatCoord(101.4, 'mm'), '101');
  assert.equal(formatCoord(254, 'in'), '10');
  assert.equal(formatCoord(210, 'in'), '8 1/4');        // 8.268 in: 132.28 sixteenths
  assert.equal(formatDecimal(197.3, 'in'), '7.768');
  assert.equal(formatDecimal(197.3, 'mm'), '197.3');
  assert.equal(formatArea(120000, 'mm'), '1200 cm²');
  assert.equal(formatArea(645.16 * 100, 'in'), '100 in²');
  assert.equal(unitName('in'), 'in');
  assert.equal(unitName('mm'), 'mm');
  assert.equal(unitName('anything else'), 'mm');
});
