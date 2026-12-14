// cronsat · L2 模块：时间部分（时分）匹配
// import：bits（L0）
//
// 时分两个字段是独立笛卡尔积：一天内的触发时刻数 = |hour| × |minute|。
// 这个「独立」是有前提的 —— 它只在**没有夏令时**的墙钟语义下成立。
// 本工具不判夏令时（那是另一个工具的领域），所以报告里必须把这条边界印出来。

import { maskValues, countBits } from './bits.mjs';

/** 一天内的触发时刻，按 (时, 分) 升序。 */
export function timeSlots(parsed) {
  if (parsed.timeless) return [];
  const hours = maskValues(parsed.fields.hour);
  const minutes = maskValues(parsed.fields.minute);
  const out = [];
  for (const hour of hours) for (const minute of minutes) out.push({ hour, minute });
  return out;
}

/** 一天内的触发次数（= |hour| × |minute|）。 */
export function slotsPerDay(parsed) {
  if (parsed.timeless) return 0;
  return countBits(parsed.fields.hour) * countBits(parsed.fields.minute);
}

/**
 * 步长造成的间隔不均匀。
 *
 * 字段是**环形**的：分钟 0..59 之后回到 0，小时 0..23 之后回到 0。
 * 当 (hi - lo + 1) 不能被步长整除时，环上最后一跳会短一截：
 * 分钟字段写 `0-59/7` 时是 0,7,…,56，然后 56→0 只有 4 分钟。
 * 这不是缺陷，是集合语义的必然结果 —— 但绝大多数人以为它「每 7 分钟一次」。
 */
export function stepGaps(parsed) {
  if (parsed.timeless) return [];
  const out = [];
  for (const key of ['minute', 'hour']) {
    const mask = parsed.fields[key];
    const values = maskValues(mask);
    if (values.length < 2) continue;
    const cycle = key === 'minute' ? 60 : 24;
    const gaps = [];
    for (let i = 1; i < values.length; i += 1) gaps.push(values[i] - values[i - 1]);
    gaps.push(values[0] + cycle - values[values.length - 1]);
    const uniq = [...new Set(gaps)].sort((a, b) => a - b);
    if (uniq.length > 1) {
      out.push({
        field: key,
        values,
        gaps,
        distinct: uniq,
        perCycle: values.length,
        perDay: key === 'minute' ? values.length * countBits(parsed.fields.hour) : values.length,
      });
    }
  }
  return out;
}
