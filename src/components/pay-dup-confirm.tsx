/**
 * 回款重复记（T-1215）：服务端回「同款回款」时弹一次后果框，人点「照记」就带着看过的那几笔再写一次。
 * 项目页回款卡和 AI 回款卡都走这里；默认停在「不记了」上，回车不会多记一笔。
 */
import type { 同款回款 } from "@/lib/project/payment-dup";
import type { 后果框参数 } from "./ConsequenceDialog";

export const 没记话 = "没有记：这笔和已有的回款一样，你选了不记";

/** 回 null = 人选了不记 */
export async function 问同款回款再记<R extends object>(问后果: (p: 后果框参数) => Promise<boolean>, 做: (照记?: string[]) => Promise<R>): Promise<R | null> {
  let r = await 做();
  // 照记那一下服务端可能又回一次（这中间又多出一笔同样的），再问
  for (let 同 = 取(r); 同; 同 = 取(r)) {
    const 记 = await 问后果({
      题: "这笔回款好像记过了",
      后果: [
        ...同.笔.map((话) => ({ 标: "已有" as const, 话, 级: "警" as const })),
        { 标: "会发生" as const, 话: "照记 = 再多记一笔，当前回款跟着增加" },
      ],
      是: "照记",
      否: "不记了",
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
