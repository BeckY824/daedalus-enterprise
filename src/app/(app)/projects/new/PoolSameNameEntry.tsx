"use client";
/**
 * 同名客户在公海里的入口（T-0704、E-1513 第 4 条，E-850 第三条）：
 *   可领（销售、销售管理等能领公海的）= 「领取」键，同号码线销售那张卡；
 *   查重领取（渠道运营、市场管理这类不能领公海的）= 「按规则分配」键，同号码线市场成员那张卡：建线索项目、创建人是他本人、客户按规则自动分给销售、必须写沟通；
 *   别的（别线 / 无主 / 不能领）只有拦截那句话，不摆键、不露别线客户。领成了键收起，只留领成的那句（客户已出公海，再点只会撞「没撞上公海」）
 */
import { useState } from "react";
import SalesClaimKey from "@/components/customer/SalesClaimKey";
import DedupeClaimKey from "@/components/customer/DedupeClaimKey";

export default function PoolSameNameEntry({ 结论, 名, 公司, 渠道, 触点, 附件们 }: {
  结论: { 种: string; 客户id: string | null; 按: "客户名" | "公司名" }; 名: string; 公司: string; 渠道: string | null; 触点: string | null; 附件们: File[];
}) {
  const [领成话, set领成话] = useState("");
  if (!结论.客户id || (结论.种 !== "可领" && 结论.种 !== "查重领取")) return null;
  if (领成话) return <div className="cr-gap"><span role="status" data-testid="wizard-name-claim-done">{领成话}</span></div>;
  const 用公司 = 结论.按 === "公司名" && !!公司;
  return (
    <div className="cr-gap">
      {结论.种 === "可领"
        ? <SalesClaimKey 客户id={结论.客户id} 领了={set领成话} />
        : <DedupeClaimKey 类型={用公司 ? "公司名" : "客户名"} 值={用公司 ? 公司 : 名} 客户id={结论.客户id} 渠道={{ id: 渠道 }} 触点={触点} 带来的附件={附件们} 领了={set领成话} />}
    </div>
  );
}
