"use client";

import { 进程类型们, type 进程类型 } from "@/lib/project-core/process-note-words";

export function KindPick({ 值, 改 }: { 值: 进程类型; 改: (v: 进程类型) => void }) {
  return (
    <div>
      <div className="tl-label">进程类型</div>
      <div className="tl-filter" role="group" aria-label="进程类型">
        {进程类型们.map((k) => <button key={k} type="button" className={值 === k ? "on" : undefined} aria-pressed={值 === k} onClick={() => 改(k)}>{k}</button>)}
      </div>
      {值 === "下一步" && <div className="fm-help">项目的下一步计划仍在沟通里写</div>}
    </div>
  );
}
