/**
 * 「公海按业务线」开着时，「按词 / 按条件找客户」的统一出口（T-1153，P-公海-21、E-881：别业务线公海客户员工只看得到名称）。
 * 问了名字以外的东西（状态、负责人、学校、备注、联系人、扩展资料……）就不能把别线公海客户带出来，否则等于反推：
 *   - 非别：问了别的条件时整个 where 并上它（取行、计数同一份）；
 *   - 只给关键词时，别线只认名称 / 简称 / 编号（号码型名字只认整号，公海名字例外）和号码、微信、邮箱整串（查重），联系人姓名不认；
 *     由 别线 单独取、按名字排在后面。认哪些只在 认() 一处定，调用方的关键词条件不要并给 别线。
 * 市场角色（渠道运营、市场管理）也分线，只多一样：原来就按联系人姓名找的入口传 联系人名，别线公海客户按联系人姓名也认得出（只给客户名）。
 * 回 null = 不加条件（开关关着、不限线的人），调用方走原来那一句，逐字不变。
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "../prisma";
import { 客户名或整号, 客户号码条件, 拆搜索词, 包含模式, 客户id集合, 号码藏着 } from "@/lib/biz-core/search-keyword";
import { 池内SQL } from "../search-pool-sql";
import { 别线公海客户条件, 非别线公海客户条件 } from "@/lib/biz-core/pool-line-view";
import { 是市场角色, type 谁 } from "@/lib/biz-core/permissions";
import { 权限组织 } from "@/lib/biz-core/org";

/** 公海客户里，微信或邮箱整串等于这个词的客户 id 条件（首尾空格、大小写不计；一截不算；电话藏着的人只比邮箱，T-1421）。别线公海客户只给名时认人用（T-1153） */
async function 公海微信邮箱整串条件(词: string, userId: string): Promise<Prisma.CustomerWhereInput | null> {
  const t = 词.trim();
  if (!t || /\s/.test(t)) return null;
  const e = 包含模式(t, true).slice(1, -1);
  const 藏 = await 号码藏着(userId);
  const 列 = (t: string) => (藏 ? `${t}.email GLOB ?` : `(${t}.wechat GLOB ? OR ${t}.email GLOB ?)`);
  const 值 = 藏 ? [e] : [e, e];
  const rows = await prisma.$queryRawUnsafe<{ id: string }[]>(
    `SELECT x."customerId" AS id FROM "CustomerExtra" x WHERE ${列("x")} AND ${池内SQL('x."customerId"')}
     UNION SELECT t."customerId" FROM "Contact" t WHERE t."deletedAt" IS NULL AND ${列("t")} AND ${池内SQL('t."customerId"')}
     UNION SELECT m."customerId" FROM "ContactMethod" m LEFT JOIN "Contact" mt ON mt.id = m."contactId" WHERE m.kind IN (${藏 ? "" : "'wechat', "}'email') AND (m."contactId" IS NULL OR mt."deletedAt" IS NULL) AND m.value GLOB ? AND ${池内SQL('m."customerId"')}`,
    ...值, ...值, e,
  );
  return rows.length ? 客户id集合(rows.map((r) => r.id)) : null;
}

/** 市场角色（渠道运营、市场管理）：按联系人姓名认人 / 搜人、撞别线公海走自动分配卡，不按线挡（总控定，T-1153） */
export async function 市场不分线(userId: string): Promise<boolean> {
  const org = await 权限组织();
  return !!org && 是市场角色(org, userId);
}

export async function 按线找客户(me: 谁 | string, 词: string, userId: string = typeof me === "string" ? me : me.id, 选: { 联系人名?: boolean } = {}) {
  const [非别, 别条件] = [await 非别线公海客户条件(me), await 别线公海客户条件(me)];
  if (!非别 || !别条件) return null;
  const 认 = async (): Promise<Prisma.CustomerWhereInput> => {
    if (!词.trim()) return {};
    const 认联系人 = !!选.联系人名 && (await 市场不分线(typeof me === "string" ? me : me.id));
    const 名: Prisma.CustomerWhereInput = { AND: await Promise.all(拆搜索词(词.trim()).map(async (w) => {
      const 客 = await 客户名或整号(w);
      return 认联系人 ? { OR: [客, { contacts: { some: { deletedAt: null, name: { contains: w } } } }] } : 客;
    })) };
    const 号 = await 客户号码条件(词, userId, true);
    const 串 = await 公海微信邮箱整串条件(词, userId);
    return { OR: [名, ...(号 ? [号] : []), ...(串 ? [串] : [])] };
  };
  return {
    非别,
    /** 别线公海客户那一半条件（不含关键词）：调用方本线、别线分两句取时用 */
    别条件,
    /** 范围（不含关键词）里、认() 认得出的别线公海客户 id，按名字排，最多 最多 个 */
    async 别线(范围: Prisma.CustomerWhereInput, 最多: number): Promise<string[]> {
      return (await prisma.customer.findMany({ where: { AND: [范围, 别条件, await 认()] }, orderBy: [{ name: "asc" }, { id: "asc" }], take: 最多, select: { id: true } })).map((c) => c.id);
    },
    认,
  };
}

/** 别线公海那几位最少留几个位置：本线的占满了，按名字找别线的也还找得到 */
export const 别线保底 = 5;
