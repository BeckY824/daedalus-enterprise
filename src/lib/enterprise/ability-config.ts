/**
 * 五项能力评估的「维度 + 权重」配置（P2 6.1，12-03）。
 * 业务负责人 12-03 回 E-779 第 5 条：维度名和权重她还要至少一周，这一周先按五项各 20% 把流程跑通，定了一调就生效。
 *
 * - 存：Setting 表 key `ability.weights.v1`，值 { 版本, 权重: [5 个整数] }；不加迁移
 * - 读：校验（5 项、非负整数、总和 100）；不合法回默认并记一条错误（console.error），不抛
 * - 版本：每改一次 +1；默认（没存过）= 0。得分表以后按版本记「当时用的哪套权重」
 * - 维度名：占位「维度一…维度五」，待业务给名（给了以后改 维度名们 这一处）
 * - 谁能改：能改后台设置（系统管理员，切换视图时只读）；每次改写一条审计（前后权重、版本）
 * - 不是 research/score.ts 的客户相关性权重，也不是 capability*.ts 的授权开关
 */
import { recordAudit, type Actor } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { getSetting, invalidateSettingsCache } from "@/lib/settings";
import { 企业版 } from "./switch";
import { 权限组织 } from "./org";
import { 能改后台设置 } from "./permissions";
import { 正在切换视图 } from "./view-as";

export const 能力权重键 = "ability.weights.v1";
/** 占位名，待业务给名 */
export const 维度名们 = ["维度一", "维度二", "维度三", "维度四", "维度五"] as const;
export const 默认权重: readonly number[] = [20, 20, 20, 20, 20];
export const 权重总和 = 100;

export type 能力权重 = { 版本: number; 权重: number[] };

/** 5 项、非负整数、总和 100；不合格回 null */
export function 规整权重(x: unknown): number[] | null {
  if (!Array.isArray(x) || x.length !== 维度名们.length) return null;
  if (!x.every((n) => typeof n === "number" && Number.isInteger(n) && n >= 0)) return null;
  return (x as number[]).reduce((a, b) => a + b, 0) === 权重总和 ? [...(x as number[])] : null;
}

const 默认值 = (): 能力权重 => ({ 版本: 0, 权重: [...默认权重] });

/** 读：没存过 = 默认；存了但不合法 = 默认 + 记错误 */
export async function 读能力权重(): Promise<能力权重> {
  return 解读(await getSetting<unknown>(能力权重键));
}

function 解读(存: unknown): 能力权重 {
  if (存 == null) return 默认值();
  const o = 存 as { 版本?: unknown; 权重?: unknown };
  const 权重 = typeof 存 === "object" ? 规整权重(o.权重) : null;
  if (!权重 || typeof o.版本 !== "number" || !Number.isInteger(o.版本) || o.版本 < 0) {
    console.error(`[能力评估] ${能力权重键} 存的值不合法，已按默认各 20% 用`);
    return 默认值();
  }
  return { 版本: o.版本, 权重 };
}

type 人 = Actor & { role: string };
/** 只读原因：视图 = 正在切换视图（本来有权改）；权限 = 不是系统管理员 */
export type 能力权重概况 = { 能改: boolean; 维度: string[]; 当前: 能力权重; 只读原因?: "视图" | "权限" };
type 结果 = { ok: true; 概况: 能力权重概况 } | { ok: false; error: string };

async function 能改(me: 人): Promise<boolean> {
  return 能改后台设置(me, await 权限组织()) && !(await 正在切换视图());
}

async function 概况of(me: 人): Promise<能力权重概况> {
  const 有权 = 能改后台设置(me, await 权限组织());
  const 视图中 = 有权 && (await 正在切换视图());
  return { 能改: 有权 && !视图中, 维度: [...维度名们], 当前: await 读能力权重(), ...(有权 && !视图中 ? {} : { 只读原因: 视图中 ? ("视图" as const) : ("权限" as const) }) };
}

/** 看：企业版任何登录成员都能看（别人只读）；不是企业版回 null */
export async function 读能力权重概况(me: 人): Promise<能力权重概况 | null> {
  if (!企业版()) return null;
  return 概况of(me);
}

/** 改：只有系统管理员；不合法拒；没变化不加版本、不留痕；变了版本 +1 并写一条审计（前后权重、版本） */
export async function 设能力权重(me: 人, 交来: unknown): Promise<结果> {
  if (!企业版()) return { ok: false, error: "只有企业版能用" };
  if (!(await 能改(me))) {
    const 有权 = 能改后台设置(me, await 权限组织());
    return { ok: false, error: 有权 ? "切换视图中不能改" : "只有系统管理员能改" };
  }
  const 新 = 规整权重(交来);
  if (!新) return { ok: false, error: `五项要都是 0 以上的整数，加起来等于 ${权重总和}` };
  // 直接读库里的原文（不走缓存），写时带着原文比对：别人刚改过就写不进去，不会出两个「第 N 版」
  const 原文 = (await prisma.setting.findUnique({ where: { key: 能力权重键 } }))?.value ?? null;
  let 旧: 能力权重;
  try {
    旧 = 解读(原文 == null ? null : JSON.parse(原文));
  } catch {
    旧 = 解读("坏");
  }
  if (旧.权重.every((n, i) => n === 新[i])) return { ok: true, 概况: await 概况of(me) };
  const 版本 = 旧.版本 + 1;
  const 新文 = JSON.stringify({ 版本, 权重: 新 });
  const 写成 = 原文 == null
    ? await prisma.setting.create({ data: { key: 能力权重键, value: 新文 } }).then(() => true, (e: { code?: string }) => { if (e?.code === "P2002") return false; throw e; }) // 只认撞主键＝别人刚存；锁超时等库错误照常抛
    : (await prisma.setting.updateMany({ where: { key: 能力权重键, value: 原文 }, data: { value: 新文 } })).count === 1;
  invalidateSettingsCache();
  if (!写成) return { ok: false, error: "别人刚改过，请刷新页面再改" };
  await recordAudit({
    user: me, action: "update", entity: "Setting", entityId: 能力权重键,
    summary: `能力评估权重改了（第 ${版本} 版）：${旧.权重.join("/")} → ${新.join("/")}`,
    detail: { 前: 旧, 后: { 版本, 权重: 新 }, 维度: 维度名们 },
  });
  return { ok: true, 概况: await 概况of(me) };
}
