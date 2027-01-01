"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Input } from "antd";
import ApproveNote from "@/components/ApproveNote";
import { SchemeChip } from "@/components/SchemeC";
import { useViewAs } from "@/components/ViewAsContext";
import { 连着才刷新 } from "@/lib/refresh-online";
import { 审核通过交接, 审核驳回交接 } from "./handover-review-actions";
import { 拒绝原因上限 } from "@/lib/enterprise/merge-request-words";
import { 审核行名单 } from "./handover-total";
import type { 审核行 } from "./handover-review-read";

const 两线 = ["内贸", "外贸"] as const;
type 线名 = (typeof 两线)[number];
const 键 = (o: { 种: string; id: string }) => `${o.种}:${o.id}`;

/** 交接条「等你审核」的一条（T-1752）：通过一步完成；驳回就地填理由。已通过且服务端带了一句「说」的，留着写出来 */
export default function HandoverReviewRow({ 行, 说, 完 }: { 行: 审核行; 说?: string; 完: (做: "过" | "驳", 说?: string) => void }) {
  const 视图中 = useViewAs();
  const router = useRouter();
  const [忙, set忙] = useState(false);
  const [错, set错] = useState("");
  const [理由, set理由] = useState<string | null>(null);
  const [附言, set附言] = useState("");
  const 字数 = 理由?.trim().length ?? 0;
  const 超了 = 字数 > 拒绝原因上限;
  // 改的业务线只对当时看到的这份有效：刷新回来接手人或单上的线变了，就回到单上的
  const 签 = JSON.stringify([行.接手人id, 行.线们.map((o) => [键(o), o.原线, o.新线])]);
  const [改, set改] = useState<{ 签: string; 选: Record<string, 线名> }>({ 签, 选: {} });
  const 选 = 改.签 === 签 ? 改.选 : {};
  const 现选 = (o: 审核行["线们"][number]) => 选[键(o)] ?? o.新线;
  const 能改 = !视图中 && !说;

  async function 办(做: "过" | "驳") {
    set忙(true);
    set错("");
    let 抛: unknown;
    try {
      // 改过线才传，传就传全
      const 改线 = 行.线们.some((o) => 现选(o) !== o.新线) ? 行.线们.map((o) => ({ 种: o.种, id: o.id, 新线: 现选(o) })) : undefined;
      const r = await (做 === "过" ? 审核通过交接(行.id, 行.接手人id, 改线, 附言) : 审核驳回交接(行.id, 理由!.trim(), 行.接手人id));
      if (!r.ok) set错(r.error);
      else 完(做, r.说);
    } catch (x) {
      抛 = x;
      set错("没办成，刷新再试");
    } finally {
      set忙(false);
      连着才刷新(router, 抛);
    }
  }

  return (
    <div className="sc-panel-row sc-panel-wrap cu-ho-row" data-testid={`cu-ho-row-${行.id}`}>
      <SchemeChip kind={说 ? "ok" : "warn"}>{说 ? "已通过" : "等你审核"}</SchemeChip>
      <span className="cu-ho-who">{`「${行.从谁}」→「${行.给谁}」`}</span>
      {!视图中 && !说 && 理由 === null && <ApproveNote 值={附言} 改={set附言} 忙={忙} />}
      {!视图中 && !说 && 理由 === null && <span className="sc-bar-act cu-ho-acts">
        <Button size="small" type="text" disabled={忙} onClick={() => { set错(""); set理由(""); }}>驳回</Button>
        <Button size="small" type="primary" loading={忙} onClick={() => void 办("过")}>通过</Button>
      </span>}
      <div className="sc-panel-names sc-panel-full">{审核行名单(行)}</div>
      {行.线们.length > 0 && <div className="sc-panel-full" data-testid="cu-ho-lines">
        <div className="sc-panel-names">{能改 ? "跨线，业务线可以改" : "跨线"}</div>
        <div className="cl-list">
          {行.线们.map((o) => (
            <div key={键(o)} data-testid="cu-ho-line" className="ti-row cl-row">
              <div className="ti-grow ti-ell">{`${o.种}：${o.名}`}</div>
              <span className="cd-transfer-mut">{`现在 ${o.原线 ?? "没标"} → 转后${能改 ? "" : ` ${o.新线}`}`}</span>
              {能改 && <div className="csq-chips ti-chips" role="radiogroup" aria-label={`${o.种} ${o.名} 转后业务线`}>
                {两线.map((线) => (
                  <button key={线} type="button" role="radio" aria-checked={现选(o) === 线} className="csq-chip" disabled={忙}
                    onClick={() => set改({ 签, 选: { ...选, [键(o)]: 线 } })}>{线}</button>
                ))}
              </div>}
            </div>
          ))}
        </div>
      </div>}
      {行.留组 && <div className="sc-panel-names sc-panel-full">原负责人会留在项目组</div>}
      {行.理由 && <div className="sc-panel-names sc-panel-full">{`移交理由：${行.理由}`}</div>}
      {!视图中 && !说 && 理由 !== null && <div className="sc-panel-full">
        <Input.TextArea aria-label="驳回理由" autoFocus value={理由} rows={2} placeholder={`写一句驳回理由（必填，最多 ${拒绝原因上限} 字），发起人看得到`} onChange={(e) => set理由(e.target.value)} />
        {超了 && <div className="cu-ho-err" role="alert">超出 {字数 - 拒绝原因上限} 字</div>}
        <span className="sc-bar-act cu-ho-acts">
          <Button size="small" type="text" disabled={忙} onClick={() => { set错(""); set理由(null); }}>取消</Button>
          <Button size="small" type="primary" danger loading={忙} disabled={!字数 || 超了} onClick={() => void 办("驳")}>确定驳回</Button>
        </span>
      </div>}
      {错 && <div className="cu-ho-err sc-panel-full" role="alert">{错}</div>}
      {说 && <div className="cu-ho-said sc-panel-full" role="status">{说}</div>}
    </div>
  );
}
