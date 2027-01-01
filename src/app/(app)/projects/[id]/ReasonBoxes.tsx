"use client";
/** 项目详情里「终止 / 丢单」的原因框和「退回公海」框里的原因格（T-1086：从 ProjectDetail 挪出来，手写原因开着时换成直接写） */
import { useRef, type ReactNode, type RefObject } from "react";
import { Input, Modal } from "antd";
import DictSelect from "@/components/DictSelect";
import ReasonWrite, { 填写缺话 } from "@/components/ReasonWrite";
import { useReasonGate, 手写设定 } from "@/components/ReasonWriteGate";
import { 其他没写好 } from "@/lib/biz-core/dict-kinds";
import { 原因上限 } from "@/lib/project-core/nodes";
import type { 原因门槛 } from "@/lib/biz-core/reason-text";
import { 框里原因 } from "@/components/project/detail-note";

const 无效原因前缀 = "无效原因：";
const 放回设定 = (门槛: 原因门槛, projectId: string) => 手写设定(门槛, "项目退公海", "退回原因", `项目退公海:${projectId}`);
/** 「项目退回公海」的确认键能不能点（只看原因这一格） */
export const 放回原因不行 = (门槛: 原因门槛 | null, projectId: string, 值: string | null): boolean => (门槛 ? !!填写缺话(值 ?? "", 放回设定(门槛, projectId)) : !!其他没写好(值));

export function ReleaseReason({ projectId, 值, on改, 选项, 忙, 收草稿 }: { projectId: string; 值: string | null; on改: (v: string | null) => void; 选项: string[]; 忙: boolean; 收草稿: RefObject<(() => void) | null> }) {
  const 门槛 = useReasonGate();
  if (门槛) return <ReasonWrite 填写={放回设定(门槛, projectId)} 写={值 ?? ""} on写={on改} disabled={忙} 收草稿={收草稿} />;
  return <DictSelect placeholder="回收原因（可不选）" aria-label="回收原因" value={值} onChange={on改} options={选项} />;
}

/**
 * 线索流失 / 丢单的原因框。
 * 选字典时（开关关着）：线索流失、丢单字典里有项就能点选，和补充说明至少一样，合成「无效原因：X」+ 补充记进备注（T-0466，老的纯文字照旧显示）。
 * 手写开着：一个框直接写，备注只交正文
 */
export function EndReasonModal({ 开, 题, projectId, 结局, 原因选项, 选的, on选, 原因, set原因, 记在, 框错, 忙, onCancel, 交 }: {
  开: boolean; 题: ReactNode; projectId: string; 结局: string | null | undefined; 原因选项: { 无效: string[]; 丢单?: string[] };
  选的: string | null; on选: (v: string | null) => void; 原因: string; set原因: (v: string) => void;
  记在: string; 框错: string | null; 忙: boolean; onCancel: () => void;
  /** 回 true = 记成了 */
  交: (备注: string) => Promise<boolean>;
}) {
  const 门槛 = useReasonGate();
  const 收草稿 = useRef<(() => void) | null>(null);
  const 选无效原因 = 结局 === "线索流失" && 原因选项.无效.length > 0;
  const 丢单选项 = (结局 === "丢单" && 原因选项.丢单) || [];
  const 点选 = 门槛 ? null : 选无效原因 ? { 叫: "无效原因", 前缀: 无效原因前缀, 选项: 原因选项.无效 } : 丢单选项.length ? { 叫: "丢单原因", 前缀: "丢单原因：", 选项: 丢单选项 } : null;
  const 备注 = 点选 && 选的 ? [`${点选.前缀}${选的}`, 原因.trim()].filter(Boolean).join("\n") : 原因.trim();
  const 设定 = 门槛 ? (结局 === "线索流失" ? 手写设定(门槛, "判无效", "无效原因", `判无效:${projectId}`) : 手写设定(门槛, "终止或丢单", "丢单原因", `丢单:${projectId}`)) : null;
  const 不行 = 设定 ? !!填写缺话(原因, 设定) : !备注 || !!其他没写好(选的);
  return (
    <Modal
      open={开}
      title={题}
      okText="确定"
      okButtonProps={{ danger: true, disabled: 不行, loading: 忙 }}
      onCancel={onCancel}
      onOk={async () => { if (!不行 && (await 交(备注))) 收草稿.current?.(); }}
    >
      <div className="muted pd-lost-note">{点选 ? `选一个${点选.叫}，或写一句为什么没成（至少一样），会记在${记在}里；以后捡回来把进程改回去就行。` : `写一句为什么没成，会记在${记在}里；以后捡回来把进程改回去就行。`}</div>
      {点选 && (
        <div className="pd-lost-reason"><DictSelect placeholder={点选.叫} aria-label={点选.叫} value={选的} onChange={on选} options={点选.选项} /></div>
      )}
      {设定
        ? 开 && <ReasonWrite 填写={设定} 写={原因} on写={set原因} disabled={忙} 收草稿={收草稿} />
        : <Input.TextArea rows={4} maxLength={原因上限 - (点选 && 选的 ? 选的.length + 点选.前缀.length + 1 : 0)} showCount value={原因} onChange={(e) => set原因(e.target.value)} placeholder={点选 ? "补充说明" : "原因（必填）"} aria-label="原因" />}
      {开 && <框里原因 话={框错} />}
    </Modal>
  );
}
