// cronsat · L4 模块：渲染
// import：rules / civil / text / slots / errors（L0-L2）
//
// 报告只负责「把已经算出来的东西排好」，不做任何计算，也不决定退出码。
// 退出码行由 CLI 入口统一追加（铁律 128），这样每个子命令的最后一行都长一样。
//
// 一条排版纪律：所有列宽都由**数据**算出来，不写死。写死宽度时，
// 中文标签（显示宽度 2）和英文规则码（显示宽度 5）会把表格撑歪。

import { RULES, RULE_BY_CODE } from './rules.mjs';
import {
  formatDay,
  formatDayWithWeekday,
  formatMoment,
  WEEKDAY_NAMES,
  MONTH_NAMES,
  CYCLE_DAYS,
} from './civil.mjs';
import { padEnd, displayWidth, widthsOf, columns } from './text.mjs';
import { VERSION } from './version.mjs';
import { exitCodeForVerdict } from './errors.mjs';
import { DIALECT_LABELS, DIALECT_NAMES } from './model.mjs';
import { constraintShape } from './days.mjs';
import { DELTA_LABELS } from './compare.mjs';

export const VERDICT_LABELS = Object.freeze({
  sound: '健全',
  unsound: '不健全',
  unproven: '未能证明',
  usage: '用法错误',
});

const SEVERITY_LABELS = Object.freeze({ error: '错误', warn: '警告', info: '提示' });
const LAYER_LABELS = Object.freeze({
  parse: '解析',
  set: '集合',
  satisfiability: '可满足性',
  dialect: '方言',
  evidence: '证据',
});
const MODE_LABELS = Object.freeze({ or: '并集', and: '交集' });

/**
 * 「日期读法」那一行怎么念。
 *
 * 只说「交集」而不说「跟谁交」，读者会以为星期字段也被算了进去；
 * 而 `0 0 31 * *` 的星期字段是全星号，跟它求交等于什么都没做。
 * 所以按**约束形态**分别说清：日受限 / 星期受限 / 都受限 / 都不受限。
 */
function describeReadMode(mode, shape) {
  if (shape === 'both') return `${MODE_LABELS[mode]}（日与星期都受限）`;
  if (shape === 'dom') return `${MODE_LABELS[mode]}（只有日字段受限，星期不限）`;
  if (shape === 'dow') return `${MODE_LABELS[mode]}（只有星期字段受限，日不限）`;
  return '不限（日与星期都不受限，每天都匹配）';
}

export function verdictLabel(v) {
  return VERDICT_LABELS[v] ?? v;
}

export function severityLabel(s) {
  return SEVERITY_LABELS[s] ?? s;
}

export function layerLabel(l) {
  return LAYER_LABELS[l] ?? l;
}

function rule(label, value, width = 12) {
  return `  ${padEnd(label, width)}${value}`;
}

function fmtNumber(n) {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** 计数字段（触发日 / 次数 / 频率 / 首末 / 间隔）。 */
function countLines(scan) {
  const lines = [];
  const scope = scan.complete
    ? `400 年整周期 ${CYCLE_DAYS} 天，精确值`
    : `前 ${scan.daysScanned} 天，未覆盖完整周期`;
  lines.push(`计数（${scope}）`);
  lines.push(rule('触发日', `${fmtNumber(scan.fireDays)} 天`));
  lines.push(rule('触发次数', `${fmtNumber(scan.occurrences)} 次`));
  if (scan.fireDays > 0) lines.push(rule('每天次数', `${scan.slotsPerDay} 次`));
  if (scan.complete && scan.fireDays > 0) {
    lines.push(rule('每年平均', `${(scan.occurrences / 400).toFixed(4)} 次`));
    lines.push(rule('每月平均', `${(scan.occurrences / 4800).toFixed(4)} 次`));
    const years = Array.from(scan.perYear);
    const nonZero = years.filter((n) => n > 0).length;
    lines.push(rule('有触发的年', `${nonZero} / 400 年`));
  }
  if (scan.firstDay !== null) {
    lines.push(rule('首次触发', formatDayWithWeekday(scan.firstDay)));
  }
  if (scan.maxGap !== null) {
    lines.push(rule('最长间隔', `${scan.maxGap} 天（${formatDay(scan.maxGapFrom)} → ${formatDay(scan.maxGapTo)}）`));
    lines.push(rule('最短间隔', `${scan.minGap} 天`));
  }
  return lines;
}

/** 人类可读报告。 */
export function renderReport(result) {
  const { spec, parsed, scan, mode, findings, verdict, partial } = result;
  const lines = [];

  lines.push(`cronsat ${VERSION} · ${spec.name ?? '（未命名）'}`);
  lines.push('='.repeat(64));
  lines.push(rule('表达式', JSON.stringify(spec.expression)));
  if (parsed && parsed.expanded) lines.push(rule('展开', `${parsed.macro} → ${JSON.stringify(parsed.expanded)}`));
  // 方言的规则（并集/交集）只在**日与星期都受限**时才影响结果；
  // 其余形态下两种方言给出同一答案，此时只印方言名 ——
  // 否则「方言 vixie（取并集）」与「日期读法 交集」会在同一屏上互相否定。
  const shape = parsed && !parsed.timeless ? constraintShape(parsed) : 'none';
  const dialectApplies = shape === 'both';
  lines.push(rule('方言', dialectApplies ? DIALECT_LABELS[spec.dialect] : DIALECT_NAMES[spec.dialect]));
  if (parsed && !parsed.timeless) {
    lines.push(rule('日期读法', describeReadMode(mode, shape)));
    lines.push(rule('周期', `${CYCLE_DAYS} 天 = 400 年 = 20871 周，完整枚举（不是采样）`));
  }
  if (spec.note) lines.push(rule('备注', spec.note));
  lines.push('');

  const errorCount = findings.filter((f) => f.severity === 'error').length;
  const warnCount = findings.filter((f) => f.severity === 'warn').length;
  const infoCount = findings.filter((f) => f.severity === 'info').length;
  const summary = [];
  if (errorCount > 0) summary.push(`${errorCount} 条错误`);
  if (warnCount > 0) summary.push(`${warnCount} 条警告`);
  if (infoCount > 0) summary.push(`${infoCount} 条提示`);
  lines.push(`结论：${verdictLabel(verdict)}${summary.length > 0 ? `（${summary.join(' · ')}）` : ''}`);
  lines.push('-'.repeat(64));

  if (findings.length === 0) {
    lines.push('  没有发现问题：这条表达式在完整周期内按声明的读法触发，次数与分布如下。');
  } else {
    const codeWidth = Math.max(...findings.map((f) => f.code.length)) + 2;
    for (const f of findings) {
      lines.push(`  ${padEnd(f.code, codeWidth)}${padEnd(severityLabel(f.severity), 6)}${f.title}`);
      lines.push(`  ${' '.repeat(codeWidth)}${f.message}`);
      for (const e of f.evidence) lines.push(`  ${' '.repeat(codeWidth)}· ${e}`);
      lines.push('');
    }
  }

  if (scan) {
    lines.push(...countLines(scan));
    lines.push('');
    lines.push(`按月分布（${scan.complete ? '400 年' : `${scan.daysScanned} 天`}，单位：触发日）`);
    const cells = MONTH_NAMES.map((n, i) => `${n}:${scan.perMonth[i]}`);
    lines.push(`  ${cells.join('  ')}`);
    lines.push('');
  }

  lines.push('边界');
  lines.push('  本工具判「墙钟语义」：这条表达式在日历上应该在哪天哪一刻触发。');
  lines.push('  不判夏令时（跳过/重复的小时）与守护进程补偿策略 —— 那取决于时区库和具体实现。');
  if (partial) lines.push(`  本次只扫了 ${scan.daysScanned} 天，结论强度低于完整枚举。`);

  return lines.join('\n');
}

/** 机器可读报告。 */
export function renderJson(result) {
  const { spec, parsed, scan, mode, findings, verdict, budget } = result;
  const out = {
    tool: 'cronsat',
    version: VERSION,
    spec: {
      name: spec.name,
      expression: spec.expression,
      dialect: spec.dialect,
      from: spec.fromText,
      budget,
      note: spec.note,
    },
    parsed: parsed === null
      ? null
      : {
        macro: parsed.macro,
        expanded: parsed.expanded,
        timeless: parsed.timeless,
        domRestricted: parsed.domRestricted,
        dowRestricted: parsed.dowRestricted,
        usesSeven: parsed.usesSeven,
        emptyFields: parsed.emptyFields,
        texts: parsed.texts,
      },
    mode,
    verdict,
    exitCode: exitCodeForVerdict(verdict),
    findings: findings.map((f) => ({
      code: f.code,
      layer: f.layer,
      severity: f.severity,
      title: f.title,
      message: f.message,
      evidence: f.evidence,
    })),
    counts: scan === null
      ? null
      : {
        complete: scan.complete,
        daysScanned: scan.daysScanned,
        fireDays: scan.fireDays,
        occurrences: scan.occurrences,
        slotsPerDay: scan.slotsPerDay,
        perYear: Array.from(scan.perYear),
        perMonth: Array.from(scan.perMonth),
        perDow: Array.from(scan.perDow),
        firstDay: scan.firstDay === null ? null : formatDay(scan.firstDay),
        lastDay: scan.lastDay === null ? null : formatDay(scan.lastDay),
        minGap: scan.minGap,
        maxGap: scan.maxGap,
      },
  };
  return JSON.stringify(out, null, 2);
}

/** `count` 子命令：只印分布，不印结论。 */
export function renderCounts(result) {
  const { spec, parsed, scan, mode } = result;
  const lines = [];
  lines.push(`cronsat ${VERSION} · ${spec.name ?? '（未命名）'} · ${JSON.stringify(spec.expression)}`);
  lines.push(`方言 ${spec.dialect} · 读法 ${MODE_LABELS[mode]} · 每天 ${scan.slotsPerDay} 次`);
  lines.push('');
  lines.push(...countLines(scan));
  lines.push('');
  lines.push('按月分布（单位：触发日 / 触发次数）');
  const rows = [['月份', '触发日', '次数']];
  for (let i = 0; i < 12; i += 1) rows.push([MONTH_NAMES[i], String(scan.perMonth[i]), String(scan.perMonth[i] * scan.slotsPerDay)]);
  const widths = widthsOf(rows);
  for (const r of rows) lines.push(`  ${columns(r, widths)}`);
  lines.push('');
  lines.push('按星期分布（单位：触发日）');
  const dowRows = [['星期', '触发日']];
  for (let i = 0; i < 7; i += 1) dowRows.push([WEEKDAY_NAMES[i], String(scan.perDow[i])]);
  const dw = widthsOf(dowRows);
  for (const r of dowRows) lines.push(`  ${columns(r, dw)}`);
  if (scan.complete) {
    const years = Array.from(scan.perYear);
    const min = Math.min(...years);
    const max = Math.max(...years);
    lines.push('');
    lines.push(`按年分布：最少 ${min} 次（${years.indexOf(min) + 2000} 年）· 最多 ${max} 次（${years.indexOf(max) + 2000} 年）`);
  }
  return lines.join('\n');
}

/** `next` 子命令。 */
export function renderNext(result, items, exhausted) {
  const lines = [];
  lines.push(`cronsat ${VERSION} · ${result.spec.name ?? '（未命名）'} · 从 ${result.spec.fromText} 之后`);
  lines.push('');
  if (items.length === 0) {
    lines.push('  一次都没有：完整周期内不存在这样的时刻。');
    return lines.join('\n');
  }
  for (const it of items) {
    lines.push(`  ${formatMoment(it.day, it.hour, it.minute)}（${WEEKDAY_NAMES[it.weekday]}）`);
  }
  if (exhausted) {
    lines.push('');
    lines.push('  只找到这些：一个完整周期内没有更多了。');
  }
  return lines.join('\n');
}

/** `rules` 子命令。 */
export function renderRules() {
  const headers = ['编号', '层', '严重度', '见证', '标题'];
  const rows = RULES.map((r) => [r.code, layerLabel(r.layer), severityLabel(r.severity), r.witness, r.title]);
  const widths = headers.map((h, i) => Math.max(displayWidth(h), ...rows.map((row) => displayWidth(row[i]))) + 2);
  const lines = [`cronsat 规则表（按因果顺序，共 ${RULES.length} 条）`, '='.repeat(64)];
  lines.push(columns(headers, widths));
  lines.push('-'.repeat(64));
  for (const row of rows) lines.push(columns(row, widths));
  return lines.join('\n');
}

export function renderRuleDetail(code) {
  const r = RULE_BY_CODE.get(code);
  if (!r) return null;
  return [
    `${r.code} · ${r.title}`,
    `层：${layerLabel(r.layer)}`,
    `严重度：${severityLabel(r.severity)}`,
    `见证：${r.witness}`,
    '',
    r.detail,
  ].join('\n');
}

/** `compare` 子命令：两份规格的结论与次数差。 */
export function renderComparison(cmp) {
  const label = (r) => (r.spec.name ?? r.spec.expression);
  const occ = (v) => (v === null ? '—' : `${fmtNumber(v)} 次`);
  const rows = [
    ['项目', `改前：${label(cmp.before)}`, `改后：${label(cmp.after)}`],
    ['表达式', JSON.stringify(cmp.before.spec.expression), JSON.stringify(cmp.after.spec.expression)],
    ['方言', cmp.before.spec.dialect, cmp.after.spec.dialect],
    ['结论', verdictLabel(cmp.before.verdict), verdictLabel(cmp.after.verdict)],
    ['400 年次数', occ(cmp.occurrences.before), occ(cmp.occurrences.after)],
    ['首次触发', cmp.firstDay.before ?? '—', cmp.firstDay.after ?? '—'],
    ['新增规则', cmp.added.length === 0 ? '—' : cmp.added.join(' '), ''],
    ['消失规则', cmp.removed.length === 0 ? '—' : cmp.removed.join(' '), ''],
  ];
  const widths = widthsOf(rows);
  const lines = [`cronsat ${VERSION} · 规格对比`, '='.repeat(64)];
  for (const r of rows) lines.push(`  ${columns(r, widths)}`);
  lines.push('');
  lines.push(`方向：${DELTA_LABELS[cmp.delta]}`);
  if (cmp.delta === 'incomparable') {
    lines.push('  有一边的表达式无法解析：没有可比的方向，硬给一个等于编。');
  }
  if (cmp.occurrences.ratio !== null) {
    lines.push(`次数比：${cmp.occurrences.ratio.toFixed(4)}（改后 / 改前）`);
  }
  return lines.join('\n');
}
