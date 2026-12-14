// cronsat · L1 模块：规格归一化
// import：parse / errors / civil（L0/L1）
//
// 规格是一份 JSON，描述「要审计哪条表达式、按哪个方言、从哪天起看下一次」。
// 这里做三件事：补默认值、验字段类型、把 `from` 变成天数。
// 不做的事：不替用户选方言。省略方言 = `unspecified`，那是一个**有含义的取值**，
// 不是「默认按 vixie」——两者在 CS030 上会给出相反的结论。

import { SpecError } from './errors.mjs';
import { CYCLE_DAYS, toDays, fromDays } from './civil.mjs';

export const DIALECTS = Object.freeze(['unspecified', 'vixie', 'and']);

export const DIALECT_LABELS = Object.freeze({
  unspecified: '未声明（两种读法都算）',
  vixie: 'vixie（日与星期同时受限时取并集）',
  and: 'and（日与星期同时受限时取交集）',
});

/**
 * 只含方言**名字**，不含它的规则。
 *
 * 报告头里同时出现「方言」与「日期读法」两行时，方言行若把规则也写进去，
 * 就会和下一行互相否定：`0 0 31 * *` 只有日字段受限，读法必然是交集，
 * 而方言行写着「取并集」—— 两句话在同一份输出里对打（铁律 104）。
 * 规则只在**真的起作用**（日与星期都受限）时才拼上去。
 */
export const DIALECT_NAMES = Object.freeze({
  unspecified: '未声明',
  vixie: 'vixie',
  and: 'and',
});

/** `next` / 报告里的「起算时刻」默认值。固定常量，不读系统时钟（否则输出不可复现）。 */
export const DEFAULT_FROM_TEXT = '2026-01-01T00:00';

const FROM_RE = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/;

/** 解析 `YYYY-MM-DD` 或 `YYYY-MM-DDTHH:mm`，非法就报规格错误（不静默取今天）。 */
export function parseFrom(text, path = null) {
  const m = FROM_RE.exec(String(text).trim());
  if (!m) {
    throw new SpecError(`起算时刻 ${JSON.stringify(text)} 不是 YYYY-MM-DD 或 YYYY-MM-DDTHH:mm`, path);
  }
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const hour = m[4] === undefined ? 0 : Number(m[4]);
  const minute = m[5] === undefined ? 0 : Number(m[5]);
  if (mo < 1 || mo > 12) throw new SpecError(`起算时刻的月份 ${mo} 越界`, path);
  if (hour > 23 || minute > 59) throw new SpecError(`起算时刻的时分 ${hour}:${minute} 越界`, path);
  const day = toDays(y, mo, d);
  const back = fromDays(day);
  if (back.y !== y || back.m !== mo || back.d !== d) {
    throw new SpecError(`起算时刻 ${text} 不是一个真实存在的日期（${y}-${mo}-${d}）`, path);
  }
  return { day, hour, minute };
}

/**
 * 规格 → 归一化对象。
 * 只校验结构；表达式本身留给 verify 解析，这样解析错误能变成一条**规则**（CS001-CS005）
 * 而不是一个栈回溯 —— 屏幕上要能看见「第几条规则、哪个字段」。
 */
export function parseSpec(raw, path = null) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new SpecError('规格必须是一个 JSON 对象', path);
  }
  const expression = raw.expression;
  if (typeof expression !== 'string' || expression.trim() === '') {
    throw new SpecError('规格缺少 expression（非空字符串）', path);
  }

  const dialect = raw.dialect ?? 'unspecified';
  if (!DIALECTS.includes(dialect)) {
    throw new SpecError(
      `dialect 只能是 ${DIALECTS.join(' / ')}，收到 ${JSON.stringify(dialect)}`,
      path,
    );
  }

  const fromText = raw.from ?? DEFAULT_FROM_TEXT;
  if (typeof fromText !== 'string') throw new SpecError('from 必须是字符串', path);
  const from = parseFrom(fromText, path);

  let budget = CYCLE_DAYS;
  if (raw.budget !== undefined) {
    if (!Number.isInteger(raw.budget) || raw.budget <= 0) {
      throw new SpecError('budget 必须是正整数（单位：天）', path);
    }
    budget = raw.budget;
  }

  const name = typeof raw.name === 'string' && raw.name.trim() !== '' ? raw.name.trim() : null;
  const note = typeof raw.note === 'string' ? raw.note : null;

  return {
    name,
    expression: expression.trim(),
    dialect,
    from,
    fromText,
    budget,
    note,
    path,
  };
}

/** 预算是否覆盖完整周期。覆盖不了就不能说「不存在」，只能说「这一段里没有」。 */
export function budgetIsComplete(budget) {
  return budget >= CYCLE_DAYS;
}
