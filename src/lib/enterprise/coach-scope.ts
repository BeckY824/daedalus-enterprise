/**
 * 教练范围收窄（二阶段 6.3，E-1211「04 教练收窄按 B」、E-1220）：系统管理员给每位销售教练设「带哪些人」，
 * 设了名单的教练，平时能看的客户、项目、线索、沟通、录音、搜索、首页 AI 等只剩名单里的人负责的（加公海）。
 *
 * 全部判断集中在这个文件（纯函数，不碰库），visibility.ts 的范围、permissions.ts 的详情判定、coach-desk 的「我带的人」都只问这里，不在每页另写。
 * 口径（Even 原话，E-1220）：
 *   - 只认「他现在的负责人」：不含下属、不含组员、不含历史；客户 / 项目转给别人后按新负责人算；已结束的按结束时的负责人算；
 *   - 名单点进去不在范围的项目：提示「不在你负责的范围」，不做两套数；AI 汇总问句也收窄，回答里注明「仅限你负责范围内」；
 *   - 不收：公海、统计看板（board-member.ts 复盘负责人of 不动）、渠道看板、话术库。
 * 总开关（Setting enterprise.coach_scope.on，只有存了 true 才算开）默认关；关着时本文件所有判断回「不收窄」，和没有这个功能时逐处一致。
 * 名单（Setting enterprise.coach_scope.map，JSON {教练 userId: [被设的人 userId]}）：名单为空 = 不收窄（保持现状看全部；Even 没说空名单怎么算，已列成要问的）。
 * 名单里已停用的人照认（他名下的客户 / 项目仍算范围内；要看谁就把谁设进来）。兼了总管理 / 管理员的不收窄（本来就看全部）；
 * 兼销售管理等别的角色的教练 = 那些角色本来能看的 并集 名单里的人（P-教练-25）。
 * 内部教练现有的限制（电话打码、提成藏）不在这里动。只靠设置值，不看日期。
 */
import type { 组织 } from "./org-core";

/** 总开关存的 Setting 键 */
export const 教练范围开关key = "enterprise.coach_scope.on";
/** 名单存的 Setting 键（JSON 对象 {教练 userId: userId[]}） */
export const 教练范围名单key = "enterprise.coach_scope.map";

/** 提示语：详情 / 直链点进范围外的人 */
export const 不在负责范围话 = "不在你负责的范围";
/** AI 汇总问句收窄后回答里注明的那句 */
export const AI仅限范围话 = "仅限你负责范围内";

/** 名单原文 → {教练: 被设的人们}：解不开当空；每项去空、去重、去掉教练自己 */
export function 解教练范围名单(v: string | null | undefined): Map<string, string[]> {
  const 出 = new Map<string, string[]>();
  if (!v) return 出;
  let 解: unknown;
  try {
    解 = JSON.parse(v);
  } catch {
    return 出;
  }
  if (!解 || typeof 解 !== "object" || Array.isArray(解)) return 出;
  for (const [教练, 们] of Object.entries(解 as Record<string, unknown>)) {
    if (!Array.isArray(们)) continue;
    const 去重 = [...new Set(们.filter((x): x is string => typeof x === "string").map((x) => x.trim()).filter((x) => x && x !== 教练))];
    if (去重.length) 出.set(教练, 去重);
  }
  return 出;
}

/** 读完 Setting 后把名单补到组织上（org.ts 读组织、visibility.ts 算原 共用）：开关没开 = 不填 = 全部判断回不收窄 */
export function 填教练范围(org: 组织, 开: boolean, 名单原文: string | null | undefined): 组织 {
  org.教练范围 = 开 ? 解教练范围名单(名单原文) : undefined;
  return org;
}

/**
 * 这个人被收窄到哪些人：null = 不收窄（开关关着、不是教练、兼了总管理 / 管理员、没设名单）。
 * 判定不看账号角色，只看业务角色（11-01 起的规矩）
 */
export function 教练范围人们(org: 组织 | null | undefined, id: string): ReadonlySet<string> | null {
  const 名单 = org?.教练范围?.get(id);
  if (!名单?.length) return null;
  const 角色 = org?.成员.get(id)?.角色们 ?? [];
  if (!角色.includes("coach") || 角色.includes("director") || 角色.includes("admin")) return null;
  return new Set(名单);
}

/** 这位教练是不是在收窄中 */
export const 教练收窄中 = (org: 组织 | null | undefined, id: string): boolean => 教练范围人们(org, id) !== null;

/** 名下负责人是 ownerId 的客户 / 项目，这位教练看不看得到（不收窄的人一律 true）。自己负责的、公海的不在这里判（调用方先判） */
export function 教练看得到负责人(org: 组织 | null | undefined, id: string, ownerId: string | null | undefined): boolean {
  const 带 = 教练范围人们(org, id);
  if (!带) return true;
  return !!ownerId && (ownerId === id || 带.has(ownerId));
}

/** 首页 AI 回答里的注明句：收窄中的教练才有 */
export function AI范围注(org: 组织 | null | undefined, id: string): string | null {
  return 教练收窄中(org, id) ? `（${AI仅限范围话}）` : null;
}
