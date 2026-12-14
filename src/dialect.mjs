// cronsat · L2 模块：方言分歧量化
// import：civil / days（L0/L2）
//
// 「同一段文本，两种读法差多少」这件事必须用**次数**回答，不能用「有差异」回答。
// 因为差异的大小决定后果：差 1.02 倍可以忽略，差 36 倍就是两套完全不同的作业。
// 这里一次遍历同时算两种读法的触发日，顺带记下第一次分歧发生在哪天（见证）。

import { CYCLE_DAYS, CYCLE_START_DAY, CYCLE_START_YEAR, daysInMonth, weekdayOf } from './civil.mjs';
import { matchDayAt } from './days.mjs';

/**
 * 只对「日与星期同时受限」的表达式有意义。
 * 返回的 `firstDiffer` 是两种读法**第一次给出不同答案**的那一天 —— 报告里印出来，
 * 用户就能自己去核那一天到底该不该跑。
 */
export function divergence(parsed) {
  if (!(parsed.domRestricted && parsed.dowRestricted)) {
    return { applicable: false };
  }

  let orDays = 0;
  let andDays = 0;
  let firstDiffer = null;
  let firstOrOnly = null;

  let y = CYCLE_START_YEAR;
  let m = 1;
  let d = 1;
  let w = weekdayOf(CYCLE_START_DAY);

  for (let i = 0; i < CYCLE_DAYS; i += 1) {
    const or = matchDayAt(parsed, m, d, w, 'or');
    const and = matchDayAt(parsed, m, d, w, 'and');
    if (or) orDays += 1;
    if (and) andDays += 1;
    if (or !== and) {
      if (firstDiffer === null) firstDiffer = CYCLE_START_DAY + i;
      if (or && !and && firstOrOnly === null) firstOrOnly = CYCLE_START_DAY + i;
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

  const slots = parsed.slotsPerDay;
  const orOccurrences = orDays * slots;
  const andOccurrences = andDays * slots;

  return {
    applicable: true,
    orDays,
    andDays,
    orOccurrences,
    andOccurrences,
    orOnlyDays: orDays - andDays,
    ratio: andOccurrences === 0 ? null : orOccurrences / andOccurrences,
    firstDiffer,
    firstOrOnly,
  };
}
