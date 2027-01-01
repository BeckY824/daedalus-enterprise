"use client";
/** 抽屉里的本人待办（T-1092）：每次点开现取；本会话提到的客户单独一组（认不出就不分组，不猜）；能勾的直接标完成、可撤销 */
import { RightOutlined } from "@/components/icons";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { LinkPending } from "@/components/NavProgress";
import { Button, Skeleton, Tooltip } from "antd";
import SegTabs from "@/components/SegTabs";
import { dayjs } from "@/lib/utils";
import { 定了时刻 } from "@/lib/reminders";
import TaskRow, { GroupTitle, TaskList } from "@/components/kit/TaskRow";
import { useComplete } from "@/components/kit/use-complete";
import { useViewAs } from "@/components/ViewAsContext";
import { toggleTask, completePlan } from "../customers/[id]/actions";
import { 取首页待办, type 首页待办项 } from "./todo-actions";
import { 点开即读 } from "@/lib/enterprise/notice-seen";
import { 到期字 } from "@/lib/todo-time";

const 勾 = (x: 首页待办项, 完成: boolean) => (x.kind === "plan" ? completePlan(x.id, 完成) : toggleTask(x.id, 完成));

type 片名 = "全部" | "逾期" | "今天";

/** 右边那一小段时间：逾期只写「4 天前」，其余照 到期字；完整时间悬停看 */
const 时间字 = (x: 首页待办项) => {
  if (!x.时间) return null;
  const t = new Date(x.时间);
  return {
    短: 到期字(t.toISOString(), x.状态 === "逾期" ? false : x.明确钟点),
    全: dayjs(t).format(定了时刻(t, x.明确钟点) ? "YYYY 年 M 月 D 日 HH:mm" : "YYYY 年 M 月 D 日"),
  };
};

export default function TodoList({ 开, 相关客户, 去了, 数到, 上面有 }: { 开: boolean; /** 抽屉里上面已经列了要定、要办的：清单空着就什么都不写，免得和上面打架 */ 上面有?: boolean; 相关客户?: () => string[]; 去了: () => void; /** 取到准数、勾完成、撤销后告诉外面的钮和那一句 */ 数到?: (总数: number, 到期: { 逾期: number; 今天: number }) => void }) {
  const 视图中 = useViewAs();
  const [数据, set数据] = useState<Awaited<ReturnType<typeof 取首页待办>> | null>(null);
  const [错, set错] = useState(false);
  const [选, set选] = useState<片名>("全部");
  const 相关取 = useRef(相关客户);
  useEffect(() => { 相关取.current = 相关客户; });
  const 取 = useCallback(() => {
    取首页待办(相关取.current?.()).then((r) => { set数据(r); set错(false); }).catch(() => set错(true));
  }, []);
  useEffect(() => { if (开) 取(); }, [开, 取]);
  const 报 = useRef(数到);
  useEffect(() => { 报.current = 数到; });
  useEffect(() => { if (数据) 报.current?.(数据.总数, 数据.到期); }, [数据]);

  const { 存着, 错: 行错, 完成 } = useComplete<首页待办项>({
    勾,
    成了: (x) => {
      set数据((d) => d && {
        ...d,
        项: d.项.filter((y) => y.id !== x.id),
        总数: d.总数 - 1,
        到期: { 逾期: d.到期.逾期 - (x.状态 === "逾期" ? 1 : 0), 今天: d.到期.今天 - (x.状态 === "今天" ? 1 : 0) },
      });
      // 还有没列出来的：重取一次，后面的补进来
      if (数据 && 数据.总数 > 数据.项.length) 取();
    },
    撤了: 取,
  });

  if (错) return <p className="notice-empty muted" role="alert">待办没读出来 <Button type="link" size="small" onClick={取}>重试</Button></p>;
  if (!开 && !数据) return null;
  if (!数据) return <Skeleton className="home-todo-loading" active title={false} paragraph={{ rows: 3 }} />;
  const 各数: Record<片名, number> = { 全部: 数据.总数, 逾期: 数据.到期.逾期, 今天: 数据.到期.今天 };
  // 这一段清空了（标完成掉的）就回到全部
  const 当前: 片名 = 各数[选] ? 选 : "全部";
  const 在列 = 当前 === "全部" ? 数据.项 : 数据.项.filter((x) => x.状态 === 当前);
  const ids = new Set(相关客户?.());
  const 相关 = 在列.filter((x) => ids.has(x.customerId));
  const 其余 = 在列.filter((x) => !ids.has(x.customerId));
  const 行 = (x: 首页待办项) => {
    const 时 = 时间字(x);
    return (
      <TaskRow
        key={x.id}
        testid="home-todo-item"
        state={x.状态}
        逾期={x.状态 === "逾期"}
        标题={x.标题}
        客户={{ href: `/customers/${x.customerId}`, 名: x.客户, 点: () => { if (x.kind === "plan") 点开即读("跟进计划", x.id); 去了(); } }}
        方式={x.项目 && <span className="kit-row-proj">{x.项目}</span>}
        时间={时}
        完成={!视图中 && x.能勾 ? (点) => void 完成(x, 点) : undefined}
        存着={存着.has(x.id)}
        图标={!视图中 && !x.能勾 ? <Tooltip title="到客户页里完成"><Link className="notice-ic" href={`/customers/${x.customerId}`} onClick={去了} aria-label="到客户页里完成">跟<LinkPending /></Link></Tooltip> : undefined}
        错={行错[x.id]}
      />
    );
  };
  const 组 = (名: string, 们: 首页待办项[], testid: string) => !!们.length && (
    <section data-testid={testid}>
      <GroupTitle>{名}</GroupTitle>
      <TaskList>{们.map(行)}</TaskList>
    </section>
  );
  const 片们 = (["全部", "逾期", "今天"] as const).filter((k) => k === "全部" || 各数[k] > 0);
  return (
    <div className="home-todo-list">
      {数据.总数 > 0 && (
        <div className="notice-tabs">
          <SegTabs ariaLabel="待办筛选" value={当前} onChange={set选} options={片们.map((k) => ({ value: k, label: `${k} ${各数[k]}` }))} />
        </div>
      )}
      {组("和这次对话相关的", 相关, "home-todo-related")}
      {组("逾期", 其余.filter((x) => x.状态 === "逾期"), "home-todo-overdue")}
      {组("今天", 其余.filter((x) => x.状态 === "今天"), "home-todo-today")}
      {组("以后", 其余.filter((x) => !x.状态), "home-todo-later")}
      {各数[当前] > 在列.length && <Link className="link-strong home-todo-proj" data-testid="home-todo-more" href="/follow-ups/plans?scope=mine" onClick={去了}>这里只列最早到期的，{当前 === "全部" ? "" : 当前}共 {各数[当前]} 条，去跟进页看全部 <RightOutlined aria-hidden /></Link>}
      {!上面有 && !数据.项.length && !数据.总数 && <p className="notice-empty muted">没有没做完的待办和计划</p>}
      {数据.项目 > 0 && <Link className="link-strong home-todo-proj" href="/follow-ups/plans?scope=mine" onClick={去了}>项目下一步今天到期或逾期 {数据.项目} 个 <RightOutlined aria-hidden /></Link>}
    </div>
  );
}
