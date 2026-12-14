// cronsat · L0 叶子模块：纯公历算术
// 本模块不 import 任何内部模块，也不碰 Date / 时区 / 当前时间。
//
// 为什么自己写而不用 `Date`：本工具的每个结论都是「对某个日历区间全称量化」的，
// 需要能把「第 n 天」当整数做算术。`Date` 是瞬时的容器，做区间枚举要反复构造对象，
// 既慢又容易把本地时区偷偷带进来。这里用 Howard Hinnant 的 civil-from-days 算法，
// 它是纯整数运算，对 1970 年前后的年份同样精确（`Date` 也可以，但那是另一个话题）。
//
// 正确性不靠「我读懂了算法」：test/civil.test.mjs 用 `Date.UTC` 逐日比对整个
// 146097 天周期，scripts/crosscheck-calendar.mjs 再用 Python 的 datetime 独立复核
// （两个外部实现，不是我自己跟自己对账）。

export const DAYS_PER_WEEK = 7;
export const CYCLE_YEARS = 400;
export const CYCLE_DAYS = 146097; // 400 年 = 146097 天 = 20871 周（整除）
export const CYCLE_START_YEAR = 2000; // 2000 % 400 === 0，是周期的起点
export const CYCLE_START_DAY = 10957; // 2000-01-01 距 1970-01-01 的天数

/** 公历闰年：4 年一闰，100 年不闰，400 年再闰。 */
export function isLeapYear(y) {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

/** 某年某月的天数（m 从 1 开始）。 */
export function daysInMonth(y, m) {
  if (m === 2) return isLeapYear(y) ? 29 : 28;
  return m === 4 || m === 6 || m === 9 || m === 11 ? 30 : 31;
}

/** 公历年月日 → 距 1970-01-01 的天数（可为负）。 */
export function toDays(y, m, d) {
  const yy = y - (m <= 2 ? 1 : 0);
  const era = Math.floor(yy / 400);
  const yoe = yy - era * 400; // [0, 399]
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1; // [0, 365]
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy; // [0, 146096]
  return era * CYCLE_DAYS + doe - 719468;
}

/** 距 1970-01-01 的天数 → { y, m, d }。 */
export function fromDays(n) {
  const z = n + 719468;
  const era = Math.floor(z / CYCLE_DAYS);
  const doe = z - era * CYCLE_DAYS; // [0, 146096]
  const yoe = Math.floor(
    (doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365,
  ); // [0, 399]
  const y = yoe + era * 400;
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100)); // [0, 365]
  const mp = Math.floor((5 * doy + 2) / 153); // [0, 11]
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1; // [1, 31]
  const m = mp < 10 ? mp + 3 : mp - 9; // [1, 12]
  return { y: y + (m <= 2 ? 1 : 0), m, d };
}

/** 距 1970-01-01 的天数 → 星期（0=周日 … 6=周六）。1970-01-01 是周四。 */
export function weekdayOf(n) {
  return (((n + 4) % DAYS_PER_WEEK) + DAYS_PER_WEEK) % DAYS_PER_WEEK;
}

export const WEEKDAY_NAMES = Object.freeze(['周日', '周一', '周二', '周三', '周四', '周五', '周六']);
export const MONTH_NAMES = Object.freeze([
  '1 月', '2 月', '3 月', '4 月', '5 月', '6 月',
  '7 月', '8 月', '9 月', '10 月', '11 月', '12 月',
]);

function pad(n, width = 2) {
  return String(n).padStart(width, '0');
}

/** 天数 → `YYYY-MM-DD`。 */
export function formatDay(n) {
  const { y, m, d } = fromDays(n);
  return `${String(y).padStart(4, '0')}-${pad(m)}-${pad(d)}`;
}

/** 天数 + 时刻 → `YYYY-MM-DDTHH:mm`。 */
export function formatMoment(day, hour, minute) {
  return `${formatDay(day)}T${pad(hour)}:${pad(minute)}`;
}

/** 天数 → `YYYY-MM-DD（周X）`。 */
export function formatDayWithWeekday(n) {
  return `${formatDay(n)}（${WEEKDAY_NAMES[weekdayOf(n)]}）`;
}

/**
 * 周期定理的自检：400 年 = 146097 天，且 146097 能被 7 整除。
 * 两个条件合起来才说明「(月, 日, 星期) 三元组以 400 年为周期严格重复」——
 * 这是本项目所有「完整枚举」结论的地基，所以把它写成可断言的函数，而不是注释里的一句话。
 */
export function cycleTheorem() {
  const startWeekday = weekdayOf(CYCLE_START_DAY);
  const endWeekday = weekdayOf(CYCLE_START_DAY + CYCLE_DAYS);
  return {
    days: CYCLE_DAYS,
    weeks: CYCLE_DAYS / DAYS_PER_WEEK,
    dividesEvenly: CYCLE_DAYS % DAYS_PER_WEEK === 0,
    weekdayReturns: startWeekday === endWeekday,
    startWeekday,
  };
}
