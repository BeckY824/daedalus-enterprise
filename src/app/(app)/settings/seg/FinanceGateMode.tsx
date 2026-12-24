"use client";
/** 「财务板块」开关下面两行：首款没确认、结清没齐时拦还是只提醒，各设各的（T-1056） */
import { Radio } from "antd";
import { 设首款结清拦法 } from "../finance-gate-actions";
import type { OrgCtx } from "./org-shared";

const 行们 = [
  { 步: "首款到账", 名: "首款", 话: "首款没经财务确认时" },
  { 步: "交付结清", 名: "结清", 话: "结清时财务项没齐" },
] as const;

export default function FinanceGateMode({ ctx, 开着 }: { ctx: OrgCtx; 开着: boolean }) {
  const { value, 能改, 忙, 占, 刷新, 就地 } = ctx;
  const 现 = value.财务两道拦;
  if (!开着 || !现) return null; // 刚拨开、页面数据还没刷到：先不摆，免得写错
  const 改 = async ({ 步, 名 }: (typeof 行们)[number], v: "提醒" | "照旧拦") => {
    const 键 = `财务拦-${步}`;
    if (忙(键)) return;
    占(键, true);
    try {
      const r = await 设首款结清拦法(步, v);
      if (!r.ok) 就地.error(r.error);
      else { 就地.success(v === "提醒" ? `${名}已改成只提醒` : `${名}已改成照旧拦`); 刷新(键); }
    } catch {
      就地.error("没改成，请稍后再试");
    } finally {
      占(键, false);
    }
  };
  return (
    <>
      {行们.map((x) => (
        <div className="org-rule-say" key={x.步} data-testid={x.步 === "首款到账" ? "finance-gate-first" : "finance-gate-settle"}>
          <span>{x.话}：</span>
          {现.起作用
            ? <Radio.Group data-set-id="org.finance_gate" value={现.拦法[x.步]} disabled={!能改 || 忙(`财务拦-${x.步}`)} onChange={(e) => void 改(x, e.target.value)}
                options={[{ value: "照旧拦", label: "照旧拦" }, { value: "提醒", label: "只提醒，能往下走" }]} aria-label={x.话} />
            : <span>财务确认没打开，现在不拦</span>}
        </div>
      ))}
    </>
  );
}
