/**
 * T-1752：跨线确认的公共部分。四样（转出人、接手人、客户标签、项目标签）全枚举；查库、核确认、写确认线。数据全是编的，不依赖今天。
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 判一位, 对确认, 算跨线, 核确认, 写确认线, 线已变, 线已变话, 缺确认话, 线名不认话, type 线确认, type 跨线位 } from "@/lib/enterprise/cross-line-confirm";
import type { 组织 } from "@/lib/project-core/org-core";

const 取值 = ["内贸", "外贸", null, "暂不分配"] as const;
const 是线 = (x: unknown) => x === "内贸" || x === "外贸";
const 造组织 = (线: Record<string, string | null>) => ({ 成员: new Map(Object.entries(线).map(([id, line]) => [id, { line }])) }) as unknown as 组织;

describe("四样全枚举", () => {
  it("256 种组合：和照规则写的判法一致", () => {
    let 数 = 0, 要确认 = 0;
    for (const 出 of 取值) for (const 接 of 取值) for (const 客 of 取值) for (const 项 of 取值) {
      const org = 造组织({ a: 出, b: 接 });
      const 位 = 判一位("b", { 客户: { id: "c", bizLine: 客, ownerId: "a" }, 转客户: true, 项目: [{ id: "p", bizLine: 项, ownerId: "a" }] }, org);
      const 不全同 = new Set([出, 接, 客, 项].filter(是线)).size > 1;
      // 旧守卫：标签空按负责人推（没设线当内贸），暂不分配不拦
      const 旧线 = (标: string | null) => (是线(标) ? 标 : 标 === "暂不分配" ? null : 出 === "外贸" ? "外贸" : "内贸");
      const 旧拒 = 是线(接) && [旧线(客), 旧线(项)].some((l) => l !== null && l !== 接);
      expect(位.需确认, `出${出} 接${接} 客${客} 项${项}`).toBe(不全同 || 旧拒);
      expect(位.对象).toEqual([{ 种: "客户", id: "c", 原负责人: "a", 原线: 客 }, { 种: "项目", id: "p", 原负责人: "a", 原线: 项 }]);
      数++; if (位.需确认) 要确认++;
    }
    expect(数).toBe(256);
    expect(要确认).toBeGreaterThan(0);
    expect(要确认).toBeLessThan(256);
  });

  const 判 = (出: string | null, 接: string | null, 客: string | null, 项: string | null) =>
    判一位("b", { 客户: { id: "c", bizLine: 客, ownerId: "a" }, 转客户: true, 项目: [{ id: "p", bizLine: 项, ownerId: "a" }] }, 造组织({ a: 出, b: 接 })).需确认;
  it("情况表 11～14、16", () => {
    expect(判("外贸", "外贸", "外贸", "内贸")).toBe(true);
    expect(判("内贸", "外贸", "外贸", "外贸")).toBe(true);
    expect(判("内贸", null, "内贸", "内贸")).toBe(false);
    expect(判("内贸", "外贸", "暂不分配", "暂不分配")).toBe(true);
    expect(判("内贸", "内贸", "暂不分配", "暂不分配")).toBe(false);
    expect(判("内贸", "内贸", "内贸", "内贸")).toBe(false);
    // 标签空、按负责人推线的老数据：旧守卫会拒的也要确认
    expect(判(null, "外贸", null, null)).toBe(true);
  });

  it("已归接手人的不算换；只转已结束的别线项目照旧拒；带着客户一起的已结束项目不看不写", () => {
    const org = 造组织({ a: "外贸", b: "外贸" });
    const 客户 = { id: "c", bizLine: "外贸", ownerId: "a" };
    const 结束 = { id: "p", bizLine: "内贸", ownerId: "a", 已结束: true };
    const 只项目 = 判一位("b", { 客户, 转客户: false, 项目: [结束] }, org);
    expect(只项目.对象).toEqual([]);
    expect(只项目.拒话).toContain("内贸线");
    expect(对确认([{ ...只项目, 建议线: null }], [])).toBe(只项目.拒话);
    const 带着 = 判一位("b", { 客户, 转客户: true, 项目: [结束, { id: "q", bizLine: "内贸", ownerId: "b" }] }, org);
    expect(带着).toMatchObject({ 需确认: false, 拒话: null, 对象: [{ 种: "客户", id: "c" }] });
  });
});

describe("对确认", () => {
  const 位: 跨线位 = { 客户id: "c", 四样: { 转出人线: ["内贸"], 接手人线: "外贸", 客户标签: "内贸", 项目标签: [] }, 需确认: true, 对象: [{ 种: "客户", id: "c", 原负责人: "a", 原线: "内贸" }], 建议线: null, 拒话: null };
  const 对 = { ...位.对象[0], 新线: "外贸" as const };
  it("齐了放行；缺、多、重复、过期、线名乱写都拒", () => {
    expect(对确认([位], [对])).toBeNull();
    expect(对确认([位], [])).toBe(缺确认话);
    expect(对确认([位], undefined)).toBe(缺确认话);
    expect(对确认([位], [对, 对])).toBe(线已变话);
    expect(对确认([位], [{ ...对, 原线: "外贸" }])).toBe(线已变话);
    expect(对确认([位], [{ ...对, 原负责人: "x" }])).toBe(线已变话);
    expect(对确认([{ ...位, 需确认: false }], [对])).toBe(线已变话);
    expect(对确认([位], [{ ...对, 新线: "暂不分配" } as unknown as 线确认])).toBe(线名不认话);
    expect(对确认([位], [null as unknown as 线确认])).toBe(线名不认话);
    expect(对确认([位], "外贸" as unknown as 线确认[])).toBe(线名不认话);
  });
});

describe("查库和写库", () => {
  let 内: string, 外: string, 无: string, c: string, p: string, org: 组织;
  const 造人 = async (key: string, line: string | null) => {
    const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: u.id, bizRole: "sales", line } });
    return u.id;
  };
  beforeAll(async () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await resetDb();
    内 = await 造人("n1", "内贸"); 外 = await 造人("w1", "外贸"); 无 = await 造人("x1", null);
    org = 造组织({ [内]: "内贸", [外]: "外贸", [无]: null });
  }, 60_000);
  beforeEach(async () => {
    c = (await prisma.customer.create({ data: { name: "编造客户", phone: "", salesOwnerId: 内, bizLine: "内贸", addrCountry: "德国" } })).id;
    p = (await prisma.project.create({ data: { name: "编造项目", customerId: c, ownerId: 内, creatorId: 内, bizLine: null, phase: "商机", node: "痛点挖掘" } })).id;
  });
  afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });

  const 范围 = () => ({ 客户: [c], 项目: [p] });
  const 选 = async (新线: "内贸" | "外贸"): Promise<线确认[]> => (await 算跨线(外, 范围(), prisma, org)).flatMap((x) => x.对象).map((x) => ({ ...x, 新线 }));
  const 现线 = async () => [(await prisma.customer.findUnique({ where: { id: c } }))!.bizLine, (await prisma.project.findUnique({ where: { id: p } }))!.bizLine];

  it("算跨线带建议线；没设线的人一致时放行；只转项目不写客户", async () => {
    const [位] = await 算跨线(外, 范围(), prisma, org);
    expect(位).toMatchObject({ 客户id: c, 需确认: true, 建议线: "外贸" });
    expect(await 核确认(无, 范围(), [], prisma, org)).toBeNull();
    expect((await 算跨线(外, { 项目: [p] }, prisma, org))[0].对象).toEqual([{ 种: "项目", id: p, 原负责人: 内, 原线: null }]);
    expect(await 算跨线(外, 范围(), prisma, null)).toEqual([]);
  });

  it("核过再写：客户和项目一起改，线可以和接手人不同", async () => {
    const 确认 = await 选("内贸");
    expect(await 核确认(外, 范围(), 确认, prisma, org)).toBeNull();
    await prisma.$transaction((tx) => 写确认线(tx, 确认));
    expect(await 现线()).toEqual(["内贸", "内贸"]);
  });

  it("标签刚被别人改了：核确认拒，写也抛错不覆盖", async () => {
    const 确认 = await 选("外贸");
    await prisma.customer.update({ where: { id: c }, data: { bizLine: "外贸" } });
    expect(await 核确认(外, 范围(), 确认, prisma, org)).toBe(线已变话);
    await expect(prisma.$transaction((tx) => 写确认线(tx, 确认))).rejects.toBeInstanceOf(线已变);
    expect(await 现线()).toEqual(["外贸", null]);
  });

  it("写到一半出错：第一条已写的也回滚", async () => {
    const 确认 = await 选("外贸");
    await prisma.project.update({ where: { id: p }, data: { ownerId: 外 } });
    expect(确认[0].种).toBe("客户");
    await expect(prisma.$transaction((tx) => 写确认线(tx, 确认))).rejects.toThrow(线已变话);
    expect(await 现线()).toEqual(["内贸", null]);
  });
});
