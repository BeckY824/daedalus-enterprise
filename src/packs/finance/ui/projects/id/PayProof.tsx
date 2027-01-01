"use client";

/**
 * 回款卡每笔下面的「凭证 / 财务确认」一行（金额第二刀 B2 单，从 ProjectExtras 拆出来）：
 * 传凭证、看凭证、删凭证；「财务确认」「撤销确认（原因必填）」；已确认的写确认人和时刻，并锁住（不能删回款、不能改汇率、不能再传 / 删凭证）。
 * 凭证没开 / 看不到金额的人：服务端不给 p.凭证卡，父级不渲染这一块，回款卡和以前一字不差。按钮只认服务端旗（能传 / 能确认 / 能撤销），只能看的人不摆按钮。
 */
import type { 原因门槛 } from "@/lib/enterprise/reason-text";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Modal, Radio } from "antd";
import { useConsequence } from "@/components/ConsequenceDialog";
import { fmtDateTime } from "@/lib/utils";
import { 回款凭证按钮, 没凭证字, 确认字, type 回款凭证数据 } from "@/lib/project/proof-card";
import { 撤销确认原因选项 } from "@/lib/project-core/proof-card";
import { 没凭证要选话, 外币没汇率不能确认话 } from "@/lib/project-core/proof-rules";
import { ProofFiles } from "@/packs/finance/ui/projects/id/ProofFiles";
import ApproveNote from "@/components/ApproveNote";
import { 确认回款Action, 撤销回款确认Action } from "@/packs/finance/ui/projects/id/proof-actions";

/** 撤销确认的问话框：回款卡自带的和关着凭证时的最小入口共用 */
function useRevokeConfirm(paymentId: string, 金额字: string, 门槛?: 原因门槛, 结算已确认?: boolean, 有手续费?: boolean) {
  const router = useRouter();
  const [问后果, 后果框] = useConsequence();
  const 问撤销 = () => 问后果({
    题: "撤销这笔回款的确认",
    补充: <b className="num">{金额字}</b>,
    后果: [
      { 标: "会发生", 话: "撤销后这笔回款又能删、能改汇率、能传 / 删凭证", 级: "警" },
      ...(有手续费 ? [{ 标: "会清掉", 话: "这笔记的银行手续费会一起清掉，重新确认后要再记", 级: "警" as const }] : []),
      ...(结算已确认 ? [{ 标: "不会变", 话: "这单结算已经确认，撤销后结算和提成不会跟着变", 级: "警" as const }] : []),
      { 标: "留痕", 话: "撤销原因和原来的确认人、确认时刻都会记进操作记录", 级: "常" },
    ],
    ...(门槛
      ? { 填写: { 叫: "撤销原因", 门槛, 来源: "撤销回款" as const, 提示: `写清哪里确认错了，至少 ${门槛.字} 个字`, 草稿键: `撤销回款:${paymentId}` } }
      : { 原因: { 选项: 撤销确认原因选项, 叫: "撤销原因" } }),
    是: "撤销确认",
    做: async (原因) => {
      const r = await 撤销回款确认Action(paymentId, 原因 ?? "");
      if (r.ok) router.refresh();
      return r;
    },
  });
  return [问撤销, 后果框] as const;
}

/** 凭证开关关着、财务管理开着时，系统管理员在已确认回款行上的「撤销确认」（服务端只给系统管理员，见 撤销确认入口of）；别的什么都不摆 */
export function PayRevokeOnly({ paymentId, 金额字, 门槛, 结算已确认 }: { paymentId: string; 金额字: string; 门槛?: 原因门槛; 结算已确认?: boolean }) {
  const [问撤销, 后果框] = useRevokeConfirm(paymentId, 金额字, 门槛, 结算已确认);
  return (
    <>
      <Button type="link" size="small" danger className="pp-btn" data-testid="pay-revoke-only" onClick={() => void 问撤销()}>撤销确认</Button>
      {后果框}
    </>
  );
}

export function PayProof({ paymentId, projectId, 凭证, 金额字, 有汇率, 结算已确认, 有手续费 }: { 有手续费?: boolean; /** 这一笔现在有汇率了 */ 有汇率?: boolean; 结算已确认?: boolean; paymentId: string; projectId: string; 凭证: 回款凭证数据; 金额字: string }) {
  const router = useRouter();
  const [问撤销, 后果框] = useRevokeConfirm(paymentId, 金额字, 凭证.原因门槛, 结算已确认, 有手续费);
  const [忙, set忙] = useState(false);
  const [错, set错] = useState("");
  const [问选, set问选] = useState(false);
  const [选, set选] = useState<"cash" | "later" | "platform" | null>(null);
  const [附言, set附言] = useState("");
  const 项 = 凭证.各笔[paymentId];
  const 钮 = 回款凭证按钮(项, 凭证);
  // 汇率补上了（从没有变有）的那一刻，之前「还没有汇率」那句就过时了；别的拦下原因照留
  const [原有汇率, set原有汇率] = useState(有汇率);
  if (有汇率 !== 原有汇率) {
    set原有汇率(有汇率);
    if (有汇率 && 错 === 外币没汇率不能确认话) set错("");
  }

  async function 确认(无凭证选?: string) {
    if (忙) return;
    set忙(true); set错("");
    try {
      const r = 附言 ? await 确认回款Action(paymentId, 无凭证选, undefined, 附言) : 无凭证选 === undefined ? await 确认回款Action(paymentId) : await 确认回款Action(paymentId, 无凭证选);
      // 页面上看着有凭证、服务端说其实一个有效的都没有（刚被退回 / 删了）：直接弹选择框，不只丢一行红字
      if (!r.ok && r.error === 没凭证要选话 && 无凭证选 === undefined) { set选(null); set问选(true); return; }
      // 服务端说没汇率、页面上可能还是旧的汇率：红字留着，刷新页面
      if (!r.ok) { set错(r.error); if (r.error === 外币没汇率不能确认话) router.refresh(); return; }
      set问选(false);
      router.refresh();
    } finally { set忙(false); }
  }
  // 一个有效凭证都没有：先问一句选「现金」还是「凭证后补」（E-1300④）；有凭证的直接确认
  const 没凭证 = (项?.有效凭证数 ?? 项?.凭证数 ?? 0) === 0;

  const 空 = !项?.已确认 && !钮.传凭证 && !钮.看凭证 && !钮.确认 && !钮.撤销确认;
  if (空) return null;
  return (
    <div className="pp" data-testid="pay-proof">
      {项?.已确认 && <span className="pp-ok" data-testid="pay-confirmed">{确认字(项, fmtDateTime)}</span>}
      <ProofFiles 挂={{ paymentId }} projectId={projectId} 数={项?.凭证数 ?? 0} 被退回={Math.max(0, (项?.凭证数 ?? 0) - (项?.有效凭证数 ?? 项?.凭证数 ?? 0))} 能传={钮.传凭证} />
      {钮.确认 && <Button type="link" size="small" className="pp-btn" disabled={忙} loading={忙} data-testid="pay-confirm" onClick={() => { if (没凭证) { set选(null); set问选(true); } else void 确认(); }}>财务确认</Button>}
      {钮.确认 && <ApproveNote 值={附言} 改={set附言} 忙={忙} />}
      {没凭证字(项) && <span className={项?.欠凭证 ? "pp-owe" : "pp-note"} data-testid="pay-noproof">{没凭证字(项)}</span>}
      {钮.撤销确认 && <Button type="link" size="small" danger className="pp-btn" data-testid="pay-revoke" onClick={() => void 问撤销()}>撤销确认</Button>}
      {错 && <span role="alert" className="pf-err" data-testid="pay-proof-error">{错}</span>}
      {后果框}
      <Modal open={问选} title="这笔回款还没有凭证" okText="确认回款" cancelText="先不确认" okButtonProps={{ disabled: !选 || 忙, "data-testid": "pay-noproof-ok" } as never} confirmLoading={忙} onOk={() => { if (选) void 确认(选); }} onCancel={() => set问选(false)} destroyOnClose>
        <p>没有凭证也可以确认（可能是现金）。请选一下，选了什么会留在这笔回款上：</p>
        <Radio.Group value={选} onChange={(e) => set选(e.target.value)} data-testid="pay-noproof-choice">
          <Radio value="cash">现金，没有凭证</Radio>
          <Radio value="later">凭证后补（确认后还能补传，金额不能改）</Radio>
          {凭证.平台单 && <Radio value="platform">平台结算，已查账</Radio>}
        </Radio.Group>
        {错 && <div role="alert" className="pf-err">{错}</div>}
      </Modal>
    </div>
  );
}
