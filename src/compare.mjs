// cronsat · L3 模块：两份规格的对比
// import：verify / civil（L2/L3）
//
// 用途：把「改之前」和「改之后」两份规格放在一起，看结论和次数朝哪个方向动了。
// 方向的定义必须写死在这里，而不是让调用方自己判断 —— 判断方向反了，
// 用户会去回滚一个正确的修复（铁律：对比方向反了比不对比更糟）。

import { verify } from './verify.mjs';
import { formatDay } from './civil.mjs';

const RANK = { usage: 0, sound: 1, unproven: 2, unsound: 3 };

export const DELTA_LABELS = Object.freeze({
  resolved: '改善',
  regressed: '退化',
  unchanged: '不变',
  incomparable: '无法比较',
});

/**
 * @param {object} beforeSpec model.parseSpec 的返回值
 * @param {object} afterSpec  同上
 */
export function compareSpecs(beforeSpec, afterSpec, opts = {}) {
  const before = verify(beforeSpec, opts);
  const after = verify(afterSpec, opts);

  let delta;
  if (before.verdict === 'usage' || after.verdict === 'usage') {
    // 有一边连表达式都解析不了：没有可比的方向。硬给一个「改善/退化」等于编。
    delta = 'incomparable';
  } else {
    const d = RANK[after.verdict] - RANK[before.verdict];
    delta = d > 0 ? 'regressed' : d < 0 ? 'resolved' : 'unchanged';
  }

  const codesBefore = new Set(before.findings.map((f) => f.code));
  const codesAfter = new Set(after.findings.map((f) => f.code));
  const added = [...codesAfter].filter((c) => !codesBefore.has(c)).sort();
  const removed = [...codesBefore].filter((c) => !codesAfter.has(c)).sort();

  const occBefore = before.scan === null ? null : before.scan.occurrences;
  const occAfter = after.scan === null ? null : after.scan.occurrences;

  return {
    before,
    after,
    delta,
    added,
    removed,
    occurrences: {
      before: occBefore,
      after: occAfter,
      ratio: occBefore === null || occAfter === null || occBefore === 0 ? null : occAfter / occBefore,
    },
    firstDay: {
      before: before.scan === null || before.scan.firstDay === null ? null : formatDay(before.scan.firstDay),
      after: after.scan === null || after.scan.firstDay === null ? null : formatDay(after.scan.firstDay),
    },
  };
}
