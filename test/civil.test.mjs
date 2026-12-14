import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CYCLE_DAYS,
  CYCLE_START_DAY,
  CYCLE_START_YEAR,
  cycleTheorem,
  daysInMonth,
  formatDay,
  formatDayWithWeekday,
  formatMoment,
  fromDays,
  isLeapYear,
  toDays,
  weekdayOf,
} from '../src/civil.mjs';

test('闰年规则：4 年一闰、100 年不闰、400 年再闰', () => {
  assert.equal(isLeapYear(2000), true, '2000 是 400 的倍数，闰');
  assert.equal(isLeapYear(1900), false, '1900 是 100 的倍数但不是 400 的倍数，不闰');
  assert.equal(isLeapYear(2100), false, '2100 不闰');
  assert.equal(isLeapYear(2024), true);
  assert.equal(isLeapYear(2023), false);
  assert.equal(isLeapYear(2400), true);
});

test('每月天数', () => {
  assert.equal(daysInMonth(2023, 2), 28);
  assert.equal(daysInMonth(2024, 2), 29);
  assert.equal(daysInMonth(2100, 2), 28);
  assert.equal(daysInMonth(2000, 2), 29);
  for (const m of [4, 6, 9, 11]) assert.equal(daysInMonth(2024, m), 30, `${m} 月`);
  for (const m of [1, 3, 5, 7, 8, 10, 12]) assert.equal(daysInMonth(2024, m), 31, `${m} 月`);
});

test('纪元基准点：1970-01-01 是第 0 天，2000-01-01 是第 10957 天', () => {
  assert.equal(toDays(1970, 1, 1), 0);
  assert.equal(toDays(2000, 1, 1), CYCLE_START_DAY);
  assert.equal(CYCLE_START_DAY, 10957);
  assert.equal(CYCLE_START_YEAR, 2000);
  assert.equal(weekdayOf(0), 4, '1970-01-01 是周四');
  assert.equal(weekdayOf(CYCLE_START_DAY), 6, '2000-01-01 是周六');
});

test('公历往返：146097 天逐日与 Date.UTC 一致', () => {
  // 这是本项目的算术地基。不抽样：整个周期每一天都核。
  for (let i = 0; i < CYCLE_DAYS; i += 1) {
    const day = CYCLE_START_DAY + i;
    const { y, m, d } = fromDays(day);
    assert.equal(toDays(y, m, d), day, `往返失败：${y}-${m}-${d}`);
    const ms = Date.UTC(y, m - 1, d);
    assert.equal(ms / 86400000, day, `与 Date.UTC 不一致：${y}-${m}-${d}`);
    assert.equal(new Date(ms).getUTCDay(), weekdayOf(day), `星期不一致：${y}-${m}-${d}`);
  }
});

test('周期定理：(月, 日, 星期) 以 400 年为周期严格重复', () => {
  // 这条成立，才允许把「扫一个周期」当成「证明」。
  for (let i = 0; i < CYCLE_DAYS; i += 1) {
    const a = fromDays(CYCLE_START_DAY + i);
    const b = fromDays(CYCLE_START_DAY + i + CYCLE_DAYS);
    assert.equal(b.m, a.m, `第 ${i} 天月份漂移`);
    assert.equal(b.d, a.d, `第 ${i} 天日漂移`);
    assert.equal(
      weekdayOf(CYCLE_START_DAY + i + CYCLE_DAYS),
      weekdayOf(CYCLE_START_DAY + i),
      `第 ${i} 天星期漂移`,
    );
  }
});

test('周期常数：146097 天 = 20871 周，整除', () => {
  const t = cycleTheorem();
  assert.equal(t.days, 146097);
  assert.equal(t.weeks, 20871);
  assert.equal(t.dividesEvenly, true);
  assert.equal(t.weekdayReturns, true);
  assert.equal(t.startWeekday, 6);
  assert.equal(CYCLE_DAYS % 7, 0, '400 年必须是整数周，否则星期会漂');
});

test('格式化', () => {
  assert.equal(formatDay(10957), '2000-01-01');
  assert.equal(formatDay(10957 + 59), '2000-02-29');
  assert.equal(formatDayWithWeekday(10957), '2000-01-01（周六）');
  assert.equal(formatMoment(10957, 9, 5), '2000-01-01T09:05');
  assert.equal(formatMoment(10957, 0, 0), '2000-01-01T00:00');
});

test('跨世纪：2096 是闰年，2100 不是，2104 又是', () => {
  assert.equal(daysInMonth(2096, 2), 29);
  assert.equal(daysInMonth(2100, 2), 28);
  assert.equal(daysInMonth(2104, 2), 29);
  assert.equal(toDays(2100, 3, 1) - toDays(2100, 2, 1), 28);
});
