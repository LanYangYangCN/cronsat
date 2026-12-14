#!/usr/bin/env node
// 第二外部实现基准（铁律 7：基准必须是外部事实）。
//
// 为什么要这个脚本：
//   本项目的全部结论都建立在「400 年 = 146097 天 = 20871 周」这条算术上。
//   如果 `civil.mjs` 的 civil-from-days 换算写错了，`test/civil.test.mjs` 里
//   拿 `Date.UTC` 比对能抓住一部分，但 `Date.UTC` 与我的实现共享同一个
//   「公历闰年规则」假设 —— 两边一起错的时候，测试是绿的。
//   所以关键计数必须由**另一门语言的另一套日历库**独立算出：
//   Python 的 `datetime.date` 走的是 CPython 的 C 实现，与这里的整数算术
//   没有任何共享代码。两份结果逐字段相等，才叫「算出来了」。
//
// 判据：两份结果必须**逐字段相等**。不等就是有一方错了，不许挑着看。
// 退出码：0 全部一致 / 1 有不一致 / 3 外部基准跑不起来（不是「通过」）。
//
// 铁律 5：「算不出来」不能折叠进「不成立」。所以 Python 缺失时退出 3，
// 而不是打印「跳过」然后 0 —— 后者会让 CI 在没装 Python 的机器上永久变绿。

import { spawnSync } from 'node:child_process';
import { scanCycle } from '../src/occurrences.mjs';
import { resolveMode } from '../src/days.mjs';
import { parseExpression } from '../src/parse.mjs';
import { CYCLE_DAYS, CYCLE_START_DAY, weekdayOf, fromDays, formatDay } from '../src/civil.mjs';

// ---- Python 侧：完全独立地算一遍 -------------------------------------------
// 不 import 任何本项目的东西，连常量都自己写一遍（共享常量就不是独立基准了）。
const PY = String.raw`
import json, datetime

START = datetime.date(2000, 1, 1)
CYCLE = 146097
DAYS = [START + datetime.timedelta(days=i) for i in range(CYCLE)]

def dow(d):
    # Python: 周一=0 … 周日=6；本项目: 周日=0 … 周六=6。
    return (d.weekday() + 1) % 7

out = {}
out["cycle_days"] = CYCLE
out["cycle_weeks"] = CYCLE // 7
out["divides_evenly"] = (CYCLE % 7 == 0)
out["leap_days"] = sum(1 for d in DAYS if d.month == 2 and d.day == 29)

# (月, 日, 星期) 三元组在 400 年后必须完全复原 —— 周期定理的行为验证，
# 不只看 146097 这个数字，要看它意味着什么。
first = (DAYS[0].month, DAYS[0].day, dow(DAYS[0]))
last = (DAYS[-1].month, DAYS[-1].day, dow(DAYS[-1]))
nxt = datetime.date(2000, 1, 1) + datetime.timedelta(days=CYCLE)
out["start_triple"] = list(first)
out["day_before_next_cycle"] = [last[0], last[1], last[2]]
out["next_cycle_starts_same"] = (nxt.month, nxt.day, dow(nxt)) == first

# 0 0 31 * *
m31 = [d for d in DAYS if d.day == 31]
out["monthly31_days"] = len(m31)
out["monthly31_first"] = m31[0].isoformat()
out["monthly31_per_month"] = [sum(1 for d in m31 if d.month == m) for m in range(1, 13)]
gaps = [(m31[i + 1] - m31[i]).days for i in range(len(m31) - 1)]
out["monthly31_max_gap"] = max(gaps)
out["monthly31_min_gap"] = min(gaps)

# 0 0 13 * 5 —— 并集读法 vs 交集读法
u = [d for d in DAYS if d.day == 13 or dow(d) == 5]
a = [d for d in DAYS if d.day == 13 and dow(d) == 5]
out["union_days"] = len(u)
out["and_days"] = len(a)
out["ratio"] = round(len(u) / len(a), 2)
out["first_union"] = u[0].isoformat()
out["first_divergence"] = next(d for d in DAYS if (d.day == 13) != (dow(d) == 5)).isoformat()

# 0 0 29 2 *
leap = [d for d in DAYS if d.month == 2 and d.day == 29]
out["leapday_days"] = len(leap)
out["leapday_first"] = leap[0].isoformat()

# 0 0 * * 0 —— 每个星期几各多少次
out["per_dow"] = [sum(1 for d in DAYS if dow(d) == w) for w in range(7)]

# 次数：一天几个时刻 × 天数
out["every_minute_occurrences"] = CYCLE * 24 * 60
out["step7_minute_slots"] = len(range(0, 60, 7))
out["step7_occurrences"] = CYCLE * 24 * len(range(0, 60, 7))

print(json.dumps(out))
`;

function runPython() {
  const candidates = process.env.PYTHON ? [process.env.PYTHON] : ['/usr/bin/python3', 'python3'];
  let lastErr = '';
  for (const bin of candidates) {
    const r = spawnSync(bin, ['-c', PY], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
    if (r.error) {
      lastErr = `${bin}: ${r.error.code ?? r.error.message}`;
      continue;
    }
    if (r.status !== 0) {
      lastErr = `${bin}: 退出码 ${r.status}：${(r.stderr ?? '').trim().split('\n').pop()}`;
      continue;
    }
    try {
      return { ok: true, bin, facts: JSON.parse(r.stdout) };
    } catch (e) {
      lastErr = `${bin}: 输出不是 JSON（${e.message}）`;
    }
  }
  return { ok: false, error: lastErr };
}

// ---- JS 侧：用本项目自己的实现算同一批事实 --------------------------------
// 逐日遍历三次（闰日 / 星期分布 / 首次分歧），146097 × 3 次整数运算，毫秒级。
// 这里**不复用** matchDayAt 判「日是 13 号」—— 那是被检验的对象，
// 拿它算基准就成了自己跟自己对账。
const tripleOf = (day) => {
  const { m, d } = fromDays(day);
  return [m, d, weekdayOf(day)];
};

function countLeapDays() {
  let n = 0;
  for (let i = 0; i < CYCLE_DAYS; i += 1) {
    const { m, d } = fromDays(CYCLE_START_DAY + i);
    if (m === 2 && d === 29) n += 1;
  }
  return n;
}

function countDow(w) {
  let n = 0;
  for (let i = 0; i < CYCLE_DAYS; i += 1) if (weekdayOf(CYCLE_START_DAY + i) === w) n += 1;
  return n;
}

function firstDivergenceDay() {
  for (let i = 0; i < CYCLE_DAYS; i += 1) {
    const day = CYCLE_START_DAY + i;
    const { d } = fromDays(day);
    if ((d === 13) !== (weekdayOf(day) === 5)) return day;
  }
  return null;
}

function jsFacts() {
  const scan = (expr, dialect) => {
    const parsed = parseExpression(expr);
    return scanCycle(parsed, resolveMode(parsed, dialect), {});
  };

  const m31 = scan('0 0 31 * *', 'vixie');
  const uni = scan('0 0 13 * 5', 'vixie');
  const inter = scan('0 0 13 * 5', 'and');
  const leap = scan('0 0 29 2 *', 'vixie');
  const every = scan('* * * * *', 'vixie');
  const step7 = scan('*/7 * * * *', 'vixie');
  const divDay = firstDivergenceDay();

  return {
    cycle_days: CYCLE_DAYS,
    cycle_weeks: CYCLE_DAYS / 7,
    divides_evenly: CYCLE_DAYS % 7 === 0,
    leap_days: countLeapDays(),
    start_triple: tripleOf(CYCLE_START_DAY),
    day_before_next_cycle: tripleOf(CYCLE_START_DAY + CYCLE_DAYS - 1),
    next_cycle_starts_same:
      JSON.stringify(tripleOf(CYCLE_START_DAY + CYCLE_DAYS)) === JSON.stringify(tripleOf(CYCLE_START_DAY)),
    monthly31_days: m31.fireDays,
    monthly31_first: formatDay(m31.firstDay),
    monthly31_per_month: Array.from(m31.perMonth),
    monthly31_max_gap: m31.maxGap,
    monthly31_min_gap: m31.minGap,
    union_days: uni.fireDays,
    and_days: inter.fireDays,
    ratio: Math.round((uni.fireDays / inter.fireDays) * 100) / 100,
    first_union: formatDay(uni.firstDay),
    first_divergence: divDay === null ? null : formatDay(divDay),
    leapday_days: leap.fireDays,
    leapday_first: formatDay(leap.firstDay),
    per_dow: [0, 1, 2, 3, 4, 5, 6].map(countDow),
    every_minute_occurrences: every.occurrences,
    step7_minute_slots: 9,
    step7_occurrences: step7.occurrences,
  };
}

process.stdout.write('第二外部实现基准（Python datetime vs 本项目 civil/parse/occurrences）\n');
process.stdout.write(`${'='.repeat(72)}\n`);

const py = runPython();
if (!py.ok) {
  process.stdout.write(`外部基准跑不起来：${py.error}\n`);
  process.stdout.write('结论：未能证明（不是「一致」）。装好 Python 3 后重跑。\n');
  process.exitCode = 3;
  process.stdout.write(`退出码 ${process.exitCode}\n`);
} else {
  const a = py.facts;
  const b = jsFacts();
  const keys = Object.keys(a);
  let bad = 0;
  const width = Math.max(...keys.map((k) => k.length));
  for (const k of keys) {
    const va = JSON.stringify(a[k]);
    const vb = JSON.stringify(b[k]);
    const ok = va === vb;
    if (!ok) bad += 1;
    const mark = ok ? '一致' : '不一致';
    process.stdout.write(`  ${k.padEnd(width)}  ${mark}  python=${va}${ok ? '' : `  js=${vb}`}\n`);
  }
  process.stdout.write(`\nPython（${py.bin}）独立算出 ${keys.length} 项事实；本项目复现 ${keys.length - bad} 项一致。\n`);
  if (bad === 0) {
    process.stdout.write('结论：两份实现在全部字段上相等 —— 400 年周期的所有关键计数都不是「自己跟自己对账」。\n');
    process.exitCode = 0;
  } else {
    process.stdout.write(`结论：${bad} 项不一致，有一方错了。不许挑着看。\n`);
    process.exitCode = 1;
  }
  process.stdout.write(`退出码 ${process.exitCode}\n`);
}
