import type { 后果框参数 } from "@/components/ConsequenceDialog";
/** 批量被冷却挡住后「去掉这几位、办其余的」的字（T-1217）；客户页、公海页同一份 */
export const 去掉其余字 = (几位: number, 其余: string, 动: "转" | "分") => `去掉这 ${几位} 位，${动}其余 ${其余}`;

/** 公海分配被挡后再问的那个框：上面是服务端回的那句（逐位名字和原因），确认键 = 去掉挡住的、分其余 */
export function 去掉再分框(话: string, 几位: number, 其余: string, 给名: string, 做: () => Promise<{ ok: boolean; error?: string } | void>) {
  return { 题: `有 ${几位} 位现在不能分给「${给名}」`, 后果: [{ 标: "没分", 话, 级: "警" as const }], 是: 去掉其余字(几位, 其余, "分"), 危: false, 做 };
}

/** 整批分配被冷却挡住、还有能分的：接着问要不要去掉那几位、分其余；确认了才 分，分成了走 成 */
export async function 问去掉再分<T, R extends { ok: boolean }>(
  问后果: (p: 后果框参数) => Promise<boolean>,
  再: { 话: string; 们: T[]; 几位: number },
  给名: string,
  分: (们: T[]) => Promise<R | { ok: false; error: string }>,
  成: (r: Extract<R, { ok: true }>) => void,
) {
  await 问后果(去掉再分框(再.话, 再.几位, `${再.们.length} 个`, 给名, async () => {
    const r = await 分(再.们);
    if (!r.ok) return { ok: false, error: (r as { error: string }).error };
    成(r as Extract<R, { ok: true }>);
  }));
}
