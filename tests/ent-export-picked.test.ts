import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
/**
 * T-0842 勾了几位再导出：只导勾选的。服务端把交来的编号和「页上那份筛选 + 这个人的可见范围」取交集：
 * 编号是前端交的，看不到的、不符合筛选的、已删的一律导不出来；不能导出的人交了编号也不行；没交编号照旧导全部。
 */
vi.mock("next/cache", () => ({ revalidatePath() {} }));
const 登录 = vi.hoisted(() => ({ id: "u", role: "ADMIN" }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: 登录.id, name: "导出测试", role: 登录.role }) }));
const 权 = vi.hoisted(() => ({ 能: true }));
vi.mock("@/lib/enterprise/import-perm", async (原) => ({ ...(await 原<object>()), 能导入导出: async () => 权.能 }));
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 开始完整导出, 读取完整导出批次, 校验完整导出 } from "@/app/(app)/customers/export-action";

const 时 = new Date(1_700_013_600_000);
const 号 = (i: number) => `c${String(i).padStart(5, "0")}`;
async function 造(n: number, 每位跟进 = 1) {
  await prisma.customer.createMany({ data: Array.from({ length: n }, (_, i) => ({ id: 号(i), name: `客户${i}`, phone: "", school: i % 2 ? "单" : "双", salesOwnerId: "u", createdAt: 时, updatedAt: 时 })) });
  // 跟进编号倒着排：编号次序和客户次序对不上，合并分段时要按跟进编号重新排
  await prisma.followUp.createMany({ data: Array.from({ length: n * 每位跟进 }, (_, i) => ({ id: `f${String(n * 每位跟进 - i).padStart(6, "0")}`, customerId: 号(i % n), ownerId: "u", type: "PHONE", title: "回电", content: "内容", createdAt: 时, updatedAt: 时 })) });
}
async function 收全(条件: Parameters<typeof 开始完整导出>[0], 勾选?: string[]) {
  const 起 = await 开始完整导出(条件, 勾选);
  const 指纹: { 类别: "客户" | "跟进"; 指纹: string }[] = [], 客户: string[] = [], 跟进: { id: string; 客: string }[] = [];
  if (起.拒绝) return { 起, 指纹, 客户, 跟进 };
  for (const 类别 of ["客户", "跟进"] as const) {
    let 游标: string | undefined;
    do {
      const r = await 读取完整导出批次(条件, 起.截止, 类别, 游标, 勾选);
      if (r.类别 === "客户") 客户.push(...r.rows.map((x) => x.id)); else 跟进.push(...r.rows.map((x) => ({ id: x.id, 客: x.customerId })));
      指纹.push({ 类别, 指纹: r.指纹 });
      游标 = r.游标 ?? undefined;
    } while (游标);
  }
  return { 起, 指纹, 客户, 跟进 };
}
beforeEach(async () => {
  权.能 = true; 登录.id = "u"; 登录.role = "ADMIN";
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  await prisma.user.create({ data: { id: "u", name: "导出测试", email: "u@local", password: "x", role: "ADMIN" } });
  await prisma.user.create({ data: { id: "s", name: "销售", email: "s@local", password: "x", role: "SALES" } });
  await prisma.entMember.createMany({ data: [{ userId: "u", bizRole: "director" }, { userId: "s", bizRole: "sales" }] });
  await setSetting(规则.按组织看客户.key, true);
});
afterAll(() => { vi.unstubAllEnvs(); return prisma.$disconnect(); });

describe("导出勾选的客户（T-0842）", () => {
  it("只出勾选的几位和他们的跟进；复核按同一份名单过；日志记实际导出的位数；没勾选照旧导全部", async () => {
    await 造(5, 2);
    const 勾 = [号(3), 号(1), 号(3)];
    const r = await 收全({}, 勾);
    expect(r.起).toMatchObject({ 客户数: 2, 跟进数: 4 });
    expect(r.客户).toEqual([号(1), 号(3)]);
    expect(new Set(r.跟进.map((x) => x.客))).toEqual(new Set([号(1), 号(3)]));
    expect(await 校验完整导出({}, r.起, r.指纹, 勾)).toEqual({ ok: true });
    const 记 = await prisma.auditLog.findMany({ where: { action: "export" } });
    expect(记.map((x) => x.summary)).toEqual(["导出客户表 2 位、沟通记录 4 条（按勾选导出，勾了 2 位）"]); // 勾选里重复的只算一位
    // 换一份名单来复核过不了
    await expect(校验完整导出({}, r.起, r.指纹, [号(1), 号(2)])).rejects.toThrow(/变化/);
    expect((await 收全({})).客户).toHaveLength(5);
  });

  it("日志记勾了几位：勾 3 位、其中 1 位已删，记勾选数 3、客户数 2；没勾选时摘要和明细照旧，没有勾选数", async () => {
    await 造(4);
    await prisma.customer.update({ where: { id: 号(2) }, data: { deletedAt: 时 } });
    await prisma.followUp.updateMany({ where: { customerId: 号(2) }, data: { deletedAt: 时 } });
    const 勾 = [号(0), 号(1), 号(2)];
    const r = await 收全({}, 勾);
    await 校验完整导出({}, r.起, r.指纹, 勾);
    const 取 = async () => (await prisma.auditLog.findMany({ where: { action: "export" } })).map((x) => ({ 摘要: x.summary, 明细: JSON.parse(x.detail ?? "null") }));
    expect(await 取()).toEqual([{ 摘要: "导出客户表 2 位、沟通记录 2 条（按勾选导出，勾了 3 位）", 明细: { 筛选: {}, 客户数: 2, 跟进数: 2, 勾选数: 3 } }]);
    await prisma.auditLog.deleteMany({});
    const 全 = await 收全({});
    await 校验完整导出({}, 全.起, 全.指纹);
    expect(await 取()).toEqual([{ 摘要: "导出客户表 3 位、沟通记录 3 条", 明细: { 筛选: {}, 客户数: 3, 跟进数: 3 } }]);
  });

  it("交来的编号里有看不到的、不符合筛选的、已删的、不存在的：都不出，跟进也不带", async () => {
    await 造(6);
    // 真的可见范围：销售只看得到自己名下的 0、1、3（3 已删）。真实里销售没有导出权限，这里只放开权限那一道，看范围这一道拦不拦得住
    await prisma.customer.updateMany({ where: { id: { in: [号(0), 号(1), 号(3)] } }, data: { salesOwnerId: "s" } });
    await prisma.customer.update({ where: { id: 号(3) }, data: { deletedAt: 时 } });
    await prisma.followUp.updateMany({ where: { customerId: 号(3) }, data: { deletedAt: 时 } }); // 删客户时跟进同一刻一起进回收站
    登录.id = "s"; 登录.role = "SALES";
    忘掉企业版范围();
    const 交 = (条件: Parameters<typeof 收全>[0], 勾: string[]) => 以谁的身份("s", () => 收全(条件, 勾));
    const r = await 交({ keyword: "单" }, [号(0), 号(1), 号(3), 号(5), "没这位"]);
    expect(r.客户).toEqual([号(1)]);
    expect(r.跟进.map((x) => x.客)).toEqual([号(1)]);
    const 空 = await 交({}, [号(5)]);
    expect(空.起.拒绝).toContain("没有导出");
    expect(await prisma.auditLog.count({ where: { action: "export" } })).toBe(0);
  });

  it("勾 1200 位（过一句 SQL 的参数上限）、跟进跨多批：不漏不重", async () => {
    await 造(1300, 3);
    const 勾 = Array.from({ length: 1200 }, (_, i) => 号(i + 50));
    const r = await 收全({}, 勾);
    expect(r.起).toMatchObject({ 客户数: 1200, 跟进数: 3600 });
    expect(r.客户).toEqual(勾);
    expect(r.跟进).toHaveLength(3600);
    expect(new Set(r.跟进.map((x) => x.id)).size).toBe(3600);
    expect(r.指纹.length).toBeGreaterThan(3);
    expect(await 校验完整导出({}, r.起, r.指纹, 勾)).toEqual({ ok: true });
  }, 60_000);

  it("空名单、超上限、不是编号的名单拒绝，不当成「没勾选」导全部；没有导出权限的人交编号也不行", async () => {
    await 造(2);
    for (const 坏 of [[], Array.from({ length: 2001 }, (_, i) => `x${i}`), [{ not: "" }], "c00000", null]) await expect(开始完整导出({}, 坏 as never), JSON.stringify(坏)?.slice(0, 40)).rejects.toThrow("导出参数无效");
    权.能 = false;
    await expect(开始完整导出({}, [号(0)])).rejects.toThrow();
    await expect(读取完整导出批次({}, 时.toISOString(), "客户", undefined, [号(0)])).rejects.toThrow();
  });
});
