import test from 'node:test';
import assert from 'node:assert/strict';
import { parseExpression } from '../src/parse.mjs';
import { slotsPerDay, stepGaps, timeSlots } from '../src/slots.mjs';

test('一天的时刻数 = |时| × |分|', () => {
  assert.equal(slotsPerDay(parseExpression('* * * * *')), 1440);
  assert.equal(slotsPerDay(parseExpression('*/7 * * * *')), 216, '9 个分钟值 × 24 小时');
  assert.equal(slotsPerDay(parseExpression('0 9 * * 1-5')), 1);
  assert.equal(slotsPerDay(parseExpression('0,30 9,10 * * *')), 4);
  assert.equal(slotsPerDay(parseExpression('@reboot')), 0);
});

test('timeSlots 按 (时, 分) 升序', () => {
  const slots = timeSlots(parseExpression('0,30 9,10 * * *'));
  assert.deepEqual(slots, [
    { hour: 9, minute: 0 },
    { hour: 9, minute: 30 },
    { hour: 10, minute: 0 },
    { hour: 10, minute: 30 },
  ]);
});

test('步长不均匀：分钟 0-59/7 的最后一跳只有 4 分钟', () => {
  const gaps = stepGaps(parseExpression('*/7 * * * *'));
  assert.equal(gaps.length, 1);
  assert.equal(gaps[0].field, 'minute');
  assert.deepEqual(gaps[0].distinct, [4, 7]);
  assert.deepEqual(gaps[0].gaps, [7, 7, 7, 7, 7, 7, 7, 7, 4]);
  assert.equal(gaps[0].perCycle, 9);
  assert.equal(gaps[0].perDay, 216);
});

test('能整除的步长没有不均匀', () => {
  assert.deepEqual(stepGaps(parseExpression('*/5 * * * *')), [], '60 能被 5 整除');
  assert.deepEqual(stepGaps(parseExpression('*/10 * * * *')), []);
  assert.deepEqual(stepGaps(parseExpression('0,30 * * * *')), []);
  assert.deepEqual(stepGaps(parseExpression('0 * * * *')), [], '单值没有间隔可言');
});

test('小时字段也会不均匀', () => {
  const gaps = stepGaps(parseExpression('0 0-23/5 * * *'));
  assert.equal(gaps.length, 1);
  assert.equal(gaps[0].field, 'hour');
  assert.deepEqual(gaps[0].distinct, [4, 5]);
  assert.deepEqual(gaps[0].values, [0, 5, 10, 15, 20]);
});

test('日字段不参与步长不均匀判定', () => {
  // 日字段的「间隔」本来就被月长决定，任何日约束都不均匀 —— 报它等于制造噪声。
  assert.deepEqual(stepGaps(parseExpression('0 0 */10 * *')), []);
});
