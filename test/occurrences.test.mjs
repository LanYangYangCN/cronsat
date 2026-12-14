import test from 'node:test';
import assert from 'node:assert/strict';
import { parseExpression } from '../src/parse.mjs';
import { resolveMode } from '../src/days.mjs';
import { nextOccurrences, scanCycle } from '../src/occurrences.mjs';
import { CYCLE_DAYS, formatDay, toDays } from '../src/civil.mjs';

function scan(expression, dialect = 'vixie') {
  const p = parseExpression(expression);
  return scanCycle(p, resolveMode(p, dialect));
}

function next(expression, fromText, n, dialect = 'vixie') {
  const p = parseExpression(expression);
  const [date, time] = fromText.split('T');
  const [y, m, d] = date.split('-').map(Number);
  const [hour, minute] = (time ?? '00:00').split(':').map(Number);
  const r = nextOccurrences(p, resolveMode(p, dialect), { day: toDays(y, m, d), hour, minute }, n);
  return { dates: r.items.map((i) => formatDay(i.day)), exhausted: r.exhausted };
}

test('每日零点：400 年 146097 次', () => {
  const s = scan('0 0 * * *');
  assert.equal(s.fireDays, 146097);
  assert.equal(s.occurrences, 146097);
  assert.equal(s.complete, true);
  assert.equal(s.slotsPerDay, 1);
  assert.equal(s.minGap, 1);
  assert.equal(s.maxGap, 1);
});

test('每周日：400 年正好 20871 次（146097 / 7）', () => {
  assert.equal(scan('0 0 * * 0').fireDays, 20871);
  assert.equal(scan('0 0 * * 7').fireDays, 20871, '7 是 0 的别名');
});

test('每月 31 日：400 年 2800 次，5 个月整月静默', () => {
  const s = scan('0 0 31 * *');
  assert.equal(s.fireDays, 2800);
  assert.deepEqual(Array.from(s.perMonth), [400, 0, 400, 0, 400, 0, 400, 400, 0, 400, 0, 400]);
  assert.equal(s.maxGap, 61, '3 月 31 日到 5 月 31 日隔了 61 天');
  assert.equal(s.minGap, 31);
  assert.equal(formatDay(s.firstDay), '2000-01-31');
});

test('每月 1 日：400 年 4800 次（12 × 400）', () => {
  assert.equal(scan('0 0 1 * *').fireDays, 4800);
});

test('闰日：400 年 97 次，且全部是 2 月 29 日', () => {
  const s = scan('0 0 29 2 *');
  assert.equal(s.fireDays, 97);
  assert.equal(s.leapDayOnly, true);
  assert.equal(s.perMonth[1], 97);
});

test('2 月 30 日：完整枚举后 0 次', () => {
  const s = scan('0 0 30 2 *');
  assert.equal(s.fireDays, 0);
  assert.equal(s.occurrences, 0);
  assert.equal(s.complete, true, '完整枚举才有资格说「不存在」');
  assert.equal(s.firstDay, null);
  assert.equal(s.leapDayOnly, null);
});

test('工作日九点：400 年 104355 次', () => {
  assert.equal(scan('0 9 * * 1-5').fireDays, 104355);
});

test('并集与交集：同一段文本差 36 倍', () => {
  const or = scan('0 0 13 * 5', 'vixie');
  const and = scan('0 0 13 * 5', 'and');
  assert.equal(or.fireDays, 24983);
  assert.equal(and.fireDays, 688, '13 号且周五 = 688 次 / 400 年');
  assert.ok(or.fireDays > and.fireDays * 36);
});

test('预算不足时 complete=false，且只扫了前 N 天', () => {
  const p = parseExpression('0 0 * * *');
  const s = scanCycle(p, 'and', { limit: 1000 });
  assert.equal(s.complete, false);
  assert.equal(s.daysScanned, 1000);
  assert.equal(s.fireDays, 1000);
  assert.ok(s.daysScanned < CYCLE_DAYS);
});

test('next：闰日的下一次，跨世纪跳过 2100', () => {
  assert.deepEqual(next('0 0 29 2 *', '2026-01-01T00:00', 3).dates, ['2028-02-29', '2032-02-29', '2036-02-29']);
  assert.deepEqual(
    next('0 0 29 2 *', '2096-03-01T00:00', 2).dates,
    ['2104-02-29', '2108-02-29'],
    '2100 不是闰年，下一次要等到 2104',
  );
});

test('next：严格大于起点', () => {
  assert.deepEqual(next('0 0 * * *', '2026-01-01T00:00', 1).dates, ['2026-01-02']);
  assert.deepEqual(next('0 0 * * *', '2026-01-01T00:00', 3).dates, ['2026-01-02', '2026-01-03', '2026-01-04']);
  // 起点正好是触发时刻时，不能把它自己算进去
  assert.deepEqual(next('0 0 1 * *', '2026-03-01T00:00', 1).dates, ['2026-04-01']);
});

test('next：同一天内的多个时刻按时间升序', () => {
  const r = next('0,30 9,10 * * *', '2026-01-01T09:15', 3);
  assert.deepEqual(r.dates, ['2026-01-01', '2026-01-01', '2026-01-01']);
  const p = parseExpression('0,30 9,10 * * *');
  const items = nextOccurrences(p, 'and', { day: toDays(2026, 1, 1), hour: 9, minute: 15 }, 3).items;
  assert.deepEqual(items.map((i) => `${i.hour}:${String(i.minute).padStart(2, '0')}`), ['9:30', '10:00', '10:30']);
});

test('next：永不触发的表达式返回空并标记 exhausted', () => {
  const r = next('0 0 30 2 *', '2026-01-01T00:00', 3);
  assert.deepEqual(r.dates, []);
  assert.equal(r.exhausted, true);
});

test('next：@reboot 没有下一次', () => {
  const p = parseExpression('@reboot');
  const r = nextOccurrences(p, 'and', { day: toDays(2026, 1, 1), hour: 0, minute: 0 }, 3);
  assert.equal(r.items.length, 0);
  assert.equal(r.exhausted, true);
});
