/**
 * 能力开关的存取（P2-L3i 阶段 1）：值存在 Setting 表，键 `enterprise.cap.<key>`，内容是 JSON 的 true / false。
 *
 * 为什么单独一份进程内缓存：`能力()` 是同步的、每个业务入口都调，不能 await 查库；
 * 现有设置缓存（settings.ts）是异步的，接不上。做法照它的规矩：
 *  - 读 = 同步看本进程缓存；没载过、或超过 `兜底毫秒` 就在后台重读一遍，这次先给旧的（没载过给 undefined = 不干预）；
 *  - 写（`写能力开关`）= 先落库再把本进程缓存换成库里的新值，本进程马上看到；
 *  - 多进程共用一个库：别的进程写了，本进程最多 `兜底毫秒` 后换上；启动时 `载入能力开关()` 先载一遍（instrumentation）。
 * 库里没有任何 `enterprise.cap.*` 键 = 缓存是空表 = 每个 key 都是 undefined = 「不干预」，行为和接线之前完全一样。
 *
 * 这个文件不能静态 import prisma / settings（capability.ts 要 import 它，capability.ts 要保持轻）；查库用动态 import。
 */

import { 能力表 } from "./capability-data";
import { 交接痕起键 } from "./enterprise/offboard-creator";
export const 能力键前缀 = "enterprise.cap.";
/** 缓存最长用多久（毫秒），到了后台重读 */
export const 兜底毫秒 = 3_000;

type 载入器 = () => Promise<Map<string, string>>;

const g = globalThis as unknown as {
  __capStore?: { 值: Map<string, boolean>; 到: number; 载过: boolean; 在读: Promise<void> | null; 版: number };
};
function 仓() {
  return (g.__capStore ??= { 值: new Map(), 到: 0, 载过: false, 在读: null, 版: 0 });
}

/** 直接读库：场景包预览 / 应用要看最新的，不走任何缓存 */
async function 默认载入(): Promise<Map<string, string>> {
  const { prisma } = await import("./prisma");
  const rows = await prisma.setting.findMany({ where: { key: { startsWith: 能力键前缀 } } });
  return new Map(rows.map((r) => [r.key, r.value]));
}
/**
 * 后台重读用这个：读设置缓存（lib/settings.ts，按库指纹校验、不比原来旧），不再每 3 秒另发一句 LIKE。
 * 原来的 LIKE 撞不撞上全看时钟，查询条数用例时多时少一句（12-14）
 */
async function 缓存载入(): Promise<Map<string, string>> {
  const { 设置原值按前缀 } = await import("./settings");
  return 设置原值按前缀(能力键前缀);
}
let 载入源: 载入器 | null = null;
/** 仅测试用：换查库的函数。返回还原函数 */
export function 注入能力载入器(f: 载入器): () => void {
  const 旧 = 载入源;
  载入源 = f;
  return () => {
    载入源 = 旧;
  };
}

/** 库里的原文 → 布尔；不是 true / false 的（坏数据）一律当没设 */
export function 解析能力值(raw: string): boolean | undefined {
  try {
    const v = JSON.parse(raw);
    return typeof v === "boolean" ? v : undefined;
  } catch {
    return undefined;
  }
}

function 换上(m: Map<string, string>): void {
  const s = 仓();
  const 新 = new Map<string, boolean>();
  for (const [k, raw] of m) {
    if (!k.startsWith(能力键前缀)) continue;
    const v = 解析能力值(raw);
    if (v !== undefined) 新.set(k.slice(能力键前缀.length), v);
  }
  s.值 = 新;
  s.到 = Date.now() + 兜底毫秒;
  s.载过 = true;
}

/** 重读一遍（同时来的合成一次）。读的过程中本进程写过（版变了）就不放这次读到的，可能是写之前的 */
export function 载入能力开关(): Promise<void> {
  const s = 仓();
  if (s.在读) return s.在读;
  const 版 = s.版;
  const p = (载入源 ?? 缓存载入)()
    .then((m) => {
      if (仓().版 === 版) 换上(m);
    })
    .finally(() => {
      if (仓().在读 === p) 仓().在读 = null;
    });
  s.在读 = p;
  return p;
}

/** 直接读库（不走进程缓存）：key → 布尔，坏数据当没设。场景包预览 / 应用用它，不被最多 3 秒的缓存滞后误导 */
export async function 读库能力开关(): Promise<Map<string, boolean>> {
  const m = await (载入源 ?? 默认载入)();
  const 结 = new Map<string, boolean>();
  for (const [k, raw] of m) {
    if (!k.startsWith(能力键前缀)) continue;
    const v = 解析能力值(raw);
    if (v !== undefined) 结.set(k.slice(能力键前缀.length), v);
  }
  return 结;
}

/** 同步读：显式 false = 关，true = 开，undefined = 不干预。读不到、读失败一律 undefined */
export function 读能力开关(key: string): boolean | undefined {
  const s = 仓();
  if (s.到 <= Date.now()) { // 仓() 初始 到 = 0，第一次照样触发；失败也靠 到 退避（不能再加「没载过」，否则一直失败就每次调用都查库）
    // 没载过也先给 undefined（不干预）；失败只当没读到，下次再试
    void 载入能力开关().catch(() => {
      s.到 = Date.now() + 兜底毫秒; // 失败也退避一个周期，别每次调用都查库
    });
  }
  return s.值.get(key);
}

/** 写：先落库，再让本进程缓存立刻是新值。值 undefined = 删掉这个键（回到不干预） */
export async function 写能力开关(key: string, 值: boolean | undefined): Promise<void> {
  const { prisma } = await import("./prisma");
  const 库键 = 能力键前缀 + key;
  if (key === 能力表.原因填写 && 值 === true) await 记交接痕起点(); // 先记时刻再开开关
  if (值 === undefined) await prisma.setting.deleteMany({ where: { key: 库键 } });
  else await prisma.setting.upsert({ where: { key: 库键 }, update: { value: JSON.stringify(值) }, create: { key: 库键, value: JSON.stringify(值) } });
  // 设置缓存没有指纹时最多用 3 秒旧的：本进程刚写的，后台重读不能读回写之前的
  (await import("./settings")).invalidateSettingsCache();
  const s = 仓();
  s.版++;
  s.在读 = null;
  const 新 = new Map(s.值);
  if (值 === undefined) 新.delete(key);
  else 新.set(key, 值);
  s.值 = 新;
  s.载过 = true;
  s.到 = Date.now() + 兜底毫秒;
}

/**
 * 离职交接痕的切换时刻（T-1041）：只记头一次，之后关了再开也不动。开开关时记；开关是脚本直接写库打开的，
 * 第一笔手填原因存进去之前由写入口记（事务外调）
 */
export async function 记交接痕起点(现在: Date = new Date()): Promise<void> {
  const { prisma } = await import("./prisma");
  if (await prisma.setting.findUnique({ where: { key: 交接痕起键 }, select: { key: true } })) return;
  await prisma.setting.upsert({ where: { key: 交接痕起键 }, update: {}, create: { key: 交接痕起键, value: JSON.stringify(现在.toISOString()) } });
  (await import("./settings")).invalidateSettingsCache();
}

/** 仅测试用：清空本进程缓存（后台重读走设置缓存，那一份一起清，同 invalidateSettingsCache） */
export function 清能力缓存(): void {
  g.__capStore = undefined;
  Object.assign(globalThis, { __settingsCache: new Map(), __settingsLoading: new Map() });
}
