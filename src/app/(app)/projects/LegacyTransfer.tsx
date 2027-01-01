"use client";

/**
 * 历史留存项目划转的界面（T-0219）：项目页那一格（负责人申请 / 撤回，审核人批准 / 驳回，别人只看标记）和审核页的列表。
 * 谁能点、要不要签约日期都由服务端给（lib/enterprise/legacy-transfer.ts 读划转状态），这里不自己判；以他人视图时按钮灰。电脑和手机同一份
 */
import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, Card, Input, Modal, Tag, message } from "antd";
import ApproveNote from "@/components/ApproveNote";
import DictSelect from "@/components/DictSelect";
import { SchemeBar } from "@/components/SchemeC";
import { LinkPending } from "@/components/NavProgress";
import { useViewAs } from "@/components/ViewAsContext";
import { 视图只读话 } from "@/lib/enterprise/view-as-words";
import { hasVisibleText } from "@/lib/form-validation";
import { 动作出错话 } from "@/lib/stale-deploy";
import { fmtDateTime } from "@/lib/utils";
import { SignDateField } from "./sign-date-prompt";
import { 申请划转, 撤回划转申请, 批准划转申请, 驳回划转申请 } from "./legacy-actions";

type 申请内容 = { id: string; 从: string; 到: string; 理由: string; 申请人: string; 签约日期: string | null; 签约提示: string | null; 申请时间: string };
export type 划转行 = 申请内容 & { projectId: string; 项目名: string };
export type 划转态 = {
  是负责人: boolean; 能申请: boolean; 不能的原因: string | null; 不能划出订单: string | null;
  可选: { 阶段: string; 进程们: string[] }[];
  要问签约日期: boolean; 必填签约日期: boolean; 原签约日期: string | null; 不填签约话: string | null;
  谁审: string; 没人可审: string | null;
  待审核: (申请内容 & { 能撤回: boolean; 能审: boolean }) | null;
};

const 理由上限 = 200;
type 回 = { ok: true } | { ok: false; error: string };
/** 动作抛错（断网、发版换包）也变成一句话 */
const 办 = (做: () => Promise<回>): Promise<回> => 做().catch((e) => ({ ok: false as const, error: 动作出错话(e, "没办成，请稍后再试") }));

function Detail({ x }: { x: 申请内容 }) {
  return (
    <>
      <div className="cd-cold-choice-text">{x.从} → {x.到}{x.签约日期 ? `，签约日期 ${x.签约日期}` : ""}</div>
      {x.签约提示 && <div className="cd-cold-choice-muted">{x.签约提示}</div>}
      <div className="cd-cold-choice-muted">{x.申请人} · {fmtDateTime(x.申请时间)} · {x.理由}</div>
    </>
  );
}

/** 批准 / 驳回两颗按钮（驳回要写原因）；申请已被处理或作废时说一句并刷新 */
function ReviewButtons({ id }: { id: string }) {
  const router = useRouter();
  const 视图中 = useViewAs();
  const [忙, 开始] = useTransition();
  const [驳, set驳] = useState(false);
  const [原因, set原因] = useState("");
  const [附言, set附言] = useState("");
  const 批 = () => 开始(async () => {
    const r = await 办(() => 附言 ? 批准划转申请(id, 附言) : 批准划转申请(id));
    if (r.ok) message.success("已批准"); else message.error(r.error);
    router.refresh();
  });
  const 驳回 = () => 开始(async () => {
    const r = await 办(() => 驳回划转申请(id, 原因));
    // 没办成也刷新：别人已处理的这一条会撤走、框跟着没，所以原因用页面提示说；申请还在的框和原因留着
    if (r.ok) { message.success("已驳回"); set驳(false); } else message.error(r.error);
    router.refresh();
  });
  const 灰 = { disabled: 视图中, title: 视图中 ? 视图只读话 : undefined };
  return (
    <div className="cd-cold-choice-btns">
      <Button size="small" {...灰} disabled={视图中 || 忙} onClick={() => { set原因(""); set驳(true); }} data-testid="legacy-reject">驳回</Button>
      <Button size="small" type="primary" loading={忙 && !驳} {...灰} onClick={批} data-testid="legacy-approve">批准</Button>
      {!视图中 && <ApproveNote 值={附言} 改={set附言} 忙={忙} />}
      <Modal open={驳} title="驳回划转" okText="驳回" okButtonProps={{ loading: 忙, disabled: !hasVisibleText(原因) }} onCancel={() => { if (!忙) set驳(false); }} onOk={驳回} destroyOnHidden>
        <Input.TextArea rows={3} maxLength={理由上限} showCount value={原因} onChange={(e) => set原因(e.target.value)} placeholder="驳回原因（必填）" aria-label="驳回原因" />
      </Modal>
    </div>
  );
}

function ApplyDialog({ projectId, 态, 关 }: { projectId: string; 态: 划转态; 关: () => void }) {
  const router = useRouter();
  const [忙, 开始] = useTransition();
  const [阶段, set阶段] = useState<string | null>(null);
  const [进程, set进程] = useState<string | null>(null);
  // 用 ref 不用 state：SignDateField 在敲字的捕获阶段就通知，这时重画会把预填的旧日期写回框里，新日期敲不进去
  const 签约 = useRef<string | null>(态.原签约日期);
  const [理由, set理由] = useState("");
  const [错, set错] = useState<string | null>(态.没人可审);
  const 问签约 = 阶段 === "订单" && 态.要问签约日期;
  const 交 = () => {
    if (!阶段 || !进程) return set错("请选阶段和进程");
    if (问签约 && 态.必填签约日期 && !签约.current) return set错("请填签约日期");
    if (!hasVisibleText(理由)) return set错("请写一句划转理由");
    set错(null);
    开始(async () => {
      const r = await 办(() => 申请划转(projectId, { phase: 阶段, node: 进程, result: null } as Parameters<typeof 申请划转>[1], 理由, 问签约 ? 签约.current : null));
      if (!r.ok) return set错(r.error);
      message.success("已提交");
      关();
      router.refresh();
    });
  };
  return (
    <Modal open title="申请划转" okText="提交" okButtonProps={{ loading: 忙, disabled: !!态.没人可审 }} onCancel={() => { if (!忙) 关(); }} onOk={交}>
      <div className="giveup-label">划到</div>
      <DictSelect aria-label="阶段" placeholder="阶段" allowClear={false} options={态.可选.map((x) => x.阶段)} value={阶段} onChange={(v) => { set阶段(v); set进程(null); 签约.current = 态.原签约日期; set错(态.没人可审); }} />
      <div className="giveup-note">
        <DictSelect key={阶段 ?? ""} aria-label="进程" placeholder="进程" allowClear={false} options={态.可选.find((x) => x.阶段 === 阶段)?.进程们 ?? []} value={进程} onChange={set进程} />
      </div>
      {态.不能划出订单 && <div className="giveup-hint">{态.不能划出订单}</div>}
      {问签约 && (
        <div className="giveup-note" data-testid="legacy-sign-date">
          <div className="giveup-label">签约日期{态.必填签约日期 ? "（必填）" : "（选填）"}</div>
          <SignDateField 初={态.原签约日期} 定={(日) => { 签约.current = 日; }} />
          {态.原签约日期 && <div className="giveup-hint">原来的签约日期，重新成交的请改成新日期</div>}
          {态.不填签约话 && <div className="giveup-hint">{态.不填签约话}</div>}
        </div>
      )}
      <Input.TextArea className="giveup-note" rows={3} maxLength={理由上限} showCount value={理由} onChange={(e) => set理由(e.target.value)} placeholder="划转理由（必填）" aria-label="划转理由" />
      {!态.没人可审 && <div className="giveup-hint">{态.谁审}</div>}
      {错 && <SchemeBar kind="err" label="没提交上" role="alert" testid="legacy-apply-error">{错}</SchemeBar>}
    </Modal>
  );
}

export function LegacyTransferCard({ projectId, 态, 嵌入 = false }: { projectId: string; 态: 划转态; 嵌入?: boolean }) {
  const router = useRouter();
  const 视图中 = useViewAs();
  const [开, set开] = useState(false);
  const [忙, 开始] = useTransition();
  const 待 = 态.待审核;
  const 撤 = () => 开始(async () => {
    const r = await 办(() => 撤回划转申请(待!.id));
    if (r.ok) message.success("已撤回"); else message.error(r.error);
    router.refresh();
  });
  const 卡 = 待 ? (
    <div className="cd-cold-choice" data-testid="legacy-pending">
      <div className="cd-cold-choice-title">历史留存 · 划转待审核</div>
      <Detail x={待} />
      <div className="cd-cold-choice-muted">{态.没人可审 ?? 态.谁审}</div>
      {待.能撤回 && (
        <div className="cd-cold-choice-btns">
          <Button size="small" loading={忙} disabled={视图中} onClick={撤} data-testid="legacy-withdraw">撤回</Button>
          {视图中 && <span className="cd-cold-choice-muted">{视图只读话}</span>}
        </div>
      )}
      {待.能审 && <ReviewButtons id={待.id} />}
    </div>
  ) : (
    <div className="cd-cold-choice-btns" data-testid="legacy-line">
      <Tag>历史留存</Tag>
      {态.是负责人 && <Button size="small" disabled={视图中 || !态.能申请} onClick={() => set开(true)} data-testid="legacy-apply">申请划转</Button>}
      {态.是负责人 && 视图中 && <span className="cd-cold-choice-muted">{视图只读话}</span>}
      {态.是负责人 && !视图中 && !态.能申请 && 态.不能的原因 && <span className="cd-cold-choice-muted">{态.不能的原因}</span>}
      {开 && <ApplyDialog projectId={projectId} 态={态} 关={() => set开(false)} />}
    </div>
  );
  return 嵌入 ? <div className="cd-notice">{卡}</div> : 卡;
}

/** 审核页顶上「历史留存划转」一张卡（没有待审的不摆） */
export function LegacyTransferList({ 行们 }: { 行们: 划转行[] }) {
  return (
    <Card size="small" title="历史留存划转" className="wmod ls-release-gap" data-testid="legacy-list">
      {行们.map((r) => (
        <div key={r.id} className="cd-cold-choice wmod-in" data-testid="legacy-row">
          <Link className="cd-cold-choice-text" href={`/projects/${encodeURIComponent(r.projectId)}`}>{r.项目名}<LinkPending /></Link>
          <Detail x={r} />
          <ReviewButtons id={r.id} />
        </div>
      ))}
    </Card>
  );
}
