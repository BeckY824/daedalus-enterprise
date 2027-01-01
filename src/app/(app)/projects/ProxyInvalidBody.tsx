"use client";

/**
 * 「代判无效」框里的内容（T-0899）：下拉和凭证上传都在这里。项目页面板（LeadVerifyPanel）直接引；
 * 首页、客户页、项目列表的代判行（ProxyJudgeRow）点「代判无效」时才载入，不进首屏包。
 */
import type { ReactNode, RefObject } from "react";
import { Input } from "antd";
import DictSelect from "@/components/DictSelect";
import InvalidProofUpload, { 丢弃凭证, type 已传凭证 } from "@/components/InvalidProofUpload";
import { 要附件佐证 } from "@/lib/enterprise/invalid-attach-texts";
import { 原因上限 } from "@/lib/project-core/nodes";
import ReasonWrite from "@/components/ReasonWrite";
import { useReasonGate, 手写设定 } from "@/components/ReasonWriteGate";

export { 丢弃凭证 };

/** 「代判无效」框里的内容：原因（必填）、要凭证时的上传、说明 */
export function ProxyInvalidBody({ projectId, 框代, 称, 选项, 原因字数上限, 忙, 原因, set原因, 凭证, set凭证, 说明, set说明, 传不了 }: {
  projectId: string; 称: string; 选项: string[]; 原因字数上限?: number | null; 忙: boolean;
  原因: string | null; set原因: (v: string | null) => void;
  /** 开这个框的第几次（InvalidProofUpload 的 useBoxGen） */
  框代: RefObject<number>;
  凭证: 已传凭证 | null; set凭证: (v: 已传凭证 | null) => void;
  说明: string; set说明: (v: string) => void;
  /** 他没有上传凭证的权限：不摆上传钮，改写这句为什么、怎么办 */
  传不了?: ReactNode;
}) {
  const 有字典 = 选项.length > 0;
  const 门槛 = useReasonGate();
  return (
    <>
      <div className="lv-repeat-hint" data-testid="lead-verify-proxy-invalid-hint">这一步已等 90 分钟，由你（{称}）代判：无效必须写原因，记录会写「{称}代判」。</div>
      {门槛 ? (
        <ReasonWrite 填写={手写设定(门槛, "判无效", "无效原因", null)} 写={原因 ?? ""} on写={set原因} disabled={忙} />
      ) : 有字典 ? (
        <div className="lv-proxy-field"><DictSelect placeholder="无效原因（必选）" aria-label="无效原因" value={原因} onChange={(v) => { if (凭证 && !要附件佐证(v)) { 丢弃凭证(凭证); set凭证(null); } set原因(v); }} options={选项} /></div>
      ) : (
        <Input className="lv-proxy-field" maxLength={原因字数上限 ?? undefined} showCount={!!原因字数上限} placeholder="无效原因（必填）" aria-label="无效原因" value={原因 ?? ""} onChange={(e) => set原因(e.target.value)} />
      )}
      {(有字典 || !!门槛) && 要附件佐证(原因) && (传不了
        ? <div className="lv-repeat-hint" data-testid="proxy-proof-blocked">{传不了}</div>
        : <InvalidProofUpload 查询={`projectId=${encodeURIComponent(projectId)}`} 框代={框代} 值={凭证} on改={set凭证} disabled={忙} />)}
      {!门槛 && <Input.TextArea rows={3} maxLength={原因上限} showCount value={说明} onChange={(e) => set说明(e.target.value)} placeholder="说明（可不写）" aria-label="代判说明" />}
    </>
  );
}
