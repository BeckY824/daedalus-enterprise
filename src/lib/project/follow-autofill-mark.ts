/**
 * T-0814：一条沟通自动填过 / 确认过的记号（记操作日志，不加表），和项目画像的写入落在同一笔事务里。
 * 自动：一条沟通只写一次；确认：自动写过之后覆盖项还能确认，并发的同一份确认只写一次。
 * 两种记号共用「最多推一格」：任一记号带 推 = true，后面的写入不再顺带推进。
 * 保存沟通时已经推过一格的另记 推记号：只算「推过」，不算「填过」（自动填照填，只是不再推）。
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 项目画像项 } from "@/lib/enterprise/dict-kinds";
import { 读现值, 同值 } from "./profile-suggest";
import { 推记号 } from "@/lib/project-core/follow-push-mark";

export const 自动记号 = "ai_profile_auto";
export const 确认记号 = "ai_profile_confirm";

type 事务 = Prisma.TransactionClient;
type 现值表 = ReturnType<typeof 读现值>;

export async function 有记号(followUpId: string, tx: 事务 = prisma): Promise<{ 有: boolean; 推过: boolean }> {
  const 行 = await tx.auditLog.findMany({ where: { entity: "FollowUp", entityId: followUpId, action: { in: [自动记号, 确认记号, 推记号] } }, select: { action: true, detail: true } });
  return { 有: 行.some((x) => x.action !== 推记号), 推过: 行.some((x) => !!x.detail?.includes('"推":true')) };
}

/**
 * 给 带事务内留痕 的两个钩子：前 = 写之前在同一事务里查（回一句话就整次不写；不推 = 这次不顺带推进），后 = 推进之后记记号。
 * 沟通号是浏览器带来的：不是这个项目上的沟通就不查也不记。底 = 确认时拿来算要写什么的现值，事务里已经变了就不写（并发的另一次写过了）
 */
export async function 沟通落笔钩子(me: { id: string; name: string }, o: { 记号: typeof 自动记号 | typeof 确认记号; projectId: string; followUpId: string; 号: string; 键们: string[]; 底?: 现值表 }) {
  const 沟通 = o.followUpId ? await prisma.followUp.findFirst({ where: { id: o.followUpId, projectNode: { projectId: o.projectId } }, select: { id: true } }) : null;
  return {
    前: async (tx: 事务): Promise<{ 拒?: string; 不推?: boolean }> => {
      // 等模型、等人点确认的工夫沟通可能被撤销 / 删掉（软删）：在写入事务里再核一次，没了就整次不写不推（直接查行：只是看不到的沟通不能说成撤销了）
      if (o.followUpId && !(await tx.$queryRaw<unknown[]>`SELECT 1 FROM "FollowUp" WHERE id = ${o.followUpId} AND "deletedAt" IS NULL`).length) return { 拒: "这条沟通已撤销，没有写入" };
      if (o.底) {
        const 行 = await tx.project.findUnique({ where: { id: o.projectId }, select: Object.fromEntries(项目画像项.map((x) => [x.键, true])) });
        const 现 = 读现值((行 ?? {}) as unknown as Record<string, unknown>) as Record<string, string[]>;
        if (o.键们.some((k) => !同值(现[k] ?? [], (o.底 as Record<string, string[]>)[k] ?? []))) return { 拒: "这几项刚被写过了，刷新看看" };
      }
      if (!沟通) return {};
      const 记 = await 有记号(沟通.id, tx);
      if (o.记号 === 自动记号 && 记.有) return { 拒: "这条沟通已经自动填过了" };
      return { 不推: 记.推过 };
    },
    后: async (tx: 事务, 推进: string[]): Promise<void> => {
      if (!沟通) return;
      await tx.auditLog.create({
        data: {
          userId: me.id, userName: me.name, action: o.记号, entity: "FollowUp", entityId: 沟通.id,
          summary: o.记号 === 自动记号 ? "AI 按这条沟通自动填了项目画像" : "按这条沟通确认了 AI 画像建议",
          detail: JSON.stringify({ 号: o.号, 项目: o.projectId, 推: 推进.length > 0 }),
        },
      });
    },
  };
}
