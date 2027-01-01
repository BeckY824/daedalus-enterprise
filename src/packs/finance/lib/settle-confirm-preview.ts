/**
 * 确认结算之前，弹框里说这一确认提成会怎样（T-0882）。只读、服务端专用。
 * 会不会固定：和真正固定同一个 算固定；为什么不固定：和确认之后那句提示同一个 没固定的原因（都当成结算已确认来算），不另写一份判断。
 * 只给能确认的人（财务名单、系统管理员）；不带任何提成金额、比例；他看不到的费用项不点名，也不提还有别的项。
 * 核对码：打开页面那一刻算出来的结果（含提成数、他看不到的费用）压成一个串，页面原样带回，确认时在事务里重算一次比对。
 *   两段「提成.汇率」，变了哪段说哪句；汇率段 = 外币单结算币种那行赢单日汇率（T-0890，「每人选」关着也有）。
 *   用服务端密钥签、绑项目和看的人：不能用裸哈希，金额就那么些可能，拿页面上的串一个个试就猜得出来。
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto"; import { 事务里读 } from "@/lib/pack-read";
import { 默认币种 } from "@/lib/currency";
import { 包库, type 包库型 } from "@/lib/pack-db";
import type { 谁 } from "@/lib/enterprise/permissions";
import { readSecretStrict } from "@/lib/secret";
import { 看全部 } from "@/lib/team-scope";
import { 算固定 } from "@/packs/finance/lib/commission-db";
import { 全部费用看得到, 我看得到的费用字段集 } from "@/packs/finance/lib/fee-values";
import { 确认汇率门 } from "@/packs/finance/lib/order-fx-db";
import { 没固定的原因 } from "@/packs/finance/lib/settle-unfixed";
import { 每人选口径开着 } from "@/lib/project-core/settle-pick-switch";
import { 回款汇率开着 } from "@/lib/project-core/payment-fx-switch";
import { 确认会固定话, 确认不固定话, 提成设置刚改过话, 汇率刚改过话 } from "@/lib/project-core/settle-words";

export type 确认后提成 = { 会固定: boolean; 话: string; 核对码?: string };
type 看得到集 = ReadonlySet<string> | undefined;

/** 这个人看不到全部费用时，他看得到的那些；看得到全部 / 「每人选结算口径」关着 = undefined。走全局库连接：在事务里用要先算好 */
export const 预告只看得到 = async (me: 谁): Promise<看得到集> => (每人选口径开着() && !(await 全部费用看得到(me)) ? await 我看得到的费用字段集(me) : undefined);

/** 果 = 算固定 的整个结果，只进核对码，不给页面 */
async function 算预告(tx: 包库型<"财务">, projectId: string, 只看得到: 看得到集): Promise<{ 会固定: boolean; 话: string; 果: unknown } | undefined> {
  const p = await 事务里读("财务", "项目", tx).project.findUnique({ where: { id: projectId }, select: { id: true, result: true, ownerId: true, currency: true, settleAmount: true, settleCurrency: true, commissionOfflineSettledAt: true, commissionOfflinePendingAt: true } });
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

const 签 = (me: 谁, projectId: string, 内容: unknown[]): string =>
  createHmac("sha256", createHash("sha256").update(`settle-confirm-preview:${readSecretStrict()}`).digest()).update(JSON.stringify([projectId, me.id, ...内容])).digest("base64url");
const 同串 = (甲: string, 乙: string): boolean => { const a = Buffer.from(甲), b = Buffer.from(乙); return a.length === b.length && timingSafeEqual(a, b); };

/** 确认会锁住的那行汇率签成一段；人民币、没填结算币种、「回款汇率」关着 = 空串（不锁，不用核） */
async function 汇率段(tx: 包库型<"财务">, me: 谁, projectId: string): Promise<string> {
  if (!回款汇率开着()) return "";
  const 币 = (await 事务里读("财务", "项目", tx).project.findUnique({ where: { id: projectId }, select: { settleCurrency: true } }))?.settleCurrency;
  if (!币 || 币 === 默认币种) return "";
  const 行 = await tx.entProjectFx.findUnique({ where: { projectId_currency: { projectId, currency: 币 } }, select: { rate: true } });
  return 签(me, projectId, ["汇率", 币, 行?.rate ?? null]);
}
const 提成段 = (me: 谁, projectId: string, 预: { 会固定: boolean; 话: string; 果: unknown }): string => 签(me, projectId, [预.会固定, 预.话, 预.果]);

/** 交给 结算格of 的取法（同 费用卡取）：只有摆「确认」按钮时才调 */
export const 确认后提成取 = (me: 谁) => async (projectId: string): Promise<确认后提成 | undefined> => {
  const 只看得到 = await 预告只看得到(me);
  const 预 = await 看全部(() => 算预告(包库("财务"), projectId, 只看得到));
  if (!预) return undefined;
  const 提 = 每人选口径开着() ? 提成段(me, projectId, 预) : "", 汇 = await 看全部(() => 汇率段(包库("财务"), me, projectId));
  return { 会固定: 预.会固定, 话: 预.话, ...(提 || 汇 ? { 核对码: 汇 ? `${提}.${汇}` : 提 } : {}) };
};

/**
 * 确认结算在事务里、写库之前调：现在重算一遍，和页面带回的核对码比；回要说的那句，null = 没变。只看得到 = 进事务前用 预告只看得到 算好的。
 * 汇率先比：分档、带上限的公式两段会一起变，说「汇率已变」才说到点上。没带码（旧页面）没法说是哪样变了，说通用那句
 */
export async function 预告变了话(tx: 包库型<"财务">, me: 谁, projectId: string, 只看得到: 看得到集, 码: string): Promise<string | null> {
  const 汇 = await 汇率段(tx, me, projectId);
  if (!码 && !汇 && !每人选口径开着()) return null; // 两样都不用核，和原来一样
  const [提码 = "", 汇码 = ""] = 码.split(".");
  if (!同串(汇, 汇码)) return 码 ? 汇率刚改过话 : 提成设置刚改过话;
  if (!提码 && !每人选口径开着()) return null;
  const 预 = await 算预告(tx, projectId, 只看得到);
  return 预 && 同串(提成段(me, projectId, 预), 提码) ? null : 提成设置刚改过话;
}
