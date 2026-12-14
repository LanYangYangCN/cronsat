#!/usr/bin/env node
// 夹具生成器。
//
// 为什么用生成器而不是手写 20 个 JSON：夹具是**证据**，每条规则都必须有一条能触发它的夹具
// （rules.mjs 的 witness 字段）。手写时删一个文件、改一个表达式都不会有人发现；
// 生成器把「夹具清单」和「规则清单」放在同一张表里，缺一条就少一行，看得见。
//
// 幂等：同样的输入永远写出逐字节相同的文件（stress 会在 mkdtemp 副本里重跑并比对 sha256）。

import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(HERE, 'specs');

/** 每条的 `note` 就是它存在的理由：为了让哪条规则能被实跑触发。 */
const FIXTURES = [
  { file: 'daily-midnight', name: '每日零点', expression: '0 0 * * *', dialect: 'vixie', note: '基线：每天都触发' },
  { file: 'office-hours', name: '工作日九点', expression: '0 9 * * 1-5', dialect: 'vixie', note: '基线：只受星期约束' },
  { file: 'dom-step', name: '每十天', expression: '0 0 */10 * *', dialect: 'vixie', note: '基线：日字段带步长' },
  { file: 'monthly-31', name: '每月 31 日', expression: '0 0 31 * *', dialect: 'vixie', note: '见证 CS023：读起来像每月最后一天' },
  { file: 'feb-30', name: '二月三十日', expression: '0 0 30 2 *', dialect: 'vixie', note: '见证 CS020：这个日历里不存在这一天' },
  { file: 'leap-day', name: '闰日', expression: '0 0 29 2 *', dialect: 'vixie', note: '见证 CS021 / CS022：四年一次，不是一年一次' },
  { file: 'every-minute', name: '每分钟', expression: '* * * * *', dialect: 'vixie', note: '见证 CS024：一天 1440 次' },
  { file: 'step-7-minutes', name: '每七分钟', expression: '*/7 * * * *', dialect: 'vixie', note: '见证 CS034：最后一跳只有 4 分钟' },
  { file: 'reversed-range', name: '倒序范围', expression: '0 0 5-1 * *', dialect: 'vixie', note: '见证 CS010：集合为空' },
  { file: 'dom-dow-unspecified', name: '十三号或星期五（未声明方言）', expression: '0 0 13 * 5', note: '见证 CS030：不声明方言就没有唯一答案' },
  { file: 'dom-dow-vixie', name: '十三号或星期五（声明 vixie）', expression: '0 0 13 * 5', dialect: 'vixie', note: '见证 CS033：另一种读法差 36 倍' },
  { file: 'dow-seven', name: '星期字段用 7', expression: '0 0 * * 7', dialect: 'vixie', note: '见证 CS031：0 与 7 都是周日' },
  { file: 'macro-daily', name: '宏 @daily', expression: '@daily', dialect: 'vixie', note: '见证 CS032：宏要展开给人看' },
  { file: 'reboot', name: '宏 @reboot', expression: '@reboot', dialect: 'vixie', note: '见证 CS006：没有时间语义' },
  { file: 'six-field', name: '六字段', expression: '0 0 * * * *', dialect: 'vixie', note: '见证 CS001：第 6 段是命令，不是秒' },
  { file: 'quartz-last', name: 'Quartz 的 L', expression: '0 0 L * *', dialect: 'vixie', note: '见证 CS005：Vixie 不认 L' },
  { file: 'bad-minute', name: '分钟越界', expression: '60 * * * *', dialect: 'vixie', note: '见证 CS003：60 不是合法的分钟' },
  { file: 'step-zero', name: '步长为零', expression: '*/0 * * * *', dialect: 'vixie', note: '见证 CS004：除以 0 没有定义' },
  { file: 'garbage-token', name: '无法解析的记号', expression: '0 0 * * xyz', dialect: 'vixie', note: '见证 CS002：xyz 不是星期名' },
  { file: 'low-budget', name: '预算不足', expression: '0 0 30 2 *', dialect: 'vixie', budget: 1000, note: '见证 CS040：扫 1000 天没找到不等于不存在' },
];

mkdirSync(OUT, { recursive: true });
let n = 0;
for (const f of FIXTURES) {
  const spec = { name: f.name, expression: f.expression };
  if (f.dialect !== undefined) spec.dialect = f.dialect;
  if (f.budget !== undefined) spec.budget = f.budget;
  spec.note = f.note;
  writeFileSync(join(OUT, `${f.file}.json`), `${JSON.stringify(spec, null, 2)}\n`, 'utf8');
  n += 1;
}
process.stdout.write(`写出 ${n} 个夹具到 examples/specs/\n`);
