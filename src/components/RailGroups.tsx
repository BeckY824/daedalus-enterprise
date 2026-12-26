"use client";

/**
 * 左栏分组和手机菜单抽屉（12-25 改版），从 AppShell 拆出。两处同一份顺序：
 * 常用（首页、消息、客户、公海、复盘）/ 业务工作台 / 团队版的「更多」。这里只摆位置，谁看得到哪项由外壳给的 nav 决定。
 */
import { Fragment, useEffect, useRef, useSyncExternalStore, type ReactNode } from "react";
import { BellOutlined, SettingOutlined } from "@ant-design/icons";
import { motion } from "motion/react";
import { 读未读, 订未读, 开通知事件 } from "@/lib/notice-store";

type 分得开 = { key: string; 组: "主" | "更多"; 区?: "业务工作台" };
const 分 = <T extends 分得开>(nav: T[]) => ({
  常用: nav.filter((n) => n.组 === "主" && !n.区),
  工作台: nav.filter((n) => n.区 === "业务工作台"),
  更多: nav.filter((n) => n.组 === "更多"),
});

/** 消息 = 原来的铃铛那一行（外壳传进来），排在首页后面。组里一项都没有时组标题不摆 */
export default function RailGroups<T extends 分得开>({ nav, 一项, 消息 }: { nav: T[]; 一项: (n: T) => ReactNode; 消息: ReactNode }) {
  const { 常用, 工作台, 更多 } = 分(nav);
  const 段 = useRef<HTMLDivElement>(null);
  const 上次亮 = useRef<Element | null>(null);
  // 矮屏进页时当前项可能在滚动区外：只滚这一段（不用 scrollIntoView，它会连整页一起带）。亮的还是那一项就不动，人自己滚的不抢
  useEffect(() => {
    const 框 = 段.current, 亮 = 框?.querySelector(".rail-item.on") ?? null;
    if (!框 || 亮 === 上次亮.current) return;
    上次亮.current = 亮;
    if (!亮) return;
    const 外 = 框.getBoundingClientRect(), 内 = 亮.getBoundingClientRect();
    if (内.top < 外.top) 框.scrollTop -= 外.top - 内.top + 4;
    else if (内.bottom > 外.bottom) 框.scrollTop += 内.bottom - 外.bottom + 4;
  });
  return (
    // 矮屏只滚这一段（03-shell .rail-mid）。layoutScroll：滑动的选中块量位置时算上滚过的距离
    <motion.div ref={段} layoutScroll className="rail-mid">
      <div className="rail-nav">
        {常用.map((n, i) => (
          <Fragment key={n.key}>
            {一项(n)}
            {i === 0 && 消息}
          </Fragment>
        ))}
      </div>
      {工作台.length > 0 && (
        <div className="rail-work" role="group" aria-label="业务工作台">
          <div className="rail-fav-h">业务工作台</div>
          {工作台.map((n) => 一项(n))}
        </div>
      )}
      {更多.length > 0 && (
        <div className="rail-more" aria-label="更多">
          <div className="rail-fav-h">更多</div>
          {更多.map((n) => 一项(n))}
        </div>
      )}
    </motion.div>
  );
}

/** 手机菜单里「消息」那一项的键（不是地址） */
const 消息键 = "notice";
/** 点的是「消息」：开顶栏铃铛那张通知面板，回 true（外壳就不跳页了） */
export function 点了消息(key: string): boolean {
  if (key !== 消息键) return false;
  window.dispatchEvent(new Event(开通知事件));
  return true;
}

/** 手机菜单里的「消息」+ 未读数 */
function Msg消息名() {
  const n = useSyncExternalStore(订未读, 读未读, () => 0);
  return (
    <span className="m-nav-msg">
      消息{n > 0 && <span className={n > 99 ? "notice-count is-wide" : "notice-count"} aria-label={`${n} 条未读`}>{n > 99 ? "99+" : n}</span>}
    </span>
  );
}

/** 手机菜单抽屉的项（antd Menu 的 items）。团队版照旧是一列 */
export function 抽屉项<T extends 分得开 & { icon: ReactNode; label: string }>(nav: T[], 有消息: boolean, 项: (n: T) => { key: string; icon: ReactNode; label: string }) {
  const { 常用, 工作台, 更多 } = 分(nav);
  const 上 = 常用.map(项);
  const 消息 = 有消息 ? [{ key: 消息键, icon: <BellOutlined />, label: <Msg消息名 /> }] : [];
  return [
    ...上.slice(0, 1), ...消息, ...上.slice(1),
    ...(工作台.length > 0 ? [{ type: "group" as const, key: "work", label: "业务工作台", children: 工作台.map(项) }, { type: "divider" as const }] : []),
    ...更多.map(项),
    { key: "/settings", icon: <SettingOutlined />, label: "设置" },
  ];
}
