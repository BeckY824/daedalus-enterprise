import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 本套位置 } from "@/lib/project-core/nodes";
import { 阶段们, 企业版字典, 团队版字典, 归阶段的结局, type 阶段字典 } from "@/lib/project-core/stage-dict";
import { 权限组织 } from "@/lib/enterprise/org";
import { 金额遮角色 } from "./amount-mask";
import { 创建人算市场成员 } from "@/lib/enterprise/creator-market";
import { 字段权限of } from "@/lib/enterprise/field-perm";
import { 展示币种SQL, 展示金额SQL, 订单展示金额, 订单金额列of } from "./order-amount";
import { 多合同开着 } from "@/lib/project-core/contracts-switch";
import { 换合同合计 } from "./contracts-db";

/**
 * 项目 / 新线索列表三列表头排序（1214A-sort2）：进程（阶段先后）、金额、级别。
 * Prisma 的 orderBy 排不了（节点先后要 CASE、展示金额三支取数），所以用一句原生 SQL 取「全部项目按这个序排好的 id」，
 * 再和列表筛选条件（Prisma where）取出的 id 名单取交集、切页（同客户列表「转入时间」那套，query.ts 转入排序ids）：共 2 句查询，和页数无关。
 * 同值一律按 id（升序跟升序、降序跟降序），翻页不重不漏。没值（级别没填）总在最后。
 */
export const 新排序们 = ["node-asc", "node-desc", "amount-asc", "amount-desc", "level-asc", "level-desc"] as const;
export type 新排序 = (typeof 新排序们)[number];
export const 是新排序 = (v: unknown): v is 新排序 => (新排序们 as readonly unknown[]).includes(v);
export const 是金额排序 = (v: unknown): boolean => v === "amount-asc" || v === "amount-desc";

/**
 * 进程先后的 CASE：阶段（线索 < 商机 < 订单）→ 阶段里进行中的节点按字典顺序 → 该阶段的结局（流失 / 丢单 / 交付结清 / 异常）排在这个阶段所有节点之后。
 * 有结局的看结局归哪个阶段（同 阶段进程条件，不看 phase）；库里存着的旧节点名按 改名 对到新名。认不出的排最后。
 */
export function 进程位SQL(字典: 阶段字典): { sql: string; 值: (string | number)[] } {
  const 分支: string[] = [];
  const 值: (string | number)[] = [];
  const 旧名们 = (新: string) => Object.entries(字典.改名).filter(([, v]) => v === 新).map(([k]) => k);
  阶段们.forEach((s, i) => {
    for (const r of 归阶段的结局(字典, s)) { 分支.push("WHEN p.\"result\" = ? THEN ?"); 值.push(r, i * 100 + 50); }
  });
  const 无结局 = 阶段们.flatMap((s, i) => 字典.节点们[s].flatMap((n, j) => [n, ...旧名们(n)].map((名) => ({ s, 名, 位: i * 100 + j }))));
  const 节点分支 = 无结局.map(() => "WHEN p.\"phase\" = ? AND p.\"node\" = ? THEN ?").join(" ");
  for (const x of 无结局) 值.push(x.s, x.名, x.位);
  return { sql: `CASE WHEN p."result" IS NOT NULL THEN CASE ${分支.join(" ")} ELSE 999 END ELSE CASE ${节点分支} ELSE 999 END END`, 值 };
}

/** 进程先后的 JS 版（客户列表「当前节点」排序用，和 进程位SQL 一一对应，tests 逐格对拍）：认不出 = 999 */
export function 进程位of(p: { phase: string; node: string; result: string | null }, 字典: 阶段字典): number {
  if (p.result != null) {
    const r = 本套位置(p, 字典).result;
    const i = 阶段们.findIndex((s) => 归阶段的结局(字典, s).includes(p.result!) || (r != null && 归阶段的结局(字典, s).includes(r)));
    return i < 0 ? 999 : i * 100 + 50;
  }
  const i = 阶段们.findIndex((s) => s === p.phase);
  if (i < 0) return 999;
  const j = 字典.节点们[阶段们[i]].indexOf(本套位置(p, 字典).node);
  return j < 0 ? 999 : i * 100 + j;
}

/** 级别：D < C < B < A < S（星数少到多）；没填 / 认不出 = NULL，排最后 */
const 级别位SQL = `CASE p."level" WHEN 'D' THEN 0 WHEN 'C' THEN 1 WHEN 'B' THEN 2 WHEN 'A' THEN 3 WHEN 'S' THEN 4 ELSE NULL END`;

/** 整条 ORDER BY（含值）：测试也用它看句子 */
export function 排序句(排: 新排序, 企: boolean, 结算开: boolean): { 句: string; 值: (string | number)[] } {
  const 向 = 排.endsWith("-asc") ? "ASC" : "DESC";
  if (排.startsWith("node-")) {
    const { sql, 值 } = 进程位SQL(企 ? 企业版字典 : 团队版字典);
    return { 句: `ORDER BY ${sql} ${向}, p.id ${向}`, 值 };
  }
  if (排.startsWith("level-")) return { 句: `ORDER BY (${级别位SQL}) IS NULL ASC, ${级别位SQL} ${向}, p.id ${向}`, 值: [] };
  // 金额：先按币种（固定字母序，不随方向）、再按数
  return { 句: `ORDER BY ${展示币种SQL(结算开)} ASC, ${展示金额SQL(结算开)} ${向}, p.id ${向}`, 值: [] };
}

/** 全部项目按新排序排好的 id（后筛那条路也用：候选在内存里按它的先后重排） */
export async function 新排序全序ids(排: 新排序, 企: boolean, 结算开: boolean): Promise<string[]> {
  if (是金额排序(排) && 多合同开着()) return 合计金额全序ids(排, 结算开);
  const { 句, 值 } = 排序句(排, 企, 结算开);
  return (await prisma.$queryRawUnsafe<{ id: string }[]>(`SELECT p.id AS id FROM "Project" p WHERE p."deletedAt" IS NULL ${句}`, ...值)).map((r) => r.id);
}

/**
 * 多合同开着时的金额排序：项目上那一格不是合同合计，SQL 排不准，取全部未删项目算金额的几列、过 换合同合计（分段查合同）在内存里排。
 * 次序同 排序句：币种字母序（按字节比，不随方向）→ 金额 → id（后两样随方向）。别的币种不参与
 */
async function 合计金额全序ids(排: 新排序, 结算开: boolean): Promise<string[]> {
  const 向 = 排.endsWith("-asc") ? 1 : -1;
  const 行 = await prisma.project.findMany({ where: { deletedAt: null }, select: { id: true, ...订单金额列of(结算开) } });
  const 比 = <T extends string | number>(a: T, b: T) => (a < b ? -1 : a > b ? 1 : 0);
  return (await 换合同合计(行))
    .map((p) => ({ id: p.id, ...订单展示金额(p, 结算开) }))
    .sort((a, b) => 比(a.币种, b.币种) || 向 * (比(a.数, b.数) || 比(a.id, b.id)))
    .map((x) => x.id);
}

/** 后筛那条路（3 天内回公海、收回次数）：候选已在内存里，库里 orderBy 排不了进程 / 金额 / 级别，按「全部项目按这个序的 id」重排；不在名单里的（不会有）排最后 */
export async function 按新排序重排<T extends { id: string }>(行们: readonly T[], 排: 新排序, 企: boolean, 结算开: boolean): Promise<T[]> {
  const 位 = new Map((await 新排序全序ids(排, 企, 结算开)).map((id, i) => [id, i]));
  return 行们.map((r) => ({ r, 位: 位.get(r.id) ?? 1e15 })).sort((a, b) => a.位 - b.位).map((x) => x.r);
}

/** 按新排序取这一页的 id：全部项目排好的 id ∩ 筛选结果，再切页 */
export async function 新排序页ids(where: Prisma.ProjectWhereInput, 排: 新排序, 企: boolean, 结算开: boolean, 页: number, 每页: number): Promise<string[]> {
  const [排好, 名单] = await Promise.all([
    新排序全序ids(排, 企, 结算开),
    prisma.project.findMany({ where, select: { id: true } }),
  ]);
  const 要 = new Set(名单.map((r) => r.id));
  const 出: string[] = [];
  for (const id of 排好) if (要.delete(id)) 出.push(id);
  return 出.slice((页 - 1) * 每页, 页 * 每页);
}

/**
 * 金额排序闸（T-0158 + 1214A-sort2）：金额对这个人是「藏」，或这个人的部分行金额被遮（创建人只读、公海里的、下级建的：
 * 市场管理 / 渠道运营 / 市场成员创建人）= 一律不能按金额排——按行遮的人，排序顺序会把被遮行的大小泄出来。
 */
export async function 金额能按列排(userId: string): Promise<boolean> {
  if ((await 字段权限of(userId))("商机金额") === "藏") return false;
  const org = await 权限组织();
  return !金额遮角色(org, userId) && !创建人算市场成员(org, userId);
}
