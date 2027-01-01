"use client";

/**
 * 一条沟通（项目页「本项目」视图和嵌在客户页的沟通卡共用）。只收数据和回调，删改的状态留在外面。
 */
import { CommentOutlined, MoreOutlined } from "@/components/icons";
import { Button, Dropdown, Input, Tag } from "antd";
import FollowAttachments from "@/components/FollowAttachments";
import AttachPending from "@/components/FollowRec/AttachPending";
import FollowMeaningLine from "@/components/FollowMeaningLine";
import { 沟通判定标 } from "@/components/NotCountedTag";
import { FOLLOW_TYPE_ICON } from "@/components/ui";
import { 空显 } from "@/lib/empty-value";
import { 跟进方式名 } from "@/lib/follow-method";
import { 售后回访名 } from "@/lib/project-core/follow-needs-project-text";
import { dayjs, fmtDateTime, smartTime, 有跨年 } from "@/lib/utils";
import 删沟通条 from "./FollowDeleteBand";
import ProjectInlineField from "@/components/project/ProjectInlineField";
import type { ReactNode } from "react";
import type { 项目详情 } from "./ProjectDetail";

// 规则 E：红只给已经过了的，当天橙，还早的不上色
const 提醒色 = { 稳: undefined, 拿捏: "gold", 超时: "red" } as const;
const 行距 = { marginBottom: 12 };
const 正文距 = { marginTop: 4 };
const 正文样 = { whiteSpace: "pre-wrap", overflowWrap: "anywhere" } as const;

/** 一条沟通要的数据：项目页那条直接能传；客户页汇总的行没有节点 */
export type 沟通条 = Omit<项目详情["followUps"][number], "node"> & { node?: string };

export default function TalkRow({ f, 锚 = "follow-", 标题, 状态, 项目, 原文, 附注, 离开, 忙, 可改, 原本可改, 可删, 能发卡点, 能改内容, 能传附件, 删问, 删错, 发卡点, 修改, 问删, 取消删, 删, 存正文, 附件变了 }: {
  f: 沟通条;
  /** 行的 id 前缀 */
  锚?: string;
  /** 下面几样只有客户页汇总有（「这位客户全部」），项目页不传 */
  标题?: string;
  状态?: ReactNode;
  /** 来自哪个项目的小字 */
  项目?: ReactNode;
  原文?: ReactNode;
  附注?: ReactNode;
  /** 刚删掉、正在收起 */
  离开: boolean;
  忙: boolean;
  /** ⋮ 里摆不摆「修改」 */
  可改: boolean;
  /** 原本就能改（不是记录人本人限时改）：菜单不写改到几点 */
  原本可改: boolean;
  可删: boolean;
  能发卡点: boolean;
  能改内容: boolean;
  能传附件: boolean;
  /** 这一条下面的删除确认条开着 */
  删问: boolean;
  删错?: string;
  发卡点: () => void;
  修改: () => void;
  问删: () => void;
  取消删: () => void;
  删: () => void;
  存正文: (v: string) => Promise<string | null>;
  附件变了: () => void;
}) {
  return (
    // data-paste-scope：焦点在这条沟通里（含改沟通内容的文本框）粘截图，落进这条的附件（FollowAttachments）
    <div id={`${锚}${f.id}`} data-paste-scope="" className={`proj-follow-row${离开 ? " pd-follow-leave" : ""}`} style={行距}>
      {/*
        设计语言 D4 · M7-a：开头一颗方式图标（没写方式的不再是「···」）；谁 · 方式 · 发起写成一行灰字，只留阶段一个小块；
        时间和列表同一套（今天 13:13 / 昨天 / 3 天前 / 11 月 18 日，悬停看完整时刻）
      */}
      <div className={`proj-fu-m${有跨年([f.occurredAt]) ? " is-year" : ""}`}>
        {/*
          左边这一段（谁 · 方式 · 发起、售后回访、阶段、提醒）只占一行（全站一行 + 省略号 + 悬停）：放不下先省方式、再省发起、谁，最后省提醒标；售后回访、阶段标不缩；整段悬停看全文。
          手机（≤767）售后回访标排到最前（方案-售后回访 第五节）。右边时间和 ⋮ 不折（#402 实操：1024 宽时间和 ⋮ 掉到第二行）
        */}
        <span className="proj-fu-l" title={[f.who, 跟进方式名(f), ...(f.售后回访 ? [售后回访名] : []), ...(f.initiator ? [f.initiator] : []), ...(f.node ? [f.node] : []), ...(f.提醒 ? [f.提醒.文字] : [])].join(" · ")}>
          <span className="proj-fu-i" aria-hidden>{f.type === "OTHER" ? <CommentOutlined /> : (FOLLOW_TYPE_ICON[f.type] ?? <CommentOutlined />)}</span>
          <span className="proj-fu-who">{f.who}</span>
          <span aria-hidden className="proj-fu-dot">·</span><span className="proj-fu-way">{跟进方式名(f)}</span>
          {f.售后回访 && <Tag bordered={false} color="cyan" className="proj-fu-as" data-testid="follow-after-sale">{售后回访名}</Tag>}
          {f.initiator && <><span aria-hidden className="proj-fu-dot">·</span><span className="proj-fu-ini">{f.initiator}</span></>}
          {f.node && <Tag variant="filled" className="proj-fu-stage">{f.node}</Tag>}
          {状态}
          {f.提醒 && <Tag color={提醒色[f.提醒.级别]} className="proj-fu-rem" title={f.提醒.文字}>{f.提醒.文字}</Tag>}
        </span>
        <span className="proj-fu-t" title={fmtDateTime(f.occurredAt)}>{smartTime(f.occurredAt)}</span>
        {f.已修改 && <span data-testid="follow-edited" title="这条沟通提交后改过，改了什么见操作日志" className="proj-fu-edited">已修改</span>}
        <沟通判定标 未计入={f.未计入} AI算有效={f.AI算有效} AI没看成={f.AI没看成} testId="follow-not-counted" />
        {(可改 || 可删 || 能发卡点) && (
          // 「…」放在这一行最右（时间已经靠右顶过来，这里不再 auto）：发卡点、修改、删除（10-30 发卡点从行上收进来）；删除 = 这一条下面长出确认条（dt.talkdel），见 删沟通条
          <span className="proj-fu-kb">
            <Dropdown
              trigger={["click"]}
              placement="bottomRight"
              disabled={忙}
              menu={{
                items: [
                  ...(能发卡点 ? [{ key: "blocker", label: "新建卡点" }] : []),
                  // 本人限时改的写清改到几点（原本就能改的不写）
                  ...(可改 ? [{ key: "edit", label: !原本可改 && f.本人可改到 ? `修改（${dayjs(f.本人可改到).format("HH:mm")} 前可改）` : "修改" }] : []),
                  // ⋮ 里「删除」前一道分隔线（D4 · M7-c），和上面的常用动作隔开
                  ...(可删 ? [...(能发卡点 || 可改 ? [{ type: "divider" as const }] : []), { key: "delete", label: "删除", danger: true }] : []),
                ],
                // 键盘回车选中菜单项时 rc-menu 不拦回车的默认动作：不拦的话这一下回车会落到刚弹出来的确认条按钮上，直接删掉（#402 复审）
                onClick: ({ key, domEvent }) => {
                  domEvent.preventDefault();
                  if (key === "blocker") 发卡点();
                  else if (key === "edit") 修改();
                  else 问删();
                },
              }}
            >
              <Button type="text" size="small" icon={<MoreOutlined />} aria-label="这条沟通的更多操作" />
            </Dropdown>
          </span>
        )}
      </div>
      {标题?.trim() && <div className="rec-sum-title">{标题}</div>}
      <div style={正文距}>
        <ProjectInlineField<string>
          名="沟通内容"
          规整={(v) => v.trim()}
          值={f.content}
          能改={能改内容}
          多行
          显示={(v) => <div style={正文样}>{空显(v)}</div>}
          存={存正文}
          编辑器={({ 草稿, set草稿, 忙 }) => (<>
            <Input.TextArea aria-label="沟通内容" autoFocus autoSize={{ minRows: 3, maxRows: 14 }} disabled={忙} value={草稿} onChange={(e) => set草稿(e.target.value)} />
            {/* 无意义沟通（F-052）：内容改了才说（没动的照存）；判定一页共用（ProjectDetail 顶上取） */}
            {草稿.trim() !== f.content.trim() && <FollowMeaningLine 内容={草稿} 类型={f.type} 写入={f.写入} />}
          </>)}
        />
      </div>
      {原文}
      {f.附件 && <FollowAttachments followUpId={f.id} 附件={f.附件} 能传={能传附件} 可挂={f.可挂录音} on变了={附件变了} />}
      {!f.附件 && 能传附件 && f.可挂录音 && <AttachPending followUpId={f.id} on挂上={附件变了} />}
      {项目 && <div>{项目}</div>}
      {附注}
      {删问 && <删沟通条 忙={忙} 取消={取消删} 删={删} />}
      {删错 !== undefined && <div role="alert" className="cd-task-err">{删错}</div>}
    </div>
  );
}
