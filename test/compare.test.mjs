import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSpec } from '../src/model.mjs';
import { compareSpecs, DELTA_LABELS } from '../src/compare.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const load = (f) => parseSpec(JSON.parse(readFileSync(resolve(ROOT, 'examples/specs', `${f}.json`), 'utf8')), f);

test('从「永不触发」改到「每月 31 日」是改善', () => {
  const cmp = compareSpecs(load('feb-30'), load('monthly-31'));
  assert.equal(cmp.delta, 'resolved');
  assert.equal(cmp.before.verdict, 'unsound');
  assert.equal(cmp.after.verdict, 'sound');
  assert.deepEqual(cmp.removed, ['CS020'], 'CS020 消失了');
  assert.deepEqual(cmp.added, ['CS023']);
  assert.equal(cmp.occurrences.before, 0);
  assert.equal(cmp.occurrences.after, 2800);
});

test('方向反了必须报退化（否则用户会回滚一个正确的修复）', () => {
  const cmp = compareSpecs(load('monthly-31'), load('feb-30'));
  assert.equal(cmp.delta, 'regressed');
});

test('同一份规格对比自己：不变', () => {
  const cmp = compareSpecs(load('monthly-31'), load('monthly-31'));
  assert.equal(cmp.delta, 'unchanged');
  assert.deepEqual(cmp.added, []);
  assert.deepEqual(cmp.removed, []);
  assert.equal(cmp.occurrences.ratio, 1);
});

test('有一边解析不了 → 无法比较，不硬给方向', () => {
  const cmp = compareSpecs(load('six-field'), load('monthly-31'));
  assert.equal(cmp.delta, 'incomparable');
  const cmp2 = compareSpecs(load('monthly-31'), load('quartz-last'));
  assert.equal(cmp2.delta, 'incomparable');
});

test('次数比：改后 / 改前', () => {
  const cmp = compareSpecs(load('daily-midnight'), load('every-minute'));
  assert.equal(cmp.occurrences.before, 146097);
  assert.equal(cmp.occurrences.after, 146097 * 1440);
  assert.equal(cmp.occurrences.ratio, 1440);
});

test('改前是 0 次时次数比无定义（不是 0，也不是 Infinity）', () => {
  const cmp = compareSpecs(load('feb-30'), load('monthly-31'));
  assert.equal(cmp.occurrences.ratio, null);
});

test('四个方向的标签齐备', () => {
  assert.deepEqual(Object.keys(DELTA_LABELS).sort(), ['incomparable', 'regressed', 'resolved', 'unchanged']);
});

test('方言声明本身也会改变结论 —— 对比能看出来', () => {
  const cmp = compareSpecs(load('dom-dow-unspecified'), load('dom-dow-vixie'));
  assert.equal(cmp.delta, 'resolved');
  assert.deepEqual(cmp.removed, ['CS030']);
  assert.deepEqual(cmp.added, ['CS033']);
  assert.equal(cmp.occurrences.before, cmp.occurrences.after, '次数没变：变的是「能不能保证」');
});
