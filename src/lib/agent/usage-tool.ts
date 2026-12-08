/**
 * explain_system_usage：首页 AI「系统用法」意图的工具（P2-7.3 小单 1）。只读，不出卡、不写库。
 * 没开「引导助手」（新功能开着("guide-agent")）就说没开——意图那边也不会命中，这里是第二道。
 */
import { requireUser } from "@/lib/auth";
import { 企业版 } from "@/lib/enterprise/switch";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能进设置 } from "@/lib/enterprise/permissions";
import { 能力, 新功能开着 } from "@/lib/capability";
import { 能力表 } from "@/lib/capability-data";
import { 开关现状 } from "@/app/(app)/settings/switch-actions";
import { 造用法回答 } from "./usage-guide";
import type { Tool } from "./tools";

export const 引导助手开着 = (): boolean => 新功能开着("guide-agent");

export const explain_system_usage: Tool = {
  name: "explain_system_usage",
  description: "回答「系统怎么用 / 某个开关是什么 / 我能做什么」。读当前角色和开关，答案里带「去设置」按钮。",
  args: "{ question: string }",
  async run(args) {
    if (!企业版() || !引导助手开着()) return { summary: "没开", data: { error: "系统用法助手没开" } };
    const me = await requireUser();
    const org = await 权限组织();
    const 角色们 = org?.成员.get(me.id)?.角色们 ?? [];
    const 能看开关 = 能进设置(me, org);
    const 现 = 能看开关 ? await 开关现状() : null;
    const 开关值 = 现 && 现.ok ? 现.值 : undefined;
    const r = 造用法回答({
      问题: typeof args.question === "string" ? args.question.slice(0, 60) : "",
      角色们,
      能看开关,
      开关值,
      场景包可用: 能力(能力表.场景包),
    });
    return { summary: "系统用法", data: { 回答: r.文, 按钮: r.按钮, 说明: "把「回答」原样说成人话，不要加没有的开关；按钮由界面显示，不用复述" } };
  },
};
