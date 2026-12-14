import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BIN = join(ROOT, 'bin', 'cronsat.mjs');
const SPEC = (f) => join(ROOT, 'examples', 'specs', `${f}.json`);

function cli(args) {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const r = spawnSync(process.execPath, [BIN, ...args], { cwd: ROOT, encoding: 'utf8', env });
  const stdout = r.stdout ?? '';
  const stderr = r.stderr ?? '';
  const lines = stdout.split('\n').filter((l) => l !== '');
  return {
    status: r.status,
    stdout,
    stderr,
    lastLine: lines.length === 0 ? '' : lines[lines.length - 1],
    stderrLast: (stderr.split('\n').filter((l) => l !== '').pop() ?? ''),
  };
}

test('version：退出码 0，最后一行是退出码行', () => {
  const r = cli(['version']);
  assert.equal(r.status, 0);
  assert.equal(r.stdout.split('\n')[0], '0.1.0');
  assert.equal(r.lastLine, '退出码 0');
});

test('无参数：打印用法，退出码 2', () => {
  const r = cli([]);
  assert.equal(r.status, 2);
  assert.match(r.stdout, /用法：/);
  assert.match(r.stdout, /cronsat check <spec\.json>/);
  assert.equal(r.lastLine, '退出码 2');
});

test('help 与未知子命令', () => {
  assert.equal(cli(['help']).status, 2);
  const r = cli(['nope']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /未知子命令：nope/);
  assert.equal(r.lastLine, '退出码 2');
});

test('check：四种结论对应四个退出码', () => {
  const cases = [
    ['daily-midnight', 0, '健全'],
    ['monthly-31', 0, '健全'],
    ['feb-30', 1, '不健全'],
    ['dom-dow-unspecified', 1, '不健全'],
    ['six-field', 2, '用法错误'],
    ['reboot', 3, '未能证明'],
    ['low-budget', 3, '未能证明'],
  ];
  for (const [file, code, label] of cases) {
    const r = cli(['check', SPEC(file)]);
    assert.equal(r.status, code, `${file} 的退出码`);
    assert.match(r.stdout, new RegExp(`^结论：${label}`, 'm'), `${file} 的结论行`);
    assert.equal(r.lastLine, `退出码 ${code}`, `${file} 的最后一行`);
  }
});

test('check --json：stdout 是纯 JSON，退出码行改走 stderr', () => {
  const r = cli(['check', SPEC('feb-30'), '--json']);
  assert.equal(r.status, 1);
  const obj = JSON.parse(r.stdout);
  assert.equal(obj.verdict, 'unsound');
  assert.equal(obj.exitCode, 1);
  assert.equal(r.stderrLast, '退出码 1');
  assert.doesNotMatch(r.stdout, /退出码/, 'stdout 必须能被 jq 直接吃掉');
});

test('check --budget 覆盖规格里的预算', () => {
  const r = cli(['check', SPEC('feb-30'), '--budget', '1000']);
  assert.equal(r.status, 3);
  assert.match(r.stdout, /CS040/);
  assert.match(r.stdout, /前 1000 天/);
});

test('check --budget 非法值报用法错误', () => {
  for (const bad of ['0', '-5', 'abc', '1.5']) {
    const r = cli(['check', SPEC('feb-30'), '--budget', bad]);
    assert.equal(r.status, 2, `--budget ${bad}`);
    assert.match(r.stderr, /用法错误/);
  }
});

test('check 读不到文件 / JSON 坏掉', () => {
  const missing = cli(['check', SPEC('does-not-exist')]);
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /读不到规格文件/);

  const dir = mkdtempSync(join(tmpdir(), 'cronsat-cli-'));
  try {
    const bad = join(dir, 'bad.json');
    writeFileSync(bad, '{ not json', 'utf8');
    const r = cli(['check', bad]);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /规格错误：JSON 解析失败/);
    const wrong = join(dir, 'wrong.json');
    writeFileSync(wrong, JSON.stringify({ expression: '* * * * *', dialect: 'quartz' }), 'utf8');
    const r2 = cli(['check', wrong]);
    assert.equal(r2.status, 2);
    assert.match(r2.stderr, /dialect 只能是/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('check 缺参数', () => {
  const r = cli(['check']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /check 需要一个规格文件路径/);
});

test('next：列出未来触发，描述型命令退出码 0', () => {
  const r = cli(['next', SPEC('leap-day'), '--n', '3']);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /2028-02-29T00:00（周二）/);
  assert.match(r.stdout, /2032-02-29T00:00（周日）/);
  assert.match(r.stdout, /2036-02-29T00:00（周五）/);
  assert.equal(r.lastLine, '退出码 0');
});

test('next：空结果说明「一次都没有」', () => {
  const r = cli(['next', SPEC('feb-30')]);
  assert.equal(r.status, 0, '描述型命令不继承推断型退出码');
  assert.match(r.stdout, /一次都没有/);
});

test('next：@reboot 答不了，退出码 3', () => {
  const r = cli(['next', SPEC('reboot')]);
  assert.equal(r.status, 3);
  assert.match(r.stderr, /@reboot 没有时间语义/);
});

test('next：解析失败退出码 2', () => {
  const r = cli(['next', SPEC('six-field')]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /表达式无法解析/);
});

test('count：只印分布，退出码 0', () => {
  const r = cli(['count', SPEC('monthly-31')]);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /按月分布/);
  assert.match(r.stdout, /按星期分布/);
  assert.match(r.stdout, /^  2 月\s+0\s+0$/m);
  assert.equal(r.lastLine, '退出码 0');
});

test('count：@reboot 没有分布', () => {
  const r = cli(['count', SPEC('reboot')]);
  assert.equal(r.status, 3);
  assert.match(r.stderr, /没有分布可言/);
});

test('compare：三个方向三个退出码', () => {
  const better = cli(['compare', SPEC('feb-30'), SPEC('monthly-31')]);
  assert.equal(better.status, 0);
  assert.match(better.stdout, /^方向：改善$/m);

  const worse = cli(['compare', SPEC('monthly-31'), SPEC('feb-30')]);
  assert.equal(worse.status, 1);
  assert.match(worse.stdout, /^方向：退化$/m);

  const incomparable = cli(['compare', SPEC('six-field'), SPEC('monthly-31')]);
  assert.equal(incomparable.status, 2);
  assert.match(incomparable.stdout, /^方向：无法比较$/m);
});

test('compare --json 只输出结构化差异', () => {
  const r = cli(['compare', SPEC('feb-30'), SPEC('monthly-31'), '--json']);
  const obj = JSON.parse(r.stdout);
  assert.equal(obj.delta, 'resolved');
  assert.deepEqual(obj.removed, ['CS020']);
  assert.equal(r.stderrLast, '退出码 0');
});

test('compare 缺参数', () => {
  const r = cli(['compare', SPEC('feb-30')]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /需要两个规格文件路径/);
});

test('rules：列表与详情', () => {
  const list = cli(['rules']);
  assert.equal(list.status, 0);
  assert.match(list.stdout, /CS020/);
  assert.match(list.stdout, /CS040/);

  const detail = cli(['rules', 'CS034']);
  assert.equal(detail.status, 0);
  assert.match(detail.stdout, /CS034 · 步长字段的间隔不均匀/);

  const unknown = cli(['rules', 'CS999']);
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /未知规则码：CS999/);
});

test('每条子命令的最后一行都是「退出码 N」，且 N 等于真实 $?', () => {
  const invocations = [
    ['version'],
    ['check', SPEC('feb-30')],
    ['check', SPEC('feb-30'), '--json'],
    ['next', SPEC('leap-day')],
    ['count', SPEC('monthly-31')],
    ['compare', SPEC('monthly-31'), SPEC('feb-30')],
    ['rules'],
    ['nope'],
  ];
  for (const args of invocations) {
    const r = cli(args);
    const line = args.includes('--json') ? r.stderrLast : r.lastLine;
    assert.equal(line, `退出码 ${r.status}`, `${args.join(' ')} 的退出码行`);
  }
});

// 未知标志必须报错，不能静默忽略。
// 反例（静默忽略）的危害：`--json` 拼成 `--jsno` → 屏幕上是人类可读报告、退出码也对，
// CI 里等 JSON 的那一步要过很久才炸，而且报错指向 jq 而不是这里。
test('未知标志：退出码 2，报错点名标志与子命令', () => {
  const typo = cli(['check', SPEC('daily-midnight'), '--jsno']);
  assert.equal(typo.status, 2);
  assert.match(typo.stderr, /未知标志 --jsno/);
  // 报错要顺手告诉用户这个子命令到底收哪些标志，否则还得回去翻文档。
  assert.match(typo.stderr, /--json/);

  // 每个子命令只认自己那几个标志：`--n` 是 next 的，不是 count 的。
  const crossFlag = cli(['count', SPEC('monthly-31'), '--n', '3']);
  assert.equal(crossFlag.status, 2);
  assert.match(crossFlag.stderr, /未知标志 --n/);

  // 明确声明「不接受任何标志」的子命令，文案要直说，不能给出空清单。
  const version = cli(['version', '--json']);
  assert.equal(version.status, 2);
  assert.match(version.stderr, /不接受任何标志/);

  // 合法标志不受影响（防止把校验写成「一律拒绝」）。
  assert.equal(cli(['check', SPEC('daily-midnight'), '--json']).status, 0);
  assert.equal(cli(['next', SPEC('leap-day'), '--n', '2']).status, 0);
});

// ALLOWED_FLAGS 是「子命令 → 标志」的唯一来源，必须与 USAGE 文案一致。
// 表与文案脱节时，用户照着用法报错、按报错改却还是错。
test('ALLOWED_FLAGS 与 USAGE 文案逐条一致', async () => {
  const { ALLOWED_FLAGS, USAGE, KNOWN_COMMANDS } = await import('../src/cli.mjs');
  for (const cmd of KNOWN_COMMANDS) {
    assert.ok(ALLOWED_FLAGS[cmd] !== undefined, `${cmd} 缺 ALLOWED_FLAGS 条目`);
  }
  for (const [cmd, flags] of Object.entries(ALLOWED_FLAGS)) {
    for (const f of flags) {
      assert.ok(
        USAGE.includes(`--${f}`),
        `ALLOWED_FLAGS.${cmd} 里的 --${f} 没在 USAGE 里出现`,
      );
    }
  }
});
