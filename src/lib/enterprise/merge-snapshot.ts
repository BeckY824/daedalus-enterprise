/** 合并申请的合并前快照和「四项有没有变」的比法（从 merge-request.ts 拆出，纯函数，不连库） */
/** 执行前再判只认这四项（E-331 一.1：「四项任一变化才重判，否则会无限重来」） */
export const 四项 = ["负责人", "阶段", "回款或提成", "被判无效"] as const;
export type 变动项 = (typeof 四项)[number];

/** 合并前快照：再判只比四项；其余（客户状态、节点、名字）只为留痕 */
export type 客户快照 = { 名: string; 负责人: string; 无效: boolean; 状态: string | null };
export type 项目快照 = {
  客户: string; 名: string; 负责人: string; 阶段: string; 节点: string; 结局: string | null;
  /** 给人看的：「无」「2 笔 CNY 1000」；键 = 比对用（每笔 id、币种、金额、日子） */
  回款: string; 回款键: string;
  提成: string; 提成键: string;
  无效: boolean;
};
export type 快照 = { 客户: Record<string, 客户快照>; 项目: Record<string, 项目快照> };

/**
 * 两份快照比四项（E-331 一.1）。同意人变了（重算出来的人和申请里的不一样：新来了同事项目、同事项目结束……）算「负责人」变了。
 * 快照之后新建 / 删掉的项目本身不算变动，只经 同意人变了 起作用；节点、客户状态、名字变了不重判
 */
export function 比四项(旧: 快照, 新: 快照, 同意人变了 = false): 变动项[] {
  const 变 = new Set<变动项>();
  if (同意人变了) 变.add("负责人");
  for (const [id, o] of Object.entries(旧.客户)) {
    const n = 新.客户[id];
    if (!n) continue;
    if (o.负责人 !== n.负责人) 变.add("负责人");
    if (o.无效 !== n.无效) 变.add("被判无效");
  }
  for (const [id, o] of Object.entries(旧.项目)) {
    const n = 新.项目[id];
    if (!n) continue;
    if (o.负责人 !== n.负责人 || o.客户 !== n.客户) 变.add("负责人");
    if (o.阶段 !== n.阶段 || o.结局 !== n.结局) 变.add("阶段");
    if (o.回款键 !== n.回款键 || o.提成键 !== n.提成键) 变.add("回款或提成");
    if (o.无效 !== n.无效) 变.add("被判无效");
  }
  return 四项.filter((x) => 变.has(x));
}
