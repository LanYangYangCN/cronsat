// cronsat · L0 叶子模块：位集合
// 本模块不 import 任何内部模块。
//
// 字段取值集合是有限小整数集（分钟 60、小时 24、日 31、月 12、星期 7），
// 用 Uint8Array 当位图：判成员是一次下标，枚举成员是一次线性扫描。
// 146097 天 × 每字段一次判成员 = 约 60 万次下标访问，不需要更花哨的结构。

/** 新建一张 size 位的空位图（下标 0..size-1）。 */
export function emptyMask(size) {
  return new Uint8Array(size);
}

/** 置位。越界直接抛错：静默忽略会让「字段值越界」变成「值丢了」。 */
export function setBit(mask, i) {
  if (!Number.isInteger(i) || i < 0 || i >= mask.length) {
    throw new RangeError(`位图下标越界：${i}（容量 ${mask.length}）`);
  }
  mask[i] = 1;
}

export function hasBit(mask, i) {
  return mask[i] === 1;
}

export function countBits(mask) {
  let n = 0;
  for (let i = 0; i < mask.length; i += 1) if (mask[i] === 1) n += 1;
  return n;
}

export function isEmpty(mask) {
  for (let i = 0; i < mask.length; i += 1) if (mask[i] === 1) return false;
  return true;
}

/** 位图 → 升序取值数组。 */
export function maskValues(mask) {
  const out = [];
  for (let i = 0; i < mask.length; i += 1) if (mask[i] === 1) out.push(i);
  return out;
}

/** 两张位图是否完全相同（用于 compare 的字段级差异）。 */
export function masksEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
  return true;
}

/** 位图 → `0,7,14` 这样的紧凑描述（相邻差值恒为 1 时折叠成区间）。 */
export function describeMask(mask) {
  const values = maskValues(mask);
  if (values.length === 0) return '（空集）';
  const parts = [];
  let start = values[0];
  let prev = values[0];
  for (let i = 1; i <= values.length; i += 1) {
    const cur = values[i];
    if (cur === prev + 1) {
      prev = cur;
      continue;
    }
    parts.push(start === prev ? `${start}` : `${start}-${prev}`);
    start = cur;
    prev = cur;
  }
  return parts.join(',');
}
