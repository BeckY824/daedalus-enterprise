/**
 * 场景包的服务端共用读取（P2-3.3 阶段二）：预览 / 应用 / 全览三处用同一份「现状」和同一条「当前包」「轻量门」。
 * 不是 "use server" 文件：这里的函数不暴露给浏览器，调用方各自先过 新功能开着("scene-pack") + 能进设置。
 */
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { 授权允许, 能力有效 } from "@/lib/capability";
import { 能力表, type 能力key } from "@/lib/capability-data";
import { 读库能力开关 } from "@/lib/capability-store";
import { getSetting, setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 包名们, 包能力值, type 包名, type 现状值 } from "@/lib/enterprise/scene-packs";
import { 开关现状 } from "./switch-actions";

/** 套用成功时写：当前是哪个包、上一个是哪个包（值 = 包名） */
export const 当前包key = "enterprise.scenePack.current";
export const 上一档key = "enterprise.scenePack.previous";
export const 轻量不提供原因 = "已有业务数据的服务器不提供轻量，避免关掉在用开关";

/** 拼现状值（纯函数）：用已读到的「开关现状」和「库能力开关」拼出预览要的现状；全览已读过这两样，直接拼，不再多读一次 */
export function 拼现状值(r: Extract<Awaited<ReturnType<typeof 开关现状>>, { ok: true }>, 库值: Map<string, boolean>): 现状值 {
  // 三个包 key 的并集（以后某包多一项也不漏）
  const 键们 = [...new Set(包名们.flatMap((n) => Object.keys(包能力值[n])))] as 能力key[];
  // 授权层仍同 能力()
  const 能: Partial<Record<能力key, boolean>> = {};
  for (const k of 键们) 能[k] = 能力有效(k, 库值.get(k)); // 同源：新增 key 要显式 true，现有 key 没设 = 开
  return {
    开关: { ...r.值, no_quota: r.不设配额存 }, 能力: 能, 授权未含: [...键们, 能力表.豁免].filter((k) => !授权允许(k)), 全员: r.全员,
    节点范围: r.节点推进.范围, 字段权限表改过: r.字段权限表改过, 必填进程数: r.节点推进.必填进程数,
  };
}

/** 现在的取值（预览、应用、全览的偏离数共用，指纹两边才对得上） */
export async function 读现状值(): Promise<{ ok: true; 值: 现状值 } | { ok: false; error: string }> {
  const r = await 开关现状();
  if (!r.ok) return { ok: false, error: r.error };
  // 直接读库算有效值，不用 能力() 的进程缓存（最多滞后 3 秒，会盖掉别的进程刚改的值）
  let 库值: Map<string, boolean>;
  try {
    库值 = await 读库能力开关();
  } catch {
    return { ok: false, error: "读设置失败，请稍后重试" };
  }
  return { ok: true, 值: 拼现状值(r, 库值) };
}

/** 库里已有客户 = 在用的服务器：不提供轻量。返回原因；空库返回 null */
export async function 轻量不可用原因(): Promise<string | null> {
  return (await prisma.customer.count()) > 0 ? 轻量不提供原因 : null;
}

const 认包 = (v: unknown): 包名 | null => (typeof v === "string" && (包名们 as readonly string[]).includes(v) ? (v as 包名) : null);

export async function 读当前包(): Promise<{ 当前: 包名 | null; 上一档: 包名 | null }> {
  const [c, p] = await Promise.all([getSetting<unknown>(当前包key), getSetting<unknown>(上一档key)]);
  return { 当前: 认包(c), 上一档: 认包(p) };
}

/** 套用成功后记下当前包；换了包才把原来的当「上一档」，重复套同一个包不顶掉上一档 */
export async function 记当前包(包: 包名): Promise<void> {
  const { 当前 } = await 读当前包();
  if (当前 && 当前 !== 包) await setSetting(上一档key, 当前);
  if (当前 !== 包) await setSetting(当前包key, 包);
}

/**
 * 一次应用的撤回快照（一层：只留最近一次；应用前先写，撤回成功后删）。
 * 每份快照带随机 id：收尾（改写 / 清掉）只在库里那份还是自己开头写下的那份时才动——
 * 两个系统管理员并发时，慢的一方收尾不会删掉 / 盖掉对方刚写的快照。
 */
export const 撤回快照key = "enterprise.scenePack.undo";
export type 撤回项 = { 键: string; 名: string; 从: boolean | string; 到: boolean | string };
export type 撤回快照 = { id: string; 包: 包名; 时间: string; 项: 撤回项[]; 前当前包: 包名 | null; 前上一档: 包名 | null };

export const 新快照id = (): string => randomUUID();

export async function 读撤回快照(): Promise<撤回快照 | null> {
  const v = await getSetting<Partial<撤回快照>>(撤回快照key);
  if (!v || !认包(v.包) || !Array.isArray(v.项) || v.项.length === 0) return null;
  return { id: typeof v.id === "string" ? v.id : "", 包: v.包 as 包名, 时间: String(v.时间 ?? ""), 项: v.项 as 撤回项[], 前当前包: 认包(v.前当前包), 前上一档: 认包(v.前上一档) };
}
/** 无条件写（应用开头那一次：这一刻起「最近一次应用」就是自己） */
export async function 写撤回快照(v: 撤回快照): Promise<void> {
  await setSetting(撤回快照key, v);
}
/** 库里的快照 id 的匹配条件（id 是随机 uuid，不会和别的内容撞；空 id = 没有 id 的旧值，一律不匹配） */
const 是这份 = (id: string) => ({ key: 撤回快照key, value: { contains: `"id":${JSON.stringify(id)}` } });
/** 条件改写：库里那份的 id 还是 旧id 才写，返回写没写成 */
export async function 条件写撤回快照(旧id: string, 新: 撤回快照): Promise<boolean> {
  if (!旧id) return false;
  const r = await prisma.setting.updateMany({ where: 是这份(旧id), data: { value: JSON.stringify(新) } });
  invalidateSettingsCache();
  return r.count > 0;
}
/** 条件清：库里那份的 id 还是 id 才删，返回删没删成 */
export async function 条件清撤回快照(id: string): Promise<boolean> {
  if (!id) return false;
  const r = await prisma.setting.deleteMany({ where: 是这份(id) });
  invalidateSettingsCache();
  return r.count > 0;
}
/** 撤回后把「当前包 / 上一档」放回应用前的样子（应用前没有 = 删掉） */
export async function 还原当前包(前当前包: 包名 | null, 前上一档: 包名 | null): Promise<void> {
  for (const [key, v] of [[当前包key, 前当前包], [上一档key, 前上一档]] as const) {
    if (v) await setSetting(key, v);
    else await prisma.setting.deleteMany({ where: { key } });
  }
  invalidateSettingsCache();
}

/**
 * 撤回成功收尾：条件清快照 + 还原当前包 / 上一档，同一个事务（T-0309）。
 * 清的 count 为 0（别人期间又应用了、快照换了）就不往下写；还原写失败整个回滚，快照不清、管理员可再撤。
 * 返回快照是否清掉了（= 当前包是否还原了）。
 */
export async function 清撤回快照并还原当前包(id: string, 前当前包: 包名 | null, 前上一档: 包名 | null): Promise<boolean> {
  if (!id) return false;
  try {
    return await prisma.$transaction(async (tx) => {
      const r = await tx.setting.deleteMany({ where: 是这份(id) });
      if (r.count === 0) return false;
      for (const [key, v] of [[当前包key, 前当前包], [上一档key, 前上一档]] as const) {
        if (v) {
          const raw = JSON.stringify(v);
          await tx.setting.upsert({ where: { key }, update: { value: raw }, create: { key, value: raw } });
        } else await tx.setting.deleteMany({ where: { key } });
      }
      return true;
    });
  } finally {
    invalidateSettingsCache();
  }
}
