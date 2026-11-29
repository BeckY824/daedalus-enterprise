"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { 取画像建议Action, 忽略画像建议Action } from "@/app/(app)/projects/profile-suggest-actions";
import type { 项目卡 } from "@/lib/agent/project-proposals";

const ProposalCard = dynamic(() => import("@/components/ProposalCard"), { ssr: false });

type 画像卡 = Extract<项目卡, { kind: "project_profile" }>;
const 事件名 = "ent-profile-suggest";
/** 项目详情自己摆着的（按项目 id）：客户页里嵌着项目详情时，右下浮着的那个让给它，不出两张 */
const 有专属 = new Map<string, number>();

/**
 * 沟通保存成功后调一下：请「补画像」建议卡出来（D2，M-Agent-01）。不 await、不抛：取不到静默；保存早就完成了。
 * 项目详情和客户页（选了项目的沟通）同一个出口，各自摆一个 ProfileSuggestHost 接。
 */
export function 请画像建议(projectId: string, followUpId: string | undefined) {
  if (typeof window === "undefined" || !projectId || !followUpId) return;
  window.dispatchEvent(new CustomEvent(事件名, { detail: { projectId, followUpId } }));
}

/** 接上面的事件、取建议、画 ProposalCard（卡种类 project_profile，确认只走改项目画像）。项目页只接自己这个项目的；浮着 = 客户页右下 */
export default function ProfileSuggestHost({ projectId, 浮着 }: { projectId?: string; 浮着?: boolean }) {
  const [卡们, set卡们] = useState<画像卡[]>([]);
  useEffect(() => {
    let 活着 = true;
    const 收 = (e: Event) => {
      const d = (e as CustomEvent<{ projectId: string; followUpId: string }>).detail;
      if (!d || (projectId && d.projectId !== projectId)) return;
      if (!projectId && 有专属.get(d.projectId)) return;
      void 取画像建议Action(d.projectId, d.followUpId).then(
        (r) => { if (活着 && r.卡) set卡们((cur) => [...cur.filter((c) => c.followUpId !== r.卡!.followUpId), r.卡!]); },
        () => {},
      );
    };
    window.addEventListener(事件名, 收);
    if (projectId) 有专属.set(projectId, (有专属.get(projectId) ?? 0) + 1);
    return () => {
      活着 = false;
      window.removeEventListener(事件名, 收);
      if (projectId) 有专属.set(projectId, (有专属.get(projectId) ?? 1) - 1);
    };
  }, [projectId]);
  if (!卡们.length) return null;
  return (
    <div className={浮着 ? "profile-suggest-float" : undefined} data-testid="profile-suggest-host">
      {卡们.map((c) => (
        <ProposalCard key={c.id} proposal={c} 忽略时={() => { void 忽略画像建议Action(c.projectId ?? c.targetId, c.followUpId); }} />
      ))}
    </div>
  );
}
