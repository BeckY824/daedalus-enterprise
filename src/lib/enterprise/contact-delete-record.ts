import { prisma } from "@/lib/prisma";
import { 认回打码号 } from "@/lib/phone";

type 删除记录 = { 姓名?: string; 电话?: string | null; 贡献人id?: string | null };

/**
 * 撤销要从删除时留的那条记录认回的两样：
 *   - 号码：快照里的是打码过的，按记录认回原号；认不回（不是原号打码的样子）照交来的存
 *   - 贡献人（P-挂靠-03 永久保留，T-0872）：他能改自己建的联系人，等于一份权限，所以不放进交回界面的快照、只认服务端记录。
 *     这一版之前删的、本来就没有贡献人的，记录里没有这一格：留空照样撤得回来，不猜、更不记成撤销的人
 */
export async function 认回删掉的(id: string, 交回号: string | null): Promise<{ 号: string | null; 贡献人: string | null; 记名: string | undefined }> {
  const r = await prisma.auditLog.findFirst({
    where: { entity: "Contact", entityId: id, action: "delete" }, orderBy: { at: "desc" }, select: { detail: true },
  });
  let 记: 删除记录 | null = null;
  try { 记 = JSON.parse(r?.detail ?? "null") as 删除记录 | null; } catch { /* 记录坏了就认不回 */ }
  return { 号: 交回号?.includes("*") ? 认回打码号(交回号, 记?.电话 ?? null) : 交回号, 贡献人: 记?.贡献人id ?? null, 记名: 记?.姓名 };
}
