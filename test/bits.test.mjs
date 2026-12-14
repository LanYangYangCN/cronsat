import test from 'node:test';
import assert from 'node:assert/strict';
import {
  countBits,
  describeMask,
  emptyMask,
  hasBit,
  isEmpty,
  maskValues,
  masksEqual,
  setBit,
} from '../src/bits.mjs';

test('位图基本操作', () => {
  const m = emptyMask(10);
  assert.equal(isEmpty(m), true);
  assert.equal(countBits(m), 0);
  setBit(m, 3);
  setBit(m, 7);
  assert.equal(hasBit(m, 3), true);
  assert.equal(hasBit(m, 4), false);
  assert.equal(countBits(m), 2);
  assert.deepEqual(maskValues(m), [3, 7]);
  assert.equal(isEmpty(m), false);
});

test('越界置位抛错而不是静默丢弃', () => {
  const m = emptyMask(5);
  assert.throws(() => setBit(m, 5), RangeError);
  assert.throws(() => setBit(m, -1), RangeError);
  assert.throws(() => setBit(m, 1.5), RangeError);
  assert.equal(isEmpty(m), true, '抛错之后位图必须没被改动');
});

test('describeMask 折叠连续区间', () => {
  const m = emptyMask(60);
  for (const v of [0, 1, 2, 5, 7, 8]) setBit(m, v);
  assert.equal(describeMask(m), '0-2,5,7-8');
  assert.equal(describeMask(emptyMask(4)), '（空集）');
});

test('masksEqual 逐位比较', () => {
  const a = emptyMask(5);
  const b = emptyMask(5);
  assert.equal(masksEqual(a, b), true);
  setBit(b, 2);
  assert.equal(masksEqual(a, b), false);
  assert.equal(masksEqual(a, emptyMask(6)), false, '容量不同不算相等');
});
