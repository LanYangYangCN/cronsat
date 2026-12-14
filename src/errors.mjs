// cronsat · L0 叶子模块：错误类型与退出码
// 本模块不 import 任何内部模块。
//
// 四值结论 ↔ 四个退出码，一一对应（sync 会做往返核对）：
//   0 健全 / 1 不健全 / 2 用法错误 / 3 未能证明
//
// 为什么「未能证明」必须单独占一个码：把「算不出来」折叠进「不成立」或「成立」，
// CI 里就再也分不清「我证明了它没问题」和「我没算出结论」——那是两种完全不同的处境。

export const EXIT_CODES = Object.freeze({
  sound: 0,
  unsound: 1,
  usage: 2,
  unproven: 3,
});

/** 用法错误：命令行参数、文件读不到。 */
export class UsageError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UsageError';
  }
}

/** 规格错误：JSON 结构或字段不合法。 */
export class SpecError extends Error {
  constructor(message, path = null) {
    super(message);
    this.name = 'SpecError';
    this.path = path;
  }
}

/** 表达式错误：cron 表达式本身无法解析（属于「输入不合法」，不是「不健全」）。 */
export class ExpressionError extends Error {
  constructor(code, message, field = null) {
    super(message);
    this.name = 'ExpressionError';
    this.code = code;
    this.field = field;
  }
}

/**
 * 结论 → 退出码。
 * 未知结论一律按 usage 处理：宁可报「你用错了」，也不给一个绿灯。
 */
export function exitCodeForVerdict(verdict) {
  return EXIT_CODES[verdict] ?? EXIT_CODES.usage;
}
