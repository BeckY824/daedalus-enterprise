"use client";

/**
 * 回款卡里和汇率有关的两小块（金额第二刀 C 单，从 ProjectExtras 拆出来）：
 * - PayFxLine：每笔外币下面一行「按 3 月 5 日 1 美元 = 7.1 元」；没取到写「汇率待补」；财务 / 系统管理员能手填（原因必填），已确认的不给改。
 * - PayFxSum：合计旁边「折合人民币 …」+ 口径 + 「N 笔没有汇率，未计入折算」。
 * 「财务管理」关着时服务端不给汇率字段（行里 fxRate 是 undefined）：这两块什么都不画，卡和以前一字不差。
 * 一行省略号、空值写「—」、不用原生 title（方案 C）。
 */
import { useState } from "react";
import { Button, Input, InputNumber } from "antd";
import { useRouter } from "next/navigation";
import SaveButton from "@/components/SaveButton";
import { WhyOff } from "@/components/SchemeC";
import { 金额 } from "@/lib/currency";
import type { 回款 } from "@/packs/finance/lib/payment-db";
import { 取不到话 } from "@/packs/finance/lib/order-fx";
import { 折人民币, 折算口径话, 没率话, 汇率待补, 汇率已锁, 汇率说明, 原因上限, 规整手填 } from "@/packs/finance/lib/payment-fx";
import { 手填回款汇率, 重取回款汇率 } from "@/packs/finance/ui/projects/payment-actions";

/** 服务端有没有把汇率字段给过来（财务管理开着才给） */
const 有汇率字段 = (x: 回款): boolean => x.fxRate !== undefined;

export function PayFxLine({ x, 能改 }: { x: 回款; 能改: boolean }) {
  const router = useRouter();
  // 打开时记下那一刻的币种（null = 收着），保存时带上
  const [开, set开] = useState<string | null>(null);
  const [率, set率] = useState<number | null>(null);
  const [因, set因] = useState("");
  if (!有汇率字段(x) || x.currency === "CNY") return null;
  const 锁 = 汇率已锁(x);
  const 待补 = 汇率待补(x);
  /** 保存键灰着的原因：和服务端拒绝同一句 */
  const 填了 = 规整手填(率, 因);
  const 汇率缺 = "error" in 填了 ? 填了.error : null;
  async function 存() {
    if (!率) return { ok: false, error: "先填汇率" };
    const r = await 手填回款汇率(x.id, 率, 因, 开 ?? x.currency);
    if (!r.ok) return r;
    set开(null);
    set率(null);
    set因("");
    router.refresh();
  }
  async function 重取() {
    const r = await 重取回款汇率(x.id);
    if (!r.ok) return r;
    if (!r.取到) return { ok: false, error: 取不到话("没取到原因" in r ? r.没取到原因 : undefined, "手填") };
    router.refresh();
  }
  return (
    <div className="pay-fx" data-testid="pay-fx">
      <div className="pay-fx-line">
        <span className={待补 ? "pay-fx-todo" : "muted"}>{汇率说明(x)}</span>
        {锁 && <span className="muted">　已确认</span>}
      </div>
      {能改 && !锁 && (
        <Button type="link" size="small" onClick={() => set开(开 ? null : x.currency)}>{开 ? "收起" : 待补 ? "补汇率" : "改汇率"}</Button>
      )}
      {能改 && !锁 && 待补 && <SaveButton 做={重取} 已保存="已取到汇率">重取</SaveButton>}
      {能改 && !锁 && 开 && (
        <div className="pay-fx-form">
          <InputNumber aria-label="汇率（1 单位外币折多少人民币）" placeholder="1 单位外币折多少元" min={0.0001} max={1000} precision={6} controls={false} value={率} onChange={(v) => set率(typeof v === "number" ? v : null)} />
          <Input aria-label="手填汇率的原因" placeholder="原因（必填）" maxLength={原因上限} value={因} onChange={(e) => set因(e.target.value)} />
          <WhyOff why={(!率 || !因.trim()) && 汇率缺}><SaveButton disabled={!率 || !因.trim()} 做={存} 已保存="已改汇率">保存汇率</SaveButton></WhyOff>
        </div>
      )}
    </div>
  );
}

export function PayFxSum({ 们 }: { 们: 回款[] }) {
  if (!们.length || !们.every(有汇率字段) || !折算口径话(们)) return null;
  const r = 折人民币(们);
  const 值 = r.折了几笔 === 0 && r.合计 === 0 ? "—" : 金额(r.合计, "CNY");
  return (
    <div className="proj-info-row pay-fx-sum" data-testid="pay-fx-sum">
      <span className="proj-info-k">折人民币</span>
      <span className="pay-fx-line"><b className="num">{值}</b>　<span className="muted">{折算口径话(们)}</span>{r.没率几笔 > 0 && <span className="pay-fx-todo">　{没率话(r.没率几笔)}</span>}</span>
    </div>
  );
}
