/**
 * 交接条要的单子一句取回（T-1752）：等我确认、我发起的、我被作废的，和审核那三组（所有待审核、我被驳回的）。
 * 客户列表每次打开都要读这两处（customers/handover-actions.ts、handover-review-read.ts），同一次请求共用这一份、各自在内存里分。
 * 要在 看全部 里调：单子里的客户还不归看的人
 */
import type { EntHandover } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 请求内记住 } from "@/lib/request-memo";
import { 在路上条件, 待审核, 待确认, 已作废 } from "./handover-db";
import { 移交作废天数 } from "./handover-expire-days";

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

export const 等我接的 = (h: EntHandover, 我: string) => h.status === 待确认 && h.toUserId === 我;
/** 我发起、还没了结或刚作废的；转给自己又等自己确认的归上一类 */
export const 我发起在等的 = (h: EntHandover, 我: string) => h.byUserId === 我 && !等我接的(h, 我) && ([待审核, 待确认, 已作废] as string[]).includes(h.status);
export const 审核要看的 = (h: EntHandover, 我: string) => h.kind === "转让" && (h.status === 待审核 || (h.status === 已驳回 && h.byUserId === 我));
