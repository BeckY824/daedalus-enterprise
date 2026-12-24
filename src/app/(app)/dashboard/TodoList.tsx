"use client";
/** 抽屉里的本人待办（T-1092）：每次点开现取；本会话提到的客户单独一组（认不出就不分组，不猜）；能勾的直接标完成、可撤销 */
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { LinkPending } from "@/components/NavProgress";
import { useRouter } from "next/navigation";
import { Button, Skeleton } from "antd";
import { showUndo } from "@/components/UndoBar";
import { useViewAs } from "@/components/ViewAsContext";
import { toggleTask, completePlan } from "../customers/[id]/actions";
import { 取首页待办, type 首页待办项 } from "./todo-actions";
import { 到期字 } from "./todo-time";

const 勾 = (x: 首页待办项, 完成: boolean) =>
  (x.kind === "plan" ? completePlan(x.id, 完成) : toggleTask(x.id, 完成)).catch(() => ({ ok: false as const, error: "没改成，再试一次" }));

export default function TodoList({ 开, 相关客户, 去了 }: { 开: boolean; 相关客户?: () => string[]; 去了: () => void }) {
  const router = useRouter();
  const 视图中 = useViewAs();
  const [数据, set数据] = useState<Awaited<ReturnType<typeof 取首页待办>> | null>(null);
  const [错, set错] = useState(false);
  const [行错, set行错] = useState<Record<string, string>>({});
  // 慢的时候同一行点两下只发一次：ref 挡当下这一下，state 管置灰
  const 在存 = useRef(new Set<string>());
  const [存着, set存着] = useState<ReadonlySet<string>>(() => new Set());
  const 记在存 = (id: string, 在: boolean) => {
    if (在) 在存.current.add(id);
    else 在存.current.delete(id);
    set存着(new Set(在存.current));
  };
  const 相关取 = useRef(相关客户);
  useEffect(() => { 相关取.current = 相关客户; });
  const 取 = useCallback(() => {
    取首页待办(相关取.current?.()).then((r) => { set数据(r); set错(false); }).catch(() => set错(true));
  }, []);
  useEffect(() => { if (开) 取(); }, [开, 取]);

  async function 完成(x: 首页待办项) {
    if (在存.current.has(x.id)) return;
    记在存(x.id, true);
    set行错((m) => ({ ...m, [x.id]: "" }));
    const r = await 勾(x, true);
    记在存(x.id, false);
    if (!r.ok) return set行错((m) => ({ ...m, [x.id]: r.error || "没完成成，刷新看看" }));
    set数据((d) => d && { ...d, 项: d.项.filter((y) => y.id !== x.id), 总数: d.总数 - 1 });
    // 还有没列出来的：重取一次，后面的补进来
    if (数据 && 数据.总数 > 数据.项.length) 取();
    showUndo({
      话: `已完成「${x.标题}」`,
      撤销: async () => {
        const u = await 勾(x, false);
        if (u.ok) { 取(); router.refresh(); }
        return u;
      },
    });
    void window.desktopReminders?.刷新();
    router.refresh();
  }

  if (错) return <div className="home-todo-empty" role="alert">待办没读出来 <Button type="link" size="small" onClick={取}>重试</Button></div>;
  if (!开 && !数据) return null;
  if (!数据) return <Skeleton active title={false} paragraph={{ rows: 3 }} />;
  const ids = new Set(相关客户?.());
  const 相关 = 数据.项.filter((x) => ids.has(x.customerId));
  const 其余 = 数据.项.filter((x) => !ids.has(x.customerId));
  const 行 = (x: 首页待办项) => (
    <li key={x.id} className="home-todo-item" data-testid="home-todo-item" data-state={x.状态 || undefined}>
      <div className="home-todo-main">
        <span className="home-todo-title">{x.标题}</span>
        <span className="home-todo-meta">
          <Link href={`/customers/${x.customerId}`} onClick={去了}>{x.客户}<LinkPending /></Link>
          <span className="home-todo-when">{x.时间 ? 到期字(new Date(x.时间).toISOString(), x.明确钟点) : "—"}{x.状态 === "逾期" ? " · 逾期" : ""}</span>
        </span>
        {行错[x.id] && <span role="alert" className="cd-task-err">{行错[x.id]}</span>}
      </div>
      {x.能勾 && !视图中 && <Button type="link" size="small" className="home-todo-done" aria-label={`标完成：${x.标题}`} disabled={存着.has(x.id)} onClick={() => void 完成(x)}>标完成</Button>}
    </li>
  );
  const 组 = (名: string, 们: 首页待办项[], testid: string) => !!们.length && (
    <section className="home-todo-group" data-testid={testid}>
      <h3 className="home-todo-h">{名} {们.length}</h3>
      <ul className="home-todo-ul">{们.map(行)}</ul>
    </section>
  );
  return (
    <>
      {组("和这次对话相关的", 相关, "home-todo-related")}
      {组(相关.length ? "其余待办" : "我的待办", 其余, "home-todo-rest")}
      {数据.总数 > 数据.项.length && <Link className="link-strong home-todo-proj" data-testid="home-todo-more" href="/follow-ups/plans?scope=mine" onClick={去了}>这里只列最早到期的，共 {数据.总数} 条，去跟进页看全部 ›</Link>}
      {!数据.项.length && !数据.总数 && <div className="home-todo-empty">没有没做完的待办和计划</div>}
      {数据.项目 > 0 && <Link className="link-strong home-todo-proj" href="/follow-ups/plans?scope=mine" onClick={去了}>项目下一步今天到期或逾期 {数据.项目} 个 ›</Link>}
    </>
  );
}
