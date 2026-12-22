/**
 * T-0710 审后修：「分配方式」改名两次（甲→乙→丙）后，存着「乙」的客户 / 项目还认得出是哪一项；曾用名不能给另一项当新名。
 * 曾用名存在 EntDictItem 的 assignOld 一类。不写日历日期。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 企业字典, 改字典项, 分配方式五值名, 页面分配方式五值 } from "@/lib/enterprise/dict";
import { 曾用名占用话 } from "@/lib/enterprise/assign-rename";
import { 归一分配落库 } from "@/lib/enterprise/assign-five-db";
import { 曾用名id, 曾用名归哪项 } from "@/lib/enterprise/assign-five";
import { 读锁定名表, 锁定名表认法, 锁定类 } from "@/lib/enterprise/assign-derive";
import { 重算客户分配 } from "@/lib/enterprise/assign-write";
import { 还公海捞取前的客户分配 } from "@/lib/enterprise/customer-assign-way";
import { 暂不分配叫法们, 还成暂不分配 } from "@/lib/enterprise/market-transfer";
import { 暂不分配项目of } from "@/lib/enterprise/cust-auto-assign";
import { 项目线是推的 } from "@/lib/enterprise/owner-same-line";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";

let 老板: { id: string; role: string };
const 改名 = (i: number, name: string) => 改字典项(老板, `dict-assign-${i}`, { name });
const 名of = async (i: number) => (await prisma.entDictItem.findUniqueOrThrow({ where: { id: `dict-assign-${i}` } })).name;
const 客户 = async (assignWay: string | null) => (await prisma.customer.create({ data: { name: "测试客户", phone: "", salesOwnerId: 老板.id, assignWay } })).id;
const 现值 = async (id: string) => (await prisma.customer.findUniqueOrThrow({ where: { id } })).assignWay;

beforeEach(async () => {
  await resetDb();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  const u = await prisma.user.create({ data: { email: "boss", name: "boss", title: "", role: "ADMIN", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole: "director" } });
  老板 = { id: u.id, role: "ADMIN" };
  await 企业字典("assign");
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(() => prisma.$disconnect());

describe("改名记曾用名", () => {
  it("改两次：原名、中间名都在「全部」里，「可选」和页面下拉只有现名；字典 assign 一类仍是五行", async () => {
    expect(await 改名(0, "指派一")).toMatchObject({ ok: true, 原名: "指定分配" });
    expect(await 改名(0, "指派二")).toMatchObject({ ok: true, 原名: "指派一" });
    const r = await 分配方式五值名();
    expect(r.可选).toEqual(["指派二", "自动分配", "公海捞取", "暂不分配", "个人自持"]);
    expect(r.全部).toEqual(expect.arrayContaining(["指定分配", "指派一", "指派二"]));
    expect(await 页面分配方式五值()).not.toContain("指派一");
    expect(await 企业字典("assign")).toHaveLength(5);
  });
  it("别的项用过的名字、别的项的原名都不能拿来当新名，回说明、不改；改回自己用过的可以", async () => {
    await 改名(0, "指派一");
    await 改名(0, "指派二");
    for (const n of ["指派一", "指定分配"]) expect(await 改名(1, n), n).toEqual({ ok: false, error: 曾用名占用话(n, "指派二") });
    expect(await 名of(1)).toBe("自动分配");
    expect(await 改名(1, "指派二")).toMatchObject({ ok: false, error: "已经有「指派二」了" });
    expect(await 改名(0, "指派一")).toMatchObject({ ok: true });
    expect(await 名of(0)).toBe("指派一");
    expect((await 分配方式五值名()).全部.filter((x) => x === "指派一")).toHaveLength(1);
    expect(await 改名(1, "指派二")).toMatchObject({ ok: false, error: 曾用名占用话("指派二", "指派一") });
  });
  it("别的项的原名：对方没经过这套改名（老库直接改过、没记曾用名）也拦", async () => {
    await prisma.entDictItem.update({ where: { id: "dict-assign-2" }, data: { name: "展会项目" } });
    expect(await 改名(1, "公海捞取")).toEqual({ ok: false, error: 曾用名占用话("公海捞取", "展会项目") });
  });
  it("名字没变不记", async () => {
    expect(await 改名(0, "指定分配")).toMatchObject({ ok: true });
    expect(await prisma.entDictItem.count({ where: { kind: "assignOld" } })).toBe(0);
  });
});

describe("各处认曾用名", () => {
  it("锁定名表：公海捞取 / 个人自持改两次，中间名仍算锁；曾用名只归自己那一项", async () => {
    await 改名(2, "展会一"); await 改名(2, "展会二");
    await 改名(4, "自拓一"); await 改名(4, "自拓二");
    const 名 = await 读锁定名表(prisma);
    for (const v of ["公海捞取", "展会一", "展会二"]) expect(锁定类(v, 名), v).toBe("公海捞取");
    for (const v of ["个人自持", "自拓一", "自拓二"]) expect(锁定类(v, 名), v).toBe("个人自持");
    expect(锁定名表认法([{ id: 曾用名id(0, "别的"), name: "别的" }, { id: "dict-assign-2", name: "公海捞取" }]).公海捞取).toEqual(["公海捞取"]);
    expect([曾用名归哪项(曾用名id(3, "x")), 曾用名归哪项("dict-assign-3")]).toEqual([3, null]);
  });
  it("项目上存着中间名：照样推给客户；客户存着中间锁定名：重算不动", async () => {
    await 改名(1, "派单一"); await 改名(1, "派单二");
    await 改名(2, "展会一"); await 改名(2, "展会二");
    const a = await 客户("指定分配"), b = await 客户("展会一");
    for (const customerId of [a, b]) await prisma.project.create({ data: { name: "项目", customerId, ownerId: 老板.id, creatorId: 老板.id, assignMode: "派单一" } });
    await prisma.$transaction((tx) => 重算客户分配(tx, [a, b]));
    expect(await 现值(a)).toBe("派单一");
    expect(await 现值(b)).toBe("展会一");
  });
  it("撤销领取：原值是中间名能还回；归不进五种的不还", async () => {
    await 改名(0, "指派一"); await 改名(0, "指派二");
    const a = await 客户("公海捞取"), b = await 客户("公海捞取");
    await 还公海捞取前的客户分配(prisma, a, "指派一");
    await 还公海捞取前的客户分配(prisma, b, "乱写");
    expect([await 现值(a), await 现值(b)]).toEqual(["指派一", "公海捞取"]);
  });
  it("归一分配落库：空 → 清空；五值 / 曾用名原样；旧三值转五值；乱写不写", async () => {
    await 改名(0, "指派一"); await 改名(0, "指派二");
    for (const [入, 出] of [[null, null], [" ", null], ["指派一", "指派一"], ["指派二", "指派二"], ["自持", "个人自持"], ["公海领取", "公海捞取"]] as const) {
      expect(await 归一分配落库(入, prisma), String(入)).toEqual({ ok: true, 值: 出 });
    }
    expect(await 归一分配落库("乱写", prisma)).toEqual({ ok: false });
  });
  it("认「暂不分配」「分出方式」「系统推的线」四处：改名两次后存着中间名的项目照认，别的项的名字不认", async () => {
    await 改名(3, "先放着一"); await 改名(3, "先放着二");
    await 改名(0, "指派一"); await 改名(0, "指派二");
    await 改名(4, "自拓一"); await 改名(4, "自拓二");
    const c = await 客户(null);
    const 建 = async (assignMode: string) => (await prisma.project.create({ data: { name: "项目", customerId: c, ownerId: 老板.id, creatorId: 老板.id, phase: "线索", node: "潜客培育", bizLine: "内贸", assignMode } })).id;
    const 指 = await 建("指派一");
    expect(await 暂不分配项目of({ id: c, salesOwnerId: 老板.id, bizLine: null })).toBeNull();
    const 暂 = await 建("先放着一");
    expect(await 暂不分配项目of({ id: c, salesOwnerId: 老板.id, bizLine: null })).toBe(暂);
    expect((await prisma.$transaction((tx) => 暂不分配叫法们(tx))).sort()).toEqual(["暂不分配", "先放着一", "先放着二"].sort());
    for (const [名, 是] of [["先放着一", true], ["自拓一", true], ["暂不分配", true], ["指派一", false]] as const) {
      expect(await 项目线是推的({ bizLine: "内贸", ownerId: 老板.id, assignMode: 名 }, null), 名).toBe(是);
    }
    await prisma.$transaction((tx) => 还成暂不分配(tx, [指], { ownerId: 老板.id }));
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 指 } })).assignMode).toBe("先放着二");
  });
});
