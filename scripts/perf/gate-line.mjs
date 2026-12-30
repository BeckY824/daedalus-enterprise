/**
 * 速度闸门的「机器系数」（T-0726）。
 *
 * 为什么要有：CI 的 ubuntu-latest 机器忽快忽慢，同一份代码在快机上各页 p95 约 120–330 ms，在慢机上 410–580 ms（极慢的 1000 ms），
 * 线固定 400 时，慢机就把没变的代码判红；红了起「重测」换新机器，新机还是慢（连抽到慢机）就整条红，只能人工 rerun。
 *
 * 做法：线 × 机器系数，系数 = min(探针系数, 单人基线系数, 上限)，且不小于 1（只放宽、不收紧）：
 *   探针系数   = 本轮纯 CPU 探针耗时 / 快机基准（machine-ref.json 的 probeRefMs）。探针不跑任何业务代码，
 *                所以业务代码变慢它不会跟着变——这是「代码真慢」和「机器慢」的分界。
 *   单人基线系数 = 本轮单人基线（一个销售顺序开每页）各项 p50 的中位数 / 快机基准（singleRefMs）。它含业务代码，
 *                但取 10 项的中位数，一两页变慢推不动它；它给探针兜底：探针说机器慢、但应用本身没变慢时，系数跟着小的那个走。
 *   两个都说慢才放宽；任何一个缺基准（0 / 不是数）= 该项不放宽；系数上限 maxFactor（默认 1.5，线最多 400 → 600）。
 * 业务代码全站变慢（中间件、外壳、鉴权）：探针不变 → 快机上系数还是 1，线不动，照红；慢机上单人基线会跟着抬，但探针系数封着，最多 1.5 倍，慢 2 倍照红。
 * 某页变慢：单人基线中位数不动，系数由机器决定，线放宽的幅度小于一个真回归（见 tests/perf-gate-line.test.ts）。
 * 出错数、首屏 JS 线、四页只报不拦：都不受系数影响。
 */
import crypto from "node:crypto";
import zlib from "node:zlib";

/** 固定工作量（和业务无关）：伪随机缓冲 gzip + sha256 + JSON 来回 + 排序；每次内容完全相同。 */
function 一轮工作() {
  let x = 123456789;
  const 下一个 = () => (x = (Math.imul(x, 1103515245) + 12345) >>> 0);
  const buf = Buffer.alloc(2 * 1024 * 1024);
  for (let i = 0; i < buf.length; i += 4) buf.writeUInt32LE(下一个() & 0x0f0f0f0f, i);
  zlib.gzipSync(buf, { level: 6 });
  let h = buf;
  for (let i = 0; i < 6; i++) h = crypto.createHash("sha256").update(h).update(buf.subarray(0, 1 << 20)).digest();
  const 对象 = Array.from({ length: 20000 }, (_, i) => ({ id: i, n: `名${下一个() % 1000}`, v: 下一个() % 10007, t: [i % 7, i % 11] }));
  const 回 = JSON.parse(JSON.stringify(对象));
  回.sort((a, b) => a.v - b.v || a.id - b.id);
  const 数 = Float64Array.from({ length: 300000 }, () => 下一个());
  数.sort();
  return 回.length + 数.length + h.length;
}

/** 量一次机器速度（毫秒，越小越快）：先热身 1 轮，再取 次数 轮的中位数。 */
export function 机器探针(次数 = 5, 现在 = () => performance.now()) {
  一轮工作();
  const 各 = [];
  for (let i = 0; i < 次数; i++) { const t = 现在(); 一轮工作(); 各.push(现在() - t); }
  各.sort((a, b) => a - b);
  return +各[(各.length - 1) >> 1].toFixed(1);
}

const 是数 = (v) => typeof v === "number" && Number.isFinite(v) && v > 0;
const 中位 = (xs) => { const s = xs.filter(是数).sort((a, b) => a - b); return s.length ? s[(s.length - 1) >> 1] : null; };

/** 单人基线（{ "首页 HTML": { p50 }, … }）各项 p50 的中位数 */
export function 单人中位(single) {
  return 中位(Object.values(single ?? {}).map((v) => v?.p50));
}

/**
 * 机器系数。探针 = 本轮探针 ms（可传多次，取最小——偏保守）；基准 = { probeRefMs, singleRefMs, maxFactor }。
 * 返回 { factor, probeFactor, singleFactor, probeMs, singleMs, calibrated, note }
 */
export function 机器系数({ 探针, 单人, 基准 }) {
  const 上限 = 是数(基准?.maxFactor) ? 基准.maxFactor : 1.5;
  const 探针值 = Array.isArray(探针) ? Math.min(...探针.filter(是数)) : 探针;
  const 比 = (值, 参照) => (是数(值) && 是数(参照) ? Math.max(1, 值 / 参照) : 1);
  const probeFactor = 比(探针值, 基准?.probeRefMs);
  const singleFactor = 比(单人, 基准?.singleRefMs);
  const calibrated = 是数(基准?.probeRefMs) && 是数(基准?.singleRefMs);
  const factor = calibrated ? +Math.min(probeFactor, singleFactor, 上限).toFixed(3) : 1;
  const note = calibrated ? "" : "基准没填（machine-ref.json 的 probeRefMs / singleRefMs 为 0）：只记录探针，不放宽线";
  return { factor, probeFactor: +probeFactor.toFixed(3), singleFactor: +singleFactor.toFixed(3), probeMs: 是数(探针值) ? 探针值 : null, singleMs: 是数(单人) ? 单人 : null, maxFactor: 上限, calibrated, note };
}

/** 有效线 = 线 × 系数（取整到 0.1 ms） */
export const 有效线 = (线, 系数) => +(线 * 系数).toFixed(1);

/** 裁判：load.pages = { "首页 HTML": { p95 }, … }；返回超线清单，格式和 enterprise-p95.mjs 原来的一致 */
export function 超线清单(pages, 线) {
  return Object.entries(pages ?? {}).filter(([, v]) => v.p95 != null && v.p95 >= 线).map(([k, v]) => `${k} p95 ${v.p95} ms`);
}
