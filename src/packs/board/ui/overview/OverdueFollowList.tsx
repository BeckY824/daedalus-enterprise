import Link from "next/link";
import { LinkPending } from "@/components/NavProgress";
import EmptyState from "@/components/EmptyState";
import { dayjs } from "@/lib/utils";
import type { 超时未跟行 } from "@/packs/board/lib/review-extras-db";

/**
 * 任务页签 f=overdue-follow：超时未跟进的项目清单（数据页签「按负责人」表「超时未跟」列的钻取去处，UI-03 3c）。
 * 口径同首页待办的「已超时」（reply-overdue 我超时未跟进的）；范围由页面按 看板的人 给，不扩大。「超时自动转」没开 = 行为 null，整页写没开。
 */
export default function OverdueFollowList({ 行们, 项目去, 返回 }: { 行们: 超时未跟行[] | null; 项目去: Map<string, string>; 返回: string }) {
  return (
    <section className="btodo-list" aria-label="超时未跟进的项目">
      <div className="btodo-head">
        <b className="section-title">超时未跟进<span className="card-count">（{行们 ? 行们.length : "—"}）</span></b>
        <Link href={返回} className="link-strong">回任务<LinkPending /></Link>
      </div>
      {!行们 ? (
        <EmptyState title="超时自动转没开" hint="组织规则里开了「超时未跟进自动转」，这里才会列出过了回复时间还没跟进的项目。" demo={false} />
      ) : !行们.length ? (
        <EmptyState title="没有超时未跟进的项目" hint="线索阶段、过了回复时间还没有跟进记录的项目会列在这里。" demo={false} />
      ) : (
        <ul className="btodo-items">
          {行们.map((r) => (
            <li key={r.id}>
              <Link href={项目去.get(r.id) ?? `/projects/${encodeURIComponent(r.id)}`} className="link-strong">{r.名}<LinkPending /></Link>
              <span className="muted"> · {r.负责人} · {r.按分配 ? "分配于 " : "回复时间 "}{(r.按分配 ? r.分配于 : r.回复时间) ? dayjs(r.按分配 ? r.分配于 : r.回复时间).format("YYYY-MM-DD HH:mm") : "—"}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
