import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { checklistText, parseItems, readChecks, saveChecks } from '../experiments/web/travel/checklist.js';

const dataset = JSON.parse(readFileSync(new URL('../experiments/web/travel/data.json', import.meta.url)));
const items = parseItems(dataset);
const oldKey = 'travel-packing-checklist-v1';
const key = 'travel-packing-checklist-v2';

test('packing items have stable, unique IDs and displayable names', () => {
  assert.equal(items.length, dataset.items.length);
  assert.throws(() => parseItems({ items: [items[0], items[0]] }));
  assert.throws(() => parseItems({ items: [{ id: '' }] }));
  assert.throws(() => parseItems(null));
  assert.deepEqual(parseItems({ items: [{ id: 'key', name: 'Keys' }] })[0],
    { id: 'key', name: 'Keys', category: 'Other', qty: '', note: '', tags: [] });
});

test('recover v1 checks when v2 is corrupt, ignore stale IDs and persist a cleared list', () => {
  const records = {
    [oldKey]: JSON.stringify({ checked: { items: { wallet: true, watch: 'false', gone: true } } }),
    [key]: 'broken JSON',
  };
  const storage = {
    getItem: name => records[name],
    setItem: (name, value) => { records[name] = value; },
  };
  const checked = readChecks(storage, items);
  assert.deepEqual([...checked], ['wallet']);
  checked.add('passport');
  saveChecks(storage, checked);
  assert.deepEqual(readChecks(storage, items), checked);
  saveChecks(storage, new Set());
  assert.equal(readChecks(storage, items).size, 0);
});

test('clipboard text separates packed and remaining items with quantities', () => {
  assert.equal(checklistText(items.slice(0, 2), new Set(['wallet'])),
    'Packing Checklist\n\nPacked:\n  [x] Wallet (1)\n\nRemaining:\n  [ ] Home keys (1 set)');
  assert.match(checklistText(items, new Set()), /Packed:\n  \(none\)/);
});
