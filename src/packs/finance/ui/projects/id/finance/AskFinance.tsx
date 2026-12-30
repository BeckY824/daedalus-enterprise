"use client";
/** 缺参考底价被拦时旁边的「请财务填」（T-1056）。给不给看由服务端判，不给就什么都不画 */
import { useViewAs } from "@/components/ViewAsContext";
import { useEffect, useState } from "react";
import { Button } from "antd";
import { 没发出去话, 没设财务话, 没人能打开话 } from "@/lib/project/finance-board/price-words";
import { 读请财务填Action, 请财务填Action } from "@/packs/finance/ui/projects/id/finance/price-actions";

export default function AskFinance({ projectId, 币种 }: { projectId: string; 币种?: string[] }) {
  const 看 = useViewAs();
  const 缺 = 币种?.join(",");
  const [态, set态] = useState<Awaited<ReturnType<typeof 读请财务填Action>>>(null);
  const [忙, set忙] = useState(false);
  const [错, set错] = useState("");
  useEffect(() => {
    let 在 = true;
    读请财务填Action(projectId, 缺?.split(",")).then((x) => { if (在) set态(x); }, () => {});
    return () => { 在 = false; };
  }, [projectId, 缺]);
  if (!态) return null;
  if (态 === "没设财务") return <span>{没设财务话}</span>;
  if (态 === "没人能打开") return <span>{没人能打开话}</span>;
  if (态 === "已提醒") return <span role="status">已经提醒过财务</span>;
  if (看) return null;
  const 请 = async () => {
    set忙(true);
    set错("");
    try {
      const r = await 请财务填Action(projectId, 币种);
      if (r && typeof r === "object") set错(r.error); else set态(r);
    } catch { set错(没发出去话); }
    set忙(false);
  };
  return (
    <>
      <Button size="small" className="pc-ask" loading={忙} onClick={() => void 请()}>请财务填</Button>
      {错 && <span role="alert">{错}</span>}
    </>
  );
}
