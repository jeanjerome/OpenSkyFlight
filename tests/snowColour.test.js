import { test } from 'node:test';
import assert from 'node:assert/strict';
import { treelineAt } from '../js/terrain/SnowColour.js';

test('the tree line falls from the Himalaya to the Alps', () => {
  assert.equal(treelineAt(28), 4000);
  assert.ok(Math.abs(treelineAt(37.7) - 3000) < 100, 'Sierra Nevada about 3 000 m');
  assert.ok(Math.abs(treelineAt(45.9) - 2100) < 100, 'Alps about 2 100 m');
});

test('the tree line is the same at the same latitude north and south', () => {
  assert.equal(treelineAt(-45.9), treelineAt(45.9));
});

test('the tree line never goes below sea level', () => {
  assert.equal(treelineAt(89), 0);
});
