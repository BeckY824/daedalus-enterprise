"use client";

import PlansProjectGroup from "../follow-ups/plans/PlansProjectGroup";
import { 千分 } from "./data-fmt";
import type { 项目下一步 } from "../follow-ups/plans/PlansView";

/**
 * 复盘页「任务」页签下方的「项目下一步逾期」（T-0562）：范围里的人名下进行中项目、下一步早于北京今天零点的。
 * 标题计数 = 行数（服务端一次取 600，超出时另写总数）；列表复用日程页的 PlansProjectGroup（先摆 100 行、再看 100 个）。只读：这里不改下一步时间
 */
export default function BoardProjectNext({ 行, 总数, 范围词, 只有我 }: { 行: 项目下一步[]; 总数: number; 范围词: string; 只有我: boolean }) {
  if (!行.length) return null;
  return (
    <section className="btodo-list" data-testid="board-project-next" aria-label={`${范围词}项目下一步逾期`}>
      <div className="btodo-head">
        <b className="section-title">{范围词}项目下一步逾期<span className="card-count" data-testid="board-project-next-n">（{千分(行.length)}）</span></b>
      </div>
      {总数 > 行.length && <div className="plans-embed-sub" data-testid="board-project-next-total">{`共 ${千分(总数)} 个，这里列最近逾期的 ${千分(行.length)} 个`}</div>}
      <PlansProjectGroup 项目={行} 看全部 只有我={只有我} />
    </section>
  );
}
