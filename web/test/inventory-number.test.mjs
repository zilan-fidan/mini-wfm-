import assert from 'node:assert/strict';
import test from 'node:test';
import { formatInventoryNumber } from '../src/components/inventory/formatInventoryNumber.ts';

test('envanterde küçük pozitif değerler sıfıra yuvarlanmaz', () => {
  assert.equal(formatInventoryNumber(0.0004), '0,0004');
  assert.equal(formatInventoryNumber(0.5004), '0,5004');
  assert.equal(formatInventoryNumber(12.5), '12,5');
});
