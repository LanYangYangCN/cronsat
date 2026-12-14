import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSpec } from '../src/model.mjs';
import { verify } from '../src/verify.mjs';
import { RULES } from '../src/rules.mjs';
import { CYCLE_DAYS } from '../src/civil.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function load(file) {
  return parseSpec(JSON.parse(readFileSync(resolve(ROOT, 'examples', 'specs', `${file}.json`), 'utf8')), file);
}

function run(file, opts = {}) {
  return verify(load(file), opts);
}

const codes = (r) => r.findings.map((f) => f.code);

/** 每个夹具的期望结论 —— 这张表就是「实现承诺了什么」的清单。 */
const EXPECTED = [
  ['daily-midnight', 'sound'],
  ['office-hours', 'sound'],
  ['dom-step', 'sound'],
  ['monthly-31', 'sound'],
  ['leap-day', 'sound'],
  ['every-minute', 'sound'],
  ['step-7-minutes', 'sound'],
  ['dom-dow-vixie', 'sound'],
  ['dow-seven', 'sound'],
  ['macro-daily', 'sound'],
  ['feb-30', 'unsound'],
  ['reversed-range', 'unsound'],
  ['dom-dow-unspecified', 'unsound'],
  ['reboot', 'unproven'],
  ['low-budget', 'unproven'],
  ['six-field', 'usage'],
  ['quartz-last', 'usage'],
  ['bad-minute', 'usage'],
  ['step-zero', 'usage'],
  ['garbage-token', 'usage'],
];

for (const [file, verdict] of EXPECTED) {
  test(`夹具 ${file} 的结论是 ${verdict}`, () => {
    const r = run(file);
    assert.equal(r.verdict, verdict, `${file}：实际 ${r.verdict}，规则 ${codes(r).join(',')}`);
  });
}

test('每条规则的 witness 都能真的触发它（永不触发的规则比没有更糟）', () => {
  for (const rule of RULES) {
    assert.ok(rule.witness && !rule.witness.startsWith('mutation:'), `${rule.code} 的 witness 不是夹具名`);
    const r = run(rule.witness);
    assert.ok(
      codes(r).includes(rule.code),
      `${rule.code} 的见证夹具 ${rule.witness} 没有产生这个码（实际 ${codes(r).join(',')}）`,
    );
  }
});

test('2 月 30 日：完整枚举 0 次 → CS020，且计数是精确的 0', () => {
  const r = run('feb-30');
  assert.deepEqual(codes(r), ['CS020']);
  assert.equal(r.scan.fireDays, 0);
  assert.equal(r.scan.complete, true);
  assert.equal(r.scan.daysScanned, CYCLE_DAYS);
  assert.equal(r.findings[0].severity, 'error');
});

test('一个原因只发一条规则：倒序范围报 CS010，不再重复报 CS020', () => {
  const r = run('reversed-range');
  assert.deepEqual(codes(r), ['CS010']);
  assert.equal(r.verdict, 'unsound');
  assert.equal(r.scan.fireDays, 0);
});

test('闰日：CS021 与 CS022 同时成立，但结论仍是健全', () => {
  const r = run('leap-day');
  assert.deepEqual(codes(r), ['CS021', 'CS022', 'CS023']);
  assert.equal(r.verdict, 'sound', '警告不改变结论：它是可满足的');
  assert.equal(r.scan.fireDays, 97);
  assert.equal(r.scan.leapDayOnly, true);
});

test('每月 31 日：CS023 指出 5 个空月份', () => {
  const r = run('monthly-31');
  const f = r.findings.find((x) => x.code === 'CS023');
  assert.ok(f, '必须报 CS023');
  assert.match(f.message, /5 个月/);
  assert.match(f.message, /2 月、4 月、6 月、9 月、11 月/);
});

test('未声明方言 → CS030（错误）；声明 vixie → CS033（提示）', () => {
  const a = run('dom-dow-unspecified');
  assert.deepEqual(codes(a), ['CS030']);
  assert.equal(a.verdict, 'unsound');
  // 未声明时**主读法取并集**：这是产品决定，不是实现细节。
  // 只断言「a 与 b 次数相同」不够 —— 两边同时错成 688 时那句话照样绿。
  assert.equal(a.scan.fireDays, 24983, '未声明时按并集给次数');
  const f = a.findings[0];
  assert.ok(f.evidence.some((e) => e.includes('24983')), '必须印出并集次数');
  assert.ok(f.evidence.some((e) => e.includes('688')), '必须印出交集次数');
  assert.ok(f.evidence.some((e) => e.includes('36.31')), '必须印出差多少倍');

  const b = run('dom-dow-vixie');
  assert.deepEqual(codes(b), ['CS033']);
  assert.equal(b.verdict, 'sound');
  assert.equal(b.scan.fireDays, 24983, '按声明的读法给次数');
});

test('同一段文本，只因方言声明不同，结论相反', () => {
  const a = run('dom-dow-unspecified');
  const b = run('dom-dow-vixie');
  assert.equal(a.spec.expression, b.spec.expression, '前提：表达式逐字节相同');
  assert.notEqual(a.verdict, b.verdict, '结论必须不同');
  assert.equal(a.scan.fireDays, b.scan.fireDays, '次数相同 —— 变的只是「能不能保证」');
});

test('预算不足：CS040 且不报 CS020', () => {
  const r = run('low-budget');
  assert.deepEqual(codes(r), ['CS040']);
  assert.equal(r.verdict, 'unproven');
  assert.equal(r.scan.complete, false);
  assert.equal(r.scan.daysScanned, 1000);
});

test('--budget 覆盖夹具里的预算', () => {
  const r = run('feb-30', { budget: 1000 });
  assert.equal(r.verdict, 'unproven');
  assert.deepEqual(codes(r), ['CS040']);
  const full = run('feb-30', { budget: CYCLE_DAYS });
  assert.equal(full.verdict, 'unsound');
});

test('@reboot 只能弃权', () => {
  const r = run('reboot');
  assert.deepEqual(codes(r), ['CS006']);
  assert.equal(r.verdict, 'unproven');
  assert.equal(r.scan, null);
});

test('解析错误是「用法错误」，不是「不健全」', () => {
  for (const file of ['six-field', 'quartz-last', 'bad-minute', 'step-zero', 'garbage-token']) {
    const r = run(file);
    assert.equal(r.verdict, 'usage', file);
    assert.equal(r.findings.length, 1, file);
    assert.equal(r.findings[0].severity, 'error', file);
    assert.equal(r.scan, null, file);
  }
});

test('干净的表达式没有任何发现', () => {
  const r = run('daily-midnight');
  assert.deepEqual(r.findings, []);
  assert.equal(r.verdict, 'sound');
  assert.equal(r.scan.occurrences, 146097);
});

test('CS034 只在步长不均匀时出现，且带上间隔数组', () => {
  const r = run('step-7-minutes');
  assert.deepEqual(codes(r), ['CS034']);
  const f = r.findings[0];
  assert.ok(f.evidence.some((e) => e.includes('7,7,7,7,7,7,7,7,4')), '必须印出环上间隔');
  assert.equal(r.scan.slotsPerDay, 216);
});
