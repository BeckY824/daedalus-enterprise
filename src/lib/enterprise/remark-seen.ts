/**
 * 客户备注就地改「打开时看到的」（T-1740）：库里那句已经不是打开时看到的（别人刚改过）就不写，免得后存的盖掉先存的。
 * 页面给教练、公海看的是打过码的备注，所以比对认打码的样子，回给页面的现值也按同样的打法打，原号码不出去。
 * 没带 看到的（旧页面、别处调用）照旧直接写。
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 公海文字打码 } from "@/lib/biz-core/phone-mask";
import { 名字打码器, 备注打码 } from "@/lib/biz-core/name-mask";

export type 备注撞了 = { ok: false; error: string; 现: string | null };

const 齐 = (v: string | null | undefined) => (v ?? "").replace(/\r\n?/g, "\n").trim();

function 留痕新值(detail: string | null, 字段名: string): string | null {
  const 项 = (JSON.parse(detail ?? "[]") as { 字段: string; 新值?: string }[]).find((x) => x.字段 === 字段名);
  return 项?.新值 === undefined ? null : 齐(项.新值 === "（空）" ? "" : 项.新值);
}

async function 比(客户: string, 看到的: string | null, 要存: string | null, 字段名: string): Promise<{ 撞: 备注撞了 } | { 旧: string | null }> {
  const 行 = await prisma.customer.findUnique({ where: { id: 客户 }, select: { remark: true, pool: true } });
  const 旧 = 行?.remark ?? null;
  const 显 = 备注打码(await 名字打码器(), 公海文字打码(旧, !!行?.pool), 客户);
  if ([旧, 显].some((x) => 齐(x) === 齐(看到的) || 齐(x) === 齐(要存))) return { 旧 };
  const 记 = await 看全部(() => prisma.auditLog.findFirst({
    where: { entity: "Customer", entityId: 客户, detail: { contains: `"字段":"${字段名}"` } },
    orderBy: { at: "desc" },
    select: { userName: true, detail: true },
  }));
  // 最近那条留痕不一定就是这回的改动（交接、号码并进备注不留痕；先写库后记痕）：新值对得上现值才报名字
  const 名 = 记 && 留痕新值(记.detail, 字段名) === 齐(旧) ? 记.userName : null;
  return { 撞: { ok: false, error: `这段刚被${名 ? ` ${名} ` : "别人或系统"}改过，先看看新的再存`, 现: 显 } };
}

/** 写 收到要并进 where 的条件（比完到写之间又被人改了，写不到行 = 同样算撞）。撞了返回要回给页面的话，写成了返回 null */
export async function 备注守着写(客户: string, 看到的: string | null | undefined, 要存: string | null, 字段名: string, 写: (条件: { remark?: string | null }) => Promise<unknown>): Promise<备注撞了 | null> {
  if (看到的 === undefined) { await 写({}); return null; }
  const 先 = await 比(客户, 看到的, 要存, 字段名);
  if ("撞" in 先) return 先.撞;
  try {
    await 写({ remark: 先.旧 });
  } catch (e) {
    if ((e as { code?: string }).code !== "P2025") throw e;
    const 再 = await 比(客户, 看到的, 要存, 字段名);
    if ("撞" in 再) return 再.撞;
    throw e;
  }
  return null;
}
