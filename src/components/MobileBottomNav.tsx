"use client";

/**
 * 手机底部导航（mobile-bottom-nav，二阶段 10.3）：从 AppShell 拆出，由它按需加载（客户列表首屏 JS 闸门，12-09）。
 * 格子本身见 lib/enterprise/mobile-tabs.ts；「速记」点了不跳页、弹挑客户的底部卡（MobileNoteSheet，再按需加载）。
 */
import { useViewAs } from "@/components/ViewAsContext";
import { useState } from "react";
import dynamic from "next/dynamic";
import { CalendarOutlined, TeamOutlined, EditOutlined, HomeOutlined } from "@/components/icons";
import { useNavOwner, useRailHref } from "./ListReturn";
import { 底栏亮根, 手机底栏格 } from "@/lib/enterprise/mobile-tabs";
import { 记左栏去, 记直达 } from "@/lib/list-return";

const MobileNoteSheet = dynamic(() => import("./MobileNoteSheet"), { ssr: false });

/** 手机底栏四格的图标 */
const 底栏图标: Record<string, React.ReactNode> = {
  // antd 图标默认带 role="img" + 英文 aria-label（calendar / team / edit / home），读屏会念英文；格子的名字在文字上，图标只是装饰，藏起来
  todo: <CalendarOutlined aria-hidden="true" />,
  customers: <TeamOutlined aria-hidden="true" />,
  note: <EditOutlined aria-hidden="true" />,
  home: <HomeOutlined aria-hidden="true" />,
};

export default function MobileBottomNav({ 路径, 左栏键, 客户叫法, 要跟数, 逾期, 要跟说法, 去 }: { 路径: string; 左栏键: string[]; 客户叫法: string; 要跟数: number; 逾期: boolean; 要跟说法: string; 去: (href: string) => void }) {
  const 视图中 = useViewAs();
  const [速记开着, set速记开着] = useState(false);
  const 亮 = useNavOwner(底栏亮根(路径), "底");
  const 地址 = useRailHref(亮, "底");
  const 底栏 = 手机底栏格({ 开着: true, 路径, 亮, 左栏键, 客户叫法, 要跟数 }).filter((t) => !(视图中 && t.动作 === "挑客户速记"));
  if (底栏.length === 0) return null;
  return (
    <>
      <nav className="m-bottom-nav" aria-label="底部导航">
        {底栏.map((t) => {
          const 内 = (
            <>
              {底栏图标[t.key]}
              <span>{t.label}</span>
              {t.角标 ? <b className={逾期 ? "m-bottom-badge m-bottom-badge-late" : "m-bottom-badge"} aria-hidden="true">{t.角标 > 99 ? "99+" : t.角标}</b> : null}
            </>
          );
          const 类 = t.选中 ? "m-bottom-tab on" : "m-bottom-tab";
          // 速记不去别的页、只开挑客户的卡：用按钮，不是链接
          if (t.动作 === "挑客户速记") return <button key={t.key} type="button" className={类} aria-label={t.label} onClick={() => set速记开着(true)}>{内}</button>;
          return (
            <a
              key={t.key}
              href={地址(t.href)} data-nav-key={t.href}
              className={类}
              aria-current={t.选中 ? "page" : undefined}
              aria-label={t.角标 && 要跟说法 ? `${t.label}，${要跟说法}` : t.label}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                e.preventDefault();
                记左栏去(地址(t.href), t.href, "底");
                去(地址(t.href));
              }}
            >
              {内}
            </a>
          );
        })}
      </nav>
      {底栏.some((t) => t.动作 === "挑客户速记") && 速记开着 && <MobileNoteSheet open onClose={() => set速记开着(false)} 去={(h) => { 记直达(true); 去(h); }} />}
    </>
  );
}
