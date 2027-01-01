/** 数据范围层（lib/enterprise/visibility.ts）用的两种「几乎什么都看不到」和认岗位账号（T-1056） */
import type { 限定 } from "@/lib/team-scope";
import type { 组织 } from "@/lib/project-core/org-core";
import { 填指定人 } from "@/lib/enterprise/finance-people-fill";
import { 财务板块库里开着 } from "@/lib/project-core/finance-board/switch";

export { 指定人键 } from "@/lib/enterprise/finance-people-core";

/** 没认出人：只看公海（谁的 id 都不会是这个） */
export const 只看公海: 限定 = { 我: ["__无"], 互看: false, 别人的: new Set() };
/** 岗位账号（T-1056）：第二道拦。客户、项目、公海、沟通、线索一条不给，写也拒；第一道在 lib/auth.ts，漏了哪个入口这里还是空 */
// 公海回避的名单写 null（本来表示「名单过上限」）：公海总数、公海跟进数、关键词快路这些裸 SQL 见了就改走限定层，全空才挡得住
export const 岗位账号空: 限定 = { ...只看公海, 全空: true, 只读: "这个账号只能办发货待办", 公海回避: { 本人: "__无", 客户: null, 项目: null } };

/** 先把指定人名单填进组织，再判这个人是不是岗位账号（开关直接读库现判） */
export async function 认岗位账号(org: 组织, id: string, db: Parameters<typeof 财务板块库里开着>[0], 名单原文: string | undefined): Promise<boolean> {
  填指定人(org, 名单原文);
  return !!org.岗位账号?.has(id) && (await 财务板块库里开着(db));
}

/** 统一公海页对岗位账号的回答：总数、各组数是裸 SQL、不过限定层，整页直接给空。认的是 现在的公海回避 读出来的那一份；不是岗位账号回 null */
export function 岗位账号公海页<快, 属>(回避: unknown, 空筛: () => { 快捷数: 快; 属性数: 属 }) {
  if (回避 !== 岗位账号空.公海回避) return null;
  const { 快捷数, 属性数 } = 空筛();
  // 本线数 / 别线数只在按线那条路上有：这里类型里列成可缺，调用方读得到
  const 页 = { 行: [] as never[], 总数: 0, 分项: { 客户: 0, 项目: 0 }, 当前页: 1, 快捷数, 属性数, 截断: false, 库里有: false, 隐藏历史数: 0 };
  return 页 as typeof 页 & { 本线数?: number; 别线数?: number };
}
