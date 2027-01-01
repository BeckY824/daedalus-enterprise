/**
 * 公海分配的原负责人回避（P-公海-04，T-1063）：操作人不能把自己名下进公海、还在回避期的客户 / 项目分出去（分给谁都一样）。
 * 和 actions/lead-assign-actions.ts 线索公海挡 同一把尺；系统管理员、只读管理员豁免（回避豁免）。只管操作人；接手人是原负责人的，90 天内由冷却拦（E-928，return-cooldown）
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 公海客户放回人们 } from "@/lib/biz-core/owner-log-db";
import { 回避豁免, 冷却客户的 } from "@/lib/biz-core/pool-owner";
import { 原负责人回避 } from "@/lib/project-core/pool-owner";
import { 冷却起点 } from "@/lib/biz-core/pool-cooldown";
import { 读冷却天数 } from "@/lib/biz-core/return-cooldown-setting";
import { 分段查 } from "@/lib/sql-chunk";
import { 回避分配话们 } from "./pool-say";
import { 客户冷却问题 } from "@/lib/biz-core/return-cooldown-db";
import type { 冷却设置 } from "@/lib/biz-core/return-cooldown";
import { 批量冷却拦, type 冷却拦下 } from "./cooldown-blocked";
import type { Prisma } from "@/generated/prisma";
import { 客户显名, 显名列 } from "@/lib/biz-core/customer-title";
import { 号码型名打码 } from "@/lib/pool-phone-mask";
import type { SessionUser } from "@/lib/auth";
import { 忘掉企业版范围 } from "@/lib/biz-core/visibility";

export { 领回避话们, 领回避回执 } from "./pool-say";

/** 这批线索公海项目里要挡的：id → 原因。和 原负责人挡着 同一判法（poolPrevOwnerId 是我、进公海没满 90 天，或客户是我放掉的还在冷却），整批查 */
export async function 回避的公海项目(me: SessionUser, ids: string[]): Promise<Map<string, string>> {
  if (!原负责人回避() || !ids.length || (await 回避豁免(me))) return new Map();
  const 天 = await 读冷却天数();
  const 中 = await 看全部(() => 分段查(ids, (段) => prisma.project.findMany({ where: { id: { in: 段 }, poolPrevOwnerId: me.id, pooledAt: { gte: 冷却起点(undefined, 天) } }, select: { id: true } })));
  const 挡 = [...new Set([...中, ...(await 冷却客户的(me.id, ids))].map((p) => p.id))];
  return 挡.length ? 回避分配话们(挡, me.id) : new Map();
}

/** 这批公海客户里要挡的 */
export async function 回避的公海客户(me: SessionUser, ids: string[]): Promise<Set<string>> {
  if (!原负责人回避() || !ids.length || (await 回避豁免(me))) return new Set();
  return new Set((await 公海客户放回人们(prisma, [me.id], ids)).keys());
}

/** 挡住的客户那一句：不带客户名（回避的人看不到这位客户） */
export const 回避分客户话 = (几位: number) => `${几位 > 1 ? `${几位} 位客户` : "这位客户"}是从你名下进公海的，按规矩回避：请别的管理分配`;

/** 接手人自己放回过（被收回过）、还在冷却的客户：记进 挡（id → 原因），回是否挡住。判定就是 客户冷却问题，和项目那一行同一份；分配是上级操作，经上级 = true */
export async function 记接手冷却(挡: Map<string, string>, id: string, 给: string, 操作人: string, db?: Prisma.TransactionClient, 设置?: 冷却设置): Promise<boolean> {
  const 话 = await 客户冷却问题([id], 给, 操作人, undefined, true, db, 设置);
  if (话) 挡.set(id, 话);
  return !!话;
}

/**
 * 批量分配客户前查接手人冷却（T-1104）：只跳过那几位（挡），别的照分。系统管理员分配照原来的规矩：有一位就整批拒（error），写库时也不另查（挡 不给）
 */
export async function 分配冷却(me: SessionUser, ids: string[], 给: string): Promise<冷却拦下 | { error?: undefined; 挡住?: undefined; 挡?: Map<string, string> }> {
  if (await 回避豁免(me)) return (await 批量冷却拦(ids, 给, me.id, "没分", true)) ?? {};
  const 有 = await 客户冷却问题(ids, 给, me.id, undefined, true);
  const 挡 = new Map<string, string>();
  if (有) for (const id of new Set(ids)) await 记接手冷却(挡, id, 给, me.id);
  return { 挡 };
}

/** 跳过的那几位：逐位写名字（和公海列表同一个叫法，整串是号码的打码）和原因，超过 10 位写「等 n 位」 */
export async function 接手冷却话(挡: ReadonlyMap<string, string> | undefined): Promise<string> {
  if (!挡?.size) return "";
  const 前 = [...挡].slice(0, 10);
  const 名 = new Map((await 看全部(() => 分段查(前.map(([id]) => id), (段) => prisma.customer.findMany({ where: { id: { in: 段 } }, select: 显名列 })))).map((c) => [c.id, 号码型名打码(客户显名(c))]));
  return `没分：${前.map(([id, 话]) => `${名.get(id) ?? "（已删除）"}（${话}）`).join("、")}${挡.size > 10 ? `等 ${挡.size} 位` : ""}`;
}

/** 勾了的里面，没直接分到、却跟着同一客户整包走了的（客户随项目、项目随客户） */
export type 随带分出 = { 客户: string[]; 项目: string[]; 话: string };

/** 事务提交后按实际带走的对一遍回执：这些不能再说成「回避没分」。撤销走 整包 / 公海项目，所以不并进 原负责人 / 分到 */
export function 对随带(勾: { 客户: string[]; 项目: string[] }, 直接: { 客户: string[]; 项目: string[] }, 整包: { 原: { id: string }[]; 公海项目: string[] } | undefined, 带走项目: string[] = []): 随带分出 {
  const 整包客户 = new Set(整包?.原.map((x) => x.id));
  const 带走 = new Set([...带走项目, ...(整包?.公海项目 ?? [])]);
  const 客户 = [...new Set(勾.客户)].filter((x) => 整包客户.has(x) && !直接.客户.includes(x));
  const 项目 = 勾.项目.filter((x) => 带走.has(x) && !直接.项目.includes(x));
  const 话 = [客户.length ? `${客户.length} 位客户随项目一起分出去了` : "", 项目.length ? `${项目.length} 个项目随客户一起分出去了` : ""].filter(Boolean).join("；");
  // 有客户整包出了公海（不论勾的是不是它），回避名单就变了（范围缓存 10 秒）：不清的话紧接着撤销会查不到刚带走的那位，说成接手人在管理范围外
  if (话 || 整包客户.size) 忘掉企业版范围();
  return { 客户, 项目, 话 };
}
