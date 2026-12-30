"use client";
/** 别的控件里因为参考底价被拦：旁边给到「参考底价」卡的钮；缺汇率的再给「请财务填」（T-1056） */
import { 去价链 } from "@/packs/finance/ui/projects/id/finance/PriceLink";
import { 懒卡 } from "@/packs/finance/ui/projects/id/finance/lazyCard";
import { 建议价落点, 读缺汇率话 } from "@/lib/project/finance-board/price-words";

export { 建议价落点 };

// 只有缺汇率时才载入：它带着服务端动作
const AskFinance = 懒卡(() => import("@/packs/finance/ui/projects/id/finance/AskFinance"));

export function 去价卡({ 话, projectId }: { 话: string | null | undefined; projectId?: string }) {
  const 缺 = 读缺汇率话(话);
  return (
    <>
      <去价链 话={话} projectId={projectId} />
      {缺 && projectId && <AskFinance projectId={projectId} 币种={缺} />}
    </>
  );
}
