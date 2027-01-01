/**
 * 飞书补推请求（一次性运维口，无界面、无接口）：
 * 在库里写 Setting `ent.feishuRepush` = {"ids":["通知id",…]}，下一次夜扫钟由服务自己把其中「没推 / 失败」的通知补推到飞书。
 * - 读到键就先删（防重复），最多取前 20 个 id；键不存在直接返回 0
 * - 本来就只发站内的行（feishuError 写明的、静音记号、站内合并行）不推
 * - 只动 feishuStatus 为「没推」「失败」的行：改回「待推」再交给 推通知们（开关关 / 没配应用照旧记「没推」）；已推的不重推
 * - 写 1 条审计「飞书补推 N 条」；返回补推了几条
 */
import { 查通知 } from "@/lib/pack-write/notice";
import { 包库 } from "@/lib/pack-db";
import { invalidateSettingsCache } from "@/lib/settings";
import { recordAudit } from "@/lib/audit";
import { 分段查, 分段写 } from "@/lib/sql-chunk";
import { 推通知们 } from "@/packs/feishu/lib/feishu-push";

const prisma = 包库("飞书");

export const 补推请求键 = "ent.feishuRepush";
export const 补推上限 = 20;

/** 写在 feishuError 里、表示这行本来就不该上飞书的几种话 */
const 只站内 = /只发站内|^静音记号不推送$|^站内合并行不推/;

export async function 处理重推请求(现在: Date = new Date()): Promise<number> {
  const 行 = await prisma.setting.findUnique({ where: { key: 补推请求键 } });
  if (!行) return 0;
  const 删 = await prisma.setting.deleteMany({ where: { key: 补推请求键 } });
  if (!删.count) return 0;
  invalidateSettingsCache();
  let ids: string[] = [];
  try {
    const j = JSON.parse(行.value) as { ids?: unknown };
    if (Array.isArray(j?.ids)) ids = [...new Set(j.ids.filter((x): x is string => typeof x === "string" && x !== ""))].slice(0, 补推上限);
  } catch {
    console.warn("[飞书补推] 键格式不对，已删", 行.value.slice(0, 200));
    return 0;
  }
  if (!ids.length) {
    console.warn("[飞书补推] 键里没有可用 id，已删");
    return 0;
  }
  const 待补 = (await 分段查(ids, (段) => 查通知("飞书", prisma, { where: { id: { in: 段 }, feishuStatus: { in: ["没推", "失败"] } }, select: { id: true, feishuError: true } }))).filter((r) => !只站内.test(r.feishuError ?? "")).map((r) => r.id);
  if (!待补.length) {
    console.warn("[飞书补推] 这些通知都已推过、只发站内或不存在", ids);
    return 0;
  }
  const 改 = await 分段写(待补, (段) => prisma.entNotice.updateMany({ where: { id: { in: 段 }, feishuStatus: { in: ["没推", "失败"] } }, data: { feishuStatus: "待推", feishuError: null, feishuAt: 现在 } }));
  await 推通知们(待补);
  await recordAudit({ user: { id: "system", name: "系统" }, action: "update", entity: "Setting", entityId: 补推请求键, summary: `飞书补推 ${改.count} 条`, detail: { ids: 待补 } });
  return 改.count;
}
