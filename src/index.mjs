// cronsat · 公共 API
// 这里只做 re-export：不实现任何逻辑，避免「两个入口两套行为」。
// README 里声明的导出个数由 scripts/check-rules-sync.mjs 拿本模块实测核对。

export { VERSION } from './version.mjs';

export { EXIT_CODES, exitCodeForVerdict, UsageError, SpecError, ExpressionError } from './errors.mjs';
export { RULES, RULE_BY_CODE, SEVERITY, LAYERS } from './rules.mjs';

export {
  CYCLE_DAYS,
  CYCLE_YEARS,
  CYCLE_START_DAY,
  CYCLE_START_YEAR,
  MONTH_NAMES,
  WEEKDAY_NAMES,
  cycleTheorem,
  daysInMonth,
  formatDay,
  formatDayWithWeekday,
  formatMoment,
  fromDays,
  isLeapYear,
  toDays,
  weekdayOf,
} from './civil.mjs';

export { emptyMask, maskValues, countBits } from './bits.mjs';
export { MACROS, TIMELESS_MACROS, expandMacro } from './macros.mjs';
export { FIELD_SPECS, parseExpression } from './parse.mjs';
export { DIALECTS, DIALECT_LABELS, DIALECT_NAMES, DEFAULT_FROM_TEXT, budgetIsComplete, parseFrom, parseSpec } from './model.mjs';
export { constraintShape, matchDay, matchDayAt, resolveMode } from './days.mjs';
export { slotsPerDay, stepGaps, timeSlots } from './slots.mjs';
export { nextOccurrences, scanCycle } from './occurrences.mjs';
export { divergence } from './dialect.mjs';
export { verify } from './verify.mjs';
export { DELTA_LABELS, compareSpecs } from './compare.mjs';
export { ALLOWED_FLAGS, KNOWN_COMMANDS, USAGE, assertKnownFlags, isMachineOutput, parseArgs, run } from './cli.mjs';
export {
  VERDICT_LABELS,
  renderComparison,
  renderCounts,
  renderJson,
  renderNext,
  renderReport,
  renderRuleDetail,
  renderRules,
} from './report.mjs';
