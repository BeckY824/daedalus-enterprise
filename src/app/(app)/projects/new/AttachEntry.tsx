"use client";

/**
 * 新建客户查重撞了的「申请挂靠」入口（P-挂靠-01，2026-11-10）：同名和撞号同一套。
 * 有人在跟的 → 给「申请挂靠」（记进撞号台账、通知负责人，负责人不变）；同组的 → 说在哪个项目组、不给申请；
 * 自己名下的 → 给「打开它」；建档弹窗里另给「记到这位客户上」（12-15 第三批 E 件：项目和首条沟通挂到这位已有客户，不新建客户，
 * 走老客户新增项目同一个服务端动作 给客户建项目，权限都在那里判）。第一期不做强录，这里没有「仍然新建」。
 */
import { useState } from "react";
import Link from "next/link";
import { LinkPending } from "@/components/NavProgress";
import { Button, Input, Space } from "antd";
import { 确认重复咨询 } from "@/app/(app)/customers/number-actions";
import type { 撞号露出, 负责人露出 } from "@/lib/enterprise/dupe-ledger";
import { 动作出错话 } from "@/lib/stale-deploy";
import { 录入材料缺的, 材料没填话, 原文上限, 原文超长 } from "@/lib/enterprise/repeat-material";
import { WhyOff } from "@/components/SchemeC";
import { 重复咨询去向话 } from "./new-form-state";

/** 姓名 · 级别 · 状态（和服务端 负责人一行 同一个写法；那个文件连着数据库，客户端不引） */
export const 负责人说法 = (r: 负责人露出) => [r.姓名, r.级别, r.状态].filter(Boolean).join(" · ") + (r.离职找 ? `（请联系 ${r.离职找}）` : "");

/** 记到 = 建档弹窗里能挑老客户时才给（整页向导没有老客户那一段，只给「打开它」） */
export function 我名下入口({ 客户id, 记到 }: { 客户id: string; 记到?: () => void }) {
  return (
    <Space size={8} wrap>
      <Link href={`/customers/${客户id}`}><Button size="small">打开它</Button><LinkPending /></Link>
      {记到 && <Button size="small" type="primary" data-testid="attach-to-mine" onClick={记到}>记到这位客户上</Button>}
      {记到 && <span className="cr-hint">项目和这次沟通记到这位客户上，不新建客户；联系人和号码不带过去</span>}
    </Space>
  );
}

/** 名下同名的不止一位：一位一行让人自己选，不替人指到最早那位。们 = 查重带回的前 20 位（带公司、号码），共 = 一共几位 */
export function 我名下几位({ 们, 共, 记到 }: { 们: { id: string; name: string; 附注: string | null }[]; 共: number; 记到: (c: { 客户id: string; 客户名: string }) => void }) {
  return (
    <Space orientation="vertical" size={8} data-testid="attach-mine-many">
      <span className="cr-hint">选这次记到哪一位，不新建客户；联系人和号码不带过去</span>
      {们.map((c) => (
        <Space key={c.id} size={8} wrap>
          <Button size="small" onClick={() => 记到({ 客户id: c.id, 客户名: c.name })}>记到这位</Button>
          <Link href={`/customers/${c.id}`}>{c.附注 || "打开看这位"}<LinkPending /></Link>
        </Space>
      ))}
      {共 > 们.length && <span className="cr-hint">还有 {共 - 们.length} 位没列出来，请到客户列表里搜</span>}
    </Space>
  );
}

/**
 * 撞号确认卡（E-850 重复咨询 v1，取代「申请挂靠」）：「该客户已存在，负责人：…，当前状态：…」+「这次是不是重复咨询？」
 * 是 → 按客户当前状态走分支（服务端判）；否 → 必须写「不是同一客户」的理由，记台账后放行新建。
 * 不给打开 = 外面已经摆了「打开它」（号码撞号面板）
 */
export default function AttachEntry({ 露出, 不给打开 = false, 取材料, 材料必填 = false, 选了不是, 多一个 }: { 露出: 撞号露出; /** 本人那一版两个选择旁边多摆的一个（换公司，T-1335） */ 多一个?: React.ReactNode; /** 点「不是」写了理由、服务端记下后通知外面（建档向导据此放行保存，不再按撞号拦） */ 选了不是?: (撞号id: string) => void; 不给打开?: boolean; /** 建档向导：渠道、联系人、聊了什么没填齐，「是」点了只提示先填、不交上去 */ 材料必填?: boolean; /** 这次录入的渠道、联系人、原文（点「是」时现取，随确认交给服务端推给负责人） */ 取材料?: () => { 渠道?: string | null; 联系人?: string | null; 原文?: string | null; /** 填了的备注叫法，只给卡上那句话用，不交服务端 */ 备注?: string[] } }) {
  const [已选, set已选] = useState<撞号露出["重复咨询已选"] | null>(露出.重复咨询已选 ?? (露出.二次新建已批准 ? "填理由新建" : null));
  const [选否, set选否] = useState(false);
  const [理由, set理由] = useState("");
  const [忙, set忙] = useState(false);
  // 结果写在按钮旁边，不弹顶部提示；没成的原因 role=alert
  const [话, set话] = useState<{ 错: boolean; 字: string } | null>(null);
  if (露出.同组) {
    return (
      <div data-testid="attach-same-group" style={{ marginTop: 8, color: "var(--text-muted)", overflowWrap: "anywhere" }}>
        你已在项目「{露出.同组.项目}」组里（组员：{露出.同组.成员.join("、")}），直接在项目里协作
      </div>
    );
  }
  if (!露出.撞号id) return null;
  // T-0704（E-1513）：按客户名 / 公司名撞上的，「不是同一个客户」那条路关了——只剩「是，重复咨询」（找负责人协同 / 走重复客户处理）
  const 名撞 = 露出.键类型 === "客户名" || 露出.键类型 === "公司名";
  const 交 = async (是: boolean) => {
    if (!是 && !理由.trim()) return void set话({ 错: true, 字: "选「不是」要写清「不是同一客户」的理由" });
    const { 备注: _备注, ...材料 } = (是 ? 取材料?.() : undefined) ?? {};
    if (是 && 材料必填) {
      const 缺 = 录入材料缺的(材料, 露出.联系人免填);
      if (缺.length) return void set话({ 错: true, 字: 材料没填话(缺) });
    }
    set忙(true);
    set话(null);
    try {
      const r = await 确认重复咨询(露出.撞号id!, 是, 理由, 材料, 材料必填 ? "建档向导" : undefined);
      if (!r.ok) return void set话({ 错: true, 字: r.error });
      set已选(是 ? "确认重复咨询" : "填理由新建");
      if (!是) 选了不是?.(露出.撞号id!);
      set话({ 错: false, 字: r.提示 });
    } catch (出错) {
      set话({ 错: true, 字: 动作出错话(出错, "没提交成，请稍后再试") });
    } finally {
      set忙(false);
    }
  };
  // 建档向导：点「是」会带走哪几样写在卡上，联系人姓名、备注填了才写
  const 现填 = 材料必填 ? 取材料?.() : undefined;
  const 带走 = 现填 && ["渠道", 现填.联系人?.trim() && "联系人姓名", "沟通内容", ...(现填.备注 ?? [])].filter(Boolean).join("、");
  const 超长 = !已选 && 原文超长(取材料?.().原文);
  // 撞上自己名下的（T-1438）：先给打开老客户，再给写明理由另建；没有「是，重复咨询」
  const 本人 = !!露出.本人;
  return (
    <div data-testid="repeat-confirm-card" style={{ marginTop: 8 }}>
      <div style={{ overflowWrap: "anywhere" }}>
        {本人 ? "这个号码在你名下的客户上。" : <>{不给打开 ? "" : `该客户已存在，负责人：${负责人说法(露出.负责人)}，`}当前状态：{露出.客户状态 ?? "活跃"}。这次是不是重复咨询？</>}
      </div>
      <Space size={8} wrap>
        {本人 && 露出.客户id && <Link href={`/customers/${露出.客户id}`}><Button size="small" type="primary">打开老客户</Button><LinkPending /></Link>}
        {本人 && <WhyOff why={已选 && "已经选过了"}><Button size="small" className="cr-choice" aria-pressed={已选 === "填理由新建" || 选否} data-testid="repeat-no" disabled={!!已选} onClick={() => set选否(true)}>不是同一家，写明理由另建</Button></WhyOff>}
        {本人 && 多一个}
        {!本人 && <>
        {露出.客户id && !不给打开 && <Link href={`/customers/${露出.客户id}`}><Button size="small">打开它</Button><LinkPending /></Link>}
        {!名撞 && <WhyOff why={已选 && "已经选过了"}><Button size="small" className="cr-choice" aria-pressed={已选 === "填理由新建" || 选否} data-testid="repeat-no" disabled={!!已选} onClick={() => set选否(true)}>不是</Button></WhyOff>}
        <WhyOff why={已选 && "已经选过了"}><Button size="small" className="cr-choice" aria-pressed={已选 === "确认重复咨询"} data-testid="repeat-yes" disabled={!!已选} loading={忙} onClick={() => void 交(true)}>是，重复咨询</Button></WhyOff>
        </>}
      </Space>
      {!本人 && !已选 && <div className="muted">{重复咨询去向话(露出.客户状态)}{带走 ? `。点「是」会带上${带走}，其余格子不带` : ""}</div>}
      {超长 && <div className="muted" data-testid="repeat-cut">要带的内容超过 {原文上限} 字，点「是」只带前 {原文上限} 字</div>}
      {选否 && !已选 && (
        <Space size={8} wrap>
          <Input size="small" data-testid="repeat-reason" maxLength={500} placeholder="不是同一客户的理由（必填）" value={理由} onChange={(e) => set理由(e.target.value)} />
          <Button size="small" data-testid="repeat-no-submit" loading={忙} onClick={() => void 交(false)}>确认不是，继续新建</Button>
        </Space>
      )}
      {露出.二次新建已批准 && !话 && <div role="status" data-testid="repeat-approved" className="cd-transfer-sent">你的二次新建申请已批准，可以直接保存新建</div>}
      {话 && (话.错 ? <div role="alert" className="cd-task-err">{话.字}</div> : <div role="status" className="cd-transfer-sent">{话.字}</div>)}
    </div>
  );
}
