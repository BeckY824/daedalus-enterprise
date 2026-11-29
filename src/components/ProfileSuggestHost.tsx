"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { 画像建议事件名 as 事件名 } from "@/lib/profile-suggest-event";
import type { 项目卡 } from "@/lib/agent/project-proposals";

const ProposalCard = dynamic(() => import("@/components/ProposalCard"), { ssr: false });

type 画像卡 = Extract<项目卡, { kind: "project_profile" }>;
/**
 * 接 请画像建议 的信号、取建议、画 ProposalCard（卡种类 project_profile，确认只走改项目画像）。
 * 挂在 (app)/layout 里一份，项目详情和客户页共用、浮在右下（手机宽度铺满）；不挂在页面组件里，页面的 UI 测试也就不用多拖一串服务端模块
 */
export default function ProfileSuggestHost() {
  const [卡们, set卡们] = useState<画像卡[]>([]);
  useEffect(() => {
    let 活着 = true;
    const 收 = (e: Event) => {
      const d = (e as CustomEvent<{ projectId: string; followUpId: string }>).detail;
      if (!d) return;
      void import("@/app/(app)/projects/actions").then((m) => m.取画像建议Action(d.projectId, d.followUpId)).then(
        (r) => { if (活着 && r.卡) set卡们((cur) => [...cur.filter((c) => c.followUpId !== r.卡!.followUpId), r.卡!]); },
        () => {},
      );
    };
    window.addEventListener(事件名, 收);
    return () => {
      活着 = false;
      window.removeEventListener(事件名, 收);
    };
  }, []);
  if (!卡们.length) return null;
  return (
    <div className="profile-suggest-float" data-testid="profile-suggest-host">
      {卡们.map((c) => (
        <ProposalCard key={c.id} proposal={c} 忽略时={() => { void import("@/app/(app)/projects/actions").then((m) => m.忽略画像建议Action(c.projectId ?? c.targetId, c.followUpId)); }} />
      ))}
    </div>
  );
}
