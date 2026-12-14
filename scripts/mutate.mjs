#!/usr/bin/env node
// 变异测试：证明「用例真的在看着实现」，而不是一堆恒绿的装饰。
//
// 铁律 10：先断言基线全绿；存活要补断言不删变异；断言要验「为什么不相等」。
// 铁律 103：变异存活先怀疑变异选错 —— 不改变任何可观测行为的变异必然存活。
// 铁律 129：`expect` 指向的用例必须在变异下真的会红 —— 它得先能触发被变异的那条路径。
// 铁律 32：会改写源码的脚本必须互斥锁 + 启动快照 + 退出时逐字节比对。
// 铁律 33：测试里 spawn 测试运行器必须清 NODE_TEST_CONTEXT，否则静默返回 0。
//
// 每条变异必须**恰好命中一次**（`find` 出现 2 次以上就拒绝执行：改哪一处不清楚），
// 且必须让**指定的那条用例**变红。只是「有东西红了」不算 —— 那可能红在别处。
//
// 退出码：0 全部被杀 / 1 有存活或执行失败 / 2 脚本自身问题（锁、快照不一致）。

import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, unlinkSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const LOCK = join(ROOT, '.mutate.lock');

// ── 互斥锁：两个 mutate 同时跑会互相覆盖源码 ───────────────────────────────
if (existsSync(LOCK)) {
  process.stdout.write(`已有另一个变异测试在跑（锁文件 ${relative(ROOT, LOCK)}）。\n`);
  process.stdout.write('若确认没有在跑，删掉锁文件重试。\n');
  process.exitCode = 2;
  process.stdout.write(`退出码 ${process.exitCode}\n`);
  process.exit();
}
writeFileSync(LOCK, String(process.pid));

// ── 变异表 ────────────────────────────────────────────────────────────────
// 每条：改哪个文件、改哪一句、改后必须让哪条用例变红。
// `suite` 只跑相关的那一个测试文件（快 10 倍），`expect` 必须真的出现在它的 not ok 里。
const MUTATIONS = [
  {
    name: '闰年规则漏掉「400 年再闰」',
    file: 'src/civil.mjs',
    find: '  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;',
    replace: '  return y % 4 === 0 && y % 100 !== 0;',
    suite: 'test/civil.test.mjs',
    expect: '闰年规则：4 年一闰、100 年不闰、400 年再闰',
  },
  {
    name: '周期天数写错一天',
    file: 'src/civil.mjs',
    find: 'export const CYCLE_DAYS = 146097;',
    replace: 'export const CYCLE_DAYS = 146098;',
    suite: 'test/civil.test.mjs',
    expect: '周期常数：146097 天 = 20871 周，整除',
  },
  {
    name: '星期换算丢掉 1970-01-01 是周四这个偏移',
    file: 'src/civil.mjs',
    find: '  return (((n + 4) % DAYS_PER_WEEK) + DAYS_PER_WEEK) % DAYS_PER_WEEK;',
    replace: '  return ((n % DAYS_PER_WEEK) + DAYS_PER_WEEK) % DAYS_PER_WEEK;',
    suite: 'test/civil.test.mjs',
    expect: '纪元基准点：1970-01-01 是第 0 天，2000-01-01 是第 10957 天',
  },
  {
    name: '11 月当成 31 天',
    file: 'src/civil.mjs',
    find: '  return m === 4 || m === 6 || m === 9 || m === 11 ? 30 : 31;',
    replace: '  return m === 4 || m === 6 || m === 9 ? 30 : 31;',
    suite: 'test/civil.test.mjs',
    expect: '每月天数',
  },
  {
    name: '位图越界静默丢弃（不抛错）',
    file: 'src/bits.mjs',
    find: '  if (!Number.isInteger(i) || i < 0 || i >= mask.length) {',
    replace: '  if (!Number.isInteger(i) || i < 0 || i > mask.length) {',
    suite: 'test/bits.test.mjs',
    expect: '越界置位抛错而不是静默丢弃',
  },
  {
    name: 'describeMask 折叠步长错一位（区间全断）',
    file: 'src/bits.mjs',
    find: '    if (cur === prev + 1) {',
    replace: '    if (cur === prev + 2) {',
    suite: 'test/bits.test.mjs',
    expect: 'describeMask 折叠连续区间',
  },
  {
    name: '星期字段的全星号展开到 7（CS031 假阳性）',
    file: 'src/parse.mjs',
    find: "      to = spec.key === 'dow' ? 6 : spec.hi;",
    replace: '      to = spec.hi;',
    suite: 'test/verify.test.mjs',
    // 跨模块才能抓住：解析层多置一位 7，症状出现在 verify 层（凭空多一条 CS031）。
    expect: '干净的表达式没有任何发现',
  },
  {
    name: '负步长报成「记号不认识」而不是「步长不合法」',
    file: 'src/parse.mjs',
    find: '  if (!/^-?\\d+$/.test(t)) {',
    replace: '  if (!/^\\d+$/.test(t)) {',
    suite: 'test/parse.test.mjs',
    expect: 'CS004 步长不是正整数',
  },
  {
    name: '倒序范围偷偷交换端点（替用户猜意图）',
    file: 'src/parse.mjs',
    find: `      if (from > to) {
        // 集合语义下这是空集。不交换端点：交换等于替用户猜意图。
        state.emptyFields.push(spec.key);
        continue;
      }`,
    replace: `      if (from > to) {
        const tmp = from;
        from = to;
        to = tmp;
      }`,
    suite: 'test/parse.test.mjs',
    expect: 'CS010 倒序范围记为空集，不交换端点',
  },
  {
    name: '受限判定用「整段等于星号」而不是「首字符是星号」',
    file: 'src/parse.mjs',
    find: "    domRestricted: !texts.dom.startsWith('*'),",
    replace: "    domRestricted: texts.dom !== '*',",
    suite: 'test/parse.test.mjs',
    expect: '受限判定：首字符是星号即视为未受限',
  },
  {
    name: '字段数判定放宽到 6（把命令段当秒）',
    file: 'src/parse.mjs',
    find: '  if (parts.length !== 5) {',
    replace: '  if (parts.length !== 6) {',
    suite: 'test/parse.test.mjs',
    expect: 'CS001 字段数不是 5',
  },
  {
    name: '星期 7 折叠到 1 而不是 0',
    file: 'src/parse.mjs',
    find: '    setBit(fields.dow, 0);',
    replace: '    setBit(fields.dow, 1);',
    suite: 'test/parse.test.mjs',
    expect: '星期 7 折叠成 0，并记下「用过 7」',
  },
  {
    name: '方言读法恒定取交集（并集分支死掉）',
    file: 'src/days.mjs',
    find: "  return dialect === 'and' ? 'and' : 'or';",
    replace: "  return 'and';",
    suite: 'test/verify.test.mjs',
    // 钉在**行为层**而不是单元层：未声明方言时主读法取并集。
    // 一旦退化成交集，屏幕上「并集读法 24983 / 交集读法 688」这两行 evidence
    // 不变，而下面的计数块变成 688 —— 同一份输出里两句话互相否定。
    expect: '未声明方言 → CS030（错误）；声明 vixie → CS033（提示）',
  },
  {
    name: 'next 把起点那一分钟也算进去（不是严格大于）',
    file: 'src/occurrences.mjs',
    find: '        if (slot.hour === from.hour && slot.minute <= from.minute) continue;',
    replace: '        if (slot.hour === from.hour && slot.minute < from.minute) continue;',
    suite: 'test/occurrences.test.mjs',
    expect: 'next：严格大于起点',
  },
  {
    name: 'complete 判定用 > 而不是 >=（完整周期被说成不完整）',
    file: 'src/occurrences.mjs',
    find: '  const complete = days >= CYCLE_DAYS;',
    replace: '  const complete = days > CYCLE_DAYS;',
    suite: 'test/occurrences.test.mjs',
    expect: '每日零点：400 年 146097 次',
  },
  {
    name: '一天时刻数用加而不是乘',
    file: 'src/slots.mjs',
    find: '  return countBits(parsed.fields.hour) * countBits(parsed.fields.minute);',
    replace: '  return countBits(parsed.fields.hour) + countBits(parsed.fields.minute);',
    suite: 'test/slots.test.mjs',
    expect: '一天的时刻数 = |时| × |分|',
  },
  {
    name: '环形最后一跳算错（间隔不均匀判不出来）',
    file: 'src/slots.mjs',
    find: '    gaps.push(values[0] + cycle - values[values.length - 1]);',
    replace: '    gaps.push(values[0] + cycle - values[0]);',
    suite: 'test/slots.test.mjs',
    expect: '步长不均匀：分钟 0-59/7 的最后一跳只有 4 分钟',
  },
  {
    name: '结论压缩漏掉 error 级（不健全被判成健全）',
    file: 'src/verify.mjs',
    find: "  if (findings.some((f) => f.severity === 'error')) verdict = 'unsound';",
    replace: "  if (findings.some((f) => f.severity === 'fatal')) verdict = 'unsound';",
    suite: 'test/verify.test.mjs',
    expect: '未声明方言 → CS030（错误）；声明 vixie → CS033（提示）',
  },
  {
    name: '空集既报原因又报结果（一个原因两条规则）',
    file: 'src/verify.mjs',
    find: '  if (scan.fireDays === 0 && scan.complete && parsed.emptyFields.length === 0) {',
    replace: '  if (scan.fireDays === 0 && scan.complete) {',
    suite: 'test/verify.test.mjs',
    expect: '一个原因只发一条规则：倒序范围报 CS010，不再重复报 CS020',
  },
  {
    name: '预算不足不再降级成「未能证明」',
    file: 'src/verify.mjs',
    find: "  else if (findings.some((f) => f.code === 'CS040')) verdict = 'unproven';",
    replace: '  else if (false) verdict = \'unproven\';',
    suite: 'test/verify.test.mjs',
    expect: '预算不足：CS040 且不报 CS020',
  },
  {
    name: 'CS024 阈值抬高（这条规则永不触发）',
    file: 'src/verify.mjs',
    find: '  if (scan.slotsPerDay > 288) {',
    replace: '  if (scan.slotsPerDay > 100000) {',
    suite: 'test/verify.test.mjs',
    // 铁律 24：永不触发的规则比没有更糟。这条用例就是专门钉这件事的。
    expect: '每条规则的 witness 都能真的触发它（永不触发的规则比没有更糟）',
  },
  {
    name: '退出码表把「不健全」映射成 0',
    file: 'src/errors.mjs',
    find: '  unsound: 1,',
    replace: '  unsound: 0,',
    suite: 'test/cli.test.mjs',
    expect: 'check：四种结论对应四个退出码',
  },
  {
    name: '对比的严重度排序反转（修复被报成退化）',
    file: 'src/compare.mjs',
    find: 'const RANK = { usage: 0, sound: 1, unproven: 2, unsound: 3 };',
    replace: 'const RANK = { usage: 0, sound: 3, unproven: 2, unsound: 1 };',
    suite: 'test/compare.test.mjs',
    expect: '方向反了必须报退化（否则用户会回滚一个正确的修复）',
  },
  {
    name: '预算完整判定用 > 而不是 >=',
    file: 'src/model.mjs',
    find: '  return budget >= CYCLE_DAYS;',
    replace: '  return budget > CYCLE_DAYS;',
    suite: 'test/model.test.mjs',
    expect: '预算：正整数，且要能与完整周期比较',
  },
  {
    name: '方言行无条件写出规则（与读法行互相否定）',
    file: 'src/report.mjs',
    find: '  const dialectApplies = shape === \'both\';',
    replace: '  const dialectApplies = true;',
    suite: 'test/report.test.mjs',
    expect: '方言行与日期读法行不得互相否定',
  },
  {
    name: '未知标志不再报错（拼错 --json 静默降级）',
    file: 'src/cli.mjs',
    find: '  const unknown = Object.keys(flags).filter((k) => k !== \'help\' && !allowed.includes(k));',
    replace: '  const unknown = [];',
    suite: 'test/cli.test.mjs',
    expect: '未知标志：退出码 2，报错点名标志与子命令',
  },
  // ── 外部基准也必须被变异打红 ──────────────────────────────────────────────
  // 这一条不是在测用例，是在测「Python 那份独立实现真的在核同一个东西」。
  // 如果 crosscheck 在闰年错掉时仍然报「23 项一致」，它就是个装饰品。
  {
    name: '闰年规则错掉后，Python 独立复核必须报不一致',
    file: 'src/civil.mjs',
    find: '  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;',
    replace: '  return y % 4 === 0 && y % 100 !== 0;',
    script: 'scripts/crosscheck-calendar.mjs',
    expectExit: 1,
  },
];

// ── 快照：启动时把要改的文件全读进内存，退出时逐字节还原 ───────────────────
const FILES = [...new Set(MUTATIONS.map((m) => m.file))];
const SNAPSHOT = new Map();
for (const f of FILES) SNAPSHOT.set(f, readFileSync(join(ROOT, f), 'utf8'));

function restoreAll() {
  for (const [f, text] of SNAPSHOT) writeFileSync(join(ROOT, f), text);
}
function cleanup() {
  restoreAll();
  if (existsSync(LOCK)) unlinkSync(LOCK);
}
process.on('exit', cleanup);
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(sig, () => {
    cleanup();
    process.exit(130);
  });
}

/** 项目树摘要：跑前跑后必须一致（铁律 134：检查脚本不得改动被检查对象）。 */
function treeDigest() {
  const h = createHash('sha256');
  const walk = (dir) => {
    for (const name of readdirSync(dir).sort()) {
      const p = join(dir, name);
      const st = statSync(p);
      if (st.isDirectory()) walk(p);
      else h.update(relative(ROOT, p)).update(readFileSync(p));
    }
  };
  walk(join(ROOT, 'src'));
  walk(join(ROOT, 'test'));
  return h.digest('hex');
}

function runSuite(suite) {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT; // 铁律 33
  // 显式传文件列表：`node --test test/` 在部分版本里会被当成「一个名叫 test 的测试文件」。
  const targets = suite.endsWith('/') ? readdirSync(join(ROOT, suite)).filter((f) => f.endsWith('.test.mjs')).sort().map((f) => join(suite, f)) : [suite];
  const r = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...targets], {
    cwd: ROOT,
    encoding: 'utf8',
    env,
  });
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  const failed = new Set();
  for (const line of out.split('\n')) {
    const m = /^not ok \d+ - (.+?)\s*$/.exec(line);
    if (m) failed.add(m[1]);
  }
  const total = /^# tests (\d+)$/m.exec(out);
  const pass = /^# pass (\d+)$/m.exec(out);
  return { status: r.status, failed, total: total ? Number(total[1]) : null, pass: pass ? Number(pass[1]) : null };
}

function runScript(script) {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const r = spawnSync(process.execPath, [script], { cwd: ROOT, encoding: 'utf8', env });
  return { status: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}

// ── 1. 基线必须全绿 ───────────────────────────────────────────────────────
process.stdout.write('变异测试：先确认基线全绿\n');
process.stdout.write(`${'='.repeat(72)}\n`);
const digestBefore = treeDigest();
const base = runSuite('test/');
process.stdout.write(`基线：${base.pass}/${base.total} 通过，失败 ${base.failed.size} 条\n`);
if (base.status !== 0 || base.failed.size !== 0) {
  process.stdout.write('基线不是全绿，变异测试没有意义。先修测试。\n');
  for (const f of base.failed) process.stdout.write(`  - ${f}\n`);
  process.exitCode = 1;
  process.stdout.write(`退出码 ${process.exitCode}\n`);
  process.exit();
}

// ── 2. 逐条变异 ───────────────────────────────────────────────────────────
process.stdout.write('\n逐条变异（每条都必须让指定用例变红）\n');
process.stdout.write(`${'='.repeat(72)}\n`);

let killed = 0;
const survivors = [];
const broken = [];

for (const [i, m] of MUTATIONS.entries()) {
  const path = join(ROOT, m.file);
  const text = SNAPSHOT.get(m.file);
  const hits = text.split(m.find).length - 1;

  if (hits !== 1) {
    broken.push(`${m.name}：find 在 ${m.file} 里命中 ${hits} 次（必须恰好 1 次）`);
    process.stdout.write(`${String(i + 1).padStart(2)}. ${m.name} —— 变异本身有问题（命中 ${hits} 次）\n`);
    continue;
  }

  writeFileSync(path, text.replace(m.find, m.replace));
  let detail;
  let ok = false;
  try {
    if (m.script) {
      const r = runScript(m.script);
      ok = r.status === m.expectExit;
      detail = `${m.script} 退出码 ${r.status}（期望 ${m.expectExit}）`;
    } else {
      const r = runSuite(m.suite);
      ok = r.failed.has(m.expect);
      detail = ok
        ? `${r.failed.size} 条红，含指定用例`
        : `${r.failed.size} 条红，但指定用例是绿的`;
      if (!ok && r.failed.size > 0) detail += `（红的是：${[...r.failed].join(' / ')}）`;
    }
  } finally {
    writeFileSync(path, text);
  }

  if (ok) {
    killed += 1;
    process.stdout.write(`${String(i + 1).padStart(2)}. 被杀  ${m.name} —— ${detail}\n`);
  } else {
    survivors.push(m.name);
    process.stdout.write(`${String(i + 1).padStart(2)}. 存活  ${m.name} —— ${detail}\n`);
  }
}

// ── 3. 还原后必须与快照逐字节一致，且基线仍全绿 ───────────────────────────
restoreAll();
const digestAfter = treeDigest();
const restored = digestBefore === digestAfter;
const after = runSuite('test/');

process.stdout.write(`\n${'='.repeat(72)}\n`);
process.stdout.write(`还原核对：项目树摘要 ${restored ? '一致' : '不一致'}（${digestBefore.slice(0, 12)}）\n`);
process.stdout.write(`复跑基线：${after.pass}/${after.total} 通过，失败 ${after.failed.size} 条\n`);
process.stdout.write(`变异：${MUTATIONS.length} 条，被杀 ${killed} 条，存活 ${survivors.length} 条，执行失败 ${broken.length} 条\n`);

if (broken.length > 0) {
  process.stdout.write('\n执行失败（变异本身写得不对，不是实现的问题）：\n');
  for (const b of broken) process.stdout.write(`  - ${b}\n`);
}
if (survivors.length > 0) {
  process.stdout.write('\n存活（先怀疑变异选错：它改变了哪一行输出？）：\n');
  for (const s of survivors) process.stdout.write(`  - ${s}\n`);
}
if (!restored) {
  process.stdout.write('\n还原后项目树与快照不一致 —— 有文件没被还原，或脚本改了别的东西。\n');
}

const allGreen =
  survivors.length === 0 && broken.length === 0 && restored && after.status === 0 && after.failed.size === 0;
process.exitCode = allGreen ? 0 : 1;
process.stdout.write(`退出码 ${process.exitCode}\n`);
