"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, message } from "antd";
import DictSelect from "@/components/DictSelect";
import { 冷项目三选一 } from "../../projects/cold-choice-actions";
import { 需附件的无效原因 } from "@/lib/enterprise/invalid-attach-texts";
import type { 三选一卡 } from "@/lib/enterprise/cold-project-choice";

/** 冷项目 180 天三选一卡（E-908）：负责人本人三颗按钮；上级 / 别人只读看见，不能代选（换人走项目转让） */
export default function ColdChoiceCard({ projectId, 卡, 原因选项 }: { projectId: string; 卡: 三选一卡; 原因选项: { 回收: string[]; 无效: string[] } }) {
  const router = useRouter();
  const [忙, 开始] = useTransition();
  const [原因, 设原因] = useState<string | null>(null);
  const [要原因, 设要原因] = useState<"结束项目" | "放回公海" | null>(null);
  const 选 = (选: "结束项目" | "放回公海" | "继续跟") => 开始(async () => {
    // 结束 = 无效原因（必选）；放回 = 回收原因（可不选）；两个字典各走各的，不混用一个框
    if (选 === "结束项目" && !原因) { message.error("请选无效原因"); return; }
    const r = (await 冷项目三选一(projectId, 选, 选 === "结束项目" ? { 无效原因: 原因 } : 选 === "放回公海" ? { 原因 } : null)) as { ok: boolean; error?: string; 待审批?: boolean };
    if (r.ok) { message.success(选 === "继续跟" ? "已顺延 30 天" : "已处理"); 设要原因(null); 设原因(null); router.refresh(); }
    else if (r.待审批) { message.info("已选放回，等上级审批"); router.refresh(); }
    else message.error(r.error ?? "没有成功");
  });
  const 说 = `这个项目已经 ${卡.天} 天没动静。请选：结束项目、放回线索公海，或继续跟（顺延 30 天，最多 3 次，已顺延 ${卡.已顺延} 次）。不选，第 ${卡.推总管理天} 天交条线总管理裁决。`;
  return (
    <div className="cd-cold-choice">
      <div className="cd-cold-choice-title">冷项目需要你选一下</div>
      <div className="cd-cold-choice-text">{说}</div>
      {卡.走成交365 && <div className="cd-cold-choice-tip">这是名下最后一个项目；结束后若满足成交条件，客户改按成交客户 365 天计时。</div>}
      {卡.等审批 ? <div>已选放回，等上级审批。</div> : !卡.能选 ? <div className="cd-cold-choice-muted">只有项目负责人能选；换人跟请用项目转让。</div> : (
        <>
          <div className="cd-cold-choice-btns">
            <Button size="small" loading={忙} onClick={() => { 设原因(null); 设要原因("结束项目"); }}>结束项目</Button>
            <Button size="small" loading={忙} onClick={() => { 设原因(null); 设要原因("放回公海"); }}>放回公海</Button>
            <Button size="small" type="primary" loading={忙} disabled={!卡.能继续跟} onClick={() => 选("继续跟")}>继续跟</Button>
          </div>
          {要原因 && (
            <div className="cd-cold-choice-reason">
              <DictSelect placeholder={要原因 === "结束项目" ? "无效原因（必选）" : "回收原因（可不选）"} aria-label={要原因 === "结束项目" ? "无效原因" : "回收原因"} value={原因} onChange={设原因} options={要原因 === "结束项目" ? 原因选项.无效.filter((x) => x !== 需附件的无效原因) : 原因选项.回收} />
              {要原因 === "结束项目" && <div className="cd-cold-choice-muted">需要上传凭证的原因，请到项目详情「判无效」。</div>}
              <Button size="small" danger loading={忙} onClick={() => 选(要原因)}>确认{要原因}</Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
