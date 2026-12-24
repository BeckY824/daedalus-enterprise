"use client";

import { 看别人时收 } from "@/components/ViewAsContext";
import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, message } from "antd";
import DictSelect from "@/components/DictSelect";
import { LinkPending } from "@/components/NavProgress";
import { 冷项目三选一 } from "./cold-choice-actions";
import { 需附件的无效原因 } from "@/lib/enterprise/invalid-attach-texts";
import type { 三选一卡 } from "@/lib/enterprise/cold-choice";

/**
 * 冷项目三选一卡（E-908、E-990；电脑和手机 390 宽同一个组件，样式在 customers/[id]/detail-1210.css）：
 * 负责人本人三个按钮——结束项目（要选原因）、放回公海（直接进公海）、继续跟（显示还剩几次）；上级 / 别人只读看状态，不能代选（换人走项目转让）。
 * 文案不写天数档位（天数全走组织规则配置），只写这个项目已经几天没动静。
 */
function ColdChoiceCard({ projectId, 卡, 原因选项 }: { projectId: string; 卡: 三选一卡; 原因选项: { 回收: string[]; 无效: string[] } }) {
  const router = useRouter();
  const [忙, 开始] = useTransition();
  const [原因, 设原因] = useState<string | null>(null);
  const [要原因, 设要原因] = useState<"结束项目" | "放回公海" | null>(null);
  const 选 = (选: "结束项目" | "放回公海" | "继续跟") => 开始(async () => {
    // 结束 = 无效原因（必选）；放回 = 回收原因（可不选）；两个字典各走各的，不混用一个框
    if (选 === "结束项目" && !原因) { message.error("请选无效原因"); return; }
    const r = (await 冷项目三选一(projectId, 选, 选 === "结束项目" ? { 无效原因: 原因 } : 选 === "放回公海" ? { 原因 } : null)) as { ok: boolean; error?: string; 成了话?: string };
    if (r.ok) { message.success(选 === "继续跟" ? "已选继续跟" : r.成了话 ?? "已处理"); 设要原因(null); 设原因(null); router.refresh(); }
    else message.error(r.error ?? "没有成功");
  });
  return (
    <div className="cd-cold-choice" data-testid="cold-choice-card">
      <div className="cd-cold-choice-title">冷项目，请选一下</div>
      <div className="cd-cold-choice-text">
        已经 {卡.天} 天没动静。{卡.能继续跟 ? `结束项目、退回公海，或继续跟（还剩 ${卡.还剩} 次）。` : "继续跟已用完，只能结束项目或退回公海，条线总管理也会看到。"}
      </div>
      {卡.结束后成交天 !== null && <div className="cd-cold-choice-muted" data-testid="cold-choice-deal-note">结束后这家客户按成交客户算，{卡.结束后成交天} 天没动静才进沉睡待定。</div>}
      {!卡.能选 ? <div className="cd-cold-choice-muted">只有负责人能选；换人跟请用项目转让。</div> : (
        <>
          {卡.不能点原因 && <div className="cd-cold-choice-muted" data-testid="cold-choice-disabled-why">{卡.不能点原因}</div>}
          <div className="cd-cold-choice-btns">
            <Button size="small" loading={忙} disabled={!!卡.不能点原因} onClick={() => { 设原因(null); 设要原因("结束项目"); }}>结束项目</Button>
            <Button size="small" loading={忙} disabled={!!卡.不能点原因} onClick={() => { 设原因(null); 设要原因("放回公海"); }}>退回公海</Button>
            <Button size="small" type="primary" loading={忙} disabled={!卡.能继续跟 || !!卡.不能点原因} onClick={() => 选("继续跟")}>继续跟</Button>
          </div>
          {要原因 && (
            <div className="cd-cold-choice-reason">
              <DictSelect placeholder={要原因 === "结束项目" ? "无效原因（必选）" : "退回原因（可不选）"} aria-label={要原因 === "结束项目" ? "无效原因" : "退回原因"} value={原因} onChange={设原因} options={要原因 === "结束项目" ? 原因选项.无效.filter((x) => x !== 需附件的无效原因) : 原因选项.回收} />
              {要原因 === "放回公海" && <div className="cd-cold-choice-muted">直接进公海，不用审批。</div>}
              {要原因 === "结束项目" && <div className="cd-cold-choice-muted">要传凭证的原因，请到项目里「判无效」。</div>}
              <Button size="small" danger loading={忙} onClick={() => 选(要原因)}>确认{要原因 === "放回公海" ? "退回公海" : 要原因}</Button>
            </div>
          )}
        </>
      )}
      <div className="cd-cold-choice-link"><Link href="/projects/cold">看全部冷项目<LinkPending /></Link></div>
    </div>
  );
}

/** 看别人视角时收起写入钮（只读管理员同一套收法） */
export default 看别人时收(ColdChoiceCard, ({ 卡 }) => ({ 卡: { ...卡, 能选: false } }));
