/**
 * 企业版组织规则的开关表（2026-10-24）。
 *
 * 每条规则一个 Setting 开关，默认关（只有 默认开的规则 里的没拨过算开，2026-10-29「市场复核」）；
 * 生效 = 企业版() 开着 **且** 自己的开关开着。
 * 开关存在租户库 Setting 表（值是 JSON true / false），设置 → 组织架构里由老板、总管理员拨。
 *
 * 规则表本身在 rules-table.ts（纯数据，设置页客户端组件 import 那个）；这里只多一个读开关的 规则开着。
 * visibility.ts 在 Prisma 钩子里用这张表，别在顶层 import prisma，带上就绕回自己了。
 */
import { 有规矩 } from "@/lib/house-rules";
import { 规则, 默认开的规则, type 规则名 } from "@/lib/biz-core/rules-table";

export * from "@/lib/biz-core/rules-table";

/** 规则现在生不生效（服务端用；钩子里别调，钩子里直接读 Setting 行） */
export async function 规则开着(名: 规则名): Promise<boolean> {
  const { getSetting } = await import("@/lib/settings");
  return 按值判规则(名, await getSetting<boolean>(规则[名].key));
}
/** 已经读到开关原值（null = 没存过）时的同一句判断（事务里用 tx 读的调用方用它，不走缓存和外面的连接）；企业版 同样先判 */
export function 按值判规则(名: 规则名, v: boolean | null): boolean {
  if (!有规矩("权限")) return false;
  return v === null ? 默认开的规则.includes(名) : v === true;
}
