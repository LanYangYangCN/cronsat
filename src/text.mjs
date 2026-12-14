// cronsat · L0 叶子模块：显示宽度与对齐
// 本模块不 import 任何内部模块。
//
// 报告里全是中英混排的表格。`String.prototype.length` 数的是 UTF-16 码元，
// 一个汉字算 1，屏幕上占 2 列 —— 用它算列宽，整张表会逐行左移。
// 这里只处理本项目实际会出现的字符（ASCII、CJK、全角标点），不做通用 UAX#11 实现。

const WIDE_RANGES = [
  [0x1100, 0x115f],
  [0x2e80, 0x303e],
  [0x3041, 0x33ff],
  [0x3400, 0x4dbf],
  [0x4e00, 0x9fff],
  [0xa000, 0xa4cf],
  [0xac00, 0xd7a3],
  [0xf900, 0xfaff],
  [0xfe30, 0xfe4f],
  [0xff00, 0xff60],
  [0xffe0, 0xffe6],
  [0x1f300, 0x1f64f],
  [0x1f900, 0x1f9ff],
  [0x20000, 0x3fffd],
];

function isWide(cp) {
  for (const [lo, hi] of WIDE_RANGES) {
    if (cp >= lo && cp <= hi) return true;
  }
  return false;
}

/** 字符串在等宽终端里占的列数。 */
export function displayWidth(text) {
  let w = 0;
  for (const ch of String(text)) {
    w += isWide(ch.codePointAt(0)) ? 2 : 1;
  }
  return w;
}

/** 按显示宽度右补空格（超宽不截断，宁可撑破也不丢字）。 */
export function padEnd(text, width) {
  const s = String(text);
  const gap = width - displayWidth(s);
  return gap > 0 ? s + ' '.repeat(gap) : s;
}

/** 按显示宽度左补空格。 */
export function padStart(text, width) {
  const s = String(text);
  const gap = width - displayWidth(s);
  return gap > 0 ? ' '.repeat(gap) + s : s;
}

/** 把多列文本按各自宽度对齐成一行。 */
export function columns(cells, widths, gap = 2) {
  return cells.map((c, i) => padEnd(c, widths[i])).join(' '.repeat(gap)).replace(/\s+$/, '');
}

/** 一组单元格 → 各列宽度。 */
export function widthsOf(rows, gap = 2) {
  const n = Math.max(...rows.map((r) => r.length));
  const widths = new Array(n).fill(0);
  for (const row of rows) {
    for (let i = 0; i < row.length; i += 1) {
      widths[i] = Math.max(widths[i], displayWidth(String(row[i])));
    }
  }
  return widths.map((w) => w + 0 * gap);
}
