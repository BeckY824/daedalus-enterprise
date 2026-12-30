/**
 * 企业版 AI 建档（首页对话的新线索卡）按全部联系方式查重（10-27 会议 agent 提示词）。
 *   联系方式先规整再全量查：卡上的电话，加上备注里认得出的邮箱 / 微信 / 阿里国际站ID（名片卡把它们拼成「邮箱：x」这样的行；10-29 前叫旺旺，旧说法也认）
 *   重复：不录入，回录入的人「〈原负责人 姓名 · 级别 · 状态〉已有该客户信息，请及时核对」，卡上给「申请挂靠」（同号协同已写进现有项目的不给，台账照记；F-060，P-挂靠-01；公海、回避、回收站不露负责人、不给挂靠），
 *         给原负责人建一条待办挂在原客户上「〈触发人〉疑似与您负责的〈客户名〉重复，请及时核对」（看不看得到原客户都建，待办只给原负责人）
 *   公海待捞、我名下已有：照查重原提示拦；市场成员撞上公海另带 公海（卡片给「领取并记沟通」，F-016）
 *   重复、我是市场成员、客户不在公海 / 交接中：另带 同事（卡片给「在 X 名下新建线索」，负责人接不了的带 交销售、键写「请上级指定销售」；重复咨询第一步 · 出口 C，repeat-inquiry.ts）；
 *     话、给原负责人的待办、同号协同照旧（协同记的是系统留痕，不算沟通；要不要另建线索由市场成员点）
 *   客户负责人接不了、同号协同已交他的直属上级手动指定（T-0577）：回那一句，不给负责人建待办、不带 同事 和 挂靠
 *   撞上本机客户（重复 / 公海待捞 / 我名下已有）、我是市场成员：另带 在推（这位客户在推的项目个数，含 0，只给个数；repeat-inquiry.ts 撞号在推个数）
 *   带了 在推 的（同一道：只给能看在推个数的人，通常是市场成员）、首条撞的那位名下有订单阶段在途或交付结清的项目：另带 后售（11-25，P-界面-63）——卡上「当前进程」的潜客培育那一项显示成后售培育（after-sale.ts 显示名），
 *     在这位名下建出的项目照旧存潜客培育；只给是 / 否。不带 在推 的人（销售等）不带 后售、卡片照旧写潜客培育：
 *     不然撞上同事名下的客户，从卡上的叫法就能间接知道这位有过交付结清的项目
 *   在用的没撞、回收站里撞了：照建档的提示拦，叫人找系统管理员恢复（客户 11-05（X-10））
 *   团队版服务端那边撞的：本机没有那位客户可挂待办，只回提示
 * 不加字段：邮箱、微信进联系人原有的两格，认出来的那几行从备注拿掉，认不出的原样留在备注
 */
import { prisma, defaultClient } from "@/lib/prisma";
import { 读的我, 看全部 } from "@/lib/team-scope";
import { parseScheduleDate, calendarDay } from "@/lib/schedule-date";
import { recordAudit } from "@/lib/audit";
import { 查重提示 } from "./contact-format";
import { 全公司查号, 撞号结论, 首条撞的, 问同事撞没撞, 回收站撞没撞 } from "./contact-dedupe";
import { notify } from "./notify";
import { 同号再次录入, 我刚领取新建, type 录入信息 } from "./same-number-collab";
import { 已批准二次新建可放行, 撞的都点过否, 点过不是的客户 } from "./repeat-inquiry-v1";
import { 查重可领, 查重可领销售, 查重可恢复 } from "./dedupe-claim";
import { 退回公海AI话 } from "./pool-rules";
import { 出口C按钮给不给, 撞号在推个数, type 出口C按钮 } from "./repeat-inquiry";

// 认备注里的号码是纯函数，11-17 搬到 remark-numbers.ts（新线索卡的必填在浏览器里也要用）；这里照旧导出
export { 认出备注里的号码, type 认出的号 } from "./remark-numbers";
import type { 认出的号 } from "./remark-numbers";
import { 全称或显名 } from "./customer-title";
import { 公海查重链接 } from "@/lib/customer-no";
import { 有规矩 } from "@/lib/house-rules";
import { 权限组织 } from "./org";
import { 能领公海 } from "./permissions";
import { 公海提示按能领 } from "./pool-say";
import { 后售客户们 } from "@/lib/project/after-sale";
import { 撞上客户, 负责人一行, type 撞号露出, type 撞号键类型 } from "./dupe-ledger";

/** 挨个查，撞了回给录入的人看的话（不建档）；都没撞回 null */
export async function AI建档查重(号们: 认出的号[], 我: { id: string; name: string }, 录入?: 录入信息): Promise<string | null> {
  return (await AI建档查重详(号们, 我, 录入))?.话 ?? null;
}

/** 同 AI建档查重，另带上只在回收站里撞上的那个号（卡片上给「从回收站捞回」，客户 11-05） */
export async function AI建档查重详(号们: 认出的号[], 我: { id: string; name: string }, 录入?: 录入信息): Promise<{ 话: string; 回收站?: 认出的号; 公海?: 认出的号; 公海销售?: 认出的号 & { 客户id: string }; 公海去?: string; 同事?: 认出的号 & 出口C按钮; 无效?: 认出的号; 在推?: number; 后售?: true; 挂靠?: 撞号露出 } | null> {
  const 读 = await 读的我(defaultClient);
  for (const 号 of 号们) {
    let ids = await 全公司查号(prisma, 号.类型, 号.值, 号.键);
    if (!ids.length) {
      const 回收站 = await 回收站撞没撞(prisma, 号);
      if (回收站) return { 话: 回收站.提示, 回收站: 号 };
      const 那边 = await 问同事撞没撞(号.类型, 号.值);
      if (那边?.撞) return { 话: 查重提示.AI建档重复(那边.撞.salesOwnerName) };
      continue;
    }
    // 点过「不是」+ 理由的（T-1438），含批准过的二次新建：都点过（或批准放行）= 放行；只点过一部分的跳过它们，出下一位的卡
    if (await 撞的都点过否(prisma, 我.id, ids, 号.值)) continue;
    const 点过 = await 点过不是的客户(prisma, 我.id, ids, 号.值);
    if (ids.some((id) => !点过.has(id))) ids = ids.filter((id) => !点过.has(id));
    const 结论 = await 撞号结论(prisma, ids, 我.id, 读);
    // 卡上录的内容也接同号协同（写进现有项目、发邀请、通知）；回 AI 卡的话照 10-27 定的原文，协同已经通知过就不再响铃
    const 协同 = 录入 ? await 同号再次录入(我, 号, 录入) : null;
    // 市场成员撞上本机客户：卡上带这位客户在推的项目个数（含 0），不是市场成员 = null 不带；
    // 后售跟 在推 同一道（带了在推个数的才判，不另写可见条件）：这位名下有订单阶段在途或交付结清的带 后售（卡上当前进程写后售培育）
    const 在推 = 结论.状态 === "首次录入" ? null : await 撞号在推个数(我.id, 号, ids);
    const 带上 = 在推 == null ? {} : { 在推, ...((await 撞的后售(ids)) ? { 后售: true as const } : {}) };
    // 市场成员撞上公海（F-016）：卡片上给「领取并记沟通」（customers/pool-actions.ts 查重领取），话照旧
    if (结论.状态 === "公海待捞" && (await 查重可领(我.id, 号))) return { 话: 结论.提示, 公海: 号, ...带上 };
    // 销售、销售管理撞上公海（F-061 r2）：卡片给「领取该线索」，领了归自己（公海页 领取 同一条逻辑）
    if (结论.状态 === "公海待捞") {
      const 销售领 = await 查重可领销售(我.id, 号);
      if (销售领) return { 话: 结论.提示, 公海销售: { ...号, 客户id: 销售领 }, ...带上 };
    }
    // 公海里已标无效的（X-137）：话照「已标无效」；有恢复权限的另带 无效，卡上给「恢复有效」，没权限的只说找谁
    if (结论.状态 === "公海待捞" && 结论.已标无效 && (await 查重可恢复(我, 号))) return { 话: 结论.提示, 无效: 号, ...带上 };
    // 没恢复权限的：话末补「请找系统管理员恢复」，和建档向导、首页「+」查重框对齐
    if (结论.状态 === "公海待捞" && 结论.已标无效) return { 话: 查重提示.已标无效找人, ...带上 };
    // 公海待捞且原负责人是我（撞号结论 已按 我回避的 判过，系统管理员 / 只读管理员也照样标）：回「在公海 + 是你退回的、不能领回 + 没建」整句，不说「可去公海领取」；卡片不加客户链接、不带公海直达链接。市场可领的上一行已先走
    if (结论.状态 === "公海待捞") {
      // 别线公海：只回那一句（客户名、在哪条线的公海），不带公海直达、不说找谁领
      if (结论.撞.别线公海) return { 话: 结论.提示, ...带上 };
      if (结论.原负责人是我) return { 话: 退回公海AI话(结论.代退), ...带上 };
      // 不能领公海的角色（和服务端 领取 同一把尺）：不说「可去公海领取」，说找谁
      const 能领 = 能领公海(我, await 权限组织());
      const 去 = 公海查重链接(结论.撞);
      return { 话: 公海提示按能领(结论.提示, 能领), ...(去 ? { 公海去: 去 } : {}), ...带上 };
    }
    // 撞上自己名下的：同 同事名下 能写明理由另建（T-1438），批准过二次新建照样放行，否则卡上带确认卡
    if (结论.状态 === "我的通讯录已有") {
      const 挑 = await 首条撞的(prisma, ids);
      const 露 = 挑 && ["手机号", "邮箱", "微信", "旺旺ID"].includes(号.类型) ? await 撞上客户(我.id, 读, 号.类型 as 撞号键类型, 号.值, 挑.id, 协同?.走 ? "写进现有项目" : "拦截") : null;
      return { 话: 结论.提示, ...(露 && !协同?.走 ? { 挂靠: 露 } : {}), ...带上 };
    }
    if (结论.状态 !== "重复") return { 话: 结论.提示, ...带上 };
    // E-850 / E-1158 ②：本人对这个号已批准二次新建、且撞到的不是待分配 / 本人名下 / 公海 / 同组 = 放行，AI 卡照常新建（同其他入口，共用这一个判定，不另写一份）；
    // 和 同号再次录入 一样不写沟通、不通知原负责人、不出「申请挂靠」
    if (await 已批准二次新建可放行(prisma, 我.id, ids, 号.值)) continue;
    const 原 = await 首条撞的(prisma, ids);
    // 客户负责人接不了、已交他的直属上级（T-0577）：不给负责人建待办、不响铃，也不再摆「请上级指定销售」
    const 已交上级 = !!协同?.走 && !!协同.手动指定;
    if (!已交上级 && 原?.salesOwnerId && !(await 我刚领取新建(我.id, 原.id))) await 提醒原负责人(原.id, 全称或显名(原), 原.salesOwnerId, 我, !协同?.走);
    const 出口C = 已交上级 ? null : await 出口C按钮给不给(我.id, 号);
    // 负责人写成和撞号面板同一套「姓名 · 级别 · 状态」，卡上给「申请挂靠」（同号协同已写进现有项目的不给，台账照记；F-060，P-挂靠-01）：露出 + 记撞号台账走号码查重面板同一个函数（10 分钟内并成一行）
    const 露 = 原 && ["手机号", "邮箱", "微信", "旺旺ID"].includes(号.类型) ? await 撞上客户(我.id, 读, 号.类型 as 撞号键类型, 号.值, 原.id, 协同?.走 && !已交上级 ? "写进现有项目" : "拦截") : null;
    // 已交上级：回「已通知直属上级手动指定」那句，不叫人去找接不了的负责人核对
    if (已交上级) return { 话: 协同.反馈, ...带上 };
    return { 话: 查重提示.AI建档重复(露 ? 负责人一行(露.负责人) : 结论.撞.salesOwnerName), ...(露 && !协同?.走 ? { 挂靠: 露 } : {}), ...(出口C ? { 同事: { ...号, ...出口C } } : {}), ...带上 };
  }
  return null;
}

/** 首条撞的那位（撞号结论 认的同一位）名下有没有订单阶段在途或交付结清的项目（T-0570）：卡上「当前进程」写后售培育用，只在带了 在推 时判（调用方管）。不是企业版不判；出错当没有，不挡查重 */
async function 撞的后售(ids: string[]): Promise<boolean> {
  try {
    if (!有规矩("麦麦")) return false;
    const 挑 = await 首条撞的(prisma, ids);
    return !!挑 && (await 后售客户们([挑.id])).has(挑.id);
  } catch (e) {
    console.warn("[AI建档查重] 判后售出错，卡上照写潜客培育：", e instanceof Error ? e.message : e);
    return false;
  }
}

/**
 * 同一位客户还挂着一条没做完的同样提醒就不再加（同一张卡点两次、两个号都撞同一位，只提醒一次）。
 * 查有没有要在 看全部 里查：待办是原负责人的，触发人照自己的可见范围看不到，之前每点一次确认就多一条（11-04 线上 5 条重复）。
 * 只记今天、不带时刻：带上建的那一刻，一建出来就算已逾期
 */
async function 提醒原负责人(客户id: string, 客户名: string, 原负责人: string, 我: { id: string; name: string }, 响铃: boolean) {
  if (原负责人 === 我.id) return;
  const title = 查重提示.提醒原负责人(我.name, 客户名);
  const t = await 看全部(async () => {
    if (await prisma.task.findFirst({ where: { customerId: 客户id, ownerId: 原负责人, title, done: false }, select: { id: true } })) return null;
    const 时间 = parseScheduleDate(calendarDay(new Date()))!;
    return prisma.task.create({ data: { title, dueAt: 时间.at, dueOn: 时间.on, dueHasTime: 时间.hasTime, customerId: 客户id, ownerId: 原负责人 } });
  });
  if (!t) return;
  await recordAudit({ user: 我, action: "create", entity: "Task", entityId: t.id, summary: `AI 建档撞号，给原负责人加了待办「${title}」` });
  if (响铃) await notify([原负责人], { kind: "撞号", title, link: `/customers/${客户id}`, key: `ai-dup:${t.id}` });
}
