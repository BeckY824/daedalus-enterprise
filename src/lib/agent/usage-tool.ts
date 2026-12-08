/**
 * explain_system_usage：首页 AI「系统用法」意图的工具（P2-7.3 小单 1）。只读，不出卡、不写库。
 * 没开「引导助手」（新功能开着("guide-agent")）就说没开——意图那边也不会命中，这里是第二道。
 */
import { prisma } from "@/lib/prisma";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能进设置 } from "@/lib/enterprise/permissions";
import { 能力, 新功能开着 } from "@/lib/capability";
import { 能力表 } from "@/lib/capability-data";
import { 规则名们, type 规则名 } from "@/lib/enterprise/rules-table";
import { 规则开着 } from "@/lib/enterprise/rules";
import { 不设配额开着 } from "@/lib/enterprise/assign-eta";
import { 扫库检测开着 } from "@/lib/enterprise/scan-query";
import { 重复咨询沉睡开着 } from "@/lib/enterprise/repeat-sleep-switch";
import { 待认领提醒开着 } from "@/lib/enterprise/pending-claim-remind";
import { 飞书推送开着 } from "@/lib/enterprise/feishu-push";
import { 录音点评开着 } from "@/lib/enterprise/coach-rec-db";
import { 读通讯录设置 } from "@/lib/enterprise/org-sync";
import { 读组织规则 } from "@/lib/project/org-rules-store";
import { 规整组织规则 } from "@/lib/project/org-rules";
import type { 开关键 } from "@/lib/enterprise/switch-table";
import { 造用法回答 } from "./usage-guide";
import type { Tool } from "./tools";

/** 组织规则开关键 ↔ 总览开关（同 settings/switch-actions.ts 的 规则开关；那边是 server action 文件，不能反过来引） */
const 规则开关: Record<规则名, 开关键> = {
  按组织看客户: "org_scope", 字段权限: "field_perm", 线索分配: "lead_assign", 市场复核: "market_review", 超时自动转: "reply_overdue", 主动放弃: "lead_giveup", 无意义沟通拦: "block_meaningless",
};

/**
 * 开关现值，不走设置页的 server action（那个要读会话）：每一项各读各的，读失败的那项不给（回答里说「暂时读不到」）。
 * 调用方先判过 能进设置，这里不再判。
 */
export async function 读开关值们(): Promise<Partial<Record<开关键, boolean | string>>> {
  const 值: Partial<Record<开关键, boolean | string>> = {};
  const 读 = async (k: 开关键, f: () => Promise<boolean | string>) => {
    try { 值[k] = await f(); } catch { /* 读不到就不给 */ }
  };
  await Promise.all([
    ...规则名们.map((n) => 读(规则开关[n], () => 规则开着(n))),
    读("no_quota", 不设配额开着),
    读("scan_detect", 扫库检测开着),
    读("repeat_sleep_assign", 重复咨询沉睡开着),
    读("pending_claim_remind", 待认领提醒开着),
    读("feishu_push", 飞书推送开着),
    读("sync_feishu", async () => !!(await 读通讯录设置("feishu")).开),
    读("coach_rec", 录音点评开着),
  ]);
  try {
    const r = 规整组织规则(await 读组织规则());
    Object.assign(值, {
      node_advance: r.节点推进.开, first_two: r.阶段.前两节点要沟通, fill_period: r.阶段.需求补全期, record_only: r.阶段.仅记录用 === true,
      push_perm: r.阶段.推进权限, hold_cap: r.公海.持有上限开, node_timeout: r.超时回收.开, record_only_recall: r.超时回收.仅记录用也回收 === true, tri_state: r.三态.开,
    });
  } catch { /* 组织规则读不到：这几项不给 */ }
  return 值;
}

export const 引导助手开着 = (): boolean => 新功能开着("guide-agent");

export const explain_system_usage: Tool = {
  name: "explain_system_usage",
  description: "回答「系统怎么用 / 某个开关是什么 / 我能做什么」。读当前角色和开关，答案里带「去设置」按钮。",
  args: '{"question": "原问句，原样传"}',
  async run(args, ctx) {
    if (!引导助手开着()) return { summary: "没开", data: { error: "系统用法助手没开" } };
    const org = await 权限组织();
    const 角色们 = org?.成员.get(ctx.userId)?.角色们 ?? [];
    // 同别的工具的「读我」：只取 id、role 给 能进设置 判（它认账号角色和业务角色）
    const me = (await prisma.user.findUnique({ where: { id: ctx.userId }, select: { id: true, role: true } })) ?? { id: ctx.userId };
    const 能看开关 = 能进设置(me as Parameters<typeof 能进设置>[0], org);
    let 开关值: Awaited<ReturnType<typeof 读开关值们>> | undefined;
    if (能看开关) {
      try { 开关值 = await 读开关值们(); } catch { 开关值 = undefined; }
    }
    const r = 造用法回答({
      问题: typeof args.question === "string" ? args.question.slice(0, 60) : "",
      角色们,
      能看开关,
      开关值,
      场景包可用: 能力(能力表.场景包),
    });
    return { summary: "系统用法", data: { 回答: r.文, 按钮: r.按钮, 说明: "把「回答」原样说成人话，不要加没有的开关；按钮界面会显示；回答里已写了在设置的哪一页，请把路径（如「设置 → 开关总览」）说出来" } };
  },
};
