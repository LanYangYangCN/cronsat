// cronsat · L0 叶子模块：宏表
// 本模块不 import 任何内部模块。
//
// 宏不是标准：POSIX 没有 `@daily`，它来自 Vixie cron 的实现约定，各家展开基本一致
// 但并不完全一致（例如 `@weekly` 有实现展开成周一而不是周日）。
// 所以本模块只登记「本工具采用的展开」，报告里必须把它印出来（CS032）——
// 让用户能核对，而不是让用户相信。

export const MACROS = Object.freeze({
  '@yearly': '0 0 1 1 *',
  '@annually': '0 0 1 1 *',
  '@monthly': '0 0 1 * *',
  '@weekly': '0 0 * * 0',
  '@daily': '0 0 * * *',
  '@midnight': '0 0 * * *',
  '@hourly': '0 * * * *',
});

/** 有宏名但**没有**日历语义的：只能弃权，不能给次数。 */
export const TIMELESS_MACROS = Object.freeze(['@reboot']);

export function isMacro(text) {
  return text.startsWith('@');
}

export function expandMacro(text) {
  return MACROS[text] ?? null;
}

export function isTimelessMacro(text) {
  return TIMELESS_MACROS.includes(text);
}

export function macroNames() {
  return [...Object.keys(MACROS), ...TIMELESS_MACROS];
}
