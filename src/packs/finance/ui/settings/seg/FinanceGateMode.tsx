"use client";
/** 「财务板块」开关下面几行：首款没确认、结清没齐时拦还是只提醒，低价办法，两个提醒天数，财务确认和发票识别开没开（T-1056） */
import { 看别人时收 } from "@/components/ViewAsContext";
import { useState } from "react";
import { Button, Input, Radio, Typography } from "antd";
import { useFormDraft } from "@/components/FormDraft";
import { 真回车 } from "@/lib/enter-key";
import type { 设置页拦法 } from "@/packs/finance/lib/board/settings";
import { 设首款结清拦法, 设低价办法动作, 设提醒天数Action } from "@/packs/finance/ui/settings/finance-gate-actions";
import type { 财务卡上下文 } from "@/components/settings/finance-ctx";

/** 设置页在 设置页两道拦 之外多带的两样（SettingsBody 拼） */
export type 设置页财务 = 设置页拦法 & { 天数: { 到期: number; 验收: number }; 识别开: boolean };

const 行们 = [
  { 步: "首款到账", 名: "首款", 话: "首款没经财务确认时" },
  { 步: "交付结清", 名: "结清", 话: "结清时财务项没齐" },
] as const;

function FinanceGateMode({ ctx, 开着 }: { ctx: 财务卡上下文<设置页拦法>; 开着: boolean }) {
  const { value, 能改, 忙, 占, 刷新, 就地 } = ctx;
  const 现 = value.财务两道拦 as Partial<设置页财务> & 设置页拦法 | undefined;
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
  const 改低价 = async (v: "附同意可继续" | "一律不能低于") => {
    const 键 = "财务低价";
    if (忙(键)) return;
    占(键, true);
    try {
      const r = await 设低价办法动作(v);
      if (!r.ok) 就地.error(r.error);
      else { 就地.success(`低于参考底价已改成${v}`); 刷新(键); }
    } catch {
      就地.error("没改成，请稍后再试");
    } finally {
      占(键, false);
    }
  };
  return (
    <>
      <div className="org-rule-say" data-testid="finance-low-price">
        <span>低于参考底价时：</span>
        <Radio.Group data-set-id="org.finance_low_price" value={现.低价} disabled={!能改 || 忙("财务低价")} onChange={(e) => void 改低价(e.target.value)}
          options={[{ value: "附同意可继续", label: "写原因、附同意截图可继续" }, { value: "一律不能低于", label: "一律不能低于" }]} aria-label="低于参考底价时" />
      </div>
      {行们.map((x) => (
        <div className="org-rule-say" key={x.步} data-testid={x.步 === "首款到账" ? "finance-gate-first" : "finance-gate-settle"}>
          <span>{x.话}：</span>
          {现.起作用 && 现.推进开
            ? <Radio.Group data-set-id="org.finance_gate" value={现.拦法[x.步]} disabled={!能改 || 忙(`财务拦-${x.步}`)} onChange={(e) => void 改(x, e.target.value)}
                options={[{ value: "照旧拦", label: "照旧拦" }, { value: "提醒", label: "只提醒，能往下走" }]} aria-label={x.话} />
            : <span>{现.起作用 ? "节点推进" : "财务确认"}没打开，现在不拦</span>}
        </div>
      ))}
      {现.天数 && (
        <>
          <Row天数 ctx={ctx} 项="到期" 现值={现.天数.到期} />
          <Row天数 ctx={ctx} 项="验收" 现值={现.天数.验收} />
          <div className="org-rule-say" data-testid="finance-flags">财务确认：{现.起作用 ? "已打开" : "没打开"} · 发票识别：{现.识别开 ? "已打开" : "没打开"}</div>
        </>
      )}
    </>
  );
}

const 天数话 = {
  到期: { 前: "到期提前", 后: "天提醒", 名: "到期提前几天提醒" },
  验收: { 前: "发货后", 后: "天还没填验收日期就催", 名: "发货后几天催验收日期" },
} as const;

function Row天数({ ctx, 项, 现值 }: { ctx: 财务卡上下文<设置页拦法>; 项: keyof typeof 天数话; 现值: number }) {
  const { 能改, 忙, 占, 刷新, 就地 } = ctx;
  const [草, set草] = useState<string | null>(null);
  const [错, set错] = useState("");
  const 值 = 草 ?? String(现值);
  const 稿 = useFormDraft({ 键: 能改 ? `财务提醒天数:${项}` : null, 值: { n: 值 }, 带回: (v) => set草(v.n ?? null), 紧凑: true,
    // 没人动过（草 空）的不算：存完刷新出新现值时不凭空多一份草稿
    算填过: () => 草 !== null });
  const { 前, 后, 名 } = 天数话[项];
  const 键 = `财务天数-${项}`;
  const 改了 = 草 !== null && 草 !== String(现值);
  const 存 = async () => {
    if (!改了 || 忙(键)) return;
    const n = /^\d+$/.test(值.trim()) ? Number(值.trim()) : NaN;
    if (!(n >= 1 && n <= 90)) return set错("请填 1 到 90 的整数");
    占(键, true);
    try {
      const r = await 设提醒天数Action(项, n);
      if (r.ok) {
        稿.存好接着填({ n: String(n) });
        set草(null);
        就地.success(`${名}已改成 ${n} 天`);
      } else set错(r.error);
      刷新(键);
    } catch {
      set错("没改成，请稍后再试");
    } finally {
      占(键, false);
    }
  };
  return (
    <div className="org-rule-say" data-testid={项 === "到期" ? "finance-due-days" : "finance-accept-days"}>
      <span>{前}</span>
      <Input data-set-id="org.finance_days" size="small" inputMode="numeric" className="fin-days-num" aria-label={名} status={错 ? "error" : undefined}
        value={值} disabled={!能改 || 忙(键)} onChange={(e) => { set草(e.target.value); set错(""); }} onPressEnter={(e) => 真回车(e) && void 存()} />
      <span>{后}</span>
      {改了 && <Button data-set-id="org.finance_days" size="small" disabled={忙(键)} onClick={() => void 存()}>保存</Button>}
      {稿.提示}
      {错 && <Typography.Text type="danger" role="alert">{错}</Typography.Text>}
    </div>
  );
}

/** 看别人视角时收起写入钮，看的内容不变 */
export default 看别人时收(FinanceGateMode, ({ ctx }) => ({ ctx: { ...ctx, 能改: false } }));
