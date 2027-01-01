/**
 * 回款重复记（T-1215）：服务端回「同款回款」时弹一次后果框，人点「照记」就带着看过的那几笔再写一次。
 * 项目页回款卡和 AI 回款卡都走这里；默认停在「不记了」上，回车不会多记一笔。
 */
import type { 同款回款 } from "@/lib/project-core/payment-dup-type";
// 退款那边回的「同款」同一个形状（refund-dup.ts）
import type { 后果框参数 } from "./ConsequenceDialog";

export const 没记话 = "没有记：这笔和已有的回款一样，你选了不记";

/** 回 null = 人选了不记 */
export async function 问同款回款再记<R extends object>(问后果: (p: 后果框参数) => Promise<boolean>, 做: (照记?: string[]) => Promise<R>): Promise<R | null> {
  return 问同款再记(问后果, 做, "这笔回款好像记过了", "照记 = 再多记一笔，当前回款跟着增加");
}

export const 没登记话 = "没有登记：这笔到账已经有同样金额的退款单在等，你选了不记";

/** 退款登记的同款一问（T-1310）。回 null = 人选了不记 */
export async function 问同款退款再记<R extends object>(问后果: (p: 后果框参数) => Promise<boolean>, 做: (照记?: string[]) => Promise<R>): Promise<R | null> {
  return 问同款再记(问后果, 做, "这笔退款好像登记过了", "照记 = 再多登记一张退款单，等财务确认");
}

export const 没录话 = "没有录：这份和已有的合同像是一样的，你选了不录";

/** 合同重复录的一问（T-1392）。回 null = 人选了不录 */
export async function 问同款合同再录<R extends object>(问后果: (p: 后果框参数) => Promise<boolean>, 做: (照记?: string[]) => Promise<R>): Promise<R | null> {
  return 问同款再记(问后果, 做, "像是重复的，还要再录吗", "照录 = 再多录一份生效合同，合同金额合计跟着增加", "照录", "不录了");
}

async function 问同款再记<R extends object>(问后果: (p: 后果框参数) => Promise<boolean>, 做: (照记?: string[]) => Promise<R>, 题: string, 会发生: string, 是 = "照记", 否 = "不记了"): Promise<R | null> {
  let r = await 做();
  // 照记那一下服务端可能又回一次（这中间又多出一笔同样的），再问
  for (let 同 = 取(r); 同; 同 = 取(r)) {
    const 记 = await 问后果({
      题,
      后果: [
        ...同.笔.map((话) => ({ 标: "已有" as const, 话, 级: "警" as const })),
        { 标: "会发生" as const, 话: 会发生 },
      ],
      是,
      否,
      默认否: true,
      危: false,
      做: () => undefined,
    });
    if (!记) return null;
    r = await 做(同.ids);
  }
  return r;
}

const 取 = (r: object): 同款回款 | undefined => ("同款" in r ? (r as { 同款?: 同款回款 }).同款 : undefined);
