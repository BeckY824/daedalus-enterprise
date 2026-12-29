/**
 * T-0850：导入 / 同步进来的客户名照常写入，像称呼、像人名、和联系人同名的在报告 / 导入结果里逐条列出「名称待核」。
 * 只记不拦；同步只在名字真改了时记；操作日志里确认过「是单位名称」的不记；不是企业版一条都不出。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; role: string; email: string }, 坏日志: false, 坏了几次: 0 }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, currentUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
// 企业版的 prisma.auditLog.findMany 每次取都是新函数，spyOn 打不中，只能在模块这层换
vi.mock("@/lib/prisma", async (原) => {
  const m = await 原<typeof import("@/lib/prisma")>();
  const 坏查 = () => { mocks.坏了几次++; return Promise.reject(new Error("库忙")); };
  const 坏表 = () => new Proxy(m.prisma.auditLog, { get: (t, k) => (k === "findMany" ? 坏查 : Reflect.get(t, k)) });
  return { ...m, prisma: new Proxy(m.prisma, { get: (t, k) => (k === "auditLog" && mocks.坏日志 ? 坏表() : Reflect.get(t, k)) }) };
});
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { resetDb } from "./reset";
import { prisma } from "@/lib/prisma";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 已确认单位名话, 日志里确认过的 } from "@/lib/enterprise/customer-name-rule";
import { 试跑 } from "@/lib/enterprise-import/report";
import { 写一批, 定这批业务线 } from "@/lib/enterprise-import/apply";
import type { 读出的表 } from "@/lib/enterprise-import/excel";
import type { 实体 } from "@/lib/enterprise-import/types";
import { 执行导入, 分段导入, type 导入方案 } from "@/app/(app)/customers/import-actions";
import { 名称待核清单, 没进明细 } from "@/app/(app)/customers/import-not-in";
import { 字段表, 猜列 } from "@/lib/import/fields";
import { getBusiness } from "@/lib/business";

const 我 = { id: "boss1", name: "总管" };
const 表 = (名: string, 实体: 实体, 表头: string[], 行: string[][]): 读出的表 => ({ 名, 实体, 表头, 行, 行号: 行.map((_, i) => i + 2), 提醒: [] });
const 客户表 = (行: string[][]) => 表("客户.xlsx", "customer", ["记录ID", "客户名称", "客户简称", "手机号码", "客户负责人"], 行);
const 联系人表 = (行: string[][]) => 表("联系人.xlsx", "contact", ["联系人ID", "客户ID", "姓名", "手机"], 行);
async function 导(表们: 读出的表[], 类型: "full" | "sync" = "full") {
  const { 批次Id, 报告 } = await 试跑({ 来源: "excel", 用户Id: 我.id, 表: 表们, 建议器: null, 类型 });
  await 定这批业务线(批次Id, "外贸");
  const r = await 写一批(批次Id, 我);
  return { 报告, r, 待核: 报告.问题.filter((p) => p.类别 === "名称待核") };
}
const 记确认 = (名: string) => prisma.auditLog.create({ data: { userId: 我.id, userName: 我.name, action: "update", entity: "Customer", summary: `改了客户${已确认单位名话([名])}` } });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting("business", { projectMode: true } as never);
  await prisma.user.create({ data: { id: 我.id, email: "boss1@x.test", name: 我.name, title: "", role: "ADMIN", password: "x" } });
  await prisma.entMember.create({ data: { userId: 我.id, bizRole: "director" } });
  mocks.user = { ...我, email: "boss1@x.test", role: "ADMIN" };
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("[P-抬头-26] 迁移导入 / 同步的报告", () => {
  it("称呼、和联系人同名、像人名、简称不合的逐条列出；单位名、名称待补、空名不列；全部照常落库", async () => {
    const { 报告, r, 待核 } = await 导([
      客户表([
        ["C1", "巩总", "", "13900000101", 我.name],
        ["C2", "蓝鲸小铺", "", "13900000102", 我.name],
        ["C3", "佘园园", "", "13900000103", 我.name],
        ["C4", "测试海川贸易有限公司", "", "13900000104", 我.name],
        ["C5", "名称待补", "", "13900000105", 我.name],
        ["C6", "", "", "13900000106", 我.name],
        ["C7", "测试云帆科技有限公司", "巩总", "13900000107", 我.name],
      ]),
      联系人表([["P2", "C2", "蓝鲸小铺", "13900000202"], ["P4", "C4", "巩经理", "13900000204"]]),
    ]);
    expect(待核.map((p) => [p.外部ID, p.级别, p.行号])).toEqual([["C1", "提醒", 2], ["C2", "提醒", 3], ["C3", "提醒", 4], ["C7", "提醒", 8]]);
    expect(待核[0].说明).toBe("「巩总」是对个人的称呼，不能当客户名称。请改成单位名称；个体户请在名字后加「个体户」；不知道全称请写「城市＋招牌名」，什么都不知道写「名称待补」。名字会照常导入，请导完再改。");
    expect(待核[1].说明).toContain("客户名称和联系人姓名一样");
    expect(待核[2].说明).toBe("「佘园园」看着像人名或带了联系人称呼。客户名称请写单位。名字会照常导入，确实是单位名称的不用改。");
    expect(待核[3].说明).toMatch(/^客户简称：「巩总」/);
    expect(报告.问题分类).toContainEqual({ 实体: "customer", 级别: "提醒", 类别: "名称待核", 数: 4 });
    expect(r).toMatchObject({ 失败: 0 });
    expect(await prisma.customer.count()).toBe(7);
    expect(await prisma.customer.count({ where: { name: { in: ["巩总", "蓝鲸小铺", "佘园园"] } } })).toBe(3);
  });

  it("同步更新：名字没变的不记，原系统改了名字的记；我们这边改过名的不会被覆盖、也不记", async () => {
    const 行 = (名1: string, 名2: string, 简称 = "") => [客户表([["C1", 名1, 简称, "13900000101", 我.name], ["C2", 名2, "", "13900000102", 我.name]])];
    await 导(行("巩总", "测试海川贸易有限公司"));
    expect((await 导(行("巩总", "测试海川贸易有限公司", "测试简称店"), "sync")).待核).toEqual([]); // 别的格子变了
    const 改 = await 导(行("巩总", "佘园园", "测试简称店"), "sync");
    expect(改.待核.map((p) => p.外部ID)).toEqual(["C2"]);
    expect(await prisma.customer.count({ where: { name: "佘园园" } })).toBe(1);
    await prisma.customer.updateMany({ where: { name: "佘园园" }, data: { name: "测试自己改的公司" } });
    expect((await 导(行("巩总", "佘方方", "测试简称店"), "sync")).待核).toEqual([]);
    expect(await prisma.customer.count({ where: { name: "测试自己改的公司" } })).toBe(1);
  });

  it("确认过是单位名称的不记；称呼确认不了，照记", async () => {
    await 记确认("佘园园");
    await 记确认("巩总");
    const { 待核 } = await 导([客户表([["C1", "佘园园", "", "13900000101", 我.name], ["C2", "巩总", "", "13900000102", 我.name]])]);
    expect(待核.map((p) => p.外部ID)).toEqual(["C2"]);
  });

  it("线索行会按线索名建客户，也判；同号客户已有的不建、不判", async () => {
    await 导([客户表([["C1", "测试海川贸易有限公司", "", "13900000101", 我.name]])]);
    const { 待核 } = await 导([表("线索.xlsx", "lead", ["线索ID", "线索名称", "手机", "负责人"], [["L1", "佘园园", "13900000301", 我.name], ["L2", "佘方方", "13900000101", 我.name]])]);
    expect(待核.map((p) => [p.实体, p.外部ID])).toEqual([["lead", "L1"]]);
    expect(await prisma.customer.count({ where: { name: "佘园园" } })).toBe(1);
    expect(await prisma.customer.count({ where: { name: "佘方方" } })).toBe(0);
  });

  it("不是企业版：不出这一类", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "");
    const { 报告 } = await 试跑({ 来源: "excel", 用户Id: 我.id, 表: [客户表([["C1", "巩总", "", "13900000101", 我.name]])], 建议器: null });
    expect(报告.问题.some((p) => p.类别 === "名称待核")).toBe(false);
  });
});

describe("查操作日志出错", () => {
  const 坏日志 = () => {
    const 静 = vi.spyOn(console, "error").mockImplementation(() => {});
    Object.assign(mocks, { 坏日志: true, 坏了几次: 0 });
    return () => { mocks.坏日志 = false; 静.mockRestore(); };
  };
  it("迁移导入：不列名称待核，照常落库", async () => {
    const 还原 = 坏日志();
    const { 待核 } = await 导([客户表([["C3", "佘园园", "", "13900000103", 我.name]])]).finally(还原);
    expect(mocks.坏了几次).toBe(1);
    expect(待核).toEqual([]);
    expect(await prisma.customer.count()).toBe(1);
  });
  it("客户页导入：照常回新建几位和批次号，当没人确认过、照列", async () => {
    const 头 = ["客户名称", "联系人", "手机号"];
    await 记确认("佘园园");
    const 还原 = 坏日志();
    const r = await 分段导入({ 表头: 头, 数据: [["佘园园", "", "13900000103"]], 映射: 猜列(头, 字段表(await getBusiness(), true)), 重复行: "跳过" }, "表.xlsx", { 起: 0 }).finally(还原);
    expect(mocks.坏了几次).toBe(1);
    expect(r).toMatchObject({ ok: true, 新建: 1, 名称待核: [{ 行号: 2 }] });
  });
});

describe("[P-抬头-26] 客户页普通导入", () => {
  const 头 = ["客户名称", "联系人", "手机号"];
  const 数据 = [
    ["巩总", "", "13900000101"], ["蓝鲸小铺", "蓝鲸小铺/微信", "13900000102"], ["佘园园", "", "13900000103"],
    ["测试海川贸易有限公司", "巩经理", "13900000104"], ["名称待补", "", "13900000105"], ["佘方方", "", "13900000106"],
  ];
  const 方案 = async (企 = true): Promise<导入方案> => ({ 表头: 头, 数据, 映射: 猜列(头, 字段表(await getBusiness(), 企)), 重复行: "跳过" });

  it("一趟导和分段导都列行号、原因，确认过的不列，条数不受影响；接着导时回话丢了的补列、不多建", async () => {
    await 记确认("佘方方");
    const p = await 方案();
    const r = await 分段导入(p, "表.xlsx", { 起: 0 });
    if (!r.ok) throw new Error(r.error);
    expect(r).toMatchObject({ 新建: 6, 跳过: 0, 进不了: 0 });
    expect(r.名称待核?.map((x) => x.行号)).toEqual([2, 3, 4]);
    expect(r.名称待核?.[1].原因).toContain("客户名称和联系人姓名一样");
    const 页 = renderToStaticMarkup(createElement(名称待核清单, { 行: r.名称待核 }));
    expect(页).toContain("有 3 行客户名称要核对，已照常导入");
    expect(renderToStaticMarkup(createElement(没进明细, { 行: r.名称待核! }))).toContain("「佘园园」看着像人名");
    const 再 = await 分段导入(p, "表.xlsx", { batchId: r.batchId, 起: 0 });
    expect(再).toMatchObject({ 新建: 6, 名称待核: r.名称待核 });
    expect(await prisma.customer.count()).toBe(6);
    // 再导一遍全撞已有、没有新建：不列
    const 又 = await 执行导入(p, "表.xlsx");
    expect(又).toMatchObject({ ok: true, 新建: 0 });
    expect(又).not.toHaveProperty("名称待核");
  });

  it("执行导入同样列；不是企业版不带这一格", async () => {
    expect(await 执行导入(await 方案(), "表.xlsx")).toMatchObject({ 新建: 6, 名称待核: [{ 行号: 2 }, { 行号: 3 }, { 行号: 4 }, { 行号: 7 }] });
    await prisma.importRow.deleteMany();
    vi.stubEnv("CRM_ENTERPRISE", "");
    const 团 = await 执行导入({ 表头: ["姓名", "手机号"], 数据: [["巩总", "13900000901"]], 映射: 猜列(["姓名", "手机号"], 字段表(await getBusiness())), 重复行: "跳过" }, "表.xlsx");
    expect(团).toMatchObject({ ok: true, 新建: 1 });
    expect(团).not.toHaveProperty("名称待核");
  });
});

it("操作日志里确认过的名字取得回来", () => {
  expect(日志里确认过的(`新建客户「甲」${已确认单位名话(["佘园园", "佘方方"])}`)).toEqual(["佘园园", "佘方方"]);
  expect(日志里确认过的("改了客户「甲」")).toEqual([]);
});
