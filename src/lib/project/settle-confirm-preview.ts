/**
 * 确认结算之前，弹框里说这一确认提成会怎样（T-0882）。只读、服务端专用。
 * 会不会固定：和真正固定同一个 算固定；为什么不固定：和确认之后那句提示同一个 没固定的原因（都当成结算已确认来算），不另写一份判断。
 * 只给能确认的人（财务名单、系统管理员）；不带任何提成金额、比例；他看不到的费用项不点名，也不提还有别的项。
 * 核对码：打开页面那一刻算出来的结果（含提成数、他看不到的费用）压成一个串，页面原样带回，确认时在事务里重算一次比对。
 *   用服务端密钥签、绑项目和看的人：不能用裸哈希，金额就那么些可能，拿页面上的串一个个试就猜得出来。
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import type { 谁 } from "@/lib/enterprise/permissions";
import { readSecretStrict } from "@/lib/secret";
import { 看全部 } from "@/lib/team-scope";
import { 算固定 } from "./commission-db";
import { 全部费用看得到, 我看得到的费用字段集 } from "./fee-values";
import { 确认汇率门 } from "./order-fx-db";
import { 没固定的原因 } from "./settle-unfixed";
import { 每人选口径开着 } from "./settle-pick-switch";
import { 确认会固定话, 确认不固定话 } from "./settle-words";

export type 确认后提成 = { 会固定: boolean; 话: string; 核对码?: string };
type 看得到集 = ReadonlySet<string> | undefined;

/** 这个人看不到全部费用时，他看得到的那些；看得到全部 / 「每人选结算口径」关着 = undefined。走全局库连接：在事务里用要先算好 */
export const 预告只看得到 = async (me: 谁): Promise<看得到集> => (每人选口径开着() && !(await 全部费用看得到(me)) ? await 我看得到的费用字段集(me) : undefined);

/** 果 = 算固定 的整个结果，只进核对码，不给页面 */
async function 算预告(tx: Prisma.TransactionClient, projectId: string, 只看得到: 看得到集): Promise<{ 会固定: boolean; 话: string; 果: unknown } | undefined> {
  const p = await tx.project.findUnique({ where: { id: projectId }, select: { id: true, result: true, ownerId: true, currency: true, settleAmount: true, settleCurrency: true, commissionOfflineSettledAt: true, commissionOfflinePendingAt: true } });
  if (!p) return undefined;
  // 外币没有赢单日汇率：点确认会被拒，先把那句说出来
  const 汇率错 = await 确认汇率门(tx, p.id, p.settleCurrency);
  if (汇率错) return { 会固定: false, 话: `现在还不能确认：${汇率错}`, 果: null };
  const c = await tx.entCommission.findUnique({ where: { projectId }, select: { basePrice: true, basePriceCurrency: true } });
  const r = await 算固定(tx, p.id, undefined, { settleAmount: p.settleAmount, settleCurrency: p.settleCurrency, basePrice: c?.basePrice ?? null, basePriceCurrency: c?.basePriceCurrency ?? null }, undefined, true);
  if ("数据" in r) {
    const 空费 = (r.缺费 ?? []).filter((v) => !v.字段Id || !只看得到 || 只看得到.has(v.字段Id)).map((v) => v.名);
    // 固定时刻是「现在」，每次都不同，不能进核对码（undefined 的键转 JSON 时不写）
    return { 会固定: true, 话: 确认会固定话(r.数据.fixedMode, r.数据.fixedBase != null, 空费), 果: { ...r, 数据: { ...r.数据, fixedAt: undefined } } };
  }
  return { 会固定: false, 话: 确认不固定话((await 没固定的原因(tx, p, false, false, 只看得到, true)) ?? r.因), 果: r };
}

const 核对码of = (me: 谁, projectId: string, 预: { 会固定: boolean; 话: string; 果: unknown }): string =>
  createHmac("sha256", createHash("sha256").update(`settle-confirm-preview:${readSecretStrict()}`).digest()).update(JSON.stringify([projectId, me.id, 预.会固定, 预.话, 预.果])).digest("base64url");

/** 交给 结算格of 的取法（同 费用卡取）：只有摆「确认」按钮时才调 */
export const 确认后提成取 = (me: 谁) => async (projectId: string): Promise<确认后提成 | undefined> => {
  const 只看得到 = await 预告只看得到(me);
  const 预 = await 看全部(() => 算预告(prisma, projectId, 只看得到));
  return 预 && { 会固定: 预.会固定, 话: 预.话, ...(每人选口径开着() ? { 核对码: 核对码of(me, projectId, 预) } : {}) };
};

/** 确认结算在事务里、写库之前调：现在重算一遍，和页面带回的核对码是不是同一个。只看得到 = 进事务前用 预告只看得到 算好的 */
export async function 预告没变(tx: Prisma.TransactionClient, me: 谁, projectId: string, 只看得到: 看得到集, 码: string): Promise<boolean> {
  const 预 = await 算预告(tx, projectId, 只看得到);
  if (!预) return false;
  const a = Buffer.from(核对码of(me, projectId, 预)), b = Buffer.from(码);
  return a.length === b.length && timingSafeEqual(a, b);
}
