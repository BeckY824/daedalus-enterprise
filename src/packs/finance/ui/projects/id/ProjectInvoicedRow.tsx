"use client";

import { useRef, useState, type CSSProperties } from "react";
import { Button, Checkbox, Popover } from "antd";
import { useFocusLoop } from "@/components/FocusLoop";
import { fmtDateTime } from "@/lib/utils";
import { 不能标已开票话, type 已开票格, type 已开票记录 } from "@/lib/project-core/invoiced-words";

/** 变更记录一条：「何时 谁 标为已开票（负责人 X；原来 Y 何时 勾的）」 */
const 记录字 = (r: 已开票记录) => `${fmtDateTime(r.何时)} ${r.谁} ${r.文}${r.因.length ? `（${r.因.join("；")}）` : ""}`;
/** 「已开票」后面那句：勾了写谁 · 何时，没勾写「未开票」；去勾选开着（按金额）时只在旧勾没填金额时写那一句 */
const 后话 = (g: 已开票格) => (g.按金额 ? (g.原勾没填金额 ?? "") : g.勾了 ? [g.谁 ?? "已不在的成员", g.何时 ? fmtDateTime(g.何时) : null].filter(Boolean).join(" · ") : "未开票");

/**
 * 项目详情「已开票」那一行（12-15 第三批 A 件；金额第二刀 D：去勾选开着时只读，状态读已开票金额 > 0，不再摆勾选框）。
 * 各阶段都摆（项目合并只在线索阶段，放在订单阶段的交付卡里就拦不到）。关着时：勾 = 系统管理员 + 可标已开票名单；取消 = 30 天内财务和
 * 系统管理员，过 30 天只有系统管理员；灰着悬停写为什么，服务端再判一遍。一行放不下「…」、悬停看全文。
 */
export default function ProjectInvoicedRow({ 格, 忙, 问, 行属性, 键, 全见入口, 发票跳 }: {
  格: 已开票格; 忙: boolean; 问: (格: 已开票格, 勾: boolean) => void; 发票跳?: () => void;
  行属性: { className: string; style?: CSSProperties }; 键: { className: string }; 全见入口: boolean;
}) {
  const [记录开, set记录开] = useState(false); const 记录钮 = useRef<HTMLButtonElement>(null); const 圈住记录 = useFocusLoop(记录开);
  const 收记录 = (接着?: () => void) => { set记录开(false); window.requestAnimationFrame(() => { 记录钮.current?.focus({ preventScroll: true }); 接着?.(); }); };
  // 浮层打开时焦点进框（框本身可聚焦：最近几条全是文字时框里没有别的落点）
  const 进框 = (el: HTMLDivElement | null) => { if (el && !el.contains(document.activeElement)) window.requestAnimationFrame(() => el.focus({ preventScroll: true })); };
  return (
    <div data-half="" {...行属性} data-testid="proj-invoiced">
      <span {...键}>已开票</span>
      {格.按金额 ? (
        <span className="proj-one" data-testid="proj-invoiced-state">{格.勾了 ? "已开票" : "未开票"}{发票跳 && <Button type="link" size="small" className="pi-jump" data-testid="invoiced-cell-jump" aria-label="已开票金额取自发票合计，去发票卡" onClick={发票跳}>取自发票</Button>}</span>
      ) : (
        // 悬停原因挂在外面这层（data-tip，不用原生 title）：灰着的 input 不出提示
        <span data-tip={格.勾了 ? 格.取消不给 ?? undefined : 格.能勾 ? undefined : 不能标已开票话} data-testid="proj-invoiced-box">
          <Checkbox aria-label="已开票" checked={格.勾了} disabled={忙 || (格.勾了 ? !!格.取消不给 : !格.能勾)} onChange={(e) => 问(格, e.target.checked)} />
        </span>
      )}
      <span className="proj-one muted" data-tip={后话(格)} data-testid="proj-invoiced-by">{后话(格)}</span>
      {/* 变更记录（E-373 ③）：最近几条谁勾 / 撤回、负责人是谁；负责人打开自己的项目就看得到别人勾的。点开（手机没有悬停），框样式同「完成节点」补填框 */}
      {!!格.记录?.length && (
        <Popover trigger="click" placement="bottomRight" arrow={false} destroyOnHidden classNames={{ root: "pd-fill-pop" }}
          open={记录开} onOpenChange={set记录开}
          content={() => 圈住记录(
            <div className="pd-fill-pop-body" data-testid="proj-invoiced-log-list" role="dialog" aria-label="已开票变更记录" tabIndex={0} ref={进框}
              onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); 收记录(); } }}>
              <div className="pd-fill-pop-t">已开票变更记录（最近 {格.记录?.length} 条）</div>
              {格.记录?.map((r) => <div key={r.id} className="muted">{记录字(r)}</div>)}
              {/* 只摆最近几条：全部的在客户名下那一行的「历史变更」（同一页的入口，点它就是；受限客户详情没有入口、不摆） */}
              {全见入口 && (
                <Button type="link" size="small" className="proj-inv-all" data-testid="proj-invoiced-log-all"
                  onClick={() => 收记录(() => document.querySelector<HTMLButtonElement>('[data-testid="history-entry"]')?.click())}>全部见历史变更</Button>
              )}
            </div>
          )}>
          <Button ref={记录钮} type="link" size="small" data-testid="proj-invoiced-log" aria-haspopup="dialog" aria-expanded={记录开}>变更记录</Button>
        </Popover>
      )}
    </div>
  );
}
