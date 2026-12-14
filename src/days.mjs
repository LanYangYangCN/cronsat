// cronsat · L2 模块：日期部分匹配
// import：civil（L0）
//
// 日字段与星期字段的关系是本项目最容易出错的地方，所以把它压成两个函数：
//   resolveMode —— 决定「同时受限时按并集还是交集」
//   matchDayAt  —— 给定一天，判它是否触发
// 其余模块只许通过这两个函数看日期，不许自己写 `||` / `&&`。

import { weekdayOf, fromDays } from './civil.mjs';

export const MODE_LABELS = Object.freeze({
  or: '并集（日**或**星期满足其一）',
  and: '交集（日**且**星期都满足）',
});

/**
 * 解析「日 / 星期」的组合方式。
 *
 * 只有**两个字段都受限**时才有分歧：
 *   · dialect=vixie → 并集
 *   · dialect=and   → 交集
 *   · dialect=unspecified → 取并集作为主读法，另算一份交集用于报差异（CS030）
 * 其余情况（至少一个字段是 `*`）两种读法给出同一结果，统一走交集：
 * 未受限的字段位图是全满的，与任何位图求交都等于另一个。
 */
export function resolveMode(parsed, dialect) {
  if (!(parsed.domRestricted && parsed.dowRestricted)) return 'and';
  return dialect === 'and' ? 'and' : 'or';
}

/** 给定已拆好的年月日与星期，判是否触发。热路径：146097 次调用，不要在这里做分配。 */
export function matchDayAt(parsed, m, d, w, mode) {
  const f = parsed.fields;
  if (f.month[m] !== 1) return false;
  const dm = f.dom[d] === 1;
  const dw = f.dow[w] === 1;
  if (mode === 'or') return dm || dw;
  return dm && dw;
}

/** 给定天数，判是否触发（便捷版，内部会拆日期）。 */
export function matchDay(parsed, day, mode) {
  const { y, m, d } = fromDays(day);
  void y;
  return matchDayAt(parsed, m, d, weekdayOf(day), mode);
}

/** 只受日字段约束、只受星期字段约束、两者都受约束 —— 供报告说明当前读法。 */
export function constraintShape(parsed) {
  const { domRestricted, dowRestricted } = parsed;
  if (domRestricted && dowRestricted) return 'both';
  if (domRestricted) return 'dom';
  if (dowRestricted) return 'dow';
  return 'none';
}
