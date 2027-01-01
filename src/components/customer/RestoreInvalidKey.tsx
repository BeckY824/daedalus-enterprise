"use client";
/**
 * 「恢复有效」键（M-权限-03、X-137）：查重撞上公海里「已标无效」的客户时，有恢复权限的人（系统管理员、回收站副手）摆在提示里。
 * 建档向导、首页查重框、AI 建档卡片共用；服务端只认号码（customers/number-actions.ts 恢复无效并重查）、权限和业务线再判一遍。
 * 恢复后把服务端重查的结论交给外面，外面照新结论摆（恢复后就是普通的「公海待捞」，领取 / 分配照现有流程）。写法同 RescueKey
 */
import { useState } from "react";
import { Button } from "antd";
import InlineConfirm from "@/components/InlineConfirm";
import { 恢复无效并重查, type 查号码结果 } from "@/app/(app)/customers/number-actions";
import { 动作出错话 } from "@/lib/stale-deploy";

export default function RestoreInvalidKey({ 类型, 值, 恢复了 }: { 类型: string; 值: string; 恢复了: (查: 查号码结果, 提示?: string, 已不在?: boolean) => void }) {
  const [忙, set忙] = useState(false);
  const [话, set话] = useState<{ 话: string; 级: "常" | "警" | "错" } | null>(null);
  async function 恢复() {
    set忙(true);
    set话(null);
    try {
      const r = await 恢复无效并重查(类型, 值);
      if (!r.ok) { set话({ 话: r.error, 级: "错" }); return r; }
      set话({ 话: r.提示, 级: r.已不在 ? "警" : "常" });
      恢复了(r.查, r.提示, !!r.已不在);
    } catch (出错) {
      set话({ 话: 动作出错话(出错, "没恢复成，请稍后再试"), 级: "错" });
      return { ok: false }; // 没成：确认条留着，可以再点
    } finally {
      set忙(false);
    }
  }
  return (
    <>
    <InlineConfirm 问="恢复后回到公海，可领取或分配" 是="恢复" 中性 做={() => 恢复()}>
      <Button size="small" loading={忙} data-testid="restore-invalid">恢复有效</Button>
    </InlineConfirm>
    {话 && (
      <span role={话.级 === "错" ? "alert" : "status"} className={话.级 === "错" ? "cu-said cu-said-err" : 话.级 === "警" ? "cu-said cu-said-warn" : "cu-said"}>
        {话.话}
      </span>
    )}
    </>
  );
}
