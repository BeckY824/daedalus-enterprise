/**
 * 合同变更财务同意了、签好件还没传时换了负责人：新负责人收一条「签好后请上传」；撤销转让跟着收回（T-1716）。
 * 由 invoice-ask-taken.ts 的接手告知、收回带着走，不另开入口。键和同意时那条同式、尾上加「:接手」，
 * 要不要办由 notice-live 按现况认。不写金额。从不抛
 */
import { 查通知 } from "@/lib/pack-write/notice";
import { 读人员 } from "@/lib/pack-read";
import { 包库 } from "@/lib/pack-db";
import { 看全部 } from "@/lib/team-scope";
import { 分段写, 分段查 } from "@/lib/sql-chunk";
import { 无负责人占位邮箱 } from "@/lib/pool";
import { 按能开发 } from "@/lib/enterprise/notice-open";
import { 显名列 } from "@/lib/enterprise/customer-title";
import { 通知里的项目名 } from "@/lib/enterprise/notice-mask";
import { 项目不在公海 } from "@/lib/project/pool-cond";
import { 到卡 } from "@/lib/project/proof-card";
import { 变更卡落点 } from "@/lib/project/contract-card";
import { 财务板块开着 } from "@/lib/project/finance-board/switch";
import { 丢了 } from "@/packs/finance/lib/board/change-guard";
import { 已取消项目 } from "@/lib/project/finance-board/states";

const prisma = 包库("财务");

const 键头 = "contract-change:";
const 尾 = ":接手";

export async function 告诉接手人要传签好件(接手人: string, 给: { 客户?: readonly string[]; 项目?: readonly string[] }, 现在: Date = new Date()): Promise<void> {
  if (!接手人 || !财务板块开着()) return;
  try {
    await 看全部(async () => {
      const 列 = { id: true, projectId: true, project: { select: { name: true, result: true, exceptionCategoryId: true, customer: { select: 显名列 } } } } as const;
      const 归他 = { ownerId: 接手人, deletedAt: null, ...项目不在公海 };
      // 发起人本人同意时已经收过那一条，换他负责就自己变成要办
      const 条件 = { status: "已同意", byUserId: { not: 接手人 } };
      const 们 = [
        ...(await 分段查([...new Set(给.客户 ?? [])], (段) => prisma.entContractChange.findMany({ where: { ...条件, project: { ...归他, customerId: { in: 段 } } }, select: 列 }))),
        ...(await 分段查([...new Set(给.项目 ?? [])], (段) => prisma.entContractChange.findMany({ where: { ...条件, project: { ...归他, id: { in: 段 } } }, select: 列 }))),
      ].filter((c) => !丢了(c.project) && !已取消项目(c.project));
      if (!们.length) return;
      const u = await 读人员("财务").user.findUnique({ where: { id: 接手人 }, select: { active: true, email: true } });
      if (!u?.active || u.email === 无负责人占位邮箱) return;
      for (const c of 们) {
        await 按能开发([接手人], {
          kind: "合同变更",
          title: `合同变更财务同意了，签好后请上传：${通知里的项目名(c.project.name, c.project.customer)}`,
          link: 到卡(c.projectId, 变更卡落点),
          key: `${键头}${c.id}:已同意:${现在.getTime()}${尾}`,
        });
      }
    });
  } catch (e) {
    console.warn("[接手签好件] 通知没发出：", e instanceof Error ? e.message : e);
  }
}

/** 撤销转让后：接手时发的、还没读的那条，项目不归他了就删掉；同意时发的和读过的不动 */
export async function 收回接手签好件(接手人: string): Promise<void> {
  try {
    const 们 = await 查通知("财务", prisma, { where: { userId: 接手人, readAt: null, dedupeKey: { startsWith: 键头, endsWith: 尾 } }, select: { id: true, dedupeKey: true } });
    if (!们.length) return;
    const 指 = (k: string) => k.slice(键头.length).split(":")[0];
    const 还归他 = new Set((await 看全部(() => 分段查([...new Set(们.map((n) => 指(n.dedupeKey)))], (段) => prisma.entContractChange.findMany({ where: { id: { in: 段 }, project: { ownerId: 接手人 } }, select: { id: true } })))).map((c) => c.id));
    const 删 = 们.filter((n) => !还归他.has(指(n.dedupeKey))).map((n) => n.id);
    await 分段写(删, (段) => prisma.entNotice.deleteMany({ where: { id: { in: 段 }, readAt: null } }));
  } catch (e) {
    console.warn("[接手签好件] 撤销后没收回：", e instanceof Error ? e.message : e);
  }
}
