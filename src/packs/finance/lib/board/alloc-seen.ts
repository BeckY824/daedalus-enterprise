/** 一笔回款现在库里的分法，归成一串：改冲抵时拿打开框时的那串和事务里的比（T-1288） */
import { 分 } from "@/lib/project/finance-board/cents";

export function 冲抵串(行们: readonly { stageId: string; amount: number }[]): string {
  return JSON.stringify(行们.map((x) => [x.stageId, 分(x.amount)] as const).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)));
}
