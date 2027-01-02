/**
 * 「重复上一条」标记的开机登记口（T-1798）：判法（连着请 AI 复核）留在 enterprise/meaningless-dup.ts，加载即登记。没登记时打日志、不标，业务照走。
 */
import type { Prisma } from "@/generated/prisma";

type 库 = Pick<Prisma.TransactionClient, "followUp" | "entFollowUpDup" | "entFollowUpInvalid" | "entFollowUpP2Pending" | "entFollowJudgeNote" | "attachment" | "setting" | "entNoReach">;
type 原记法 = (db: 库, followUpId: string) => Promise<boolean>;

/** 存在 globalThis 上：Next 把 instrumentation 和各路由打成不同的包时也共用同一份 */
const g = globalThis as unknown as { __followDup?: 原记法 };

/** 仅 enterprise/meaningless-dup.ts 调；传 null = 摘掉（测试用） */
export function 登记记重复标记(f: 原记法 | null): void {
  g.__followDup = f ?? undefined;
}

export const 记重复标记: 原记法 = async (db, followUpId) => {
  if (!g.__followDup) {
    console.warn("[重复沟通] 判定没接上，这条没标");
    return false;
  }
  return g.__followDup(db, followUpId);
};
