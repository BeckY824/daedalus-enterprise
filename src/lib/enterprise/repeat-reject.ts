/**
 * 再次新建被拒的原因（T-1685）：提交后的提示和审批卡都写「上次被拒：原因」。
 * 只看同一个人、同一号码、这张申请提交前 30 天内最近一次处理过的那条：是拒绝且写了原因才有话；批准的、老记录没原因的不写。
 */
import { prisma } from "@/lib/prisma";
import { 分段查 } from "@/lib/sql-chunk";
import { 通知文字打码 } from "@/lib/biz-core/notice-mask";

export const 拒绝原因上限 = 200;
const 回看毫秒 = 30 * 24 * 3600_000;

export type 这张申请 = { userId: string; numberValue: string; createdAt: Date };

/** 按传入顺序回每张申请的那句话；没有 = 空串 */
export async function 上次被拒话(们: readonly 这张申请[]): Promise<string[]> {
  const 过的 = await 分段查([...new Set(们.map((g) => g.userId))], (段) => prisma.entRepeatCreateGate.findMany({ where: { userId: { in: 段 }, status: { in: ["已批准", "已拒绝"] } }, select: { userId: true, numberValue: true, status: true, rejectReason: true, decidedAt: true } }));
  return 们.map((g) => {
    const 到 = g.createdAt.getTime();
    let 近: (typeof 过的)[number] | null = null;
    for (const r of 过的) {
      const 时 = r.decidedAt?.getTime();
      if (r.userId !== g.userId || r.numberValue !== g.numberValue || 时 === undefined || 时 > 到 || 时 < 到 - 回看毫秒) continue;
      if (!近 || 时 > 近.decidedAt!.getTime()) 近 = r;
    }
    return 近?.status === "已拒绝" && 近.rejectReason ? `上次被拒：${通知文字打码(近.rejectReason)}` : "";
  });
}
