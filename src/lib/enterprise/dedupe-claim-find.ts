/**
 * 查重领取找「撞上的那位公海客户」（pool-actions 查重领取框数据 / 复制上一条 / 查重领取 共用；T-0704 把客户名 / 公司名也当钥匙）。
 * 放在这里不放 pool-actions（"use server" 文件的行数基线）。
 */
import { prisma } from "@/lib/prisma";
import { 权限组织 } from "@/lib/biz-core/org";
import { 验号码 } from "@/lib/biz-core/contact-format";
import { 全公司查号, 首条撞的 } from "./contact-dedupe";
import { 同名客户们 } from "./dupe-ledger";
import { 公海按线开着 } from "@/lib/pool-by-line-switch";
import { 公海别线的 } from "@/lib/biz-core/pool-line-guard";
import { 别线公海只给名 } from "@/lib/biz-core/pool-line-view";
import { 市场不分线 } from "./pool-line-search";
import { 没撞上公海话, 名没撞上公海话 } from "./dedupe-claim";

/** 钥匙是客户名 / 公司名（T-0704：同名客户撞上公海，E-1513 第 4 条）；别的类型是号码 */
export const 名字钥匙 = (类型: string) => 类型 === "客户名" || 类型 === "公司名";

/**
 * 查重领取找「撞上的那位公海客户」，号码钥匙、名字钥匙两种共用：
 *   号码：验号码 + 全公司查号 的首条撞的；
 *   名字（客户名 / 公司名）：服务端用 同名客户们 复查——界面给的客户id 必须在命中里、还在客户公海里、且不是别线的
 *   （公海按业务线开着时别线一律不让领，守 E-1513 第 4 条和 E-881；话和没撞上一样，不露名字和 id）。
 * 复查过了取出和号码钥匙同样字段的那一行，后面的流程（创建人是市场成员本人、只能自动分配、原负责人回避、必须写沟通）原样走
 */
export async function 查重领取找公海客户(类型: string, 值: string, 客户id: string | null | undefined, me: { id: string; role?: string | null }) {
  if (名字钥匙(类型)) {
    if (typeof 值 !== "string" || !客户id) return { ok: false as const, error: 名没撞上公海话 };
    const 命中 = await 同名客户们(prisma, 类型 === "客户名" ? 值 : null, 类型 === "公司名" ? 值 : null);
    if (!命中.some((c) => c.id === 客户id && c.inPool)) return { ok: false as const, error: 名没撞上公海话 };
    if (await 公海按线开着()) {
      const org = await 权限组织();
      if ((await 公海别线的(prisma, { id: me.id, role: me.role ?? undefined }, org, { 客户: [客户id] })).客户.length) return { ok: false as const, error: 名没撞上公海话 };
    }
    const 挑 = await 首条撞的(prisma, [客户id]);
    if (!挑?.pool) return { ok: false as const, error: 名没撞上公海话 };
    return { ok: true as const, 挑, 号: null, 钥匙: 类型 };
  }
  const 号 = 验号码(类型, 值);
  if (!号.ok) return { ok: false as const, error: 号.提示 };
  const 挑 = await 首条撞的(prisma, await 全公司查号(prisma, 号.类型, 号.值, 号.键));
  if (!挑?.pool || (客户id && 客户id !== 挑.id)) return { ok: false as const, error: 没撞上公海话 };
  // 条线总管理设了业务线：别线的号码这条路同样不让领（话和没撞上一样）；市场角色照旧
  if (!(await 市场不分线(me.id)) && (await 别线公海只给名(me.id, [挑.id])).size) return { ok: false as const, error: 没撞上公海话 };
  return { ok: true as const, 挑, 号, 钥匙: 号.类型 };
}

