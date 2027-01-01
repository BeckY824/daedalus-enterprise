/**
 * T-0528 首页 AI 里「人员 / 部门类」查询对设了名单的销售教练收窄（E-1361、E-1381）。
 *
 * 名单的判定不另写，全用 coach-scope.ts 的 教练范围人们（含名单里的「部门项」已展开）；这里只管 AI 查询怎么用它：
 *  - 同事、组织成员两张表、list_users、find_person 的同事一栏：只给 名单里的人 + 教练自己，名单外的人不出姓名；
 *  - 组织成员表按「部门」筛：部门含下级（原来只认直属，事业部下面还有小组时答 0）；T-0530 起所有角色都含下级；
 *  - 组织成员表按「业务角色」筛：库里存的是 "coach,sales_mgr" 这样的英文串，模型传「销售管理」或 sales_mgr 用「等于」对不上，
 *    改成按角色词整词匹配（中文名、英文键都认）；T-0530 起所有角色都这样，可见范围不变。
 * 纯函数（不碰库），调用方先取好组织。
 */
import type { 组织 } from "@/lib/project-core/org-core";
import { 权限组织 } from "@/lib/biz-core/org";
import { 分片 } from "@/lib/sql-chunk";
import { 教练范围人们 } from "@/lib/biz-core/coach-scope";
import { 角色名 } from "@/lib/role-policy";
import { 日志范围of } from "../enterprise/log-scope";
import type { 条件, 查询规格 } from "./query";

/**
 * 收窄中的教练能看到哪些人（名单里的人 + 自己）；null = 不收窄。
 * 只对纯教练收窄：角色里除 coach 还有别的角色（如 coach,sales_mgr）= 并集（P-判定-01、P-教练-25），人员类查询不收窄。
 */
export function 教练可见人们(org: 组织 | null | undefined, id: string): string[] | null {
  if ((org?.成员.get(id)?.角色们 ?? []).some((r) => r !== "coach")) return null;
  const 带 = 教练范围人们(org, id);
  return 带 ? [...new Set([...带, id])] : null;
}

/**
 * T-0618：销售管理在 AI 成员名册里能看到谁 = 本人 + 下属（实线 + 虚线；不含下级部门里没写直属上级的人，没填上级的不算下属），
 * 算法就是操作日志范围的那一份（log-scope.ts 日志范围of → 复盘负责人of，不另写一套）。null = 不收窄。
 * 取宽（P-判定-01 并集）：角色里除了 销售管理 / 销售 还有别的（总管理 / 条线总管理 / 管理员 / 销售教练 / 市场管理 / 渠道运营 / 项目组员）的人不收窄，
 * 系统管理员、条线总管理、只读管理员照旧全组织；没有销售管理的（纯销售、市场…）现状不变。
 */
export function 销售管理可见人们(org: 组织 | null | undefined, id: string): string[] | null {
  const 们 = org?.成员.get(id)?.角色们 ?? [];
  if (!org || !们.includes("sales_mgr") || 们.some((r) => r !== "sales_mgr" && r !== "sales")) return null;
  const 范围 = 日志范围of({ id }, org, false);
  return 范围 && !范围.全部 ? 范围.人们 : null;
}

/** 首页 AI 成员名册对这个人收窄到哪些人：收窄中的教练（T-0528）或销售管理（T-0618）；null = 不收窄 */
export function 名册可见人们(org: 组织 | null | undefined, id: string): string[] | null {
  return 教练可见人们(org, id) ?? 销售管理可见人们(org, id);
}

/**
 * 名册范围话：收窄中的人问人员类工具时，结果里要带一句范围（销售管理只有本人 + 下属，模型容易答成「公司有 N 个」）。
 * 销售管理 / 收窄中的教练才有，总管等不收窄的 null（不带）。
 */
export function 名册范围话(org: 组织 | null | undefined, id: string): string | null {
  const 销 = 销售管理可见人们(org, id);
  if (销) return `范围：你本人 + 你的下属（实线 / 虚线），不是全公司；回答时说「你的下属范围内」，不要说成公司总数`;
  const 教 = 教练可见人们(org, id);
  return 教 ? "范围：你名单里的人 + 你自己，不是全公司；回答时说「你名单范围内」，不要说成公司总数" : null;
}

/** 这几个部门及其所有下级部门的 id（成环也不会死循环） */
export function 部门含下级(org: 组织 | null, 根们: readonly string[]): string[] {
  if (!org) return [...根们];
  const 下 = new Set(根们);
  for (let 加 = true; 加;) {
    加 = false;
    for (const d of org.部门.values()) if (d.parentId && 下.has(d.parentId) && !下.has(d.id)) { 下.add(d.id); 加 = true; }
  }
  return [...下];
}

/** 某列在这批 id 里：过 999 个也不会报 P2029（分段 OR） */
function 按ids(列: string, ids: readonly string[]): Record<string, unknown> {
  const 或: Record<string, unknown>[] = [];
  for (const 段 of 分片(ids)) 或.push({ [列]: { in: 段 } });
  // 空「或」套进 AND 会被 Prisma 丢掉、变成不限（T-1062）；组织成员没有 id 列，按本列给空名单
  return 或.length ? { OR: 或 } : { [列]: { in: [] } };
}

/** 同事表 / 组织成员表上叠的条件；别的表 null */
export function 人员收窄where(表: string, 可见: readonly string[]): Record<string, unknown> | null {
  const 列 = 表 === "同事" ? "id" : 表 === "组织成员" ? "userId" : null;
  return 列 ? 按ids(列, 可见) : null;
}

const 角色别名: Record<string, string> = { 销售负责人: "sales_mgr", 销售主管: "sales_mgr", 销售经理: "sales_mgr", 销售: "sales" };
const 认角色 = (v: string): string | null => {
  const s = v.trim();
  if (s in 角色名) return s;
  const 中 = Object.entries(角色名).find(([, n]) => n === s)?.[0];
  return 中 ?? 角色别名[s] ?? null;
};
/** 业务角色列是逗号串：整词匹配某个角色 */
const 含角色 = (k: string) => ({ OR: [{ bizRole: k }, { bizRole: { startsWith: `${k},` } }, { bizRole: { endsWith: `,${k}` } }, { bizRole: { contains: `,${k},` } }] });

/**
 * 把「组织成员」表上对业务角色的 等于 / 属于 / 不等于 / 包含 条件（T-0617：包含也整词，「包含 sales」不命中 sales_mgr）拆出来改成整词匹配：返回去掉这些条件后的规格 + 要叠的 where。
 * 值里有认不出的角色词就整条原样留着（走原来的写法，不瞎猜）。
 */
export function 拆角色条件(规格: 查询规格): { 规格: 查询规格; 叠: Record<string, unknown>[] } {
  if (规格.表 !== "组织成员") return { 规格, 叠: [] };
  const 叠: Record<string, unknown>[] = [];
  const 留: 条件[] = [];
  for (const c of 规格.条件) {
    if (c.字段 !== "业务角色" || !["等于", "属于", "不等于", "包含"].includes(c.运算) || c.值 == null) { 留.push(c); continue; }
    const 键们 = (Array.isArray(c.值) ? c.值 : [String(c.值)]).map((v) => 认角色(String(v)));
    if (键们.some((k) => !k)) { 留.push(c); continue; }
    const 中 = { OR: (键们 as string[]).map(含角色) };
    叠.push(c.运算 === "不等于" ? { NOT: 中 } : 中);
  }
  return { 规格: { ...规格, 条件: 留 }, 叠 };
}

/**
 * query_records 入口一次算好：改写后的规格 + 要叠的 where + 可见人们（收窄中的教练 / 销售管理才有，其余 undefined）。
 * T-0530：业务角色整词匹配对所有角色生效（组织成员表）；可见范围仍只对收窄中的教练收窄，别的角色可见范围不变。
 */
export async function 教练查询收窄(id: string, 规格: 查询规格, 含停用 = false): Promise<{ 规格: 查询规格; 叠: Record<string, unknown>[]; 可见?: string[]; 范围?: string }> {
  const org = await 权限组织();
  const 可见 = 名册可见人们(org, id);
  const 收 = 可见 ? 人员收窄where(规格.表, 可见) : null;
  // 组织成员 / 同事表默认只数在职的人（org.成员 只含在职，停用的人组织行还在）；问停用 / 离职才带 含停用: true 放开
  const 在职 = 规格.表 === "组织成员" && !含停用 && org ? 按ids("userId", [...org.成员.keys()]) : null;
  // 同事表同样默认只数在职（active:true）；含停用 为真、或条件里自己写了「在职」字段时不叠
  const 写了在职 = 规格.条件.some((c) => ["在职", "是否在职", "active"].includes(String(c.字段).trim()));
  const 同事在职 = 规格.表 === "同事" && !含停用 && !写了在职 ? { active: true } : null;
  const 拆 = 拆角色条件(规格);
  const 话 = 规格.表 === "同事" || 规格.表 === "组织成员" ? 名册范围话(org, id) : null;
  return { 规格: 拆.规格, 叠: [...(收 ? [收] : []), ...(在职 ? [在职] : []), ...(同事在职 ? [同事在职] : []), ...拆.叠], 可见: 可见 ?? undefined, 范围: 话 ?? undefined };
}

/** list_users 用：收窄中的教练只列名单里的人 + 自己；别的人给空对象（展开进 where） */
export async function 教练用户where(id: string, 仅教练 = false): Promise<Record<string, unknown>> {
  const org = await 权限组织();
  const 可见 = 仅教练 ? 教练可见人们(org, id) : 名册可见人们(org, id);
  return 可见 ? 按ids("id", 可见) : {};
}

/** 组织成员表按部门名查人：部门含下级（T-0530 起所有角色；非组织成员表原样） */
export async function 部门含下级们(组织成员表: boolean, ids: string[]): Promise<string[]> {
  return 组织成员表 ? 部门含下级(await 权限组织(), ids) : ids;
}

/** 组织成员表「直属上级 / 虚线上级」两列：收窄中的教练只在上级是名单内的人（或自己）时显示姓名，否则「—」 */
export function 上级名遮(列: string, 原名: string, 上级id: string, 可见: readonly string[] | undefined): string {
  if (!可见 || (列 !== "managerId" && 列 !== "dottedManagerId")) return 原名;
  return 可见.includes(上级id) ? 原名 : 上级id ? "（不在你能看的范围）" : "—";
}

/** T-0617：企业版里给模型看的「角色」= 业务角色中文名（销售管理、销售成员…），不给账号权限档；没设业务角色 = 「未设置」 */
export function 业务角色名们(org: 组织 | null | undefined, id: string): string {
  const 们 = org?.成员.get(id)?.角色们 ?? [];
  return 们.length ? 们.map((r) => 角色名[r] ?? r).join("、") : "未设置";
}

/** list_users 的工具说明：企业版才带「数人数改用组织成员表」那句 */
export function list_users说明(企: boolean): string {
  return "列这个工作区里的人：姓名、岗位、" + (企 ? "业务角色" : "角色") + "、手上你看得到的客户数、负责几个渠道（客户数只算你看得到的，0 不等于名下没有客户，不要说成「名下没有客户」）。问「团队里有哪些人」「谁是渠道负责人」用它；"
    + (企 ? "数「销售 / 销售管理有几个人」改用 query_records 的「组织成员」表按业务角色计数（默认只数在职；问停用 / 离职的人加 含停用: true），不要数这里的行数；" : "")
    + "按姓名问（给 keyword）连已停用的人也会列出：状态写「已停用（已离职…）」= 这位同事已离职，不是查不到，他名下的历史记录仍可查，照说「已离职、历史仍可查」；最多 50 行。";
}

/** 成员状态字：停用 = 已离职（账号停用，历史仍在），别让模型说成「查不到」 */
export const 成员状态字 = (active: boolean): string => (active ? "在职" : "已停用（已离职，其名下历史记录仍可查，不是查不到）");
/** list_users 摘要里补一句已离职的人数；没有返回空串 */
export const 离职摘要话 = (rows: { active: boolean }[]): string => { const n = rows.filter((u) => !u.active).length; return n ? `（其中 ${n} 人已离职，历史仍可查）` : ""; };

/** 人名换 id 查不到：收窄中的人说「你能看的同事里没有」（范围外的人不能靠找不找得到试出来） */
export function 查无此同事(名: string, 收窄: boolean): { summary: string; data: { error: string } } {
  return 收窄
    ? { summary: `你能看的同事里没有叫${名}的`, data: { error: `你能看的同事里没有叫「${名}」的。换个写法，或先用 query_records 查「同事」表看你能看的人。` } }
    : { summary: `没有叫${名}的同事`, data: { error: `没有叫「${名}」的同事。换个写法，或先用 query_records 查「同事」表看全名。` } };
}
