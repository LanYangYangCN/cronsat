// cronsat · L4 模块：CLI
// import：model / verify / compare / occurrences / days / report / errors / version
//
// 铁律 128：退出码行由入口（bin/cronsat.mjs）统一追加到**最后一行**，报告体不自己拼。
// 铁律 12：描述型子命令（next / count）不继承推断型退出码 —— 它们回答「是什么」，
//          不回答「有没有问题」，所以正常返回 0；只有「这个问题根本答不了」才非 0。
//
// 用 process.exitCode + 自然退出，不用 process.exit()：后者会截断 stdout 缓冲。

import { readFileSync } from 'node:fs';
import { parseSpec } from './model.mjs';
import { verify } from './verify.mjs';
import { compareSpecs } from './compare.mjs';
import { nextOccurrences } from './occurrences.mjs';
import { resolveMode } from './days.mjs';
import {
  renderReport,
  renderJson,
  renderRules,
  renderRuleDetail,
  renderCounts,
  renderNext,
  renderComparison,
} from './report.mjs';
import { UsageError, SpecError, exitCodeForVerdict, EXIT_CODES } from './errors.mjs';
import { VERSION } from './version.mjs';

export const KNOWN_COMMANDS = ['check', 'next', 'count', 'compare', 'rules', 'version', 'help'];

// 每个子命令接受的标志。**未知标志一律报错**，不静默忽略。
// 静默忽略的代价很具体：`--json` 打成 `--jsno`，屏幕上照样输出一份人类可读报告、
// 退出码照样对，CI 里的 `jq` 却在几小时后才炸 —— 而报错指向的是 jq 不是这里。
// 同一份表也用于 README 的「子命令」章节，两边由 scripts/check-rules-sync.mjs 对账。
export const ALLOWED_FLAGS = {
  check: ['json', 'budget'],
  next: ['n'],
  count: [],
  compare: ['json'],
  rules: [],
  version: [],
  help: [],
};

export const USAGE = `cronsat ${VERSION} · cron 表达式的时间语义审计

用法：
  cronsat check <spec.json> [--json] [--budget N]
      证明一条表达式会不会触发、多久触发一次（完整枚举 400 年周期）

  cronsat next <spec.json> [--n N]
      列出 from 之后的下 N 次触发时刻（描述型，退出码恒为 0）

  cronsat count <spec.json>
      只印分布：按月、按星期、按年（描述型，退出码恒为 0）

  cronsat compare <before.json> <after.json> [--json]
      对比两份规格的结论与次数，指出朝哪个方向动了

  cronsat rules [<code>]
      列出全部规则，或解释一条规则

  cronsat version
      打印版本

退出码：
  0  健全        按声明的读法触发，没有错误级发现
  1  不健全      永不触发，或有错误级发现（方言歧义、空集字段、越界……）
  2  用法/规格错误
  3  未能证明    @reboot 没有时间语义，或枚举预算不足一个完整周期

示例：
  cronsat check examples/specs/monthly-31.json
  cronsat next examples/specs/leap-day.json --n 3
`;

/** 解析命令行。同名参数聚成数组（支持重复指定）。 */
export function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        if (flags[key] === undefined) flags[key] = next;
        else if (Array.isArray(flags[key])) flags[key].push(next);
        else flags[key] = [flags[key], next];
        i += 1;
      } else {
        flags[key] = true;
      }
    } else {
      positional.push(a);
    }
  }
  return { positional, flags };
}

function intArg(v, name, fallback, max = 1_000_000) {
  if (v === undefined || v === true) return fallback;
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0 || n > max) {
    throw new UsageError(`--${name} 需要一个 1..${max} 的整数，收到 ${JSON.stringify(v)}`);
  }
  return n;
}

/** 未知标志必须报错。拼错 `--json` 时静默降级比直接失败更难查。 */
export function assertKnownFlags(command, flags) {
  const allowed = ALLOWED_FLAGS[command] ?? [];
  const unknown = Object.keys(flags).filter((k) => k !== 'help' && !allowed.includes(k));
  if (unknown.length === 0) return;
  const list = allowed.length === 0 ? '不接受任何标志' : `只接受 ${allowed.map((f) => `--${f}`).join('、')}`;
  throw new UsageError(`未知标志 ${unknown.map((f) => `--${f}`).join('、')}（子命令 ${command} ${list}）`);
}

function loadSpec(path) {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch (e) {
    throw new UsageError(`读不到规格文件 ${path}：${e.code ?? e.message}`);
  }
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    throw new SpecError(`JSON 解析失败：${e.message}`, path);
  }
  return parseSpec(raw, path);
}

/** 机器可读输出：入口据此决定把「退出码 N」打到 stderr 还是 stdout。 */
export function isMachineOutput(argv) {
  return argv.includes('--json');
}

export function run(argv, { out = console.log, err = console.error } = {}) {
  const { positional, flags } = parseArgs(argv);
  const [command, ...rest] = positional;

  if (!command || command === 'help' || flags.help) {
    out(USAGE);
    return EXIT_CODES.usage;
  }
  if (!KNOWN_COMMANDS.includes(command)) {
    err(`未知子命令：${command}（可用：${KNOWN_COMMANDS.join('、')}）`);
    return EXIT_CODES.usage;
  }

  try {
    assertKnownFlags(command, flags);
    switch (command) {
      case 'check': {
        if (rest.length === 0) {
          err('check 需要一个规格文件路径');
          return EXIT_CODES.usage;
        }
        const budget = intArg(flags.budget, 'budget', undefined);
        const spec = loadSpec(rest[0]);
        const result = verify(spec, budget === undefined ? {} : { budget });
        out(flags.json ? renderJson(result) : renderReport(result));
        return exitCodeForVerdict(result.verdict);
      }
      case 'next': {
        if (rest.length === 0) {
          err('next 需要一个规格文件路径');
          return EXIT_CODES.usage;
        }
        const n = intArg(flags.n, 'n', 10, 1000);
        const spec = loadSpec(rest[0]);
        const result = verify(spec, { budget: spec.budget });
        if (result.verdict === 'usage') {
          err(`表达式无法解析：${result.findings[0]?.message ?? '未知原因'}`);
          return EXIT_CODES.usage;
        }
        if (result.parsed.timeless) {
          err('@reboot 没有时间语义，算不出下一次：它由守护进程启动时刻决定');
          return EXIT_CODES.unproven;
        }
        const mode = resolveMode(result.parsed, spec.dialect);
        const { items, exhausted } = nextOccurrences(result.parsed, mode, spec.from, n);
        out(renderNext(result, items, exhausted));
        return 0;
      }
      case 'count': {
        if (rest.length === 0) {
          err('count 需要一个规格文件路径');
          return EXIT_CODES.usage;
        }
        const spec = loadSpec(rest[0]);
        const result = verify(spec, { budget: spec.budget });
        if (result.verdict === 'usage') {
          err(`表达式无法解析：${result.findings[0]?.message ?? '未知原因'}`);
          return EXIT_CODES.usage;
        }
        if (result.parsed.timeless) {
          err('@reboot 没有时间语义，没有分布可言');
          return EXIT_CODES.unproven;
        }
        out(renderCounts(result));
        return 0;
      }
      case 'compare': {
        if (rest.length < 2) {
          err('compare 需要两个规格文件路径');
          return EXIT_CODES.usage;
        }
        const before = loadSpec(rest[0]);
        const after = loadSpec(rest[1]);
        const cmp = compareSpecs(before, after);
        out(flags.json ? JSON.stringify({
          delta: cmp.delta,
          before: cmp.before.verdict,
          after: cmp.after.verdict,
          added: cmp.added,
          removed: cmp.removed,
          occurrences: cmp.occurrences,
        }, null, 2) : renderComparison(cmp));
        if (cmp.delta === 'regressed') return EXIT_CODES.unsound;
        if (cmp.delta === 'incomparable') return EXIT_CODES.usage;
        return 0;
      }
      case 'rules': {
        if (rest.length === 0) {
          out(renderRules());
          return 0;
        }
        const detail = renderRuleDetail(rest[0]);
        if (detail === null) {
          err(`未知规则码：${rest[0]}`);
          return EXIT_CODES.usage;
        }
        out(detail);
        return 0;
      }
      case 'version': {
        out(VERSION);
        return 0;
      }
      default:
        err(`未知子命令：${command}`);
        return EXIT_CODES.usage;
    }
  } catch (e) {
    if (e instanceof SpecError || e instanceof UsageError) {
      err(`${e.name === 'SpecError' ? '规格错误' : '用法错误'}：${e.message}`);
      return EXIT_CODES.usage;
    }
    throw e;
  }
}
