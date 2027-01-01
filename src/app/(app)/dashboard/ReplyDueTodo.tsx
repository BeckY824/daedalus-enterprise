"use client";
/**
 * 首页待办「待回复客户」（指定回复时间 PR2，11-17）：我负责的项目里，客户要求的联系时间快到了（开始前 30 分钟起）、还没记有内容的沟通的。
 * 数据在 lib/enterprise/reply-notice.ts 待回复客户of；到截止或记了沟通就不算。一条都没有不画。点了去截止最早的那条项目。
 * 超时未跟进（reply-overdue.ts，11-17）：发过超时提醒、还没记沟通的也算在里面，标「（超时 N）」，先链到超时那条。
 * 没填指定回复时间、按分配时刻起算的超时（11-20）：那行写「分配后 1 小时未跟进」，不写「指定回复」
 * E-597 四.1：有截止的（自建 / 自领 / 分配的首条 30/60/90 链、超时待转的）写剩余时间「还剩 3 小时 20 分」（每分钟刷新，已过写「已超时」），钟点只放悬停；
 *   自建 / 自领从建档 / 领取那一刻起就有这一行（reply-notice.ts 起链前的），不等超时。
 * 样式借「待回复主题」那一行（同一种首页待办）
 * 设计语言 H-A（11-21，H-新13 / 新14）：量词写「N 条」、时间走 smartTime、时间挪到名字前面（窄屏名字长也不把时间挤掉）
 */
import { RightOutlined } from "@/components/icons";
import { 沟通卡落点 } from "@/lib/project-core/card-anchors";
import { useEffect, useState } from "react";
import Link from "next/link";
import { LinkPending } from "@/components/NavProgress";
import { InfoTip, SchemeChip } from "@/components/SchemeC";
import type { 待回复客户数 } from "@/lib/enterprise/reply-notice";
import { 展示兜底 } from "@/lib/display-guard";
import { 时段smart, 带钟点smart, 剩余话 } from "@/lib/todo-time";

/** 剩余时间每分钟刷新一次（不加秒级计时器）；没有截止的不起定时器 */
function useNow(要刷新: boolean): number {
  const [现在, set现在] = useState(() => Date.now());
  useEffect(() => {
    if (!要刷新) return;
    const t = setInterval(() => set现在(Date.now()), 60_000);
    return () => clearInterval(t);
  }, [要刷新]);
  return 现在;
}

export default function ReplyDueTodo({ 数据 }: { 数据: 待回复客户数 | null | undefined }) {
  const 早 = 数据?.最早;
  const 现在 = useNow(!!早?.截止于);
  if (!数据?.条数 || !早) return null;
  // 时间在前（「指定回复 今天 21:00 – 22:00 · 名字」），名字再长也不把时间挤出去
  // 时间用服务端多传的 ISO（始 / 终）走 smartTime，远处也补钟点（回复时限的钟点对员工有用，H-A 审查 11-21）；旧数据没有就照摆服务端写好的短串
  // 起链前（没有起算时刻）又没有截止的 = 停表中：直接写「待首步跟进」
  const 时 = 早.分配话 && !早.始 && !早.超时 ? 早.分配话 : 早.分配话 ? `${早.始 ? 带钟点smart(早.始) : 早.时} ${早.起算字 ?? "分配"}` : `指定回复 ${时段smart(早.始, 早.终) ?? 早.时}`;
  // 截止话放名字前并缩短（「12-01 09:30 前记录」）：客户名再长被省略号吃掉的是名字，不是几点前要记
  const 截止 = 早.截止话?.replace(/^请在\s*(.+?)\s*前记录一条有效沟通$/u, "$1 前记录");
  // E-597：有截止的写剩余时间（「还剩 3 小时 20 分」），钟点只留在悬停；从建档 / 领取起就有（不等超时）
  const 剩 = 早.截止于 ? 剩余话(早.截止于, 现在) : null;
  // 还没超时（首条 30 分钟内）：主文案「待首步跟进，还剩 20 分」，后面只放名字，不再拼「自建后 N 小时未跟进」（前后矛盾）
  const 主 = 剩 && !早.超时 ? `待首步跟进，${剩}` : 剩;
  const 后 = [展示兜底(早.name), (剩 || !早.始) && !早.超时 ? "" : 早.分配话 ?? (早.超时 ? "超时未跟进" : "")].filter(Boolean).join(" · ");
  const 起算 = 早.始 ? `${时} · ` : "";
  // 方案 C 单行条；手机（≤480）灰字说明不摆、整句进 ⓘ（电脑上 ⓘ 也在，说明照旧摆在行里）
  const 全文 = [剩 ? 主 : 时, 截止, 剩 ? 起算 + 后 : 后].filter(Boolean).join(" · ");
  const 去 = 早.项目去 ?? `/projects/${encodeURIComponent(早.projectId)}`;
  return (
    <div className="home-cth-todo" role="status" data-testid="home-reply-due" data-pill="reply">
      <SchemeChip kind="warn">跟进</SchemeChip>
      <span className="home-cth-todo-t">待回复客户 {数据.条数} 条{数据.超时 ? <span data-testid="home-reply-overdue" className="home-cth-todo-warn">（超时 {数据.超时} 条）</span> : null}</span>
      {剩 ? (
        <span className="home-cth-todo-s" suppressHydrationWarning title={`${主} · ${截止 ?? ""} · ${起算}${后}`}><span className="home-cth-todo-time" data-testid="home-reply-due-by" suppressHydrationWarning>{主}</span> · {后}</span>
      ) : (
        <span className="home-cth-todo-s" title={`${时} · ${截止 ? `${截止} · ` : ""}${后}`}><span className="home-cth-todo-time">{时}</span> · {截止 ? <><span data-testid="home-reply-due-by">{截止}</span> · </> : null}{后}</span>
      )}
      <span className="home-reply-info"><InfoTip text={全文} suppressHydrationWarning /></span>
      <Link className="link-strong home-cth-todo-a" href={`${去}${去.includes("?") ? "&" : "?"}card=${沟通卡落点}#${沟通卡落点}`}>去联系 <RightOutlined aria-hidden /><LinkPending /></Link>
    </div>
  );
}
