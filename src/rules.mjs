// cronsat · L0 叶子模块：规则表
// 本模块不 import 任何内部模块。
//
// 每条规则都必须有 `witness`：一条能**真实触发它**的夹具名，
// 或显式写 `mutation:<id>` 表示只靠变异测试触发（铁律 24）。
// scripts/check-rules-sync.mjs 会拿 witness 去实跑，断言 code 真的出现在 findings 里。
//
// 规则码按**因果顺序**排（铁律 20：第一个问题的位置就是归因）：
//   解析 → 集合 → 可满足性 → 方言 → 证据
// 解析失败的表达式没有「会不会触发」可言，所以 CS0xx 全排在 CS02x 前面。

export const SEVERITY = Object.freeze({
  error: 'error',
  warn: 'warn',
  info: 'info',
});

export const LAYERS = Object.freeze({
  parse: 'parse',
  set: 'set',
  satisfiability: 'satisfiability',
  dialect: 'dialect',
  evidence: 'evidence',
});

export const RULES = Object.freeze([
  {
    code: 'CS001',
    layer: LAYERS.parse,
    severity: SEVERITY.error,
    title: '字段数不是 5',
    detail: 'Vixie/POSIX 的 crontab 是 5 个时间字段 + 命令。多写一段（常见于从 Quartz 复制来的 6 字段表达式）时，第 6 段不是「秒」，而是**命令的开头**：`0 0 * * * *` 在 5 字段 crontab 里会被读成「每天 0 点执行命令 `*`」。文本边界与语义边界错位，静默且致命。',
    witness: 'six-field',
  },
  {
    code: 'CS002',
    layer: LAYERS.parse,
    severity: SEVERITY.error,
    title: '字段含无法解析的记号',
    detail: '字段里出现了既不是数字、也不是合法月份/星期名、也不是 `* - , /` 的记号。这里不猜意图：猜错一次，用户会得到一份看起来正常的报告。',
    witness: 'garbage-token',
  },
  {
    code: 'CS003',
    layer: LAYERS.parse,
    severity: SEVERITY.error,
    title: '字段值越界',
    detail: '数值超出该字段的取值范围（分钟 0-59、小时 0-23、日 1-31、月 1-12、星期 0-7）。越界值不会「自动取模」：它要么被实现拒绝，要么被截断成别的值，两种都不该由本工具替你假设。',
    witness: 'bad-minute',
  },
  {
    code: 'CS004',
    layer: LAYERS.parse,
    severity: SEVERITY.error,
    title: '步长不是正整数',
    detail: '`*/0` 与 `*/-1` 没有定义。除以 0 在多数实现里会抛错，在少数实现里会退化成「每单位一次」——后者是静默的语义放大：你以为关掉了，其实跑得更勤。',
    witness: 'step-zero',
  },
  {
    code: 'CS005',
    layer: LAYERS.parse,
    severity: SEVERITY.error,
    title: '方言不支持的记号',
    detail: '`L`（最后一天）、`W`（最近工作日）、`#`（第 n 个星期几）、`?`（不指定）是 Quartz 家族的扩展，Vixie/POSIX 的 crontab 不认。本工具不把它们翻译成「最接近的普通写法」：翻译是一种猜测，而猜测会让报告看起来比实际更确定。',
    witness: 'quartz-last',
  },
  {
    code: 'CS006',
    layer: LAYERS.parse,
    severity: SEVERITY.info,
    title: '@reboot 没有时间语义',
    detail: '`@reboot` 由守护进程启动时刻决定，与日历无关：它一天可能触发 0 次、1 次或 12 次，取决于重启频率。任何「一年触发多少次」的结论对它都不成立，只能弃权。',
    witness: 'reboot',
  },
  {
    code: 'CS010',
    layer: LAYERS.set,
    severity: SEVERITY.error,
    title: '范围为空（起 > 止）',
    detail: '`5-1` 这种倒序范围在集合语义下是空集。不同实现对它的处理有分歧（报错 / 交换端点 / 空集），但**三种读法都不会触发**——所以「永不触发」这个结论是稳的，而「它会怎么触发」不是。',
    witness: 'reversed-range',
  },
  {
    code: 'CS020',
    layer: LAYERS.satisfiability,
    severity: SEVERITY.error,
    title: '日期部分不可满足',
    detail: '完整枚举一个 400 年周期（146097 天）后一次都不触发。这不是「最近几年没跑」，是「在这个日历里不存在这样的日子」——比如 2 月 30 日、4 月 31 日。作业永远不会执行，而 crontab 本身不会报任何错。',
    witness: 'feb-30',
  },
  {
    code: 'CS021',
    layer: LAYERS.satisfiability,
    severity: SEVERITY.warn,
    title: '只在闰年触发',
    detail: '触发日全部落在 2 月 29 日。看起来是「每年一次」，实际是每 4 年一次，且在 2100 年这样的世纪非闰年会整年缺席。频率按 400 年周期精确给出，不按「大约 4 年」估。',
    witness: 'leap-day',
  },
  {
    code: 'CS022',
    layer: LAYERS.satisfiability,
    severity: SEVERITY.warn,
    title: '频率低于每年一次',
    detail: '400 年周期内触发次数少于 400 次。这类表达式最容易被当成「每年一次」写进值班表，而它可能四年才来一次。',
    witness: 'leap-day',
  },
  {
    code: 'CS023',
    layer: LAYERS.satisfiability,
    severity: SEVERITY.info,
    title: '有月份一次都不触发',
    detail: '表达式里含日字段（如 `31`），而某些月份根本没有这一天。`0 0 31 * *` 读起来像「每月最后一天」，实际只在 7 个月里触发，2/4/6/9/11 月整月静默。',
    witness: 'monthly-31',
  },
  {
    code: 'CS024',
    layer: LAYERS.satisfiability,
    severity: SEVERITY.info,
    title: '触发频率高于每 5 分钟一次',
    detail: '一天超过 288 次。这通常是有意的（心跳、队列轮询），但它也常常是 `*` 与 `*/1` 写混的结果。这里只报事实，不替你判断该不该这么密。',
    witness: 'every-minute',
  },
  {
    code: 'CS030',
    layer: LAYERS.dialect,
    severity: SEVERITY.error,
    title: '日与星期同时受限且未声明方言',
    detail: '两个字段都不是 `*` 时，Vixie 取**并集**（13 号**或**星期五），另一些库取**交集**（13 号**且**星期五）。同一段文本在两种读法下相差几十倍，而文本本身不含任何线索。不声明方言就没有唯一答案——这是弃权，不是挑剔。',
    witness: 'dom-dow-unspecified',
  },
  {
    code: 'CS031',
    layer: LAYERS.dialect,
    severity: SEVERITY.info,
    title: '星期字段用了 7',
    detail: 'Vixie 允许 0 和 7 都表示周日。于是 `1-7` 是周一到周日（7 天），`0-6` 也是 7 天，而 `1-6` 只有 6 天——少一个数字，少一天。这类差一错误在 `1-7` 与 `0-6` 混用的团队里极易发生。',
    witness: 'dow-seven',
  },
  {
    code: 'CS032',
    layer: LAYERS.dialect,
    severity: SEVERITY.info,
    title: '宏已展开',
    detail: '`@daily` 这类宏由实现自己定义。本工具按最常见的展开（`@daily` → `0 0 * * *`）计算，并把展开结果印在报告里——好让你能核对，而不是相信。',
    witness: 'macro-daily',
  },
  {
    code: 'CS033',
    layer: LAYERS.dialect,
    severity: SEVERITY.info,
    title: '两种方言的触发次数差异显著',
    detail: '方言已声明，结论按声明的读法给出；但同一段文本在另一种读法下的次数被一并列出。差异越大，这段文本被复制到另一个系统时出事的概率越高。',
    witness: 'dom-dow-vixie',
  },
  {
    code: 'CS034',
    layer: LAYERS.dialect,
    severity: SEVERITY.warn,
    title: '步长字段的间隔不均匀',
    detail: '`*/7` 在分钟字段上不是「每 7 分钟」：0,7,…,56 之后跨小时只剩 4 分钟，于是每小时 9 次、一天 216 次，而不是 205.7 次。范围长度不能被步长整除时，每个周期的最后一跳总是短的。',
    witness: 'step-7-minutes',
  },
  {
    code: 'CS040',
    layer: LAYERS.evidence,
    severity: SEVERITY.info,
    title: '枚举预算不足，无法证明永不触发',
    detail: '预算小于一个完整周期（146097 天）时，扫完没找到只能说明「这一段里没有」，不能说明「不存在」。此时结论降为未能证明、退出码 3——「没找到」不是「不存在」。',
    witness: 'low-budget',
  },
]);

export const RULE_BY_CODE = new Map(RULES.map((r) => [r.code, r]));
