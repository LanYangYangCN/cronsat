// cronsat · L1 模块：表达式解析
// import：bits / errors（L0）
//
// 解析只做一件事：把 5 段文本变成 5 张位图 + 若干「解析期事实」。
// 不做的事：不猜、不补、不翻译。
//   · 看到 `L`/`W`/`#`/`?` 就报 CS005，而不是当成「最后一天」近似；
//   · 看到 `5-1` 不交换端点，按集合语义记为空集（CS010）；
//   · 看到 6 段就报 CS001，而不是「把第 6 段当秒」。
// 近似翻译会让报告看起来比实际更确定，那比报错更危险。

import { emptyMask, setBit, countBits } from './bits.mjs';
import { ExpressionError } from './errors.mjs';
import { expandMacro, isMacro, isTimelessMacro, macroNames } from './macros.mjs';

const MONTH_NAMES = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DOW_NAMES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

/** 五个字段的取值范围与位图容量。 */
export const FIELD_SPECS = Object.freeze([
  { key: 'minute', label: '分钟', lo: 0, hi: 59, size: 60, names: null, base: 0 },
  { key: 'hour', label: '小时', lo: 0, hi: 23, size: 24, names: null, base: 0 },
  { key: 'dom', label: '日', lo: 1, hi: 31, size: 32, names: null, base: 0 },
  { key: 'month', label: '月', lo: 1, hi: 12, size: 13, names: MONTH_NAMES, base: 1 },
  { key: 'dow', label: '星期', lo: 0, hi: 7, size: 8, names: DOW_NAMES, base: 0 },
]);

export const FIELD_KEYS = Object.freeze(FIELD_SPECS.map((f) => f.key));

/** Quartz 家族独有的记号：Vixie 不认，本工具也不替它认。 */
const QUARTZ_TOKENS = ['L', 'W', '#', '?'];

function specOf(key) {
  return FIELD_SPECS.find((f) => f.key === key);
}

function parseValue(token, spec) {
  const t = String(token).trim();
  if (t === '') {
    throw new ExpressionError('CS002', `${spec.label}字段里有一个空值（多写了一个逗号？）`, spec.key);
  }
  if (/^\d+$/.test(t)) {
    const n = Number(t);
    if (n < spec.lo || n > spec.hi) {
      throw new ExpressionError(
        'CS003',
        `${spec.label}字段的值 ${n} 越界（允许 ${spec.lo}-${spec.hi}）`,
        spec.key,
      );
    }
    return n;
  }
  if (spec.names) {
    const idx = spec.names.indexOf(t.toLowerCase());
    if (idx >= 0) return spec.base + idx;
  }
  throw new ExpressionError('CS002', `${spec.label}字段里有无法解析的记号 ${JSON.stringify(t)}`, spec.key);
}

function parseStep(token, spec) {
  const t = String(token).trim();
  // 负号也要走到 CS004：`-1` 是「步长不合法」，不是「记号不认识」。
  if (!/^-?\d+$/.test(t)) {
    throw new ExpressionError('CS002', `${spec.label}字段的步长 ${JSON.stringify(t)} 不是整数`, spec.key);
  }
  const s = Number(t);
  if (s <= 0) {
    throw new ExpressionError(
      'CS004',
      `${spec.label}字段的步长是 ${s}：除以 0 没有定义，负步长会让集合倒着长`,
      spec.key,
    );
  }
  return s;
}

/**
 * 解析一段字段文本 → 位图。
 * 支持：全星号 / 全星号带步长 / 单值 / `a-b` / `a-b/s` / 逗号列表 / 月份与星期名。
 * 不支持（且明确报错）：单值带步长（Vixie 的 man 页只写了区间带步长与全星号带步长）。
 */
function parseField(text, spec, state) {
  const mask = emptyMask(spec.size);
  const upper = text.toUpperCase();
  for (const token of QUARTZ_TOKENS) {
    if (upper.includes(token)) {
      throw new ExpressionError(
        'CS005',
        `${spec.label}字段含 Quartz 扩展记号 ${token}：Vixie/POSIX 的 crontab 不认，本工具不替你猜它的近似含义`,
        spec.key,
      );
    }
  }

  for (const rawItem of text.split(',')) {
    const item = rawItem.trim();
    if (item === '') {
      throw new ExpressionError('CS002', `${spec.label}字段里有空项（多余的逗号）`, spec.key);
    }

    const slash = item.split('/');
    if (slash.length > 2) {
      throw new ExpressionError('CS002', `${spec.label}字段的 ${JSON.stringify(item)} 有多个斜杠`, spec.key);
    }
    const body = slash[0].trim();
    const step = slash.length === 2 ? parseStep(slash[1], spec) : 1;

    let from;
    let to;
    if (body === '*') {
      from = spec.lo;
      // 星期字段的全星号展开到 6，不含 7：7 只是 0 的别名，
      // 若让 `*` 也置上 7，任何 `*` 都会被误报成「用了 7」（CS031 假阳性）。
      to = spec.key === 'dow' ? 6 : spec.hi;
    } else if (body.includes('-')) {
      const parts = body.split('-');
      if (parts.length !== 2) {
        throw new ExpressionError('CS002', `${spec.label}字段的 ${JSON.stringify(body)} 不是合法的区间`, spec.key);
      }
      from = parseValue(parts[0], spec);
      to = parseValue(parts[1], spec);
      if (from > to) {
        // 集合语义下这是空集。不交换端点：交换等于替用户猜意图。
        state.emptyFields.push(spec.key);
        continue;
      }
    } else {
      if (slash.length === 2) {
        throw new ExpressionError(
          'CS002',
          `${spec.label}字段的 ${JSON.stringify(item)} 不被接受：只支持 \`a-b/s\` 与 \`*/s\``,
          spec.key,
        );
      }
      from = parseValue(body, spec);
      to = from;
    }

    for (let v = from; v <= to; v += step) setBit(mask, v);
  }

  return mask;
}

/**
 * 解析完整表达式。
 * 返回对象里的 `domRestricted` / `dowRestricted` 决定方言问题是否成立：
 * 采用 cronie/Vixie 的判定 —— **字段首字符是 `*` 即视为未受限**（所以 `*` 开头的步长写法也算未受限）。
 * 这个判定本身也是「实现细节」，所以报告里会把两个字段的原文一起印出来供核对。
 */
export function parseExpression(text) {
  const source = String(text).trim();
  if (source === '') {
    throw new ExpressionError('CS001', '表达式为空：crontab 需要 5 个时间字段', null);
  }

  let expanded = null;
  let macro = null;
  if (isMacro(source)) {
    if (isTimelessMacro(source)) {
      return {
        source,
        expanded: null,
        macro: source,
        timeless: true,
        fields: null,
        texts: null,
        domRestricted: false,
        dowRestricted: false,
        usesSeven: false,
        emptyFields: [],
        slotsPerDay: 0,
      };
    }
    const exp = expandMacro(source);
    if (exp === null) {
      throw new ExpressionError(
        'CS002',
        `未知宏 ${JSON.stringify(source)}（本工具认识：${macroNames().join('、')}）`,
        null,
      );
    }
    macro = source;
    expanded = exp;
  }

  const work = expanded ?? source;
  const parts = work.split(/\s+/).filter((p) => p !== '');
  if (parts.length !== 5) {
    throw new ExpressionError(
      'CS001',
      `需要 5 个时间字段，实际 ${parts.length} 个（${JSON.stringify(work)}）。`
      + '多出来的那一段不是「秒」——在 5 字段 crontab 里它是命令的开头',
      null,
    );
  }

  const state = { emptyFields: [] };
  const fields = {};
  const texts = {};
  for (let i = 0; i < FIELD_SPECS.length; i += 1) {
    const spec = FIELD_SPECS[i];
    texts[spec.key] = parts[i];
    fields[spec.key] = parseField(parts[i], spec, state);
  }

  // 星期 7 与 0 同义：折叠进 0，同时记下「用过 7」这个事实。
  const usesSeven = fields.dow[7] === 1;
  if (usesSeven) {
    setBit(fields.dow, 0);
    fields.dow[7] = 0;
  }

  return {
    source,
    expanded,
    macro,
    timeless: false,
    fields,
    texts,
    domRestricted: !texts.dom.startsWith('*'),
    dowRestricted: !texts.dow.startsWith('*'),
    usesSeven,
    emptyFields: state.emptyFields,
    slotsPerDay: countBits(fields.hour) * countBits(fields.minute),
  };
}

/** 供 compare / 报告使用的字段摘要。 */
export function describeFields(parsed) {
  if (parsed.timeless) return '（无时间语义）';
  return FIELD_SPECS.map((s) => `${s.label}=${describeMaskSafe(parsed.fields[s.key])}`).join(' ');
}

function describeMaskSafe(mask) {
  const vals = [];
  for (let i = 0; i < mask.length; i += 1) if (mask[i] === 1) vals.push(i);
  return vals.length === 0 ? '∅' : vals.join('/');
}

export { specOf };
