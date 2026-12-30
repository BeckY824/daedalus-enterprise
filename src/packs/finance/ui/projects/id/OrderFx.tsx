"use client";

/**
 * 合同金额、结算金额的「折人民币」后缀和赢单日汇率录入（1217A-191，Even E-1157 / E-1149）。
 * 人民币单不显示；没汇率写「汇率没录，没算进合计」；能录的人（财务名单 + 系统管理员，服务端再判）看到录入口和一句「必须录」。
 */
import { useViewAs } from "@/components/ViewAsContext";
import { useState } from "react";
import { Button, Input, InputNumber } from "antd";
import { useRouter } from "next/navigation";
import SaveButton from "@/components/SaveButton";
import { WhyOff } from "@/components/SchemeC";
import { 币种名, 金额 } from "@/lib/currency";
import { 折人民币格of, 汇率没录话, 必须录话, 赢单汇率已锁, 赢单汇率说明, 汇率已锁话, 不知哪天话, 取不到话, type 折格, type 赢单汇率行, type 赢单汇率块 } from "@/packs/finance/lib/order-fx";
import { 录赢单日汇率, 重取赢单日汇率 } from "@/packs/finance/ui/projects/payment-actions";

export function 折人民币后缀({ 们, 汇率, testid }: { 们: readonly 折格[]; 汇率?: 赢单汇率块; testid: string }) {
  if (!汇率) return null;
  const r = 折人民币格of(们, 汇率.行);
  if (r.种 === "无") return null;
  return (
    <span className="muted" data-testid={testid}>
      　折人民币 {r.没录.length > 0 && r.合计 === 0 ? "—" : 金额(r.合计, "CNY")}
      {r.没录.length > 0 && <span className="pay-fx-todo">　{汇率没录话}</span>}
    </span>
  );
}

/** 汇率明细 + 录入口（总览卡里合同金额下面一块；每个外币一行） */
export function OrderFxDetail({ projectId, 汇率 }: { projectId: string; 汇率: 赢单汇率块 }) {
  const 视图中 = useViewAs();
  const router = useRouter();
  // 两个币种的录入框共用一个值：切换、收起都清空；清空输入不退回旧值
  const [开, set开] = useState<string | null>(null);
  const [率, set率] = useState<number | null>(null);
  const [原因, set原因] = useState("");
  const [问差, set问差] = useState<string | null>(null);
  const [输过, set输过] = useState(false);
  const 有没录 = 汇率.行.some((r) => r.rate == null);
  const 换开 = (币: string | null) => { set开(币); set率(null); set原因(""); set问差(null); set输过(false); };
  async function 存(r: 赢单汇率行, 确认差大?: boolean) {
    // 只是确认自动取到的值（没改）不用填原因；手录 / 覆盖才必填
    // 自动取到、没锁的行：框空着也能直接确认（提交 r.rate、不要原因）；输入过又清空的不能存
    const 直接确认 = 率 == null && !输过 && r.rate != null && r.source === "auto" && !赢单汇率已锁(r);
    const 用率 = 直接确认 ? r.rate : 率;
    const 只确认 = r.rate != null && r.source === "auto" && 用率 === r.rate && !赢单汇率已锁(r);
    if (!用率) return { ok: false, error: "先填汇率" };
    const x = await 录赢单日汇率(projectId, r.currency, 用率, { 原因: 只确认 ? undefined : 原因, 看到: { rate: r.rate, day: r.day }, 确认差大 });
    if (!x.ok) { if ("需确认差大" in x && x.需确认差大) set问差(x.error); return x; }
    换开(null);
    router.refresh();
  }
  async function 重取() {
    const r = await 重取赢单日汇率(projectId);
    if (!r.ok) return r;
    if (!r.取到) return { ok: false, error: 取不到话("没取到原因" in r ? r.没取到原因 : undefined) };
    router.refresh();
  }
  return (
    <div className="proj-info-row order-fx" data-testid="order-fx">
      <span className="proj-info-k">赢单日汇率</span>
      <span className="pay-fx-line">
        {汇率.行.map((r) => {
          const 锁 = 赢单汇率已锁(r);
          const 没填 = !率 && !(!输过 && r.rate != null && r.source === "auto" && !锁);
          const 可改 = !视图中 && 汇率.能录 && (!锁 || !!汇率.能改锁定);
          return (
            <span key={r.currency} className="order-fx-one" data-testid={`order-fx-${r.currency}`}>
              <span className={r.rate == null ? "pay-fx-todo" : "muted"}>{赢单汇率说明(r, 币种名(r.currency))}　</span>
              {r.rate == null && !r.day && <span className="pay-fx-todo" data-testid={`order-fx-noday-${r.currency}`}>{不知哪天话}　</span>}
              {可改 && <Button type="link" size="small" onClick={() => 换开(开 === r.currency ? null : r.currency)}>{开 === r.currency ? "收起" : 锁 ? "改汇率" : r.rate == null ? "录汇率" : "确认汇率"}</Button>}
              {锁 && !汇率.能改锁定 && <span className="muted" data-tip={汇率已锁话}>已锁定　</span>}
              {可改 && 开 === r.currency && (
                <span className="pay-fx-form">
                  <InputNumber aria-label="赢单日汇率（1 单位外币折多少人民币）" placeholder={r.rate == null ? "1 单位外币折多少元" : r.source === "auto" && !锁 ? `${r.rate}（自动取到的，直接保存即确认）` : `${r.rate}`} min={0.0001} max={1000} precision={6} controls={false} value={率} onChange={(v) => { set率(typeof v === "number" ? v : null); set输过(true); set问差(null); }} />
                  <Input aria-label="赢单日汇率原因" placeholder="手录 / 改动要写原因" maxLength={200} value={原因} onChange={(e) => set原因(e.target.value)} />
                  {问差 && <span className="pay-fx-todo" data-testid="order-fx-ask">{问差}</span>}
                  <WhyOff why={没填 && "先填汇率，才能保存"}><SaveButton disabled={没填} 做={() => 存(r, !!问差)} 已保存="已录汇率并锁定">{问差 ? "确认用这个" : "保存并锁定"}</SaveButton></WhyOff>
                </span>
              )}
            </span>
          );
        })}
        {汇率.能录 && 有没录 && <SaveButton 做={重取} 已保存="已取到汇率">重取</SaveButton>}
        {汇率.能录 && 有没录 && <span className="pay-fx-todo">　{必须录话}</span>}
      </span>
    </div>
  );
}
