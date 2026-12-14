// cronsat · L3 模块：判定与归因
// import：rules / parse / days / occurrences / dialect / slots / model / civil（L0-L2）
//
// 这里是唯一决定「结论」的地方。规则不在这里定义（在 rules.mjs），次数不在这里算
// （在 occurrences.mjs）—— 本模块只做一件事：把已经算出来的事实**归到具体规则上**，
// 再按严重度压出一个结论。
//
// 一条纪律：同一个事实只发一条规则。倒序范围造成的空集，报 CS010（原因），
// 不再额外报 CS020（结果）—— 两句话描述同一个问题，会让人以为有两处错。

import { RULE_BY_CODE } from './rules.mjs';
import { parseExpression } from './parse.mjs';
import { resolveMode } from './days.mjs';
import { scanCycle } from './occurrences.mjs';
import { divergence } from './dialect.mjs';
import { stepGaps } from './slots.mjs';
import { budgetIsComplete } from './model.mjs';
import { ExpressionError } from './errors.mjs';
import { formatDayWithWeekday, MONTH_NAMES, CYCLE_DAYS, CYCLE_START_DAY } from './civil.mjs';

function finding(code, { severity = null, message, evidence = [] } = {}) {
  const rule = RULE_BY_CODE.get(code);
  if (!rule) throw new Error(`未注册的规则码 ${code}`);
  return {
    code,
    layer: rule.layer,
    severity: severity ?? rule.severity,
    title: rule.title,
    message,
    evidence,
  };
}

function maskOf(parsed, key) {
  const out = [];
  for (let i = 0; i < parsed.fields[key].length; i += 1) if (parsed.fields[key][i] === 1) out.push(i);
  return out;
}

function pctOf(a, b) {
  if (b === 0) return '—';
  return `${((a / b) * 100).toFixed(2)}%`;
}

/**
 * 审计一份规格。
 * @param {object} spec 归一化后的规格（model.parseSpec 的返回值）
 * @param {{budget?: number}} opts
 */
export function verify(spec, opts = {}) {
  const budget = opts.budget ?? spec.budget;

  let parsed;
  try {
    parsed = parseExpression(spec.expression);
  } catch (e) {
    if (!(e instanceof ExpressionError)) throw e;
    // 解析失败不是「不健全」，是「输入不合法」：结论 usage、退出码 2。
    const f = finding(e.code, {
      message: e.message,
      evidence: e.field ? [`字段：${e.field}`] : [],
    });
    return {
      spec,
      parsed: null,
      mode: null,
      scan: null,
      divergence: null,
      findings: [f],
      verdict: 'usage',
      budget,
      partial: false,
    };
  }

  const findings = [];

  if (parsed.timeless) {
    findings.push(
      finding('CS006', {
        message: '表达式是 @reboot：触发时刻由守护进程启动决定，与日历无关',
        evidence: ['任何「一年多少次」的数字对它都不成立，本工具拒绝给一个'],
      }),
    );
    return {
      spec,
      parsed,
      mode: null,
      scan: null,
      divergence: null,
      findings,
      verdict: 'unproven',
      budget,
      partial: false,
    };
  }

  const mode = resolveMode(parsed, spec.dialect);
  const scan = scanCycle(parsed, mode, { limit: budget });
  const div = divergence(parsed);

  // ── 集合层：空字段 ────────────────────────────────────────────────────────
  if (parsed.emptyFields.length > 0) {
    const names = parsed.emptyFields.map((k) => ({
      minute: '分钟字段', hour: '小时字段', dom: '日字段', month: '月字段', dow: '星期字段',
    }[k]));
    findings.push(
      finding('CS010', {
        message: `${names.join('、')}是空集（起 > 止），本工具按集合语义处理`,
        evidence: [
          `该读法下实际触发：${scan.occurrences} 次 / ${scan.complete ? '400 年' : `${scan.daysScanned} 天`}`,
          '不交换端点：交换等于替你猜意图',
        ],
      }),
    );
  }

  // ── 可满足性层 ────────────────────────────────────────────────────────────
  if (scan.fireDays === 0 && scan.complete && parsed.emptyFields.length === 0) {
    findings.push(
      finding('CS020', {
        message: `完整枚举 ${CYCLE_DAYS} 天（400 年）后一次都不触发`,
        evidence: [
          '这不是「最近没跑」：这个日历里不存在这样的日子',
          `从 ${formatDayWithWeekday(CYCLE_START_DAY)} 起，共 ${CYCLE_DAYS} 天`,
        ],
      }),
    );
  }

  if (scan.leapDayOnly === true) {
    findings.push(
      finding('CS021', {
        message: `触发日全部是 2 月 29 日：${scan.fireDays} 次 / 400 年`,
        evidence: [
          '看起来「每年一次」，实际每 4 年一次；2100 这类世纪非闰年会整年缺席',
          `精确频率：${scan.fireDays} / 400 = ${(scan.fireDays / 400).toFixed(4)} 次/年`,
        ],
      }),
    );
  }

  if (scan.complete && scan.occurrences > 0 && scan.occurrences < 400) {
    findings.push(
      finding('CS022', {
        message: `400 年只触发 ${scan.occurrences} 次，低于每年 1 次`,
        evidence: [`等价于每 ${(400 / scan.occurrences).toFixed(2)} 年一次`],
      }),
    );
  }

  if (scan.fireDays > 0) {
    const empty = [];
    for (let i = 0; i < 12; i += 1) if (scan.perMonth[i] === 0) empty.push(MONTH_NAMES[i]);
    if (empty.length > 0) {
      findings.push(
        finding('CS023', {
          message: `有 ${empty.length} 个月一次都不触发：${empty.join('、')}`,
          evidence: [
            `按月分布：${Array.from(scan.perMonth).join(' / ')}（1 月 … 12 月，单位：天）`,
          ],
        }),
      );
    }
  }

  if (scan.slotsPerDay > 288) {
    findings.push(
      finding('CS024', {
        message: `一天触发 ${scan.slotsPerDay} 次（每 ${(1440 / scan.slotsPerDay).toFixed(2)} 分钟一次）`,
        evidence: [`400 年合计 ${scan.occurrences} 次`],
      }),
    );
  }

  // ── 方言层 ────────────────────────────────────────────────────────────────
  if (parsed.domRestricted && parsed.dowRestricted) {
    if (spec.dialect === 'unspecified') {
      findings.push(
        finding('CS030', {
          message: '日字段与星期字段都受限，而规格没有声明方言',
          evidence: [
            `并集读法：${div.orOccurrences} 次 / 400 年`,
            `交集读法：${div.andOccurrences} 次 / 400 年`,
            div.ratio === null ? '交集读法永不触发' : `相差 ${div.ratio.toFixed(2)} 倍`,
            `第一次分歧：${div.firstDiffer === null ? '无' : formatDayWithWeekday(div.firstDiffer)}`,
          ],
        }),
      );
    } else if (div.ratio !== null && div.ratio >= 2) {
      findings.push(
        finding('CS033', {
          message: `按 ${spec.dialect} 读法 ${div[spec.dialect === 'and' ? 'andOccurrences' : 'orOccurrences']} 次，另一种读法 ${div[spec.dialect === 'and' ? 'orOccurrences' : 'andOccurrences']} 次`,
          evidence: [
            `相差 ${div.ratio.toFixed(2)} 倍（交集读法占并集读法的 ${pctOf(div.andOccurrences, div.orOccurrences)}）`,
            `第一次分歧：${div.firstDiffer === null ? '无' : formatDayWithWeekday(div.firstDiffer)}`,
            '这段文本被复制到另一个系统时，出事的概率与这个倍数同阶',
          ],
        }),
      );
    }
  }

  if (parsed.usesSeven) {
    findings.push(
      finding('CS031', {
        message: '星期字段用了 7（Vixie 允许 0 与 7 都表示周日）',
        evidence: [
          '`1-7` 是周一到周日共 7 天；`1-6` 只有 6 天 —— 少一个数字，少一天',
          `归一化后的星期集合：${maskOf(parsed, 'dow').join(',')}`,
        ],
      }),
    );
  }

  if (parsed.macro && parsed.expanded) {
    findings.push(
      finding('CS032', {
        message: `宏 ${parsed.macro} 按 ${JSON.stringify(parsed.expanded)} 计算`,
        evidence: ['宏不是 POSIX 标准，各家展开可能不同；本工具只对印出来的这个展开负责'],
      }),
    );
  }

  if (scan.fireDays > 0) {
    const gaps = stepGaps(parsed);
    for (const g of gaps) {
      const label = g.field === 'minute' ? '分钟' : '小时';
      findings.push(
        finding('CS034', {
          message: `${label}字段的间隔不均匀：${g.distinct.join(' 与 ')} 交替`,
          evidence: [
            `取值：${g.values.join(',')}`,
            `环上间隔：${g.gaps.join(',')}`,
            `于是每${label === '分钟' ? '小时' : '天'} ${g.perCycle} 次，不是「等距」的直觉值`,
          ],
        }),
      );
    }
  }

  // ── 证据层：预算 ──────────────────────────────────────────────────────────
  if (!budgetIsComplete(budget) && scan.fireDays === 0) {
    findings.push(
      finding('CS040', {
        message: `预算 ${budget} 天 < 一个完整周期 ${CYCLE_DAYS} 天，扫完没找到不等于不存在`,
        evidence: [
          '「没找到」不是「不存在」：这一段里没有，下一段可能有',
          '要看完整结论，去掉 --budget 或把它设到 146097 以上',
        ],
      }),
    );
  }

  // ── 压结论 ────────────────────────────────────────────────────────────────
  let verdict = 'sound';
  if (findings.some((f) => f.severity === 'error')) verdict = 'unsound';
  else if (findings.some((f) => f.code === 'CS040')) verdict = 'unproven';

  return {
    spec,
    parsed,
    mode,
    scan,
    divergence: div,
    findings,
    verdict,
    budget,
    partial: !scan.complete,
  };
}
