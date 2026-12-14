// cronsat · L2 模块：整周期枚举
// import：civil / days / slots（L0/L2）
//
// 本项目的核心动作：把一个 400 年周期（146097 天）逐日走一遍，数清楚每一天是否触发。
// 为什么「走一遍」就等于「证明」——见 ARCHITECTURE.md 的周期定理一节：
// 400 年 = 146097 天 = 20871 周（整除），所以 (月, 日, 星期) 三元组以 400 年为周期
// 严格重复；任何不含年份字段的表达式，其触发日集合也以 400 年为周期严格重复。
// 于是「这一周期内 0 次」=「永远 0 次」，不是「最近几年没跑」。
//
// 预算不足一个周期时，结论降级：扫完没找到只说明「这一段里没有」（CS040）。

import {
  CYCLE_DAYS,
  CYCLE_START_DAY,
  CYCLE_START_YEAR,
  daysInMonth,
  fromDays,
  weekdayOf,
} from './civil.mjs';
import { matchDayAt } from './days.mjs';
import { slotsPerDay, timeSlots } from './slots.mjs';

/**
 * 扫一个周期（或前 limit 天）。
 * 返回的每个数字都是**精确值**，不是估计：要么扫完整个周期，要么 `complete=false`。
 */
export function scanCycle(parsed, mode, { limit = CYCLE_DAYS } = {}) {
  const days = Math.max(1, Math.min(limit, CYCLE_DAYS));
  const perMonth = new Int32Array(12);
  const perYear = new Int32Array(400);
  const perDow = new Int32Array(7);

  let y = CYCLE_START_YEAR;
  let m = 1;
  let d = 1;
  let w = weekdayOf(CYCLE_START_DAY);

  let fireDays = 0;
  let firstDayIndex = -1;
  let lastDayIndex = -1;
  let prevFire = -1;
  let minGap = Infinity;
  let maxGap = 0;
  let maxGapFrom = -1;
  let maxGapTo = -1;
  let leapDayOnly = true;

  for (let i = 0; i < days; i += 1) {
    if (matchDayAt(parsed, m, d, w, mode)) {
      fireDays += 1;
      if (!(m === 2 && d === 29)) leapDayOnly = false;
      perMonth[m - 1] += 1;
      perYear[y - CYCLE_START_YEAR] += 1;
      perDow[w] += 1;
      if (firstDayIndex < 0) firstDayIndex = i;
      lastDayIndex = i;
      if (prevFire >= 0) {
        const gap = i - prevFire;
        if (gap < minGap) minGap = gap;
        if (gap > maxGap) {
          maxGap = gap;
          maxGapFrom = prevFire;
          maxGapTo = i;
        }
      }
      prevFire = i;
    }

    d += 1;
    if (d > daysInMonth(y, m)) {
      d = 1;
      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
    }
    w = (w + 1) % 7;
  }

  const slots = slotsPerDay(parsed);
  const complete = days >= CYCLE_DAYS;

  return {
    mode,
    complete,
    daysScanned: days,
    fireDays,
    occurrences: fireDays * slots,
    slotsPerDay: slots,
    perMonth,
    perYear,
    perDow,
    firstDayIndex: firstDayIndex < 0 ? null : firstDayIndex,
    lastDayIndex: lastDayIndex < 0 ? null : lastDayIndex,
    firstDay: firstDayIndex < 0 ? null : CYCLE_START_DAY + firstDayIndex,
    lastDay: lastDayIndex < 0 ? null : CYCLE_START_DAY + lastDayIndex,
    minGap: fireDays > 1 ? minGap : null,
    maxGap: fireDays > 1 ? maxGap : null,
    maxGapFrom: maxGapFrom < 0 ? null : CYCLE_START_DAY + maxGapFrom,
    maxGapTo: maxGapTo < 0 ? null : CYCLE_START_DAY + maxGapTo,
    leapDayOnly: fireDays === 0 ? null : leapDayOnly,
  };
}

/**
 * 从 `from` 之后取 n 次触发（严格大于 from）。
 * 一个完整周期内取不满 n 次，说明表达式本身就是稀的（或空的），
 * 返回 `exhausted: true` —— 调用方必须把「只有这么多次」和「要了 10 次给了 3 次」区分开。
 */
export function nextOccurrences(parsed, mode, from, n) {
  if (parsed.timeless) return { items: [], exhausted: true };
  const slots = timeSlots(parsed);
  if (slots.length === 0) return { items: [], exhausted: true };

  const items = [];
  const last = from.day + CYCLE_DAYS;
  for (let day = from.day; day < last; day += 1) {
    const w = weekdayOf(day);
    const { m, d } = fromDays(day);
    if (!matchDayAt(parsed, m, d, w, mode)) continue;
    for (const slot of slots) {
      if (day === from.day) {
        if (slot.hour < from.hour) continue;
        if (slot.hour === from.hour && slot.minute <= from.minute) continue;
      }
      items.push({ day, hour: slot.hour, minute: slot.minute, weekday: w });
      if (items.length >= n) return { items, exhausted: false };
    }
  }
  return { items, exhausted: true };
}
