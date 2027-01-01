"use client";
/** 抽屉「今天」的「知晓」组（T-1690 四）：只看的消息点开才取；关抽屉时把这次画出来的（编号 + 版本）标已读，下次就没了。不进待办数 */
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { LinkPending } from "@/components/NavProgress";
import { GroupTitle } from "@/components/kit/TaskRow";
import { useViewAs } from "@/components/ViewAsContext";
import { businessDayjs } from "@/lib/business-clock";
import { 记未读 } from "@/lib/notice-store";
import { 数据失效事件 } from "@/lib/page-fresh";
import { 不算提交 } from "@/lib/stale-submit";
import { 去放弃参数 } from "@/lib/enterprise/lead-giveup-core";
import { 读知晓, 标已读 } from "@/actions/notice-actions";

const 几点 = (t: string) => {
  const d = businessDayjs(t);
  return d.format(d.isSame(businessDayjs(), "day") ? "HH:mm" : "M 月 D 日 HH:mm");
};

export default function KnowList({ 开, 去了 }: { 开: boolean; 去了: () => void }) {
  const 视图中 = useViewAs();
  const [数据, set数据] = useState<Awaited<ReturnType<typeof 读知晓>> | "错" | null>(null);
  const 画了 = useRef<{ id: string; 版: string }[]>([]);
  // 画到页面上的才记：取回来时抽屉已经关了的不算
  useEffect(() => { 画了.current = 数据 && 数据 !== "错" ? 数据.项.map(({ id, 版 }) => ({ id, 版 })) : []; }, [数据]);
  useEffect(() => {
    if (!开 || 视图中) return;
    let 活 = true;
    不算提交(读知晓).then((r) => { if (活) set数据(r); }).catch(() => { if (活) set数据("错"); });
    return () => {
      活 = false;
      const 看过 = 画了.current;
      画了.current = [];
      // 晚一拍再清：点链接时抽屉先收，当场清掉链接就没了，它自己的点击落空，变成整页跳
      setTimeout(() => set数据(null), 0);
      if (!看过.length) return;
      // 铃铛、左栏未读数跟着减；缓存里的消息页也换新
      不算提交(标已读, 看过).then((n) => { 记未读(n); window.dispatchEvent(new Event(数据失效事件)); }).catch(() => {});
    };
  }, [开, 视图中]);

  if (视图中 || !数据) return null;
  if (数据 === "错") return <p className="notice-empty muted" data-testid="today-unread">知晓没读出来</p>;
  if (!数据.项.length) return null;
  return (
    <section data-testid="home-know">
      <GroupTitle>知晓</GroupTitle>
      <div className="cli-head-pop-l">
        {数据.项.map((x) => (
          <p key={x.id} className="notice-empty" data-testid="home-know-item">
            {x.链接 ? <Link className="link-strong" href={去放弃参数(x.链接)} onClick={去了}>{x.标题}<LinkPending /></Link> : x.标题} <span className="muted">{几点(x.时)}</span>
          </p>
        ))}
        {数据.还有 > 0 && <Link className="link-strong home-todo-proj" data-testid="home-know-more" href="/messages" onClick={去了}>还有 {数据.还有} 条，去消息看</Link>}
      </div>
    </section>
  );
}
