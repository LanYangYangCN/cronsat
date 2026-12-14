#!/usr/bin/env node
// 离线演示：七个场景，每个都带断言。
//
// 为什么 demo 要带断言：README 里的示例输出一旦和实现脱节，读者会以为工具坏了。
// 这里的每条断言都对应 README 里印出来的一行，跑不通就是文档要改或者实现错了。
// 全部数字都是算出来的，不是抄的 —— 抄的数字改一次代码就再也对不上。
//
// 运行：npm run demo（零网络、零依赖、不读系统时钟）

import assert from 'node:assert/strict';
import {
  CYCLE_DAYS,
  CYCLE_START_DAY,
  cycleTheorem,
  formatDay,
  formatDayWithWeekday,
  weekdayOf,
  parseSpec,
  parseExpression,
  resolveMode,
  scanCycle,
  divergence,
  verify,
  compareSpecs,
  nextOccurrences,
  stepGaps,
  exitCodeForVerdict,
  VERDICT_LABELS,
  renderReport,
} from '../src/index.mjs';

let checks = 0;
const seen = [];
function check(label, fn) {
  fn();
  checks += 1;
  seen.push(label);
}
function head(n, title) {
  process.stdout.write(`\n${n}. ${title}\n${'-'.repeat(64)}\n`);
}
const spec = (o) => parseSpec(o);
const scanOf = (expr, dialect = 'vixie') => {
  const p = parseExpression(expr);
  return scanCycle(p, resolveMode(p, dialect), {});
};

// ── 1. 周期定理：为什么「扫一遍」等于「证明」 ────────────────────────────────
head(1, '周期定理：400 年 = 146097 天 = 20871 周，整除');
const th = cycleTheorem();
process.stdout.write(`   ${th.days} 天 / ${th.weeks} 周，整除=${th.dividesEvenly}，星期回到起点=${th.weekdayReturns}\n`);
process.stdout.write(`   起点 ${formatDayWithWeekday(CYCLE_START_DAY)}\n`);
check('146097 是整数周', () => assert.equal(th.weeks, 20871));
check('星期在 400 年后复原', () => assert.equal(th.weekdayReturns, true));
check('2000-01-01 是周六', () => assert.equal(weekdayOf(CYCLE_START_DAY), 6));
// 只验证数字不够，要验证它**意味着什么**：(月, 日, 星期) 在 400 年后逐日复原。
check('(月,日,星期) 逐日以 400 年为周期复原', () => {
  for (const i of [0, 1, 59, 365, 10000, 146096]) {
    const a = formatDayWithWeekday(CYCLE_START_DAY + i);
    const b = formatDayWithWeekday(CYCLE_START_DAY + i + CYCLE_DAYS);
    assert.equal(a.slice(5), b.slice(5), `第 ${i} 天`);
  }
});

// ── 2. 永不触发：不是「最近没跑」，是这个日历里没有这样的日子 ──────────────
head(2, '永不触发：0 0 30 2 *（2 月 30 日）');
const feb30 = verify(spec({ expression: '0 0 30 2 *', dialect: 'vixie' }));
process.stdout.write(`   结论：${VERDICT_LABELS[feb30.verdict]}，退出码 ${exitCodeForVerdict(feb30.verdict)}\n`);
process.stdout.write(`   触发日：${feb30.scan.fireDays} 次 / ${feb30.scan.daysScanned} 天\n`);
process.stdout.write(`   规则：${feb30.findings.map((f) => f.code).join('、')}\n`);
check('完整枚举后 0 次', () => assert.equal(feb30.scan.fireDays, 0));
check('扫的是完整周期', () => assert.equal(feb30.scan.complete, true));
check('结论是不健全', () => assert.equal(feb30.verdict, 'unsound'));
check('退出码 1', () => assert.equal(exitCodeForVerdict(feb30.verdict), 1));
check('报 CS020', () => assert.deepEqual(feb30.findings.map((f) => f.code), ['CS020']));

// ── 3. 每月 31 日：5 个月整月静默，最长间隔 61 天 ───────────────────────────
head(3, '每月 31 日：0 0 31 * *');
const m31 = verify(spec({ expression: '0 0 31 * *', dialect: 'vixie' }));
process.stdout.write(`   400 年触发 ${m31.scan.fireDays} 天；首次 ${formatDay(m31.scan.firstDay)}\n`);
process.stdout.write(`   最长间隔 ${m31.scan.maxGap} 天（${formatDay(m31.scan.maxGapFrom)} → ${formatDay(m31.scan.maxGapTo)}）\n`);
process.stdout.write(`   按月分布：${Array.from(m31.scan.perMonth).join(' / ')}\n`);
check('400 年 2800 天', () => assert.equal(m31.scan.fireDays, 2800));
check('最长间隔 61 天', () => assert.equal(m31.scan.maxGap, 61));
check('5 个月为空', () => assert.equal(Array.from(m31.scan.perMonth).filter((n) => n === 0).length, 5));
check('仍是健全（可满足）', () => assert.equal(m31.verdict, 'sound'));

// ── 4. 方言分歧：同一段文本，两种读法差 36 倍 ───────────────────────────────
head(4, '方言分歧：0 0 13 * 5（十三号或星期五？）');
const p13 = parseExpression('0 0 13 * 5');
const div = divergence(p13);
const orDays = scanCycle(p13, 'or', {}).fireDays;
const andDays = scanCycle(p13, 'and', {}).fireDays;
process.stdout.write(`   并集读法：${orDays} 次 / 400 年\n`);
process.stdout.write(`   交集读法：${andDays} 次 / 400 年\n`);
process.stdout.write(`   相差 ${div.ratio.toFixed(2)} 倍；第一次分歧 ${formatDayWithWeekday(div.firstDiffer)}\n`);
check('并集 24983 次', () => assert.equal(orDays, 24983));
check('交集 688 次', () => assert.equal(andDays, 688));
check('相差 36.31 倍', () => assert.equal(div.ratio.toFixed(2), '36.31'));
check('第一次分歧是 2000-01-07（周五）', () => assert.equal(formatDay(div.firstDiffer), '2000-01-07'));
// 未声明方言必须报错，声明了才给提示 —— 同一段文本两个结论。
check('未声明 → unsound（CS030）', () => {
  const r = verify(spec({ expression: '0 0 13 * 5', dialect: 'unspecified' }));
  assert.equal(r.verdict, 'unsound');
  assert.deepEqual(r.findings.map((f) => f.code), ['CS030']);
});
check('声明 vixie → sound（CS033）', () => {
  const r = verify(spec({ expression: '0 0 13 * 5', dialect: 'vixie' }));
  assert.equal(r.verdict, 'sound');
  assert.deepEqual(r.findings.map((f) => f.code), ['CS033']);
});

// ── 5. 预算不足：「没找到」不是「不存在」 ───────────────────────────────────
head(5, '预算不足：--budget 1000');
const partial = verify(spec({ expression: '0 0 30 2 *', dialect: 'vixie' }), { budget: 1000 });
process.stdout.write(`   结论：${VERDICT_LABELS[partial.verdict]}，退出码 ${exitCodeForVerdict(partial.verdict)}\n`);
process.stdout.write(`   扫描 ${partial.scan.daysScanned} 天，触发 ${partial.scan.fireDays} 次，complete=${partial.scan.complete}\n`);
check('降级为未能证明', () => assert.equal(partial.verdict, 'unproven'));
check('退出码 3（不是 0 也不是 1）', () => assert.equal(exitCodeForVerdict(partial.verdict), 3));
check('报 CS040 而不是 CS020', () => assert.deepEqual(partial.findings.map((f) => f.code), ['CS040']));

// ── 6. @reboot：没有时间语义就弃权，不编一个数字 ────────────────────────────
head(6, '@reboot');
const reboot = verify(spec({ expression: '@reboot', dialect: 'vixie' }));
process.stdout.write(`   结论：${VERDICT_LABELS[reboot.verdict]}，退出码 ${exitCodeForVerdict(reboot.verdict)}\n`);
process.stdout.write(`   规则：${reboot.findings.map((f) => f.code).join('、')}；scan=${reboot.scan}\n`);
check('无时间语义 → unproven', () => assert.equal(reboot.verdict, 'unproven'));
check('不给任何计数（scan 为 null）', () => assert.equal(reboot.scan, null));
check('报 CS006', () => assert.deepEqual(reboot.findings.map((f) => f.code), ['CS006']));

// ── 7. next：闰日跨过 2100 这个世纪非闰年 ───────────────────────────────────
head(7, 'next：闰日的下几次（跨 2100）');
const leapSpec = spec({ expression: '0 0 29 2 *', dialect: 'vixie', from: '2096-03-01T00:00' });
const leapParsed = parseExpression(leapSpec.expression);
const nxt = nextOccurrences(leapParsed, 'and', leapSpec.from, 3);
for (const it of nxt.items) process.stdout.write(`   ${formatDayWithWeekday(it.day)}T${String(it.hour).padStart(2, '0')}:${String(it.minute).padStart(2, '0')}\n`);
check('2096 之后的下一次是 2104（跳过 2100）', () => assert.equal(formatDay(nxt.items[0].day), '2104-02-29'));
check('严格大于起点', () => assert.ok(nxt.items[0].day > leapSpec.from.day));

// ── 8. 步长不均匀：`*/7` 不是「每 7 分钟一次」 ──────────────────────────────
head(8, '步长不均匀：*/7 * * * *');
const step7 = parseExpression('*/7 * * * *');
const gaps = stepGaps(step7);
process.stdout.write(`   一天 ${scanCycle(step7, 'and', {}).slotsPerDay} 次；环上间隔 ${gaps[0].gaps.join(',')}\n`);
check('每天 216 次', () => assert.equal(scanCycle(step7, 'and', {}).slotsPerDay, 216));
check('环上最后一跳只有 4 分钟', () => assert.equal(gaps[0].gaps.at(-1), 4));
check('间隔集合是 {4,7}', () => assert.deepEqual(gaps[0].distinct, [4, 7]));

// ── 9. compare：把「修好了」和「改坏了」分开 ────────────────────────────────
head(9, 'compare：永不触发 → 每月 31 日');
const cmp = compareSpecs(
  spec({ expression: '0 0 30 2 *', dialect: 'vixie' }),
  spec({ expression: '0 0 31 * *', dialect: 'vixie' }),
);
process.stdout.write(`   方向：${cmp.delta}；次数比：${cmp.occurrences.ratio}\n`);
process.stdout.write(`   改前 ${cmp.before.verdict} → 改后 ${cmp.after.verdict}\n`);
check('判定为改善', () => assert.equal(cmp.delta, 'resolved'));
check('次数比无定义（改前是 0 次）', () => assert.equal(cmp.occurrences.ratio, null));

// ── 10. 报告里不得出现互相否定的两句话 ──────────────────────────────────────
head(10, '跨行一致性：方言行与读法行');
const text = renderReport(verify(spec({ expression: '0 0 31 * *', dialect: 'vixie' })));
const dialectLine = text.split('\n').find((l) => l.includes('方言'));
const modeLine = text.split('\n').find((l) => l.includes('日期读法'));
process.stdout.write(`   ${dialectLine.trim()}\n   ${modeLine.trim()}\n`);
check('方言行不写「取并集」（本例只有一个字段受限）', () => assert.ok(!dialectLine.includes('取并集')));
check('读法行说明是哪个字段受限', () => assert.ok(modeLine.includes('只有日字段受限')));

process.stdout.write(`\n${'='.repeat(64)}\n`);
process.stdout.write(`10 个场景，${checks} 项断言全部通过。\n`);
process.stdout.write(`（全部数字由本次运行算出：${CYCLE_DAYS} 天周期，起点 ${formatDay(CYCLE_START_DAY)}）\n`);
