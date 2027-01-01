/**
 * 交接条要的单子一句取回（T-1752）：等我确认、我发起的、我被作废的，和审核那三组（所有待审核、我被驳回的）。
 * 客户列表每次打开都要读这两处（customers/handover-actions.ts、handover-review-read.ts），同一次请求共用这一份、各自在内存里分。
 * 要在 看全部 里调：单子里的客户还不归看的人
 */
import type { EntHandover } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 请求内记住 } from "@/lib/request-memo";
import { 在路上条件, 待审核, 待确认, 已作废 } from "@/lib/biz-core/handover-db";
import { 移交作废天数 } from "@/lib/biz-core/handover-expire-days";

export const 已驳回 = "已驳回";
const 起点 = () => new Date(Date.now() - 移交作废天数 * 24 * 3_600_000);

export const 我相关的交接 = (我: string): Promise<EntHandover[]> =>
  请求内记住(`我相关的交接:${我}`, () => prisma.entHandover.findMany({
    where: { OR: [
      { status: 待确认, toUserId: 我 },
      { status: 在路上条件, byUserId: 我 },
      { status: { in: [已作废, 已驳回] }, byUserId: 我, doneAt: { gte: 起点() } },
      { status: 待审核, kind: "转让" },
    ] },
    orderBy: { createdAt: "desc" },
  }));

/**
 * 还没走完的移交（转让、离职都在里面），旧的在前。只取没走完的（本人发起的满 7 天作废，其余等确认、拒收或撤回），量小，一句取回：300 笔时内存里筛约 2 毫秒。
 * 客户详情要两样：这位客户的等待行（handover-waiting.ts）和里面项目的等待行（lib/project/handover-page.ts），同一次请求共用这一份、各自在内存里分（查询条数有上限）
 */
export const 在途单们 = () => 请求内记住("在途移交单们", () => prisma.entHandover.findMany({
  where: { status: 在路上条件 }, orderBy: { createdAt: "asc" },
  select: { id: true, kind: true, fromUserId: true, toUserId: true, byUserId: true, reviewerId: true, way: true, customerIds: true, projectIds: true, status: true },
}));

export const 等我接的 = (h: EntHandover, 我: string) => h.status === 待确认 && h.toUserId === 我;
/** 我发起、还没了结或刚作废的；转给自己又等自己确认的归上一类 */
export const 我发起在等的 = (h: EntHandover, 我: string) => h.byUserId === 我 && !等我接的(h, 我) && ([待审核, 待确认, 已作废] as string[]).includes(h.status);
export const 审核要看的 = (h: EntHandover, 我: string) => h.kind === "转让" && (h.status === 待审核 || (h.status === 已驳回 && h.byUserId === 我));
