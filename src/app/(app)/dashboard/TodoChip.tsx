"use client";
/**
 * 「待办 N」（T-1092，原来是一层浮层）：点开右侧抽屉（手机全屏）。上半是原来那几条提醒行，下半是本人没做完的待办和跟进计划（TodoList，点开才取）。
 * 提醒行一直挂着（forceRender），各自没数据时画空——N = 真画出来的行 + 待办数（首页本来就数好的，不另查）。
 * 数字颜色：有逾期用逾期红，只有今天到期的用琥珀（和左栏角标同一份数）。
 */
import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Drawer } from "antd";
import { 要跟Context } from "@/components/FollowDue";
import { useNarrow } from "@/lib/roster";
import TodoList from "./TodoList";

export default function TodoChip({ children, 待办数 = 0, 相关客户 }: { children?: ReactNode; 待办数?: number; 相关客户?: () => string[] }) {
  const [层, set层] = useState<HTMLDivElement | null>(null);
  const [行数, set行数] = useState(0);
  const [开, set开] = useState(false);
  const 钮 = useRef<HTMLButtonElement>(null);
  const 窄 = useNarrow("(max-width: 767px)");
  const 要跟 = useContext(要跟Context);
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
    <div className="cli-head-todo" hidden={数 === 0 && !开 ? true : undefined}>
      <button ref={钮} type="button" className="cli-head-chip" aria-expanded={开} aria-haspopup="dialog" onClick={() => set开(true)}>
        待办 <b className={要跟.逾期 > 0 ? "is-over" : 要跟.今天 > 0 ? "is-today" : undefined}>{数}</b>
      </button>
      <Drawer
        placement="right"
        open={开}
        forceRender
        size={窄 ? "100%" : 420}
        rootClassName="home-todo-drawer"
        title="待办"
        onClose={(e) => {
          // 首页框头也听 Esc（关对话）：这一下归抽屉
          e.preventDefault();
          set开(false);
          requestAnimationFrame(() => 钮.current?.focus());
        }}
      >
        {/* 点了行里的去处就收起抽屉：首页可能还垫在详情底下挂着，不收会盖住要去的页 */}
        <div className="cli-head-pop" onClickCapture={(e) => { if ((e.target as Element).closest("a[href], [data-testid=home-giveup-go]")) set开(false); }}>
          <div className="cli-head-pop-l" ref={set层}>{children}</div>
          <TodoList 开={开} 相关客户={相关客户} 去了={() => set开(false)} />
        </div>
      </Drawer>
    </div>
  );
}
