/**
 * 只负责项目的人看客户（用户 11-12 定，客户方已同意；机制总表 P-看-10 / P-看-13 的放宽）。
 *
 * 「乙」= 项目负责人是本人、项目不在公海，而项目所属客户他按现有规则看不到（不是负责人、不是上级、不是组员……）。
 * 企业版且项目模式开着才有。这位客户进乙的看板，乙点进 /customers/<id> 是受限详情（customers/[id]/restricted.ts）。
 *
 * 不扩大限定层（lib/team-scope.ts 一行不动）：这里是一份独立的「仅项目」集合，只在看板、受限详情、路由处显式并入；
 * 导出、全局搜索、页签计数、批量、/contacts、AI 查询照旧走限定层，自然不带这类客户。
 * 绕开限定层读的地方一律写明 select 白名单。
 */
import type { Prisma } from "@/generated/prisma";
import { 搜索词 } from "@/lib/biz-core/search-keyword";
import type { 客户条件 } from "@/lib/enterprise/customer-list-query";

/**
 * 客户条件每个键对「仅项目」行的口径：认 = 按安全的写法翻过来；挡 = 有值时这类行整个不参与（防拿筛选反推）。
 * 写成 Record<keyof 客户条件>：客户条件新加一个键不在这里登记，tsc 就过不了（测试另有一份名单对拍）
 */
export const 仅项目筛选口径: Record<keyof Required<客户条件>, "认" | "挡"> = {
  keyword: "认",
  customerType: "认",
  pool: "认",
  grade: "挡",
  followStatus: "挡",
  decisionStatus: "挡",
  custStatus: "挡",
  archiveTier: "挡",
  salesOwnerId: "挡",
  channelOwnerId: "挡",
  createdWithin: "挡",
  directOf: "挡",
  batch: "挡",
  country: "挡",
  source: "挡",
  level: "挡",
  channelId: "挡",
  createdFrom: "挡",
  createdTo: "挡",
  phone: "挡",
  xf: "挡",
  // 阶段 / 进程：客户页按「名下有我能看的项目在这一步」筛，这里不另写一份，保守起见整个不参与
  phase: "挡",
  node: "挡",
  triState: "挡",
  recycleWithin: "挡",
  // 「名称待补」（T-1457）：首页的数只算本人名下，仅项目那批是别人名下的，挡
  namePending: "挡",
  // 超过 N 天没跟进（1I）：拿跟进时间筛，能反推客户被跟进的节奏，挡
  idleDays: "挡",
  // 「范围」（客户 11-18 第 12 题）：只看我是谁，反推不出客户的东西。我负责的 / 我可见的照常带上自己负责的项目；我参与的（项目组员）不含它（见 仅项目安全条件）
  scope: "认",
  // 星标（T-0553）：只看点亮的 = 别的筛选，挡；点亮的排前只换次序，这一小块本来就单独摆，认
  star: "挡",
  starTop: "认",
};

/** 客户页的排序里，不按这几种排就安全（金额、级别、创建时间、最近跟进都能拿来反推） */
const 安全排序 = new Set([""]);

/**
 * 「仅项目」客户在客户页 / 看板上参与筛选时的条件（白名单）：只认关键词（只比客户名、简称、公司）、客户类型、「客户」页签。
 * 任何别的筛选有值，或按金额 / 级别 / 创建时间排，给 null = 这类行不参与（不然输个号码、选个级别，看卡留不留就试得出来）。
 * 什么都没筛 = {}（不收窄）
 */
export function 仅项目安全条件(sp: 客户条件 & { sort?: string | null }): Prisma.CustomerWhereInput | null {
  if (sp.sort != null && !安全排序.has(String(sp.sort))) return null;
  for (const [键, 口径] of Object.entries(仅项目筛选口径) as [keyof 客户条件, "认" | "挡"][]) {
    if (口径 === "挡" && 有值(sp[键])) return null;
  }
  // 地址栏手改的、没登记的键：有值一律不参与
  for (const [键, v] of Object.entries(sp)) {
    if (键 === "sort" || 键 in 仅项目筛选口径) continue;
    if (有值(v)) return null;
  }
  // 「公海」页签：这类客户不在公海
  if (sp.pool === "1") return null;
  // 「我参与的」= 我是组员的项目；仅项目是我当负责人的项目，不算参与
  if (sp.scope === "joined") return null;
  if (有值(sp.pool) && typeof sp.pool !== "string") return null;
  const 且: Prisma.CustomerWhereInput[] = [];
  if (有值(sp.keyword)) {
    if (typeof sp.keyword !== "string") return null;
    const 词 = 搜索词(sp.keyword);
    if (词) 且.push({ OR: [{ name: { contains: 词 } }, { shortName: { contains: 词 } }, { school: { contains: 词 } }] });
  }
  if (有值(sp.customerType)) {
    if (typeof sp.customerType !== "string") return null;
    且.push({ customerType: sp.customerType });
  }
  return 且.length ? { AND: 且 } : {};
}

function 有值(v: unknown): boolean {
  if (v == null) return false;
  if (typeof v === "string") return v.trim() !== "";
  if (Array.isArray(v)) return v.length > 0;
  return true;
}
