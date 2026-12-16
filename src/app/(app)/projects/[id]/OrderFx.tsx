"use client";

/**
 * 合同金额、结算金额的「折人民币」后缀和赢单日汇率录入（1217A-191，Even E-1157 / E-1149）。
 * 人民币单不显示；没汇率写「汇率没录，没算进合计」；能录的人（财务名单 + 系统管理员，服务端再判）看到录入口和一句「必须录」。
 */
import { useState } from "react";
import { Button, InputNumber } from "antd";
import { useRouter } from "next/navigation";
import SaveButton from "@/components/SaveButton";
import { 币种名, 金额 } from "@/lib/currency";
import { 折人民币格of, 汇率没录话, 必须录话, 赢单汇率已锁, 赢单汇率说明, 汇率已锁话, type 折格, type 赢单汇率块 } from "@/lib/project/order-fx";
import { 录赢单日汇率, 重取赢单日汇率 } from "../payment-actions";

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
  const router = useRouter();
  const [开, set开] = useState<string | null>(null);
  const [率, set率] = useState<number | null>(null);
  const 有没录 = 汇率.行.some((r) => r.rate == null);
  async function 存(币: string, 缺省: number | null) {
    const 值 = 率 ?? 缺省;
    if (!值) return { ok: false, error: "先填汇率" };
    const r = await 录赢单日汇率(projectId, 币, 值);
    if (!r.ok) return r;
    set开(null);
    set率(null);
    router.refresh();
  }
  async function 重取() {
    const r = await 重取赢单日汇率(projectId);
    if (!r.ok) return r;
    if (!r.取到) return { ok: false, error: "这个日期的汇率还没公布，晚点再取，或者直接录" };
    router.refresh();
  }
  return (
    <div className="proj-info-row order-fx" data-testid="order-fx">
      <span className="proj-info-k">赢单日汇率</span>
      <span className="pay-fx-line">
        {汇率.行.map((r) => (
          <span key={r.currency} className="order-fx-one" data-testid={`order-fx-${r.currency}`}>
            <span className={r.rate == null ? "pay-fx-todo" : "muted"}>{赢单汇率说明(r, 币种名(r.currency))}　</span>
            {汇率.能录 && !赢单汇率已锁(r) && <Button type="link" size="small" onClick={() => set开(开 === r.currency ? null : r.currency)}>{开 === r.currency ? "收起" : r.rate == null ? "录汇率" : "确认汇率"}</Button>}
            {赢单汇率已锁(r) && <span className="muted" data-tip={汇率已锁话}>已锁定　</span>}
            {汇率.能录 && 开 === r.currency && (
              <span className="pay-fx-form">
                <InputNumber aria-label="赢单日汇率（1 单位外币折多少人民币）" placeholder={r.rate == null ? "1 单位外币折多少元" : String(r.rate)} min={0.0001} max={1000} precision={6} controls={false} value={率 ?? (r.rate ?? null)} onChange={(v) => set率(typeof v === "number" ? v : null)} />
                <SaveButton disabled={!(率 ?? r.rate)} 做={() => 存(r.currency, r.rate)} 已保存="已录汇率并锁定">保存并锁定</SaveButton>
              </span>
            )}
          </span>
        ))}
        {汇率.能录 && 有没录 && <SaveButton 做={重取} 已保存="已取到汇率">重取</SaveButton>}
        {汇率.能录 && 有没录 && <span className="pay-fx-todo">　{必须录话}</span>}
      </span>
    </div>
  );
}
