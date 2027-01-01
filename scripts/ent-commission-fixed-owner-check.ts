/**
 * T-1291 只读清点：已固定、但没记固定时负责人的提成单，固定时的负责人能不能从操作日志推出来。不写库。
 * 可推 = 该项目有一条带「负责人」、时刻和固定时刻相差 1 分钟以内的固定类日志（确认结算当场固定、补底价当场固定、补固定、汇率补齐固定）。
 * 其余列「推不准」（转让过没有、转给谁要人工看）。只打印条数和项目编号，不打印名字。
 * 用法：npx tsx scripts/ent-commission-fixed-owner-check.ts（读 DATABASE_URL）
 */
import { PrismaClient } from "../src/generated/prisma";
import { 补固定动作, 补汇率固定头 } from "../src/lib/project-core/settle-words";

async function main() {
  const db = new PrismaClient();
  try {
    const 行 = await db.entCommission.findMany({ where: { fixedAt: { not: null }, fixedOwnerId: null }, select: { projectId: true, fixedAt: true, project: { select: { ownerId: true } } } });
    let 同现任 = 0, 异现任 = 0;
    const 不准: string[] = [];
    for (const r of 行) {
      const 日志 = await db.auditLog.findMany({ where: { entity: "Project", entityId: r.projectId, at: { gte: new Date(r.fixedAt!.getTime() - 60_000), lte: new Date(r.fixedAt!.getTime() + 60_000) } }, select: { action: true, summary: true, detail: true } });
      const 人 = new Set<string>();
      for (const l of 日志) {
        let d: { 负责人?: unknown; 固定了提成?: unknown } = {};
        try { d = JSON.parse(l.detail ?? "{}"); } catch { continue; }
        if (typeof d.负责人 === "string" && (d.固定了提成 === true || l.action === 补固定动作 || l.summary.startsWith(补汇率固定头))) 人.add(d.负责人);
      }
      if (人.size !== 1) 不准.push(r.projectId);
      else if (人.has(r.project.ownerId)) 同现任++;
      else 异现任++;
    }
    console.log(`已固定没记负责人 ${行.length} 条：日志可推 ${同现任 + 异现任} 条（和现负责人相同 ${同现任}、不同 ${异现任}），推不准 ${不准.length} 条`);
    for (const id of 不准) console.log(`推不准 ${id}`);
  } finally {
    await db.$disconnect();
  }
}
void main();
