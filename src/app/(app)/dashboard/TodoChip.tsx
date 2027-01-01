"use client";
/**
 * 「待办 N」/ 欢迎态那一句（T-1092、T-1690）：点开右侧抽屉「今天」（手机全屏），分 要定的 / 要办的；本人没做完的待办和计划（TodoList，点开才取）在要办里。
 * 欢迎态两组里只列「种类 · 几件」（操作仍在首页摘要条上）；问过话后放能操作的提醒行。提醒行一直挂着（forceRender），各自没数据时画空。
 * N = 两组件数之和（home-todo-text.ts 今天两组 + 本人待办数）。一件没有、只剩状态提示（快轮到、超上限）时只写「待办」不带 0。数字颜色：本人有逾期的用逾期红，只有今天到期的用琥珀。
 */
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { 可重试, 没取到 } from "@/components/retry-lazy";
import SideDrawer from "@/components/kit/SideDrawer";
import { GroupTitle } from "@/components/kit/TaskRow";

/** 本人待办点开才取（首页首屏用不着） */
const TodoList = 可重试(() => dynamic(() => import("./TodoList").catch(() => 没取到("待办")), { ssr: false, loading: () => <p className="notice-empty muted">正在读取…</p> }));

/** 「知晓」组也是点开才取 */
const KnowList = 可重试(() => dynamic(() => import("./KnowList").catch(() => 没取到("知晓")), { ssr: false }));

const 无订阅 = () => () => {};

/** 抽屉里两组的内容和件数（不含本人待办）；另 = 两组下面不计数的那几行；没读出 = 这次取数出错的几种 */
export type 抽屉内容 = { 定?: ReactNode; 办?: ReactNode; 另?: ReactNode; 定数: number; 办数: number; 没读出?: string[] };
export type 本人数 = { 总数: number; 逾期: number; 今天: number };

export default function TodoChip({ 抽屉, 待办数 = 0, 到期, 相关客户, 句 }: { /** 首页欢迎态那一句（TodaySentence）：给了就拿它当打开抽屉的钮 */ 句?: (本人: 本人数) => ReactNode; 抽屉?: 抽屉内容; 待办数?: number; 到期?: { 逾期: number; 今天: number }; 相关客户?: () => string[] }) {
  const [开, set开] = useState(false);
  const [开过, set开过] = useState(false);
  // 服务端画不出传送门：水合那一遍也不能画，否则整页对不上、整块重画（T-1302）；水合完马上预挂
  const 水合了 = useSyncExternalStore(无订阅, () => true, () => false);
  const 钮 = useRef<HTMLButtonElement>(null);
  // 列表取到前用首页数好的；取到后用它的（标完成跟着减、撤销加回）。首页刷新换了数就以首页的为准
  const 首页的: 本人数 = { 总数: 待办数, 逾期: 到期?.逾期 ?? 0, 今天: 到期?.今天 ?? 0 };
  const 底 = `${首页的.总数},${首页的.逾期},${首页的.今天}`;
  const [取到, set取到] = useState<(本人数 & { 底: string }) | null>(null);
  const 本人 = 取到?.底 === 底 ? 取到 : 首页的;
  const 定数 = 抽屉?.定数 ?? 0;
  const 办数 = (抽屉?.办数 ?? 0) + 本人.总数;
  const 数 = 定数 + 办数;
  // 标完成后那颗按钮没了、焦点落到 body，抽屉自己收不到 Esc：这里补上，焦点照样回钮
  useEffect(() => {
    if (!开) return;
    const 键 = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.activeElement !== document.body) return;
      e.preventDefault();
      set开(false);
      requestAnimationFrame(() => 钮.current?.focus());
    };
    document.addEventListener("keydown", 键);
    return () => document.removeEventListener("keydown", 键);
  }, [开]);
  return (
    <div className={句 ? "home-today-todo" : "cli-head-todo"} hidden={!句 && 数 === 0 && !抽屉?.另 && !抽屉?.没读出?.length && !开 ? true : undefined}>
      <button ref={钮} type="button" className={句 ? "home-today-go" : "cli-head-chip"} aria-expanded={开} aria-haspopup="dialog" onClick={() => { set开过(true); set开(true); }}>
        {句 ? 句(本人) : 数 > 0 ? <>待办 <b className={本人.逾期 ? "is-over" : 本人.今天 ? "is-today" : undefined}>{数}</b></> : "待办"}
      </button>
      <SideDrawer
        open={开}
        forceRender={水合了}
        模块="名单"
        rootClassName="home-todo-drawer"
        title="今天"
        onClose={(e) => {
          // forceRender 的抽屉收着时也听得到 Esc：那一下不归它（不抢焦点，T-1098）
          if (!开) return;
          // 首页框头也听 Esc（关对话）：这一下归抽屉
          e.preventDefault();
          set开(false);
          requestAnimationFrame(() => 钮.current?.focus());
        }}
      >
        {/* 点了行里的去处就收起抽屉：首页可能还垫在详情底下挂着，不收会盖住要去的页 */}
        <div className="cli-head-pop" onClickCapture={(e) => { if ((e.target as Element).closest("a[href], [data-today-go], [data-testid=home-giveup-go]")) set开(false); }}>
          <section data-testid="today-decide">
            {定数 > 0 && <GroupTitle>要定的</GroupTitle>}
            <div className="cli-head-pop-l">{抽屉?.定}</div>
          </section>
          <section data-testid="today-do">
            {办数 > 0 && <GroupTitle>要办的</GroupTitle>}
            <div className="cli-head-pop-l">{抽屉?.办}</div>
            {开过 && <TodoList 开={开} 上面有={数 > 本人.总数} 相关客户={相关客户} 去了={() => set开(false)} 数到={(总数, 期) => set取到({ 总数, 逾期: 期.逾期, 今天: 期.今天, 底 })} />}
            {开过 && <KnowList 开={开} 去了={() => set开(false)} />}
          </section>
          <div className="cli-head-pop-l">{抽屉?.另}</div>
          {抽屉?.没读出?.map((名) => <p key={名} className="notice-empty muted" data-testid="today-unread">{名}没读出来</p>)}
        </div>
      </SideDrawer>
    </div>
  );
}
