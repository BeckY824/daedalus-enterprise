"use client";
/** 客户页头上分错业务线那一行（T-0435），样子照 DeletePendingLine */
import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { App, Button, Flex } from "antd";
import { LinkPending } from "@/components/NavProgress";
import { useLineFixActs } from "@/components/LineFixActs";
import { useViewAs } from "@/components/ViewAsContext";
import ApproveNote from "@/components/ApproveNote";
import { 撤回分错线Action } from "@/app/(app)/line-fixes/actions";
import type { 客户分错线 } from "@/lib/enterprise/line-fix";

export default function LineFixLine({ 待 }: { 待?: 客户分错线 | null }) {
  const router = useRouter();
  const { message } = App.useApp();
  const [忙, 开始] = useTransition();
  const [收了, set收了] = useState<string | null>(null);
  const [附言, set附言] = useState("");
  const 处理 = useLineFixActs(set收了);
  const 画 = 待 && 待.id !== 收了 && (待.状态 === "待确认" || 待.状态 === "处理中" || 待.状态 === "已退回") ? 待 : null;
  const 视图中 = useViewAs();
  const 撤 = () => 开始(async () => {
    try {
      const r = await 撤回分错线Action(画!.id);
      if (!r.ok) message.error(r.error);
      else message.success(r.话);
      if (r.ok || r.error.includes("已经处理过")) set收了(画!.id);
    } catch {
      message.error("没撤回成功，请刷新后再试");
    }
    router.refresh();
  });
  return (
    <>
      {处理.框}
      {画 && (
        <Flex wrap gap="small" align="center" className="lfx-line" data-testid="line-fix-line">
          {画.状态 === "已退回" ? <span>市场管理退回：{画.退回理由}</span> : (
            <>
              {/* 确认页只有能确认的人打得开，提交的人这里是一句话 */}
              {画.能处理 ? <Link className="link-strong" href="/line-fixes">{`${画.提交人} 报了分错业务线，等市场管理确认：${画.理由}`}<LinkPending /></Link>
                : <span>{画.能撤回 ? "已报分错业务线，等市场管理确认。确认前仍在你名下，超时不计时" : `${画.提交人} 报了分错业务线，等市场管理确认`}</span>}
              {画.能撤回 && !视图中 && <Button size="small" loading={忙} onClick={撤}>撤回</Button>}
              {画.能处理 && !视图中 && (
                <>
                  <ApproveNote 值={附言} 改={set附言} />
                  <Button size="small" type="primary" onClick={() => 处理.同意(画, 附言)}>同意</Button>
                  <Button size="small" onClick={() => 处理.退回(画)}>退回</Button>
                </>
              )}
            </>
          )}
        </Flex>
      )}
    </>
  );
}
