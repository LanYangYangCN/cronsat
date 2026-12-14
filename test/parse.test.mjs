import test from 'node:test';
import assert from 'node:assert/strict';
import { parseExpression, FIELD_SPECS } from '../src/parse.mjs';
import { maskValues, countBits } from '../src/bits.mjs';

const values = (parsed, key) => maskValues(parsed.fields[key]);

test('全星号：五个字段都取满', () => {
  const p = parseExpression('* * * * *');
  assert.equal(countBits(p.fields.minute), 60);
  assert.equal(countBits(p.fields.hour), 24);
  assert.equal(countBits(p.fields.dom), 31);
  assert.equal(countBits(p.fields.month), 12);
  assert.equal(countBits(p.fields.dow), 7, '星期是全星号时展开到 0-6，不含 7');
  assert.equal(p.slotsPerDay, 1440);
  assert.equal(p.domRestricted, false);
  assert.equal(p.dowRestricted, false);
  assert.equal(p.usesSeven, false);
});

test('单值 / 区间 / 步长 / 列表', () => {
  assert.deepEqual(values(parseExpression('0 0 * * *'), 'minute'), [0]);
  assert.deepEqual(values(parseExpression('1-5 0 * * *'), 'minute'), [1, 2, 3, 4, 5]);
  assert.deepEqual(values(parseExpression('1-5/2 0 * * *'), 'minute'), [1, 3, 5]);
  assert.deepEqual(values(parseExpression('0,30 0 * * *'), 'minute'), [0, 30]);
  assert.deepEqual(values(parseExpression('*/7 0 * * *'), 'minute'), [0, 7, 14, 21, 28, 35, 42, 49, 56]);
  assert.deepEqual(values(parseExpression('0-59/10 0 * * *'), 'minute'), [0, 10, 20, 30, 40, 50]);
  assert.deepEqual(values(parseExpression('59-59 0 * * *'), 'minute'), [59]);
});

test('月份与星期名（大小写不敏感）', () => {
  assert.deepEqual(values(parseExpression('0 0 * jan *'), 'month'), [1]);
  assert.deepEqual(values(parseExpression('0 0 * DEC *'), 'month'), [12]);
  assert.deepEqual(values(parseExpression('0 0 * * mon-fri'), 'dow'), [1, 2, 3, 4, 5]);
  assert.deepEqual(values(parseExpression('0 0 * * SUN'), 'dow'), [0]);
});

test('星期 7 折叠成 0，并记下「用过 7」', () => {
  const p = parseExpression('0 0 * * 7');
  assert.deepEqual(values(p, 'dow'), [0]);
  assert.equal(p.usesSeven, true);
  const q = parseExpression('0 0 * * 0');
  assert.deepEqual(values(q, 'dow'), [0]);
  assert.equal(q.usesSeven, false, '写 0 不算用过 7');
});

test('0-7 与 0-6 都覆盖整周，但只有前者算「用过 7」', () => {
  const a = parseExpression('0 0 * * 0-7');
  const b = parseExpression('0 0 * * 0-6');
  assert.equal(countBits(a.fields.dow), 7);
  assert.equal(countBits(b.fields.dow), 7);
  assert.equal(a.usesSeven, true);
  assert.equal(b.usesSeven, false);
});

test('受限判定：首字符是星号即视为未受限', () => {
  assert.equal(parseExpression('0 0 */2 * *').domRestricted, false, '*/2 首字符是星号');
  assert.equal(parseExpression('0 0 1-15 * *').domRestricted, true);
  assert.equal(parseExpression('0 0 * * 1-5').dowRestricted, true);
  assert.equal(parseExpression('0 0 * * */2').dowRestricted, false);
});

test('宏展开', () => {
  const daily = parseExpression('@daily');
  assert.equal(daily.macro, '@daily');
  assert.equal(daily.expanded, '0 0 * * *');
  assert.equal(daily.slotsPerDay, 1);
  const hourly = parseExpression('@hourly');
  assert.equal(hourly.expanded, '0 * * * *');
  assert.equal(hourly.slotsPerDay, 24);
  const weekly = parseExpression('@weekly');
  assert.equal(weekly.expanded, '0 0 * * 0');
  assert.equal(weekly.dowRestricted, true);
});

test('@reboot 没有时间语义', () => {
  const p = parseExpression('@reboot');
  assert.equal(p.timeless, true);
  assert.equal(p.fields, null);
  assert.equal(p.slotsPerDay, 0);
});

test('CS001 字段数不是 5', () => {
  assert.throws(() => parseExpression('0 0 * * * *'), (e) => e.code === 'CS001');
  assert.throws(() => parseExpression('0 0 * *'), (e) => e.code === 'CS001');
  assert.throws(() => parseExpression(''), (e) => e.code === 'CS001');
});

test('CS002 无法解析的记号', () => {
  assert.throws(() => parseExpression('0 0 * * xyz'), (e) => e.code === 'CS002');
  assert.throws(() => parseExpression('0 0 * * 1,,2'), (e) => e.code === 'CS002');
  assert.throws(() => parseExpression('0 0 * * 1/2'), (e) => e.code === 'CS002', '单值带步长不接受');
  assert.throws(() => parseExpression('@fortnightly'), (e) => e.code === 'CS002', '未知宏');
});

test('CS003 字段值越界', () => {
  assert.throws(() => parseExpression('60 * * * *'), (e) => e.code === 'CS003');
  assert.throws(() => parseExpression('0 24 * * *'), (e) => e.code === 'CS003');
  assert.throws(() => parseExpression('0 0 0 * *'), (e) => e.code === 'CS003');
  assert.throws(() => parseExpression('0 0 32 * *'), (e) => e.code === 'CS003');
  assert.throws(() => parseExpression('0 0 * 13 *'), (e) => e.code === 'CS003');
  assert.throws(() => parseExpression('0 0 * * 8'), (e) => e.code === 'CS003');
});

test('CS004 步长不是正整数', () => {
  assert.throws(() => parseExpression('*/0 * * * *'), (e) => e.code === 'CS004');
  assert.throws(() => parseExpression('*/-1 * * * *'), (e) => e.code === 'CS004');
  assert.throws(() => parseExpression('*/x * * * *'), (e) => e.code === 'CS002');
});

test('CS005 Quartz 扩展记号', () => {
  for (const text of ['0 0 L * *', '0 0 15W * *', '0 0 * * 5#3', '0 0 ? * *']) {
    assert.throws(() => parseExpression(text), (e) => e.code === 'CS005', text);
  }
});

test('CS010 倒序范围记为空集，不交换端点', () => {
  const p = parseExpression('0 0 5-1 * *');
  assert.deepEqual(p.emptyFields, ['dom']);
  assert.equal(countBits(p.fields.dom), 0);
  assert.equal(p.slotsPerDay, 1, '时分不受影响');
});

test('空项与多余逗号不会被静默吞掉', () => {
  assert.throws(() => parseExpression('0 0 ,1 * *'), (e) => e.code === 'CS002');
  assert.throws(() => parseExpression('0 0 1, * *'), (e) => e.code === 'CS002');
});

test('字段规格表覆盖五个字段且上下界正确', () => {
  assert.deepEqual(FIELD_SPECS.map((f) => f.key), ['minute', 'hour', 'dom', 'month', 'dow']);
  assert.equal(FIELD_SPECS[0].lo, 0);
  assert.equal(FIELD_SPECS[0].hi, 59);
  assert.equal(FIELD_SPECS[2].lo, 1, '日从 1 开始');
  assert.equal(FIELD_SPECS[4].hi, 7, '星期上界是 7（7 是 0 的别名）');
});

test('多个空格也能解析', () => {
  const p = parseExpression('  0   0  *  *  * ');
  assert.equal(p.slotsPerDay, 1);
  assert.equal(p.source, '0   0  *  *  *');
});
