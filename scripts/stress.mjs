#!/usr/bin/env node
// 压力与确定性检查。
//
// 三件事：
//   1. **确定性**：同一命令跑 3 轮，stdout / stderr / 退出码逐字节相同。
//      本项目没有随机源，也没有时间戳 —— 一旦屏幕上出现差异，就说明有隐藏状态
//      （缓存、遍历顺序、`Math.random`、`Date.now`）。这类 bug 只会在 CI 上偶发。
//   2. **屏幕与退出码一致**：最后一行印的 `退出码 N` 必须等于真实 `$?`。
//      两处不一致时用户只能靠猜（铁律 128 / 132）。
//   3. **夹具生成器幂等**：重跑 make-fixtures 必须产出逐字节相同的文件。
//      在 `mkdtemp` 的一次性副本里跑 —— 检查脚本绝不能改变被检查对象（铁律 126）。
//
// 退出码：0 全部通过 / 1 有失败 / 2 脚本自身环境问题。

import { spawnSync } from 'node:child_process';
import { mkdtempSync, cpSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BIN = join(ROOT, 'bin', 'cronsat.mjs');
const ROUNDS = 3;
const TIME_LIMIT_MS = 5000;

// 覆盖四种结论 × 四个子命令 × 两条错误路径。
// 「用法错误也要确定性」不是凑数：解析器的报错文案里一旦混进对象地址
// 或 Map 遍历顺序，同一条命令两次输出就不同 —— 那种抖动只在 CI 上见过。
const COMMANDS = [
  // sound（0）：三份不同形态的健全表达式
  ['check', 'examples/specs/daily-midnight.json'],
  ['check', 'examples/specs/office-hours.json'],
  ['check', 'examples/specs/dom-step.json'],
  // unsound（1）：永不触发 + 错误级发现
  ['check', 'examples/specs/feb-30.json'],
  ['check', 'examples/specs/dom-dow-unspecified.json'],
  ['check', 'examples/specs/reversed-range.json'],
  ['check', 'examples/specs/step-zero.json'],
  // unproven（3）：预算不足 / 无时间语义
  ['check', 'examples/specs/low-budget.json'],
  ['check', 'examples/specs/reboot.json'],
  // 机器可读与详细输出（退出码行走 stderr）
  ['check', 'examples/specs/monthly-31.json', '--json'],
  ['check', 'examples/specs/leap-day.json', '--budget', '146097'],
  // 描述型子命令：不继承推断型退出码
  ['next', 'examples/specs/leap-day.json', '--n', '3'],
  ['next', 'examples/specs/daily-midnight.json'],
  ['count', 'examples/specs/step-7-minutes.json'],
  ['count', 'examples/specs/monthly-31.json'],
  // compare：方向判定
  ['compare', 'examples/specs/daily-midnight.json', 'examples/specs/feb-30.json'],
  ['compare', 'examples/specs/feb-30.json', 'examples/specs/daily-midnight.json'],
  // 元信息
  ['rules'],
  ['rules', 'CS030'],
  ['version'],
  // 用法错误路径（2）：也要确定性
  ['check', 'examples/specs/does-not-exist.json'],
  ['check'],
  ['check', 'examples/specs/daily-midnight.json', '--jsno'],
  ['rules', 'CS999'],
  ['frobnicate'],
];

const problems = [];
const rows = [];

function run(args) {
  const started = process.hrtime.bigint();
  const r = spawnSync(process.execPath, [BIN, ...args], { cwd: ROOT, encoding: 'utf8' });
  const ms = Number(process.hrtime.bigint() - started) / 1e6;
  // 退出码行的落点是有契约的：`--json` 时 stdout 留给机器解析，
  // 退出码行必须走 stderr；否则走 stdout。查错流 = 放过一条真实的回归
  // （JSON 被污染成「JSON + 一行中文」，jq 直接失败）。
  const machine = args.includes('--json');
  const stream = (machine ? r.stderr : r.stdout) ?? '';
  return {
    status: r.status,
    stdout: r.stdout ?? '',
    stderr: r.stderr ?? '',
    ms,
    lastLine: stream.split('\n').filter((l) => l !== '').pop() ?? '',
    streamName: machine ? 'stderr' : 'stdout',
  };
}

for (const args of COMMANDS) {
  const label = args.join(' ');
  const runs = [];
  for (let i = 0; i < ROUNDS; i += 1) runs.push(run(args));

  const first = runs[0];
  const sameOut = runs.every((r) => r.stdout === first.stdout);
  const sameErr = runs.every((r) => r.stderr === first.stderr);
  const sameStatus = runs.every((r) => r.status === first.status);
  const maxMs = Math.max(...runs.map((r) => r.ms));

  if (!sameOut) problems.push(`${label}：${ROUNDS} 轮 stdout 不一致（有隐藏状态）`);
  if (!sameErr) problems.push(`${label}：${ROUNDS} 轮 stderr 不一致`);
  if (!sameStatus) problems.push(`${label}：${ROUNDS} 轮退出码不一致`);

  // 最后一行必须是 `退出码 N`，且 N 就是真实退出码。
  const m = /^退出码 (\d+)$/.exec(first.lastLine);
  if (!m) {
    problems.push(`${label}：${first.streamName} 最后一行不是「退出码 N」，而是 ${JSON.stringify(first.lastLine)}`);
  } else if (Number(m[1]) !== first.status) {
    problems.push(`${label}：屏幕写退出码 ${m[1]}，实际 $? 是 ${first.status}`);
  }

  if (maxMs > TIME_LIMIT_MS) problems.push(`${label}：单次耗时 ${maxMs.toFixed(0)}ms 超过 ${TIME_LIMIT_MS}ms`);

  rows.push({ label, status: first.status, maxMs, stable: sameOut && sameErr && sameStatus });
}

// ---- 夹具生成器幂等（在一次性副本里跑，不动工作区）----
let genDetail = '未执行';
const tmp = mkdtempSync(join(tmpdir(), 'cronsat-stress-'));
try {
  cpSync(join(ROOT, 'examples'), join(tmp, 'examples'), { recursive: true });
  const specsDir = join(tmp, 'examples', 'specs');
  const hashAll = () => {
    const files = readdirSync(specsDir).filter((f) => f.endsWith('.json')).sort();
    const h = createHash('sha256');
    for (const f of files) h.update(f).update(readFileSync(join(specsDir, f)));
    return { digest: h.digest('hex'), count: files.length };
  };
  const before = hashAll();
  const gen = spawnSync(process.execPath, [join(tmp, 'examples', 'make-fixtures.mjs')], {
    cwd: tmp,
    encoding: 'utf8',
  });
  if (gen.status !== 0) {
    problems.push(`夹具生成器退出码 ${gen.status}：${(gen.stderr ?? '').trim().split('\n').pop()}`);
    genDetail = '失败';
  } else {
    const after = hashAll();
    if (before.digest !== after.digest || before.count !== after.count) {
      problems.push(`夹具生成器不幂等：${before.count} 个文件 → ${after.count} 个，内容 ${before.digest.slice(0, 8)} → ${after.digest.slice(0, 8)}`);
      genDetail = '不幂等';
    } else {
      genDetail = `${after.count} 个夹具逐字节一致`;
    }
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

// ---- 报告 ----
const width = Math.max(...rows.map((r) => r.label.length));
process.stdout.write(`确定性检查（每命令 ${ROUNDS} 轮）\n${'='.repeat(60)}\n`);
for (const r of rows) {
  const tag = r.stable ? '稳定' : '不稳定';
  process.stdout.write(`${r.label.padEnd(width)}  ${tag}  退出码 ${r.status}  ${r.maxMs.toFixed(0)}ms\n`);
}
process.stdout.write(`\n夹具生成器：${genDetail}\n`);
process.stdout.write(`最慢命令：${Math.max(...rows.map((r) => r.maxMs)).toFixed(0)}ms（上限 ${TIME_LIMIT_MS}ms）\n`);

if (problems.length === 0) {
  process.stdout.write(`\n${rows.length} 条命令 × ${ROUNDS} 轮：输出逐字节相同，屏幕退出码与 $? 一致\n`);
  process.exitCode = 0;
} else {
  process.stdout.write(`\n${problems.length} 个问题：\n`);
  for (const p of problems) process.stdout.write(`  - ${p}\n`);
  process.exitCode = 1;
}
process.stdout.write(`退出码 ${process.exitCode}\n`);
