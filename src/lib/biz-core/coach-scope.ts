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
 * 名单（Setting enterprise.coach_scope.map，JSON {教练 userId: [被设的人 userId]}）：开关开着、名单为空 = 空集合（E-1220：没设人的纯教练看不到任何人的客户 / 项目，只剩公海、看板、自己入组的；话术库按它自己的名单走）；兼销售管理等的只剩原范围。
 * 名单里已停用的人照认（他名下的客户 / 项目仍算范围内；要看谁就把谁设进来）。兼了总管理 / 管理员的不收窄（本来就看全部）；
 * 兼销售管理等别的角色的教练 = 那些角色本来能看的 并集 名单里的人（P-教练-25）。
 * 内部教练现有的限制（电话打码、提成藏）不在这里动。只靠设置值，不看日期。
 */
import type { 组织 } from "@/lib/project-core/org-core";
import { 销售角色们 } from "@/lib/role-policy";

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
  org.教练范围 = 开 ? 展开名单部门(org, 解教练范围名单(名单原文)) : undefined;
  return org;
}

/** 名单里「部门」那一项存成 "dept:<部门id>"（和人的 id 同在一个数组里，老数据不受影响） */
export const 部门项前缀 = "dept:";
export const 部门项 = (deptId: string): string => `${部门项前缀}${deptId}`;
export const 是部门项 = (x: string): boolean => x.startsWith(部门项前缀);

/** 有销售角色 = 角色里有销售 / 销售管理（T-0450：教练能带的只有这类人；组织里只有在职的人） */
export const 有销售角色们 = (角色们: readonly string[] | null | undefined): boolean => (角色们 ?? []).some((r) => (销售角色们 as readonly string[]).includes(r));
export const 有销售角色 = (org: 组织, id: string): boolean => 有销售角色们(org.成员.get(id)?.角色们);

/**
 * 能不能新加进教练名单（下拉和服务端共用这一个判断，152）：在职的看现在的角色；已停用的看停用前存着的角色，
 * 停用又没存角色（没有成员行或角色是空的，补不了角色）的放行；停用且存着非销售角色的不行。
 */
export const 能加进教练名单 = (在职: boolean, 角色们: readonly string[] | null | undefined): boolean =>
  有销售角色们(角色们) || (!在职 && !(角色们 ?? []).length);

/** 按展开后算这位教练名单里有几个人：人项照数（含已停用）；部门项数该部门及下级里有销售角色的在职成员（教练自己不算）；已不存在的部门算 0 */
export function 名单展开后人数(
  项们: readonly string[], 教练id: string,
  成员们: readonly { id: string; deptId?: string | null; bizRole: string }[], 部门们: readonly { id: string; parentId?: string | null }[],
): number {
  const 人 = new Set(项们.filter((x) => !是部门项(x) && x !== 教练id));
  for (const x of 项们.filter(是部门项)) {
    const 根 = x.slice(部门项前缀.length);
    if (!部门们.some((d) => d.id === 根)) continue;
    const 下 = new Set([根]);
    for (let 加 = true; 加;) {
      加 = false;
      for (const d of 部门们) if (d.parentId && 下.has(d.parentId) && !下.has(d.id)) { 下.add(d.id); 加 = true; }
    }
    for (const m of 成员们) if (m.deptId && 下.has(m.deptId) && m.id !== 教练id && 有销售角色们(m.bizRole.split(","))) 人.add(m.id);
  }
  return 人.size;
}

/**
 * 读组织时把部门项展开成「该部门及其下级部门里的有销售角色的在职成员」（每次读组织都重算：部门加减人、挪部门立刻跟着变）。
 * 部门不在了的项当没有；教练自己不算；名单里的人（含已停用仍留着的）照认。跨部门自定义分组这次不做。
 */
export function 展开名单部门(org: 组织, 名单: Map<string, string[]>): Map<string, string[]> {
  if (![...名单.values()].some((xs) => xs.some(是部门项))) return 名单;
  const 出 = new Map<string, string[]>();
  for (const [教练, xs] of 名单) {
    const 人们 = new Set(xs.filter((x) => !是部门项(x)));
    for (const x of xs.filter(是部门项)) {
      const 根 = x.slice(部门项前缀.length);
      if (!org.部门.has(根)) continue;
      const 下 = new Set([根]);
      // 逐层往下找子部门（层数有上限，成环也不会死循环）
      for (let 加 = true; 加;) {
        加 = false;
        for (const d of org.部门.values()) if (d.parentId && 下.has(d.parentId) && !下.has(d.id)) { 下.add(d.id); 加 = true; }
      }
      for (const [id, m] of org.成员) if (m.deptId && 下.has(m.deptId) && 有销售角色(org, id)) 人们.add(id);
    }
    人们.delete(教练);
    if (人们.size) 出.set(教练, [...人们]);
  }
  return 出;
}

/**
 * 这个人被收窄到哪些人：null = 不收窄（开关关着、不是教练、兼了总管理 / 管理员）；开着、是教练、没设人 = 空集合（什么人的都看不到）。
 * 判定不看账号角色，只看业务角色（11-01 起的规矩）
 */
export function 教练范围人们(org: 组织 | null | undefined, id: string): ReadonlySet<string> | null {
  // 开关没开（org.教练范围 没填）= 不收窄；开着时没设人的教练 = 空集合（只见公海 / 自己入组的，E-1220 逐条核后改，原来误做成看全部）
  if (!org?.教练范围) return null;
  const 角色 = org.成员.get(id)?.角色们 ?? [];
  if (!角色.includes("coach") || 角色.includes("director") || 角色.includes("admin")) return null;
  return new Set(org.教练范围.get(id) ?? []);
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

/** 这一轮没查过任何数据（打招呼、闲聊）不补注明句：没有数字，不用说「仅限范围内」（R4） */
export const 本轮范围注 = (范围注: string | null, 查过工具数: number): string | null => (查过工具数 > 0 ? 范围注 : null);

/** 回答末尾由代码补注明句（范围注 = AI范围注 的结果；null = 不收窄不补）：回答里已经有「仅限你负责范围内」的不重复补 */
export function 补范围注(text: string, 范围注: string | null): string {
  if (!范围注 || text.includes(AI仅限范围话)) return text;
  return `${text.replace(/\s+$/, "")}\n\n${范围注}`;
}

/** 开着、而且有教练设了人：已结项目要不要去读「结束时的负责人」（没人设名单 = 谁都看不到名单里的，不用读） */
export const 要读已结项转手 = (org: 组织): boolean => !!org.教练范围 && [...org.教练范围.values()].some((l) => l.length > 0);

/** 名单里出现的人（所有教练的并集，已展开部门）：已结项转手只读这些人相关的项目 */
export const 名单里的人们 = (org: 组织): string[] => [...new Set([...(org.教练范围?.values() ?? [])].flat())];

/**
 * 这位收窄中的教练，按名单算看不看得到这个项目：已结束的按结束时的负责人（org.已结项转手，没有记录 = 没转过手 = 现在的负责人），没结束的按现在的负责人。
 * 不收窄的人回 true（调用方先判 教练范围人们 再用）
 */
export function 教练名单内项目(org: 组织 | null | undefined, id: string, p: { id?: string; ownerId: string }): boolean {
  const 带 = 教练范围人们(org, id);
  if (!带) return true;
  const 归 = (p.id ? org?.已结项转手?.get(p.id)?.结束时 : undefined) ?? p.ownerId;
  return 带.has(归);
}

/**
 * 数据层用：这位教练「名单那部分」（只因名单才多出来的人 只）在已结项目上要补 / 要减的项目编号。
 * 加 = 结束时的负责人在 只 里、现在的不在；减 = 现在的负责人在 只 里、结束时的不在。列表、计数、详情（教练名单内项目）同一份来源
 */
export function 教练结项修正(org: 组织, 只: readonly string[], 完整: readonly string[] = 只): { 加: string[]; 减: string[] } {
  // 完整 = 他完整的名单（含名单里本来就在他原范围里的下属）：加看完整（兼销管名单含下属时，下属结束后转走的项目也要补回来），减只看「只」
  const 在 = new Set(只);
  const 全 = new Set(完整);
  const 加: string[] = [];
  const 减: string[] = [];
  for (const [项目, { 现, 结束时 }] of org.已结项转手 ?? []) {
    if (全.has(结束时) && !在.has(现)) 加.push(项目);
    else if (在.has(现) && !全.has(结束时)) 减.push(项目);
  }
  return { 加, 减 };
}
