"use client";

/**
 * 客户页沟通时间线里要单独摆的两样：汇总条（「这位客户全部」，条目本体和项目页「本项目」同一个组件 TalkRow）、查看原文。
 */
import { useRouter } from "next/navigation";
import AttachPending from "@/components/FollowRec/AttachPending";
import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Tag, Typography } from "antd";
import { useMotionTheme } from "@/components/MotionTheme";
import { RowLink } from "@/components/ui";
import { useViewAs } from "@/components/ViewAsContext";
import { FOLLOW_RECORD_STATUS_COLOR } from "@/lib/constants";
import { 空显 } from "@/lib/empty-value";
import { duration, fmtDateTime } from "@/lib/utils";
import TalkRow from "../../projects/[id]/TalkRow";
import { useOwnEditUntil } from "./useOwnEditUntil";
import type { FollowUpRow } from "@/lib/biz-core/follow-row-type";

const 不做 = () => {};

export function SourceText({ 文 }: { 文: string | null }) {
  const [开, set开] = useState(false);
  if (!文) return null;
  return (
    <div className="sum-src">
      <Typography.Link className="sum-src-link" onClick={() => set开((v) => !v)}>
        {开 ? "收起原文" : "查看原文"}
      </Typography.Link>
      <AnimatePresence>
        {开 && (
          <motion.pre
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="sum-src-text"
          >
            {文}
          </motion.pre>
        )}
      </AnimatePresence>
    </div>
  );
}

/** 只读汇总：正文、删除、发卡点都回项目页做；本人记的售后回访 30 分钟内能改（项目页进不去的那批） */
export function SummaryTalk({ f, index, onEdit, 项目地址 }: { f: FollowUpRow; index: number; onEdit: () => void; 项目地址: (projectId: string) => string }) {
  const { 曲线, 时长, 间隔 } = useMotionTheme();
  // 切换视图（看别人视角）时不摆：服务端 saveFollowUp 也拦（同 FollowAttachments 藏传 / 删）
  const 视图中 = useViewAs();
  const router = useRouter();
  const 本人能改 = useOwnEditUntil(f.本人售后 && !视图中 ? f.本人可改到 : undefined);
  const 有附注 = !!(f.duration || f.contactName || f.contactId || f.participants || f.dueAt);
  return (
    <motion.div className="rec-tl-item rec-sum-item" layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ delay: Math.min(index, 8) * 间隔, duration: 时长.base, ease: 曲线.ease }}>
      <div className="rec-tl-body">
        <TalkRow
          锚="fu-"
          f={{
            id: f.id, type: f.type, method: f.method, initiator: f.initiator, content: f.content, occurredAt: f.occurredAt, 写入: f.createdAt, who: f.ownerName, node: f.node,
            售后回访: f.afterSale, 已修改: f.已修改, 未计入: f.未计入, AI算有效: f.AI算有效, AI没看成: f.AI没看成, 本人可改到: f.本人可改到, 可挂录音: f.可挂录音,
            // 沟通上的截图、录音（F-047）：只看、下载；本人记的售后回访这里能传
            附件: f.附件?.length || f.本人售后 ? f.附件 ?? [] : undefined,
          }}
          标题={f.title}
          状态={f.status !== "已完成" && <Tag color={FOLLOW_RECORD_STATUS_COLOR[f.status] ?? "default"} className="rec-sum-status">{f.status}</Tag>}
          // 客户页录音存完沟通才识别好的：本人那条上给「挂到这条」（T-1427）；本人售后那批附件区里自带
          原文={<><SourceText 文={f.sourceText} />{!视图中 && !f.本人售后 && f.可挂录音 && <AttachPending followUpId={f.id} on挂上={router.refresh} />}</>}
          // 本人记的售后回访、挂在我进不去的交付结清项目上（11-25）：项目名不做链接
          项目={f.项目 && (f.本人售后
            ? <span className="rec-sum-proj">项目：{f.项目.名}</span>
            : <RowLink href={项目地址(f.项目.id)} className="rec-sum-proj">项目：{f.项目.名}</RowLink>)}
          附注={有附注 && (
            <div className="rec-tl-meta">
              {f.duration ? <span>时长 {duration(f.duration)}</span> : null}
              {(f.contactName || f.contactId) && <span>{f.contactGone ? "原联系人（已删除）" : 空显(f.contactName)}{f.contactPosition ? `（${f.contactPosition}）` : ""}</span>}
              {f.participants && <span>参与人：{f.participants}</span>}
              {f.dueAt && <span>截止 {fmtDateTime(f.dueAt)}</span>}
            </div>
          )}
          离开={false} 忙={false} 可改={本人能改 && !视图中} 原本可改={false} 可删={false} 能发卡点={false} 能改内容={false} 能传附件={!!f.本人售后} 删问={false}
          发卡点={不做} 修改={onEdit} 问删={不做} 取消删={不做} 删={不做} 存正文={async () => null} 附件变了={不做}
        />
      </div>
    </motion.div>
  );
}
