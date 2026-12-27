"use client";
/**
 * 「待办 N」（T-1092，原来是一层浮层）：点开右侧抽屉（手机全屏）。上半是原来那几条提醒行，下半是本人没做完的待办和跟进计划（TodoList，点开才取）。
 * 提醒行一直挂着（forceRender），各自没数据时画空——N = 真画出来的行 + 待办数（首页本来就数好的，不另查）。
 * 数字颜色：抽屉里有逾期的用逾期红，只有今天到期的用琥珀。到期 = 本人计划和待办，和 N 同一批（左栏角标另含项目下一步，这里不算）。
 */
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { 可重试, 没取到 } from "@/components/retry-lazy";
import SideDrawer from "@/components/kit/SideDrawer";

/** 本人待办点开才取（首页首屏用不着） */
const TodoList = 可重试(() => dynamic(() => import("./TodoList").catch(() => 没取到("待办")), { ssr: false, loading: () => <p className="notice-empty muted">正在读取…</p> }));

const 无订阅 = () => () => {};

export default function TodoChip({ children, 待办数 = 0, 到期, 相关客户, 句 }: { /** 首页欢迎态那一句（TodaySentence）：给了就拿它当打开抽屉的钮 */ 句?: ReactNode; children?: ReactNode; 待办数?: number; 到期?: { 逾期: number; 今天: number }; 相关客户?: () => string[] }) {
  const [层, set层] = useState<HTMLDivElement | null>(null);
  const [行数, set行数] = useState(0);
  const [开, set开] = useState(false);
  const [开过, set开过] = useState(false);
  // 服务端画不出传送门：水合那一遍也不能画，否则整页对不上、整块重画（T-1302）；水合完马上预挂
  const 水合了 = useSyncExternalStore(无订阅, () => true, () => false);
  const 钮 = useRef<HTMLButtonElement>(null);
  // 标题上的逾期数：列表取到前用首页数好的，取到后用它的（标完成跟着减）
  const [取到逾期, set取到逾期] = useState<number | null>(null);
  const 逾期 = 取到逾期 ?? 到期?.逾期 ?? 0;
  useEffect(() => {
    if (!层) return;
    const 量 = () => set行数(层.childElementCount);
    量();
    const mo = new MutationObserver(量);
    mo.observe(层, { childList: true });
    return () => mo.disconnect();
  }, [层]);
  const 数 = 行数 + 待办数;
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
    <div className={句 ? "home-today-todo" : "cli-head-todo"} hidden={!句 && 数 === 0 && !开 ? true : undefined}>
      <button ref={钮} type="button" className={句 ? "home-today-go" : "cli-head-chip"} aria-expanded={开} aria-haspopup="dialog" onClick={() => { set开过(true); set开(true); }}>
        {句 ?? <>待办 <b className={到期?.逾期 ? "is-over" : 到期?.今天 ? "is-today" : undefined}>{数}</b></>}
      </button>
      <SideDrawer
        open={开}
        forceRender={水合了}
        模块="名单"
        rootClassName="home-todo-drawer"
        title={逾期 > 0 ? `待办 · 逾期 ${逾期}` : "待办"}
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
        <div className="cli-head-pop" onClickCapture={(e) => { if ((e.target as Element).closest("a[href], [data-testid=home-giveup-go]")) set开(false); }}>
          <div className="cli-head-pop-l" ref={set层}>{children}</div>
          {开过 && <TodoList 开={开} 相关客户={相关客户} 去了={() => set开(false)} 数到={set取到逾期} />}
        </div>
      </SideDrawer>
    </div>
  );
}
