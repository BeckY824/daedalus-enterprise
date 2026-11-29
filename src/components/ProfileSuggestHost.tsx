"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { 画像建议事件名 as 事件名 } from "@/lib/profile-suggest-event";
import type { 项目卡 } from "@/lib/agent/project-proposals";
import type { 卡况 } from "@/components/ProposalCard";

const ProposalCard = dynamic(() => import("@/components/ProposalCard"), { ssr: false });

type 画像卡 = Extract<项目卡, { kind: "project_profile" }>;
/** 忽略（没有可撤的）之后回执留几秒再收起；确认后的回执（带撤销 / 逐项退回）不自动收，销售点「关闭」才收 */
const 回执停留毫秒 = 6_000;

/**
 * 接 请画像建议 的信号、取建议、画 ProposalCard（卡种类 project_profile，确认只走改项目画像）。
 * 挂在 (app)/layout 里一份，项目详情和客户页共用、浮在右下（在 AI 浮标之上，手机宽度铺满）；不挂在页面组件里，页面的 UI 测试也就不用多拖一串服务端模块。
 * 取建议走 /api/profile-suggest（fetch，不是 Server Action：Server Action 在浏览器里排队，等模型那十几秒会挡住别的保存）。
 * 确认后带撤销的回执不自动收，点关闭才收；忽略 / 没有可撤的回执几秒后自动收起；跳到别的页面时已经确认 / 忽略的回执不留
 */
export default function ProfileSuggestHost() {
  const [卡们, set卡们] = useState<画像卡[]>([]);
  const 况们 = useRef(new Map<string, 卡况["状态"]>());
  const 计时们 = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const [完们, set完们] = useState<ReadonlySet<string>>(new Set());
  const 路径 = usePathname();

  const 收掉 = useCallback((id: string) => {
    const t = 计时们.current.get(id);
    if (t) clearTimeout(t);
    计时们.current.delete(id);
    况们.current.delete(id);
    set完们((cur) => { if (!cur.has(id)) return cur; const n = new Set(cur); n.delete(id); return n; });
    set卡们((cur) => cur.filter((c) => c.id !== id));
  }, []);

  useEffect(() => {
    const 控制 = new AbortController();
    const 收 = (e: Event) => {
      const d = (e as CustomEvent<{ projectId: string; followUpId: string }>).detail;
      if (!d) return;
      void fetch("/api/profile-suggest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId: d.projectId, followUpId: d.followUpId }),
        signal: 控制.signal,
      })
        .then((res) => (res.ok ? (res.json() as Promise<{ 卡?: 画像卡 | null }>) : null))
        .then((r) => { if (r?.卡) set卡们((cur) => [...cur.filter((c) => c.followUpId !== r.卡!.followUpId), r.卡!]); })
        .catch(() => {});
    };
    window.addEventListener(事件名, 收);
    const 计时 = 计时们.current;
    return () => {
      控制.abort();
      window.removeEventListener(事件名, 收);
      计时.forEach((t) => clearTimeout(t));
      计时.clear();
    };
  }, []);

  // 跳到别的页面：已经确认 / 忽略过的回执不跟着走（还在等你确认的卡留着）
  useEffect(() => {
    set卡们((cur) => {
      const 留 = cur.filter((c) => { const s = 况们.current.get(c.id); return s !== "done" && s !== "denied"; });
      for (const c of cur) if (!留.includes(c)) { clearTimeout(计时们.current.get(c.id)); 计时们.current.delete(c.id); 况们.current.delete(c.id); }
      return 留.length === cur.length ? cur : 留;
    });
  }, [路径]);

  const 报 = useCallback((id: string, 况: 卡况) => {
    况们.current.set(id, 况.状态);
    set完们((cur) => { if (cur.has(id) === (况.状态 === "done")) return cur; const n = new Set(cur); if (况.状态 === "done") n.add(id); else n.delete(id); return n; });
    const 旧 = 计时们.current.get(id);
    if (旧) clearTimeout(旧);
    计时们.current.delete(id);
    // 确认后的回执（done，能撤 / 逐项退）不设计时，留到销售点「关闭」；忽略后的回执照旧自动收
    if (况.状态 === "denied" || (况.状态 === "done" && !况.能撤)) {
      计时们.current.set(id, setTimeout(() => 收掉(id), 回执停留毫秒));
    }
  }, [收掉]);

  if (!卡们.length) return null;
  return (
    <div className="profile-suggest-float" data-testid="profile-suggest-host" onKeyDown={(e) => { if (e.key === "Escape") 卡们.forEach((c) => 收掉(c.id)); }}>
      <div className="profile-suggest-head">
        <span>AI 建议 · 补画像</span>
        <button type="button" className="profile-suggest-close" aria-label="收起补画像建议" onClick={() => 卡们.forEach((c) => 收掉(c.id))}>×</button>
      </div>
      {卡们.map((c) => (
        <div key={c.id}>
          {完们.has(c.id) && (
            <div className="profile-suggest-one-bar">
              <button type="button" className="profile-suggest-one-close" aria-label="收起这条回执" onClick={() => 收掉(c.id)}>×</button>
            </div>
          )}
          <ProposalCard
            proposal={c}
            报={报}
            忽略时={() => { void import("@/app/(app)/projects/actions").then((m) => m.忽略画像建议Action(c.projectId ?? c.targetId, c.followUpId)); }}
          />
        </div>
      ))}
    </div>
  );
}
