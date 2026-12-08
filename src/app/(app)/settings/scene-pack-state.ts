/**
 * 场景包的服务端共用读取（P2-3.3 阶段二）：预览 / 应用 / 全览三处用同一份「现状」和同一条「当前包」「轻量门」。
 * 不是 "use server" 文件：这里的函数不暴露给浏览器，调用方各自先过 新功能开着("scene-pack") + 能进设置。
 */
import { prisma } from "@/lib/prisma";
import { 授权允许, 能力有效 } from "@/lib/capability";
import type { 能力key } from "@/lib/capability-data";
import { 读库能力开关 } from "@/lib/capability-store";
import { getSetting, setSetting } from "@/lib/settings";
import { 包名们, 包能力值, type 包名, type 现状值 } from "@/lib/scene-packs";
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
    开关: r.值, 能力: 能, 授权未含: 键们.filter((k) => !授权允许(k)), 全员: r.全员,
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
