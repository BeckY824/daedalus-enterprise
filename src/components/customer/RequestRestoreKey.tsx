"use client";
/**
 * 「申请恢复这个客户」键（E-593 第六件）：查重撞上公海里「已标无效」的客户、自己没恢复权限时，摆在「请找系统管理员恢复」旁边。
 * 建档向导、首页「+」查重框用；首页 AI 建档卡只给文字不摆键（卡片上的错误一行带说明，改一处要动 AI 提示整句）。
 * 只传号码，服务端重查、认客户、发给在岗系统管理员（number-actions 申请恢复无效号码的客户）
 */
import { useState } from "react";
import { Button } from "antd";
import { 申请恢复无效号码的客户 } from "@/actions/number-actions";
import { 动作出错话 } from "@/lib/stale-deploy";

export default function RequestRestoreKey({ 类型, 值 }: { 类型: string; 值: string }) {
  const [忙, set忙] = useState(false);
  const [话, set话] = useState<{ 话: string; 级: "常" | "警" | "错" } | null>(null);
  async function 申请() {
    set忙(true);
    set话(null);
    try {
      const r = await 申请恢复无效号码的客户(类型, 值);
      if (!r.ok) set话({ 话: r.error, 级: "错" });
      else set话({ 话: r.提示, 级: r.已申请过 || r.已不在 ? "警" : "常" });
    } catch (出错) {
      set话({ 话: 动作出错话(出错, "没发出去，请稍后再试"), 级: "错" });
    } finally {
      set忙(false);
    }
  }
  return (
    <>
      <Button size="small" loading={忙} onClick={() => void 申请()} data-testid="request-restore">申请恢复这个客户</Button>
      {话 && (
        <span role={话.级 === "错" ? "alert" : "status"} className={话.级 === "错" ? "cu-said cu-said-err" : 话.级 === "警" ? "cu-said cu-said-warn" : "cu-said"}>
          {话.话}
        </span>
      )}
    </>
  );
}
