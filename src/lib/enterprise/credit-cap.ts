/**
 * 成员月点数上限（二阶段 8.2，总表 M-版本-07 / M-版本-12）。
 *
 * 存法：组织设置里一个键 entCreditMemberCap，值 { [成员id]: 月上限点数 }；没有这个人 = 不限（默认，老行为不变）。
 * 不另建表、不加 User 列：不动库结构（不用迁移、不动 control.prisma），30 人规模一个小 JSON 够用，读走设置缓存。
 * 本月已用点数不存，从账本现算（credit.ts 本月已用点数），避免两份账不一致。
 * 判定在 credit-meter 的 计量调用 里、冻结前（接进现有判定链）；这里只管存取和留痕。
 */
import { getSetting, invalidateSettingsCache } from "@/lib/settings";
import { 查完再写 } from "@/lib/check-then-write";
import { recordAudit } from "@/lib/audit";
import { 单笔上限 } from "./credit";

export const 月上限键 = "entCreditMemberCap";

/** 月上限只认 1 ~ 100 万的整数（0 没有意义：要停某人用，走停用；和单笔上限同一个顶，成员表格子放得下 7 位数）；null / 空 = 不限 */
export function 规整月上限(v: unknown): number | null | "非法" {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isSafeInteger(n) || n < 1 || n > 单笔上限) return "非法";
  return n;
}

/** 读全部：值不合法的项当不限丢掉 */
export async function 读月上限们(): Promise<Record<string, number>> {
  const raw = await getSetting<Record<string, unknown>>(月上限键);
  const 出: Record<string, number> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return 出;
  for (const [id, v] of Object.entries(raw)) {
    const n = 规整月上限(v);
    if (typeof n === "number") 出[id] = n;
  }
  return 出;
}

/** 某成员的月上限；不限 = null */
export async function 取月上限(用户: string): Promise<number | null> {
  return (await 读月上限们())[用户] ?? null;
}

/** 设 / 清某成员的月上限（null = 清回不限），留痕：谁、旧值、新值。新旧一样不写不留痕。调用方负责权限 */
export async function 改月上限(参数: { 操作人: { id: string; name: string }; 成员: { id: string; name: string }; 新值: number | null }): Promise<{ 旧值: number | null; 新值: number | null; 变了: boolean }> {
  const 新 = 规整月上限(参数.新值);
  if (新 === "非法") throw new Error("月上限要是正整数，留空表示不限");
  // 读改写放进一个事务、事务内直读 Setting 行再写（照 credit.ts 查完再写）：两位管理员同时改不同成员不丢更新
  const { 旧, 变了 } = await 查完再写(async (tx) => {
    const 行 = await tx.setting.findUnique({ where: { key: 月上限键 } });
    let 原: unknown = null;
    try { 原 = 行 ? JSON.parse(行.value) : null; } catch { /* 坏 JSON 当没有 */ }
    const 全: Record<string, number> = {};
    if (原 && typeof 原 === "object" && !Array.isArray(原)) {
      for (const [id, v] of Object.entries(原 as Record<string, unknown>)) {
        const n = 规整月上限(v);
        if (typeof n === "number") 全[id] = n;
      }
    }
    const 旧值 = 全[参数.成员.id] ?? null;
    if (旧值 === 新) return { 旧: 旧值, 变了: false };
    if (新 === null) delete 全[参数.成员.id];
    else 全[参数.成员.id] = 新;
    const raw = JSON.stringify(全);
    await tx.setting.upsert({ where: { key: 月上限键 }, update: { value: raw }, create: { key: 月上限键, value: raw } });
    return { 旧: 旧值, 变了: true };
  });
  if (!变了) return { 旧值: 旧, 新值: 新, 变了: false };
  invalidateSettingsCache();
  const 话 = (n: number | null) => (n === null ? "不限" : `${n} 点`);
  await recordAudit({
    user: 参数.操作人, action: "update", entity: "Setting", entityId: 月上限键,
    summary: `把「${参数.成员.name}」的每月点数上限从 ${话(旧)} 改为 ${话(新)}`,
    detail: { 成员id: 参数.成员.id, 旧值: 旧, 新值: 新 },
  });
  return { 旧值: 旧, 新值: 新, 变了: true };
}
