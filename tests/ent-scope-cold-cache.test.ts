/**
 * 冷缓存下算范围必须走底层客户端（E-789-b）。
 *
 * 缓存空着时，query_records 查回款 / 线索验证 / 提成 / 提成分配的第一句是 限定的我。
 * 传带限定钩子的客户端，算范围的查询又进钩子，等的正是自己那份还没算完的范围，一直不返回。
 * 记号码在事务里认「已有」客户时是同一句。事务开头会先把范围算好，所以这里在回调里作废再记，
 * 才碰得到缓存冷的那一下。全程不先调 list_projects，也不先查别的表把缓存焐热。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { TOOLS } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 记号码, type 验好的号 } from "@/lib/enterprise/contact-dedupe";

type 人 = { id: string; name: string };
let 乙: 人, 丙: 人;

const 微信 = (n: string): 验好的号 => ({ 类型: "微信", 值: `wx_cold_${n}`, 键: `wx_cold_${n}` });

function 限时<T>(p: Promise<T>, 毫秒 = 4000): Promise<T> {
  let 定时: ReturnType<typeof setTimeout> | undefined;
  const 超时 = new Promise<never>((_, rej) => {
    定时 = setTimeout(() => rej(new Error(`冷缓存自己等自己：${毫秒}ms 内没有返回`)), 毫秒);
  });
  return Promise.race([p, 超时]).finally(() => clearTimeout(定时));
}

const 跑 = (args: Record<string, unknown>, me: 人) =>
  以谁的身份(me.id, () =>
    TOOLS.find((t) => t.name === "query_records")!.run(args, {
      userId: me.id,
      userName: me.name,
      b: { ...DEFAULT_BUSINESS, projectMode: true },
      recordOffset: 0,
      proposals: [],
    } as never),
  );

function 总数(r: { data?: unknown }): number {
  const d = r.data as { 总数?: unknown };
  if (typeof d?.总数 !== "number") throw new Error(`没有总数：${JSON.stringify(r.data)}`);
  return d.总数;
}

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  const 造人 = async (email: string, name: string): Promise<人> => {
    const u = await prisma.user.create({ data: { email, name, title: "", role: "SALES", password: "x" } });
    return { id: u.id, name: u.name };
  };
  乙 = await 造人("yi-cold", "乙");
  丙 = await 造人("bing-cold", "丙");
  await prisma.entMember.createMany({
    data: [
      { userId: 乙.id, bizRole: "sales" },
      { userId: 丙.id, bizRole: "sales" },
    ],
  });
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  invalidateSettingsCache();
  for (const [人, 名] of [[乙, "乙"], [丙, "丙"]] as const) {
    const customerId = (await prisma.customer.create({ data: { name: `${名}的客户`, phone: "", salesOwnerId: 人.id } })).id;
    const projectId = (await prisma.project.create({ data: { name: `${名}的项目`, customerId, ownerId: 人.id, creatorId: 人.id } })).id;
    await prisma.entProjectPayment.create({ data: { projectId, paidAt: new Date("2026-10-31"), currency: "USD", amount: 名 === "乙" ? 10 : 20 } });
  }
  忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("冷缓存不算范围时不等自己", () => {
  it("不先列项目：回款、线索验证、提成、提成分配都返回，销售只数到自己项目上的回款", async () => {
    for (const 表 of ["项目回款", "线索验证", "提成", "提成分配"] as const) {
      忘掉企业版范围();
      const 起 = Date.now();
      const r = await 限时(跑({ 表, 只计数: true }, 乙));
      expect(Date.now() - 起, `${表} 冷缓存耗时`).toBeLessThan(4000);
      const n = 总数(r);
      if (表 === "项目回款") expect(n, "只数自己项目上的那一笔").toBe(1);
      else expect(n).toBe(0);
    }
    忘掉企业版范围();
    expect(总数(await 限时(跑({ 表: "项目回款", 只计数: true }, 丙)))).toBe(1);
  });

  it("事务里纪元变了再记已有客户：自己的记下，同事的拒并且一行不写", async () => {
    const 乙的 = (await prisma.customer.findFirstOrThrow({ where: { salesOwnerId: 乙.id }, select: { id: true } })).id;
    const 丙的 = (await prisma.customer.findFirstOrThrow({ where: { salesOwnerId: 丙.id }, select: { id: true } })).id;
    const 号数 = (customerId: string) => prisma.contactMethod.count({ where: { customerId } });

    await 限时(以谁的身份(乙.id, () => prisma.$transaction(async (tx) => {
      忘掉企业版范围();
      await 记号码(tx, { 已有: 乙的 }, null, 微信("yi"));
    })));
    expect(await 号数(乙的)).toBe(1);

    忘掉企业版范围();
    await expect(限时(以谁的身份(乙.id, () => prisma.$transaction(async (tx) => {
      忘掉企业版范围();
      await 记号码(tx, { 已有: 丙的 }, null, 微信("bing"));
    })))).rejects.toThrow(/不在你能改的范围/);
    expect(await 号数(丙的)).toBe(0);
  });

  it("同一笔事务里刚建的客户，纪元变了也照记", async () => {
    const id = await 限时(以谁的身份(乙.id, () => prisma.$transaction(async (tx) => {
      忘掉企业版范围();
      const c = await tx.customer.create({ data: { name: "刚建", phone: "", salesOwnerId: 丙.id } });
      await 记号码(tx, { 刚建的: c.id }, null, 微信("new"));
      return c.id;
    })));
    expect(await prisma.contactMethod.count({ where: { customerId: id } })).toBe(1);
  });
});
