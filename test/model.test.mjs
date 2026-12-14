import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSpec, parseFrom, budgetIsComplete, DIALECTS, DEFAULT_FROM_TEXT } from '../src/model.mjs';
import { SpecError } from '../src/errors.mjs';
import { CYCLE_DAYS, toDays } from '../src/civil.mjs';

test('最小规格：只给 expression', () => {
  const s = parseSpec({ expression: '0 0 * * *' });
  assert.equal(s.expression, '0 0 * * *');
  assert.equal(s.dialect, 'unspecified', '省略方言是有含义的取值，不是默认 vixie');
  assert.equal(s.fromText, DEFAULT_FROM_TEXT);
  assert.equal(s.budget, CYCLE_DAYS);
  assert.equal(s.name, null);
});

test('方言取值只接受三个', () => {
  assert.deepEqual([...DIALECTS], ['unspecified', 'vixie', 'and']);
  for (const d of DIALECTS) assert.equal(parseSpec({ expression: '* * * * *', dialect: d }).dialect, d);
  assert.throws(() => parseSpec({ expression: '* * * * *', dialect: 'quartz' }), SpecError);
});

test('from 解析', () => {
  assert.deepEqual(parseFrom('2026-01-01T00:00'), { day: toDays(2026, 1, 1), hour: 0, minute: 0 });
  assert.deepEqual(parseFrom('2026-03-05'), { day: toDays(2026, 3, 5), hour: 0, minute: 0 });
  assert.deepEqual(parseFrom('2026-03-05T07:09'), { day: toDays(2026, 3, 5), hour: 7, minute: 9 });
});

test('from 非法值报错，不静默取今天', () => {
  assert.throws(() => parseFrom('2026-02-30'), SpecError, '2 月没有 30 日');
  assert.throws(() => parseFrom('2026-13-01'), SpecError);
  assert.throws(() => parseFrom('2026-01-32'), SpecError);
  assert.throws(() => parseFrom('2026-01-01T24:00'), SpecError);
  assert.throws(() => parseFrom('2026-01-01T00:60'), SpecError);
  assert.throws(() => parseFrom('tomorrow'), SpecError);
});

test('预算：正整数，且要能与完整周期比较', () => {
  assert.equal(parseSpec({ expression: '* * * * *', budget: 1000 }).budget, 1000);
  assert.throws(() => parseSpec({ expression: '* * * * *', budget: 0 }), SpecError);
  assert.throws(() => parseSpec({ expression: '* * * * *', budget: 1.5 }), SpecError);
  assert.equal(budgetIsComplete(CYCLE_DAYS), true);
  assert.equal(budgetIsComplete(CYCLE_DAYS - 1), false);
  assert.equal(budgetIsComplete(CYCLE_DAYS * 2), true);
});

test('规格结构错误', () => {
  assert.throws(() => parseSpec(null), SpecError);
  assert.throws(() => parseSpec([]), SpecError);
  assert.throws(() => parseSpec({}), SpecError, '缺 expression');
  assert.throws(() => parseSpec({ expression: '' }), SpecError);
  assert.throws(() => parseSpec({ expression: 42 }), SpecError);
  assert.throws(() => parseSpec({ expression: '* * * * *', from: 20260101 }), SpecError);
});

test('name 去空白，空串视为未命名', () => {
  assert.equal(parseSpec({ expression: '* * * * *', name: '  备份  ' }).name, '备份');
  assert.equal(parseSpec({ expression: '* * * * *', name: '   ' }).name, null);
  assert.equal(parseSpec({ expression: '* * * * *', name: 7 }).name, null);
});
