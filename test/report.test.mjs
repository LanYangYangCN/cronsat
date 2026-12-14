import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSpec } from '../src/model.mjs';
import { verify } from '../src/verify.mjs';
import {
  renderComparison,
  renderCounts,
  renderJson,
  renderNext,
  renderReport,
  renderRuleDetail,
  renderRules,
  verdictLabel,
} from '../src/report.mjs';
import { compareSpecs } from '../src/compare.mjs';
import { RULES } from '../src/rules.mjs';
import { displayWidth, columns } from '../src/text.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const load = (f) => parseSpec(JSON.parse(readFileSync(resolve(ROOT, 'examples/specs', `${f}.json`), 'utf8')), f);
const report = (f, opts) => renderReport(verify(load(f), opts));

test('报告头部：表达式、方言、周期、备注都在', () => {
  const text = report('monthly-31');
  assert.match(text, /^cronsat 0\.1\.0 · 每月 31 日$/m);
  assert.match(text, /^  表达式 {6}"0 0 31 \* \*"$/m);
  assert.match(text, /^  方言 {8}vixie/m);
  assert.match(text, /146097 天 = 400 年 = 20871 周/);
  assert.match(text, /^  备注 {8}见证 CS023/m);
});

test('计数行的列对齐由显示宽度算出，不是写死', () => {
  const text = report('monthly-31');
  assert.match(text, /^  触发日 {6}2,800 天$/m);
  assert.match(text, /^  触发次数 {4}2,800 次$/m);
  assert.match(text, /^  每年平均 {4}7\.0000 次$/m);
  assert.match(text, /^  首次触发 {4}2000-01-31（周一）$/m);
  assert.match(text, /^  最长间隔 {4}61 天（2000-03-31 → 2000-05-31）$/m);
});

test('结论行带严重度统计', () => {
  assert.match(report('monthly-31'), /^结论：健全（1 条提示）$/m);
  assert.match(report('leap-day'), /^结论：健全（2 条警告 · 1 条提示）$/m);
  assert.match(report('feb-30'), /^结论：不健全（1 条错误）$/m);
  assert.match(report('reboot'), /^结论：未能证明（1 条提示）$/m);
  assert.match(report('six-field'), /^结论：用法错误（1 条错误）$/m);
});

test('报告体不以退出码行结尾（那是入口的职责）', () => {
  for (const f of ['monthly-31', 'feb-30', 'six-field', 'reboot']) {
    const text = report(f);
    assert.doesNotMatch(text, /退出码 \d+/, `${f} 的报告体里不该出现退出码行`);
    assert.match(text, /边界$|边界\n/, `${f} 的正文最后一段是边界声明`);
  }
});

test('边界声明必须写清不判什么', () => {
  const text = report('daily-midnight');
  assert.match(text, /不判夏令时/);
  assert.match(text, /不判.*守护进程补偿策略/);
});

test('预算不足时报告要说明扫描范围', () => {
  const text = report('feb-30', { budget: 1000 });
  assert.match(text, /前 1000 天，未覆盖完整周期/);
  assert.match(text, /本次只扫了 1000 天/);
  assert.match(text, /^结论：未能证明/m);
});

test('JSON 输出可被解析，且退出码写在对象里', () => {
  const r = verify(load('feb-30'));
  const obj = JSON.parse(renderJson(r));
  assert.equal(obj.tool, 'cronsat');
  assert.equal(obj.verdict, 'unsound');
  assert.equal(obj.exitCode, 1);
  assert.equal(obj.counts.fireDays, 0);
  assert.deepEqual(obj.findings.map((f) => f.code), ['CS020']);
  assert.equal(obj.spec.expression, '0 0 30 2 *');
});

test('JSON 输出里的 Int32Array 已转成数组', () => {
  const obj = JSON.parse(renderJson(verify(load('monthly-31'))));
  assert.ok(Array.isArray(obj.counts.perMonth));
  assert.equal(obj.counts.perMonth.length, 12);
  assert.equal(obj.counts.perMonth[1], 0);
  assert.equal(obj.counts.perYear.length, 400);
});

test('count 报告包含按月与按星期分布', () => {
  const text = renderCounts(verify(load('monthly-31')));
  assert.match(text, /按月分布/);
  assert.match(text, /按星期分布/);
  assert.match(text, /^  2 月\s+0\s+0$/m);
  assert.match(text, /按年分布：最少 7 次（2000 年）· 最多 7 次（2000 年）/);
});

test('next 报告：空结果说清「一次都没有」', () => {
  const r = verify(load('feb-30'));
  const text = renderNext(r, [], true);
  assert.match(text, /一次都没有/);
});

test('next 报告：列出时刻并带星期', () => {
  const r = verify(load('leap-day'));
  const text = renderNext(r, [{ day: 21243, hour: 0, minute: 0, weekday: 2 }], false);
  assert.match(text, /2028-02-29T00:00（周二）/);
});

test('rules 列表覆盖全部规则码', () => {
  const text = renderRules();
  assert.match(text, new RegExp(`共 ${RULES.length} 条`));
  for (const r of RULES) assert.ok(text.includes(r.code), `规则表缺 ${r.code}`);
});

test('rules 详情：已知码给正文，未知码给 null', () => {
  const text = renderRuleDetail('CS020');
  assert.match(text, /CS020 · 日期部分不可满足/);
  assert.match(text, /层：可满足性/);
  assert.match(text, /见证：feb-30/);
  assert.equal(renderRuleDetail('CS999'), null);
});

test('compare 报告：方向、次数比、增删规则', () => {
  const cmp = compareSpecs(load('feb-30'), load('monthly-31'));
  const text = renderComparison(cmp);
  assert.match(text, /^方向：改善$/m);
  assert.match(text, /CS020/, '消失的规则要列出来');
  assert.match(text, /^  400 年次数\s+0 次\s+2,800 次$/m);

  const ratio = renderComparison(compareSpecs(load('daily-midnight'), load('every-minute')));
  assert.match(ratio, /次数比：1440\.0000/);
});

test('verdictLabel 覆盖四个结论', () => {
  assert.equal(verdictLabel('sound'), '健全');
  assert.equal(verdictLabel('unsound'), '不健全');
  assert.equal(verdictLabel('unproven'), '未能证明');
  assert.equal(verdictLabel('usage'), '用法错误');
});

test('中文列宽按显示宽度算，混排不串列', () => {
  const a = columns(['中', 'b'], [2, 2]);
  const b = columns(['a', 'bb'], [2, 2]);
  assert.equal(a, '中  b');
  assert.equal(b, 'a   bb');
  assert.equal(
    displayWidth(a.slice(0, a.length - 1)),
    displayWidth(b.slice(0, b.length - 2)),
    '第二列的起始显示列必须相同',
  );
  assert.equal(displayWidth('中'), 2);
  assert.equal(displayWidth('abc'), 3);
});

// 跨行一致性（铁律 104）：同一份报告里两句话互相否定是最难发现的一类错误。
// 初版头部的「方言 vixie（日与星期同时受限时取并集）」在 `0 0 31 * *` 上
// 与下一行「日期读法 交集」直接对打 —— 两句都「对」，合起来是错的。
test('方言行与日期读法行不得互相否定', () => {
  const cases = [
    { expr: '0 0 31 * *', dialect: 'vixie', shape: 'dom', mode: '交集' },
    { expr: '0 0 * * 5', dialect: 'and', shape: 'dow', mode: '交集' },
    { expr: '0 0 13 * 5', dialect: 'vixie', shape: 'both', mode: '并集' },
    { expr: '0 0 13 * 5', dialect: 'and', shape: 'both', mode: '交集' },
    { expr: '0 0 * * *', dialect: 'vixie', shape: 'none', mode: '不限' },
  ];
  for (const c of cases) {
    const spec = { expression: c.expr, dialect: c.dialect };
    const text = renderReport(verify(spec));
    const dialectLine = text.split('\n').find((l) => l.includes('方言')) ?? '';
    const modeLine = text.split('\n').find((l) => l.includes('日期读法')) ?? '';

    // 读法行必须点到实际形态，不能只说「交集」而不说跟谁交。
    assert.ok(modeLine.includes(c.mode), `${c.expr} 的读法行应含「${c.mode}」：${modeLine}`);

    // 方言行只有在两个字段都受限时才允许写出「取并集 / 取交集」这条规则。
    const statesRule = /取[并交]集/.test(dialectLine);
    assert.equal(
      statesRule,
      c.shape === 'both',
      `${c.expr} 形态=${c.shape}，方言行${statesRule ? '不该' : '应当'}写出规则：${dialectLine}`,
    );

    // 真写出规则时，规则里的「并/交」必须与读法行的「并/交」一致。
    if (statesRule) {
      const ruleWord = /取(并|交)集/.exec(dialectLine)[1];
      const modeWord = /并集|交集/.exec(modeLine)[0][0];
      assert.equal(ruleWord, modeWord, `${c.expr}：方言行说取${ruleWord}集，读法行却是${modeWord}集`);
    }
  }
});
