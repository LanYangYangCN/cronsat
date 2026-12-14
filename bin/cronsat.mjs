#!/usr/bin/env node
// cronsat CLI 入口。
// 铁律 128：退出码行由**入口**统一追加到最后一行，报告体不自己拼。
// 机器可读模式（--json）下把它打到 stderr：stdout 要留给可被 jq 直接吃掉的 JSON。

import { run, isMachineOutput } from '../src/cli.mjs';

const argv = process.argv.slice(2);
const code = run(argv);
process.exitCode = code;
if (isMachineOutput(argv)) process.stderr.write(`退出码 ${code}\n`);
else process.stdout.write(`退出码 ${code}\n`);
