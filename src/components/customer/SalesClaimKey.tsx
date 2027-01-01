"use client";
/**
 * 销售、销售管理查重撞上公海客户时的卡（F-061 r2，Even 12-03）：问「是否领取该线索」，点「领取」就是公海页的领取（pool-actions.ts 领取），领了归自己。
 * 建档向导、首页查重框、首页 AI 建档卡共用。领成了只留一行话、键收起（卡片 / 框不能再确认）；领不了把服务端的原因写在键后面。
 * 市场成员、总管理走另一张「按系统规则自动分配」的卡（DedupeClaimKey）
 */
import { useState } from "react";
import { Button } from "antd";
import { 动作出错话 } from "@/lib/stale-deploy";
import { 领取 } from "@/app/(app)/customers/pool-actions";

export const 销售领取问 = "这是公海客户，是否领取该线索？";

export default function SalesClaimKey({ 客户id, 领了 }: { 客户id: string; 领了?: (提示: string) => void }) {
  const [交中, set交中] = useState(false);
  const [话, set话] = useState<{ 话: string; 级: "常" | "错" } | null>(null);
  const 领 = async () => {
    if (交中) return;
    set交中(true);
    try {
      const r = await 领取([客户id]);
      if (!r.ok) { set话({ 话: r.error, 级: "错" }); return; }
      if (!r.updated) { set话({ 话: "这位客户刚被别人领走了，没领到", 级: "错" }); return; }
      const t = r.沟通限时 ? `已领取，归你；${r.沟通限时}` : "已领取，归你";
      set话({ 话: t, 级: "常" });
      领了?.(t);
    } catch (e) {
      set话({ 话: 动作出错话(e, "没领成，可以再点一次"), 级: "错" });
    } finally {
      set交中(false);
    }
  };
  return (
    <>
      {话?.级 !== "常" && <span data-testid="sales-claim-ask">{销售领取问}</span>}
      {话?.级 !== "常" && <Button size="small" type="primary" data-testid="sales-claim" loading={交中} onClick={() => void 领()}>领取</Button>}
      {话 && <span role={话.级 === "错" ? "alert" : "status"} className={话.级 === "错" ? "cu-said cu-said-err" : "cu-said"}>{话.话}</span>}
    </>
  );
}
