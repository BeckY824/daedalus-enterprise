import { prisma } from "../prisma";
import { 背调标题前缀 } from "./report";
import { 冷却收起的沟通, 冷却内容不显示 } from "@/lib/biz-core/cooldown-talk-hide";
import type { 谁 } from "@/lib/biz-core/permissions";
import { 名字打码器, 沟通打码 } from "@/lib/biz-core/name-mask";

/** 上一次背调：时间线上「背调｜」开头的那条记录；没有是 null */
export type 最近背调结果 = { id: string; title: string; content: string; at: string } | null;

/**
 * 这位客户最近一次背调（不是 server action：客户详情页渲染时直接带下去，11-22 页面切换提速 C3；
 * 背调跑完要刷新时客户端照旧走 actions.ts 的 最近背调）。调的人自己先认过登录。
 * 它就是一条沟通记录：看的人回避期内自己写的，正文同客户页那一行一起收（T-0804）；纯教练看别人做的，手写的号码、微信号打码（T-1209）
 */
export async function 读最近背调(me: 谁, customerId: string): Promise<最近背调结果> {
  const f = await prisma.followUp.findFirst({
    where: { customerId, type: "OTHER", title: { startsWith: 背调标题前缀 } },
    orderBy: { occurredAt: "desc" },
    select: { id: true, title: true, content: true, occurredAt: true, ownerId: true, customerId: true },
  });
  if (f && (await 冷却收起的沟通(me, [f])).size) return { id: f.id, title: "", content: 冷却内容不显示, at: f.occurredAt.toISOString() };
  if (!f) return null;
  const 打过 = 沟通打码(await 名字打码器(me.id), f, customerId);
  return { id: f.id, title: 打过.title, content: 打过.content, at: f.occurredAt.toISOString() };
}
