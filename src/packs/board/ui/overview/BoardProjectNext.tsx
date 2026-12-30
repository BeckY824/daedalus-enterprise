"use client";

import { useState } from "react";
import { RowLink } from "@/components/ui";
import { 项目每批 } from "@/lib/plans-project-light";
import { 截止说法 } from "@/lib/deadline";
import { fmtDateTime } from "@/lib/utils";
import { 千分 } from "@/packs/board/ui/overview/data-fmt";
import type { 项目下一步 } from "@/app/(app)/follow-ups/plans/PlansView";

/**
 * 复盘页「任务」页签下方的「项目下一步逾期」（T-0562）：范围里的人名下进行中项目、下一步早于北京今天零点的。
 * 标题计数 = 行数（服务端一次取 600，超出时另写总数）；按项目归组两列（手机一列），先摆 100 行、再看 100 个。只读：这里不改下一步时间
 */
export default function BoardProjectNext({ 行, 总数, 范围词, 只有我 }: { 行: 项目下一步[]; 总数: number; 范围词: string; 只有我: boolean }) {
  if (!行.length) return null;
  return (
    <section className="btodo-list" data-testid="board-project-next" aria-label={`${范围词}项目下一步逾期`}>
      <div className="btodo-head">
        <b className="section-title">{范围词}项目下一步逾期<span className="card-count" data-testid="board-project-next-n">（{千分(行.length)}）</span></b>
      </div>
      {总数 > 行.length && <div className="plans-embed-sub" data-testid="board-project-next-total">{`共 ${千分(总数)} 个，这里列最近逾期的 ${千分(行.length)} 个`}</div>}
      <NextByProject 行={行} 只有我={只有我} />
    </section>
  );
}

function NextByProject({ 行, 只有我 }: { 行: 项目下一步[]; 只有我: boolean }) {
  const [显示, set显示] = useState<number>(项目每批);
  const 组 = new Map<string, 项目下一步[]>();
  for (const x of 行.slice(0, 显示)) 组.set(x.id, [...(组.get(x.id) ?? []), x]);
  return (
    <>
      <div className="bnext">
        {[...组.values()].map((们) => {
          const 头 = 们[0];
          return (
            <div key={头.id} className="bnext-g">
              <div className="bnext-h">
                {头.进不了 ? <span className="bnext-name">{头.项目名}</span> : <RowLink href={头.地址 ?? `/projects/${头.id}`} className="bnext-name">{头.项目名}</RowLink>}
                {!只有我 && <span className="bnext-owner">{头.ownerName}</span>}
              </div>
              <ul className="bnext-l">
                {们.map((x) => (
                  <li key={x.key} className="bnext-i">
                    <span className="bnext-t">{x.下一步 || "下一步"}</span>
                    <time className="bnext-d" title={x.有效时刻 ? fmtDateTime(x.有效时刻) : undefined} suppressHydrationWarning>{截止说法(x.有效时刻 ?? x.时间)}</time>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
      {行.length > 显示 && <button type="button" className="btodo-col-more" onClick={() => set显示((n) => n + 项目每批)}>再看 {Math.min(项目每批, 行.length - 显示)} 个项目下一步</button>}
    </>
  );
}
