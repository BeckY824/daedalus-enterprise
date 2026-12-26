"use client";
// ProposalCard 拆出的三个小格件：联系方式几行、截图缩略图、卡片上的一项（T-0411，只搬家不改行为）
import React, { useCallback } from "react";
export { useViewAs } from "@/components/ViewAsContext";
import { Select, Input, Checkbox, Button } from "antd";
import { MinusCircleOutlined, PlusOutlined } from "@/components/icons";
import { 线索号码种类, 线索号码上限, type 线索联系方式 } from "@/lib/agent/proposals";
import { 号码上限 } from "@/lib/enterprise/customer-v2";

/** 联系方式几行：类型下拉（号码类型字典默认八项，顺序同取值表）+ 号码；至少一行，最多 线索号码上限 行（同联系人表单） */
export function 联系方式格({ 行们, 改 }: { 行们: 线索联系方式[]; 改: (行们: 线索联系方式[]) => void }) {
  const 显示 = 行们.length ? 行们 : [{ kind: 线索号码种类[0].kind, value: "" }];
  const 换 = (i: number, 补: Partial<线索联系方式>) => 改(显示.map((x, j) => (j === i ? { ...x, ...补 } : x)));
  return (
    <div className="prop-nums" data-testid="lead-numbers">
      {显示.map((行, i) => (
        <div className="prop-num" key={i}>
          <Select
            size="small"
            className="prop-num-kind"
            aria-label="号码类型"
            value={行.kind}
            options={线索号码种类.map((k) => ({ value: k.kind, label: k.名 }))}
            onChange={(v: string) => 换(i, { kind: v })}
          />
          <Input size="small" className="prop-num-val" aria-label="号码" placeholder="号码或账号" maxLength={号码上限} value={行.value} onChange={(e) => 换(i, { value: e.target.value })} />
          {显示.length > 1 && (
            <Button size="small" type="text" icon={<MinusCircleOutlined />} aria-label="去掉这一行" onClick={() => 改(显示.filter((_, j) => j !== i))} />
          )}
        </div>
      ))}
      {显示.length < 线索号码上限 && (
        <Button size="small" type="link" className="prop-num-add" icon={<PlusOutlined />} onClick={() => 改([...显示, { kind: 线索号码种类[0].kind, value: "" }])}>
          加一个联系方式
        </Button>
      )}
    </div>
  );
}

/**
 * 卡片上的一项。
 *
 * 有「现在是什么」就写成「现在 → 改成」——不写的话，卡片上一行「跟进状态：已签约」
 * 人无从判断这是在改还是本来就是。逐项勾选时前面还有一个勾。
 */
/**
 * 对话里带的一张截图的缩略图：本机原件，不经服务器。地址在挂上时建、卸下时收（ref 的清理函数，React 19），不留在内存里。
 * 原件只在这台电脑上，next/image 的优化用不上
 */
export function ShotThumb({ f }: { f: File }) {
  // 同一个原件只建一次地址：ref 回调跟着 f 走，卡片别的格重画时不重建、不闪
  const 挂 = useCallback((el: HTMLImageElement | null) => {
    if (!el || typeof URL.createObjectURL !== "function") return;
    const 址 = URL.createObjectURL(f);
    el.src = 址;
    return () => URL.revokeObjectURL(址);
  }, [f]);
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="prop-shot" alt={f.name} title={f.name} ref={挂} />;
}

export function Field({
  label, children, block, 现值, 勾, 待,
}: {
  label: string;
  children: React.ReactNode;
  block?: boolean;
  现值?: string;
  勾?: { 上: boolean; 切: (v: boolean) => void };
  /** 认图认得没把握的格（2026-11-01）：摆一个黄的「待确认」，点一下 = 核对过了 */
  待?: () => void;
}) {
  return (
    <div className={`prop-f${block ? " prop-f-block" : ""}${勾 ? " prop-f-pick" : ""}${勾 && !勾.上 ? " prop-f-off" : ""}`}>
      {勾 && <Checkbox checked={勾.上} onChange={(e) => 勾.切(e.target.checked)} aria-label={`要不要改${label}`} />}
      <span className="prop-f-l">{label}</span>
      {待 && <button type="button" className="prop-f-wait" onClick={待} title="核对过就点一下；改这一格也算">待确认</button>}
      {现值 !== undefined && (
        <span className="prop-f-was">
          {现值 || "空"} <span className="prop-f-arrow">→</span>
        </span>
      )}
      {children}
    </div>
  );
}

/** 这张卡所在那一屏的对话框（首页或右侧面板）。往上找，找到第一个装着它的 */
export function 找对话框(el: HTMLElement | null): HTMLTextAreaElement | null {
  for (let p = el?.parentElement; p; p = p.parentElement) {
    const t = p.querySelector<HTMLTextAreaElement>(".cli-input textarea");
    if (t) return t;
  }
  return null;
}

/** 删客户卡开着删除申请、本人不是系统管理员（T-1087）：确认后只是提申请，撤回在客户页头和删除申请页 */
export const 删除走申请话 = "提交申请，系统管理员同意后才删；处理前可撤回";
