"use client";
/**
 * 首页待办「待回复主题」（销售教练角色 PR3b，11-17）：项目负责人看到，自己负责、没进公海 / 回收站的项目上还有几条教练主题等他回。
 * 数据在 lib/enterprise/coach-topic-db.ts 待回复主题of；一条都没有不画。点了去最早那条所在的项目（主题钉在沟通卡最上面）
 * 设计语言 H-A（11-21，H-新13）：时间走 smartTime；方案 C（12-08）：白色柔影单行条 + 琥珀胶囊 + ⓘ，样式同「待回复客户」（data-pill）
 */
import { RightOutlined } from "@/components/icons";
import Link from "next/link";
import { LinkPending } from "@/components/NavProgress";
import { InfoTip, SchemeChip } from "@/components/SchemeC";
import { smartTime } from "@/lib/utils";
import { 展示兜底 } from "@/lib/display-guard";
import { 点评落点 } from "@/lib/project/card-anchors";

/** 最早.项目去：项目页会跳去的最终地址（首页服务端按 lib/project/customer-detail-direct.ts 算好）；没给 = /projects/<id> */
export type 待回复主题数 = { 条数: number; 最早: { at: string; projectId: string; title: string; 项目去?: string } | null };

export default function CoachTopicTodo({ 数据 }: { 数据: 待回复主题数 | null | undefined }) {
  if (!数据?.条数 || !数据.最早) return null;
  // 标题是裸 CUID / 原始 JSON 时只隐藏「· 标题」那一段（展示层兜底，不改存储）
  const 标题 = 展示兜底(数据.最早.title, "");
  const 最早句 = `最早 ${smartTime(数据.最早.at)}${标题 ? ` · ${标题}` : ""}`;
  const 去 = 数据.最早.项目去 ?? `/projects/${encodeURIComponent(数据.最早.projectId)}`;
  return (
    <div className="home-cth-todo" role="status" data-testid="home-coach-topics" data-pill="coach">
      <SchemeChip kind="warn">教练</SchemeChip>
      <span className="home-cth-todo-t">待回复主题 {数据.条数} 条</span>
      <span className="home-cth-todo-s" title={标题 || undefined}>最早 <span className="home-cth-todo-time">{smartTime(数据.最早.at)}</span>{标题 ? ` · ${标题}` : ""}</span>
      <span className="home-reply-info"><InfoTip text={最早句} /></span>
      <Link className="link-strong home-cth-todo-a" href={`${去}${去.includes("?") ? "&" : "?"}card=${点评落点}#${点评落点}`}>去回复 <RightOutlined aria-hidden /><LinkPending /></Link>
    </div>
  );
}
