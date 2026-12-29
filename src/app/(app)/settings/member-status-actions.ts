"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { 有规矩 } from "@/lib/house-rules";
import { 没发出的录音数 } from "@/lib/enterprise/recording/rec-db";
import { 记没数出 } from "@/lib/enterprise/recording/rec-count";
import { 还原收着的录音 } from "@/lib/enterprise/recording/rec-restore";
import { beijingDay } from "@/lib/business-clock";
import { 是系统管理员of, 读组织于 } from "@/lib/enterprise/org";
import { 恢复开段, 上次离职们, 入职日错 } from "@/lib/enterprise/tenure-db";
import { 入职日问题 } from "@/lib/enterprise/tenure";
import { 停用分拣, type 停用方式 } from "@/lib/offboard-db";
import { 停用会作废的转让 } from "@/lib/enterprise/offboard-void";
import { 离职交接中, 了结 } from "@/lib/enterprise/handover-db";
import { 恢复启用撤回交接通知 } from "@/lib/enterprise/notice-sources";
import { 托管版, requireAdmin, 能办离职 } from "./member-gate";
import { resolveCurrentTenant } from "@/lib/tenant/resolve";
import { 复成员 } from "@/lib/tenant/members";
import { getBusiness } from "@/lib/business";
import { 是历史创建人账号, 历史创建人话 } from "@/lib/pool";
import { deactivateUser } from "./actions";

/** 一次最多停用多少人：和离职交接「200 条一次做完」同一个量 */
const 批量停用上限 = 200;

/**
 * 批量离职（企业版 D-36）：同一个接手人、同一种交接方式，一个个停用，各自一笔事务。
 * 先看每个人都办得了再动手，不会停到一半才发现有人没权限；单个人失败（比如接手人刚好在里面）记下来接着办别人
 */
export async function 批量停用(ids: string[], transferToId: string, 方式: 停用方式 = "转交") {
  if (!有规矩("权限")) {
    await requireAdmin();
    return { ok: false as const, error: "批量离职是企业版的功能" };
  }
  const 们 = Array.isArray(ids) ? [...new Set(ids.filter((x) => typeof x === "string" && x))] : [];
  if (!们.length) return { ok: false as const, error: "先选要停用的成员" };
  if (们.length > 批量停用上限) return { ok: false as const, error: `一次最多停用 ${批量停用上限} 人` };
  // 企业版 11-03 起办离职不选接手人（名下原地不动，到离职交接里交），这一条只防老调用传进来的
  if (transferToId && 们.includes(transferToId)) return { ok: false as const, error: "接手人不能在要停用的人里" };
  for (const id of 们) await 能办离职(id);
  const 失败: { id: string; error: string }[] = [];
  let 交接中 = 0;
  for (const id of 们) {
    const r = await deactivateUser(id, transferToId, 方式).catch((e) => {
      console.error("批量停用失败：", id, e);
      return { ok: false as const, error: "停用没成功，刷新再试" };
    });
    if (!r.ok) 失败.push({ id, error: r.error });
    else if ("交接中" in r) 交接中++;
  }
  // 交接中只在有的时候给（规则关着、不是企业版时返回值和原来一样）
  return { ok: true as const, 停了: 们.length - 失败.length, 失败, ...(交接中 ? { 交接中 } : {}) };
}

/**
 * 停用前清点（离职对话框用，企业版才有）：停用后有多少客户、项目原地留在他名下，和停用时同一套分法（停用分拣）。
 * 只是数个数，真停用时在事务里重新分。不是企业版对话框照原来的说，不来清点
 */
export async function 停用清点(id: string) {
  await 能办离职(id);
  if (typeof id !== "string" || !id) return { ok: false as const, error: "这个成员已不存在，请刷新重试" };
  if (!有规矩("权限")) return { ok: false as const, error: "离职交接是企业版的功能" };
  // 11-03 C4-4：只剩「原地不动」一种，清点的是停用后还留在他名下、要到离职交接里交的；没开项目模式不数项目
  const 分 = await 停用分拣(prisma, id, "转交", true);
  const 项目模式 = (await getBusiness()).projectMode === true;
  // 没发出的录音点评（录音点评跟进 11-22）：停用时自动删掉，确认框里有才提一句
  const 录音 = await 没发出的录音数(id).catch(记没数出);
  return { ok: true as const, 原地: { 客户: 分.客户.length, 项目: 项目模式 ? 分.项目.length : 0 }, 录音, 作废转让: await 停用会作废的转让(id) };
}

/** 恢复成员。入职日 =「YYYY-MM-DD」，不传 = 今天；从那天起重新算 TA 的成交（T-1477） */
export async function reactivateUser(id: string, 入职日?: string) {
  const me = await requireAdmin();
  const u = typeof id === "string" && id ? await prisma.user.findUnique({ where: { id } }) : null;
  if (!u) return { ok: false as const, error: "这个成员已不存在，请刷新重试" };
  if (u.active) return { ok: true as const };
  if (是历史创建人账号(u.email)) return { ok: false as const, error: 历史创建人话 };
  // 日期先查一遍：撤回交接在下面，日期不对不能先撤了交接（T-1477）
  const 原离职 = (await 上次离职们(prisma, [id])).get(id);
  const 日错 = 入职日 === undefined ? null : 入职日问题(入职日, 原离职 ? beijingDay(原离职) : null, beijingDay(new Date()));
  if (日错) return { ok: false as const, error: 日错 };
  // 带「还停着」条件改：两人同时恢复，只有真恢复的那次开新段、记日志
  const 真恢复 = async (tx: Parameters<typeof 恢复开段>[0]) =>
    (await tx.user.updateMany({ where: { id, active: false }, data: { active: true } })).count ? 恢复开段(tx, id, me.id, 入职日) : null;
  let 段: Awaited<ReturnType<typeof 真恢复>>;
  // 企业版「交接中」：人回来了，还没确认的离职交接都撤回（不然接手人之后一确认，在职的人名下的东西被转走）；撤了的合成一条告诉每位接手人（11-13）
  const 撤了: { id: string; toUserId: string }[] = [];
  if (有规矩("权限")) {
    for (let 在交接 = await 离职交接中(id); 在交接; 在交接 = await 离职交接中(id)) {
      if (!(await 了结(prisma, 在交接.id, "已撤回", me))) break;
      撤了.push({ id: 在交接.id, toUserId: 在交接.toUserId });
    }
  }
  // 托管版：停用时撤掉的成员资格要加回来，否则他登录会被告知「没有工作区」
  if (托管版()) {
    const t = await resolveCurrentTenant();
    const link = await prisma.workspaceAccount.findFirst({ where: { userId: id } });
    if (!t || !link) return { ok: false as const, error: "无法恢复成员的登录资格，请刷新重试或联系管理员" };
    try {
      段 = await prisma.$transaction(async (tx) => {
        const 开了 = await 真恢复(tx);
        await 复成员(link.accountId, t.workspaceId, u.role);
        return 开了;
      });
    } catch (error) {
      console.error("恢复托管成员失败：", error);
      return { ok: false as const, error: "成员恢复失败，仍保持停用，请稍后重试" };
    }
  } else {
    try {
      段 = await prisma.$transaction(真恢复, { maxWait: 15_000, timeout: 20_000 });
    } catch (error) {
      if (error instanceof 入职日错) return { ok: false as const, error: error.message };
      throw error;
    }
  }
  if (!段) return { ok: true as const };
  // 企业版：停用时系统管理员标记不摘，复职回来还是系统管理员，留痕里说一句（P-判定-06）
  const 仍是系管 = 有规矩("权限") && 是系统管理员of(await 读组织于(prisma), id);
  await recordAudit({
    user: me, action: "reactivate", entity: "User", entityId: id,
    summary: `恢复成员「${u.name}」${仍是系管 ? "，复职，仍是系统管理员" : ""}`,
    detail: { userId: id, ...段 },
  });
  if (撤了.length) await 恢复启用撤回交接通知(me, u.name, 撤了);
  revalidatePath("/settings");
  return { ok: true as const, ...(await 还原收着的录音({ 停用人: id })) };
}
