"use client";
/** 项目页「平台单」卡（T-1056）：负责人标记、填订单金额和退货，财务取消标记、确认取消和退货。按钮显不显只认服务端读法回的标志 */
import { useViewAs } from "@/components/ViewAsContext";
import { useLinkFocus, 指着 } from "@/lib/link-focus";
import { useState } from "react";
import { useBusyRefresh } from "@/lib/busy-refresh";
import { Button, Card, Select } from "antd";
import AmountInput, { 金额认不出 } from "@/components/AmountInput";
import { useFormDraft } from "@/components/FormDraft";
import { 给人看的错 } from "@/lib/action-error";
import { 没说原因 } from "@/lib/confirm-result";
import { 币种选项, 金额 } from "@/lib/currency";
import type { 平台单卡数据 } from "@/packs/finance/lib/board/platform-card";
import { 标平台单Action, 填订单金额Action, 确认平台单取消Action, 改平台单留下金额Action, 填退货Action, 确认退货Action } from "@/packs/finance/ui/projects/id/finance/platform-actions";
import { 去价链 } from "@/packs/finance/ui/projects/id/finance/PriceLink";

type 回 = { ok: boolean; error?: string };
type 框 = "金额" | "退货" | "确认取消" | "改留下";
const 框名: Record<框, string> = { 金额: "订单金额", 退货: "本单退货金额", 确认取消: "留下金额（没约定就空着）", 改留下: "留下金额" };

export default function PlatformCard({ projectId, 数据 }: { projectId: string; 数据: 平台单卡数据 }) {
  const 看 = useViewAs();
  useLinkFocus("project-platform", projectId, (u) => 指着(u, "project-platform"));
  const [框, set框] = useState<框 | null>(null);
  const [稿值, set稿值] = useState<{ amount: number | null; currency: string }>({ amount: null, currency: 数据.默认币 });
  // 打开框时看到的数定住，提交时带上，别人改过就被服务端拒
  const [看到, set看到] = useState<{ 金额: number | null; 币种?: string; 留下: number | null; 退货: number | null }>({ 金额: null, 留下: null, 退货: null });
  const [问, set问] = useState<"零" | "清掉" | null>(null);
  const [错, set错] = useState<string | null>(null);
  const [忙, set忙, 刷新] = useBusyRefresh(false);
  const 稿 = useFormDraft({ 键: 框 ? `平台单${框}:${projectId}${框 === "金额" ? `:${看到.金额}:${看到.币种}` : 框 === "改留下" ? `:${看到.留下}` : 框 === "退货" ? `:${看到.退货}` : ""}` : null, 开: !!框, 值: 稿值, 带回: (v) => set稿值((d) => ({ ...d, ...v })) });

  const { 金额: 订单, 批, 退货, 取消 } = 数据;
  const 币 = 订单?.currency ?? 数据.默认币;
  const 开 = (k: 框) => {
    set错(null);
    set问(null);
    set看到({ 金额: 订单?.amount ?? null, 币种: 订单?.currency, 留下: 取消?.留下 ?? null, 退货: 退货?.amount ?? null });
    set稿值({ amount: k === "金额" ? 订单?.amount ?? null : k === "退货" ? 退货?.amount ?? null : k === "改留下" ? 取消?.留下 ?? null : null, currency: 币 });
    set框(k);
  };
  /** 成了才收框；没成：原话摆出来、填的不动。两样都刷新数据 */
  const 办 = async (fn: () => Promise<回>, 存好?: () => void) => {
    set忙(true);
    set错(null);
    try {
      const r = await fn();
      if (r.ok) { 存好?.(); set框(null); } else set错(r.error ?? 没说原因);
      刷新();
    } catch (e) {
      set错(给人看的错(e, 没说原因, "保存"));
    } finally {
      set忙(false);
    }
  };
  const 交 = () => {
    const { amount, currency } = 稿值;
    // 留下金额按这单的订单币种记：带页面上看到的那个，和库里不一样服务端拒
    const 要留 = 框 === "改留下" || 框 === "确认取消";
    // 本来没约定、空着保存 = 没改
    if (框 === "改留下" && amount == null && 看到.留下 == null) { 稿.丢掉(); set框(null); return set错(null); }
    if (框 === "改留下" && amount == null) return set错("填一下留下多少；要清成没有点「清掉」");
    if (要留 && amount === 0 && 问 !== "零") { set错(null); return set问("零"); }
    const 明说 = amount === 0 ? { 清掉: true } : {};
    const fn = 框 === "金额" ? () => 填订单金额Action(projectId, { amount: amount!, currency, 看到金额: 看到.金额, 看到币种: 看到.币种 })
      : 框 === "退货" ? () => 填退货Action(批!.批次id!, projectId, amount, 看到.退货)
      : 框 === "确认取消" ? () => 确认平台单取消Action(projectId, { keep: amount, ...明说, currency: 币 })
      : () => 改平台单留下金额Action(projectId, { keep: amount, ...明说, currency: 币, 看到留下: 看到.留下 });
    return 办(fn, () => 稿.存好了());
  };
  const 清掉 = () => 办(() => 改平台单留下金额Action(projectId, { keep: null, 清掉: true, currency: 币, 看到留下: 看到.留下 }), () => 稿.存好了());
  const 错行 = 错 && <div role="alert" className="fin-err">{错}<去价链 话={错} projectId={projectId} /></div>;

  if (!数据.平台单) {
    if (看) return null;
    return (
      <div data-testid="platform-card">
        <Button type="link" size="small" loading={忙} onClick={() => 办(() => 标平台单Action(projectId, true))}>标为平台单</Button>
        {错行}
      </div>
    );
  }
  const 要填额 = 框 === "金额" || 框 === "退货";
  return (
    <Card size="small" title="平台单" id="project-platform" data-testid="platform-card">
      <div className="plat-line">订单金额：{订单 ? 金额(订单.amount, 订单.currency) : "—"}</div>
      <div className="plat-line">{批 ? `在结算批次里 · ${批.结清 ? "这批已结清" : "这批还没结清"}` : "还没进批次"}</div>
      {退货 && <div className="plat-line">本单退货：{金额(退货.amount, 币)}（{退货.已确认 ? "财务已确认" : "等财务确认"}）</div>}
      {取消 && <div className="plat-line">整单已取消 · {取消.留下 == null ? "没约定留下金额" : 取消.留下 === 0 ? "约定一分不留" : `留下 ${金额(取消.留下, 币)}`}</div>}
      {!订单 && <div className="muted">平台单请先填平台订单金额</div>}
      {数据.本人 && <div className="muted plat-line">平台订单记录请传到项目附件</div>}
      {!看 && !框 && (
        <div className="plat-acts">
          {数据.能填 && <Button size="small" onClick={() => 开("金额")}>{订单 ? "改订单金额" : "填订单金额"}</Button>}
          {数据.能填退货 && <Button size="small" onClick={() => 开("退货")}>{退货 ? "改退货" : "填退货"}</Button>}
          {数据.能改留下 && <Button size="small" onClick={() => 开("改留下")}>改留下金额</Button>}
          {数据.能取消 && <Button type="link" size="small" loading={忙} onClick={() => 办(() => 标平台单Action(projectId, false))}>取消平台标记</Button>}
          {数据.能确认退货 && 退货 && 批?.批次id && <Button size="small" type="primary" loading={忙} onClick={() => 办(() => 确认退货Action(批.批次id!, projectId, 退货.amount))}>确认退货 {金额(退货.amount, 币)}</Button>}
          {数据.能确认取消 && <Button size="small" type="primary" onClick={() => 开("确认取消")}>确认取消</Button>}
        </div>
      )}
      {框 && (
        <div className="fin-ask-form" data-testid="platform-form">
          {稿.提示}
          {框 === "金额" && <Select aria-label="币种" showSearch optionFilterProp="label" value={稿值.currency} options={币种选项()} onChange={(v: string) => { set错(null); set稿值((d) => ({ ...d, currency: v })); }} />}
          <AmountInput 原因在格下 aria-label={框名[框]} placeholder={框名[框]} min={0} precision={2} className="fin-wide" currency={框 === "金额" ? 稿值.currency : 币}
            value={稿值.amount} onChange={(v) => { set错(null); set问(null); set稿值((d) => ({ ...d, amount: v })); }} />
          {框 === "确认取消" && <div className="muted plat-line">确认后订单款不再收，进了结算批次的从批次里减掉；约定留下的金额照留</div>}
          {问 === "零" && <div role="status">这单一分不留，再点一次</div>}
          {问 === "清掉" && (
            <div role="status" className="plat-acts">
              <span>现在留下 {金额(看到.留下!, 币)}，清掉后这一单不再收钱</span>
              <Button danger loading={忙} onClick={清掉}>确认清掉</Button>
            </div>
          )}
          <div className="plat-acts">
            <Button onClick={() => { 稿.丢掉(); set框(null); set错(null); }}>返回</Button>
            {框 === "退货" && 退货 && <Button loading={忙} onClick={() => 办(() => 填退货Action(批!.批次id!, projectId, null, 看到.退货), () => 稿.存好了())}>撤掉退货</Button>}
            {框 === "改留下" && 看到.留下 != null && <Button type="link" danger onClick={() => { set错(null); set问("清掉"); }}>清掉</Button>}
            <Button type="primary" loading={忙} disabled={金额认不出(稿值.amount) || (要填额 && 稿值.amount == null)} onClick={交}>{框 === "确认取消" ? "确认取消" : "保存"}</Button>
          </div>
        </div>
      )}
      {错行}
    </Card>
  );
}
