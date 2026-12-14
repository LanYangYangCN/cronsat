import test from 'node:test';
import assert from 'node:assert/strict';
import { parseExpression } from '../src/parse.mjs';
import { constraintShape, matchDay, matchDayAt, resolveMode } from '../src/days.mjs';
import { fromDays, toDays, weekdayOf } from '../src/civil.mjs';

const at = (y, m, d) => {
  const day = toDays(y, m, d);
  const back = fromDays(day);
  return { day, y: back.y, m: back.m, d: back.d, w: weekdayOf(day) };
};

test('resolveMode：只有两个字段都受限时才有分歧', () => {
  assert.equal(resolveMode(parseExpression('0 0 13 * 5'), 'vixie'), 'or');
  assert.equal(resolveMode(parseExpression('0 0 13 * 5'), 'and'), 'and');
  assert.equal(resolveMode(parseExpression('0 0 13 * 5'), 'unspecified'), 'or', '未声明时取并集作主读法');
  assert.equal(resolveMode(parseExpression('0 0 13 * *'), 'vixie'), 'and', '星期不受限，只剩日约束');
  assert.equal(resolveMode(parseExpression('0 0 * * 5'), 'vixie'), 'and', '日不受限，只剩星期约束');
  assert.equal(resolveMode(parseExpression('0 0 * * *'), 'vixie'), 'and');
});

test('并集读法：13 号与星期五各算一次', () => {
  const p = parseExpression('0 0 13 * 5');
  const fri = at(2000, 1, 7); // 2000-01-07 是周五
  const thu13 = at(2000, 1, 13); // 2000-01-13 是周四
  const plain = at(2000, 1, 15); // 2000-01-15 是周六，既不是 13 号也不是周五
  assert.equal(weekdayOf(plain.day), 6, '前提：2000-01-15 是周六');
  assert.equal(matchDayAt(p, fri.m, fri.d, fri.w, 'or'), true, '周五，日不匹配但星期匹配');
  assert.equal(matchDayAt(p, thu13.m, thu13.d, thu13.w, 'or'), true, '13 号，星期不匹配但日匹配');
  assert.equal(matchDayAt(p, plain.m, plain.d, plain.w, 'or'), false);
});

test('交集读法：只有「13 号且周五」才算', () => {
  const p = parseExpression('0 0 13 * 5');
  const f13 = at(2000, 10, 13); // 2000-10-13 是周五
  assert.equal(weekdayOf(f13.day), 5, '前提：2000-10-13 是周五');
  assert.equal(matchDayAt(p, f13.m, f13.d, f13.w, 'and'), true);
  const thu13 = at(2000, 1, 13);
  assert.equal(matchDayAt(p, thu13.m, thu13.d, thu13.w, 'and'), false);
  const fri = at(2000, 1, 7);
  assert.equal(matchDayAt(p, fri.m, fri.d, fri.w, 'and'), false);
});

test('月份约束先于日与星期', () => {
  const p = parseExpression('0 0 13 2 5');
  const f13feb = at(2009, 2, 13); // 2009-02-13 是周五
  assert.equal(weekdayOf(f13feb.day), 5, '前提：2009-02-13 是周五');
  assert.equal(matchDayAt(p, f13feb.m, f13feb.d, f13feb.w, 'or'), true);
  const mar13 = at(2009, 3, 13);
  assert.equal(matchDayAt(p, mar13.m, mar13.d, mar13.w, 'or'), false, '3 月不在月份集合里');
});

test('matchDay 便捷版与 matchDayAt 一致', () => {
  const p = parseExpression('0 0 29 2 *');
  const leap = toDays(2024, 2, 29);
  assert.equal(matchDay(p, leap, 'and'), true);
  assert.equal(matchDay(p, toDays(2023, 2, 28), 'and'), false);
  assert.equal(matchDay(p, toDays(2024, 3, 1), 'and'), false);
});

test('constraintShape 区分四种约束形态', () => {
  assert.equal(constraintShape(parseExpression('0 0 13 * 5')), 'both');
  assert.equal(constraintShape(parseExpression('0 0 13 * *')), 'dom');
  assert.equal(constraintShape(parseExpression('0 0 * * 5')), 'dow');
  assert.equal(constraintShape(parseExpression('0 0 * * *')), 'none');
});
