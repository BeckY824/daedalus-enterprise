/**
 * 1213A-B4 补做：项目删除 / 恢复 / 换客户（含撤销）/ 项目合并（含撤回）/ 导入撤回与恢复，客户「分配方式」在原事务里跟着项目重算
 * （总控定，依据 Even E-1236 三「客户这格不独立记值，只反映项目」）。
 * 每个入口一条执行级用例：真调入口函数，不是只扫源码。剩下没有有值的项目 = 保持原值；锁定三类不动；恢复 / 撤销按库里当时状态重算，不另记旧值。
 * 时间一律固定毫秒数，不依赖真实今天。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
const 登录 = vi.hoisted(() => ({ user: null as null | { id: string; name: string; email: string; role: string; title: string; avatar: null } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 登录.user, getCurrentUser: async () => 登录.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 删项目 } from "@/lib/project/db";
import { 恢复 } from "@/lib/enterprise/soft-delete";
import { 项目换客户, 撤销换客户 } from "@/lib/enterprise/project-move-customer";
import { 执行项目合并, 撤回项目合并 } from "@/lib/enterprise/project-merge";
import { 试跑 } from "@/lib/enterprise-import/report";
import { 写一批 as 只写一批, 定这批业务线, 分配方式被锁, 记没写的格 } from "@/lib/enterprise-import/apply";
import { 撤回一批, 恢复一批 } from "@/lib/enterprise-import/revert";
import { 导入分配方式已锁话 } from "@/lib/enterprise/assign-lock";
import { 收集后重算, 项目变了, 还原客户分配, 编码还原 } from "@/lib/enterprise/assign-write";
import type { 读出的表 } from "@/lib/enterprise-import/excel";
import type { 实体 } from "@/lib/enterprise-import/types";

type 人 = { id: string; name: string; role: string };
const 起 = 1_000_000_000_000;
let 老板: 人, 乙: 人, 序 = 0;

const 造人 = async (email: string, name: string, role: string, bizRole: string): Promise<人> => {
  const u = await raw.user.create({ data: { email, name, title: "", role, password: "x" } });
  await raw.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, role };
};
const 客户 = async (assignWay: string | null, assignLock: string | null = null) =>
  (await raw.customer.create({ data: { name: `测试客户${++序}`, phone: "", salesOwnerId: 乙.id, assignWay, assignLock } })).id;
const 项目 = async (customerId: string, 第几: number, assignMode: string | null) =>
  (await raw.project.create({ data: { name: `项目${++序}`, customerId, ownerId: 乙.id, creatorId: 乙.id, assignMode, createdAt: new Date(起 + 第几 * 1000) } })).id;
const 现值 = async (id: string) => (await raw.customer.findUniqueOrThrow({ where: { id }, select: { assignWay: true } })).assignWay;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  老板 = await 造人("boss", "老板", "ADMIN", "director");
  乙 = await 造人("yi", "乙", "SALES", "sales");
  await setSetting("business", { projectMode: true });
  登录.user = { ...乙, email: "yi", title: "", avatar: null };
});
afterEach(async () => { await 等通知推完(); vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(async () => { await resetDb(); await prisma.$disconnect(); });

describe("项目删除 / 从回收站恢复", () => {
  it("删掉最早那个项目：客户跟着变成剩下项目的值；恢复回来按库里当时状态再变回去", async () => {
    const c = await 客户("自动分配");
    const p1 = await 项目(c, 1, "自动分配");
    await 项目(c, 2, "指定分配");
    expect(await 删项目({ id: 老板.id, role: "ADMIN" }, p1)).toMatchObject({ ok: true });
    expect(await 现值(c)).toBe("指定分配");
    expect(await 恢复({ id: 老板.id, role: "ADMIN" }, "Project", p1)).toMatchObject({ ok: true });
    expect(await 现值(c)).toBe("自动分配");
  });

  it("删掉以后剩下的项目都没有分配方式：保持原值；锁定类（个人自持）和人工锁定的不动", async () => {
    const c = await 客户("指定分配");
    const p = await 项目(c, 1, "指定分配");
    await 项目(c, 2, null);
    expect(await 删项目({ id: 老板.id, role: "ADMIN" }, p)).toMatchObject({ ok: true });
    expect(await 现值(c)).toBe("指定分配"); // 剩下的项目全空 = 保持原值
    const 持 = await 客户("个人自持");
    const q = await 项目(持, 1, "自动分配");
    await 项目(持, 2, "指定分配");
    expect(await 删项目({ id: 老板.id, role: "ADMIN" }, q)).toMatchObject({ ok: true });
    expect(await 现值(持)).toBe("个人自持");
    const 锁 = await 客户("指定分配", "人工锁定");
    const r = await 项目(锁, 1, "自动分配");
    await 项目(锁, 2, "暂不分配");
    expect(await 删项目({ id: 老板.id, role: "ADMIN" }, r)).toMatchObject({ ok: true });
    expect(await 现值(锁)).toBe("指定分配");
  });
});

describe("项目换客户（含撤销）：新旧两位都算", () => {
  it("换走最早那个：旧客户变成剩下的值、新客户变成换来的值；撤销按库里当时状态各自变回去", async () => {
    const A = await 客户("指定分配");
    const p1 = await 项目(A, 1, "指定分配");
    await 项目(A, 2, "自动分配");
    const B = await 客户("自动分配");
    await 项目(B, 5, "自动分配");
    const r = await 项目换客户(prisma, p1, B, 乙, new Date(起 + 100_000));
    if (!r.ok) throw new Error(r.error);
    expect(await 现值(A)).toBe("自动分配");
    expect(await 现值(B)).toBe("指定分配"); // 换来的项目建得最早
    const u = await 撤销换客户(prisma, r.logId, 乙, new Date(起 + 101_000));
    expect(u).toEqual({ ok: true });
    expect(await 现值(A)).toBe("指定分配");
    expect(await 现值(B)).toBe("自动分配");
  });

  it("换走的是旧客户唯一有值的项目：旧客户保持原值（没有有值的项目）", async () => {
    const A = await 客户("指定分配");
    const p = await 项目(A, 1, "指定分配");
    await 项目(A, 2, null);
    const B = await 客户("暂不分配");
    await 项目(B, 3, null);
    const r = await 项目换客户(prisma, p, B, 乙, new Date(起 + 100_000));
    if (!r.ok) throw new Error(r.error);
    expect(await 现值(A)).toBe("指定分配");
    expect(await 现值(B)).toBe("指定分配");
  });
});

describe("项目合并（含撤回）：合并后一律重算，不带锁", () => {
  it("同客户两个线索合并：客户这格按名下项目重算；撤回合并也按库里当时状态重算", async () => {
    const c = await 客户("暂不分配"); // 故意和项目对不上
    const a = await 项目(c, 1, "自动分配");
    const b = await 项目(c, 2, "指定分配");
    const m = await 执行项目合并(prisma, a, b, 乙, { 已核未开票: true, 现在: new Date(起 + 100_000) });
    if (!m.ok) throw new Error(m.error);
    expect(await 现值(c)).toBe("自动分配");
    await raw.customer.update({ where: { id: c }, data: { assignWay: "暂不分配" } });
    expect(await 撤回项目合并(prisma, m.mergeId, 乙, new Date(起 + 101_000))).toMatchObject({ ok: true });
    expect(await 现值(c)).toBe("自动分配");
  });

  it("留下的项目所在客户是个人自持（锁定类）：合并后不动", async () => {
    const 持 = await 客户("个人自持");
    const a = await 项目(持, 1, "自动分配");
    const b = await 项目(持, 2, "指定分配");
    const m = await 执行项目合并(prisma, a, b, 乙, { 已核未开票: true, 现在: new Date(起 + 100_000) });
    if (!m.ok) throw new Error(m.error);
    expect(await 现值(持)).toBe("个人自持");
  });
});

describe("撤销还原带「没人工锁」条件（审查建议）", () => {
  it("撤销前被人工锁定过的客户不还", async () => {
    const c = await 客户("自动分配", "人工锁定");
    await prisma.$transaction((tx) => 还原客户分配(tx, [编码还原({ id: c, 旧: "暂不分配", 新: "自动分配" })], [c]));
    expect(await 现值(c)).toBe("自动分配");
  });
});

/* ───────── 导入：一趟（3 位客户、5 个项目）、撤回 / 恢复 ───────── */
const 写一批: typeof 只写一批 = async (id, ...r) => { await 定这批业务线(id, "外贸"); return 只写一批(id, ...r); };
const 表 = (名: string, 实体: 实体, 表头: string[], 行: string[][]): 读出的表 => ({ 名, 实体, 表头, 行, 行号: 行.map((_, i) => i + 2), 提醒: [] });
const 我 = { id: "tester-id", name: "测试员" };
const 导 = async (表们: 读出的表[]) => {
  const { 批次Id } = await 试跑({ 来源: "excel", 用户Id: 我.id, 表: 表们, 建议器: null });
  const r = await 写一批(批次Id, 我);
  expect(r.完了).toBe(true);
  return 批次Id;
};
const 按名 = async (name: string) => (await raw.customer.findFirstOrThrow({ where: { name } })).assignWay;

describe("导入", () => {
  beforeEach(async () => {
    await raw.user.create({ data: { id: 我.id, email: "t@x", name: 我.name, title: "管理员", role: "ADMIN", password: "x" } });
    await raw.user.create({ data: { email: "zw@x", name: "张伟", title: "销售", role: "SALES", password: "x" } });
  });

  it("一趟导 3 位客户、5 个项目：客户这格 = 名下最早项目的分配方式；表里的值被项目盖；项目含「展会」= 个人自持", async () => {
    const 客户头 = ["记录ID", "客户名称", "手机号码", "客户负责人", "分配方式"];
    const 商机头 = ["商机ID", "客户ID", "商机名称", "商机阶段", "商机金额", "负责人"];
    const id = await 导([
      表("客户.xlsx", "customer", 客户头, [["C1", "导入客户甲", "13800000001", "张伟", "指定分配"], ["C2", "导入客户乙", "13800000002", "张伟", "暂不分配"], ["C3", "导入客户丙", "13800000003", "张伟", ""]]),
      表("商机.xlsx", "opportunity", 商机头, [
        ["O1", "C1", "甲一期", "需求确认", "1万", "张伟"], ["O2", "C1", "甲二期", "需求确认", "1万", "张伟"],
        ["O3", "C2", "展会来的乙一", "需求确认", "1万", "张伟"], ["O4", "C2", "展会来的乙二", "需求确认", "1万", "张伟"],
        ["O5", "C3", "丙一期", "需求确认", "1万", "张伟"],
      ]),
    ]);
    expect(await raw.project.count()).toBe(5);
    expect(await 按名("导入客户甲")).toBe("自动分配");
    expect(await 按名("导入客户乙")).toBe("个人自持");
    expect(await 按名("导入客户丙")).toBe("自动分配"); // 表里空、事后有项目：回填
    expect(id).toBeTruthy();
  });

  it("M1：表里客户分配方式和项目不同，整批撤回：客户不会因为被重算成项目的值而留下；人工锁定过的仍算改过", async () => {
    const 客户头 = ["记录ID", "客户名称", "手机号码", "客户负责人", "分配方式"];
    const 批 = await 导([
      表("客户.xlsx", "customer", 客户头, [["C1", "撤回客户乙", "13800000021", "张伟", "指定分配"], ["C2", "撤回客户丙", "13800000022", "张伟", "指定分配"]]),
      表("商机.xlsx", "opportunity", ["商机ID", "客户ID", "商机名称", "商机阶段", "商机金额", "负责人"], [["O1", "C1", "乙的项目", "需求确认", "1万", "张伟"], ["O2", "C2", "丙的项目", "需求确认", "1万", "张伟"]]),
    ]);
    expect(await 按名("撤回客户乙")).toBe("自动分配"); // 项目盖过表里的值
    await raw.customer.update({ where: { id: (await raw.customer.findFirstOrThrow({ where: { name: "撤回客户丙" } })).id }, data: { assignLock: "人工锁定", assignWay: "暂不分配" } });
    const r = await 撤回一批(批, 我);
    expect(await raw.customer.count({ where: { name: "撤回客户乙" } })).toBe(0); // 乙撤掉了
    expect(await raw.customer.count({ where: { name: "撤回客户丙" } })).toBe(1); // 丙被人工改过，仍留下
    expect(r.留下数).toBeGreaterThanOrEqual(1);
  });

  it("M2：再导入不盖锁定的分配方式（人工锁定 / 个人自持 / 公海捞取）；没锁的照写", async () => {
    const 客户头 = ["记录ID", "客户名称", "手机号码", "客户负责人", "分配方式"];
    const 行 = (方式: string) => 表("客户.xlsx", "customer", 客户头, [["C1", "再导客户甲", "13800000031", "张伟", 方式], ["C2", "再导客户乙", "13800000032", "张伟", 方式], ["C3", "再导客户丙", "13800000033", "张伟", 方式], ["C4", "再导客户丁", "13800000034", "张伟", 方式]]);
    await 导([行("指定分配")]);
    const id = async (n: string) => (await raw.customer.findFirstOrThrow({ where: { name: n } })).id;
    await raw.customer.update({ where: { id: await id("再导客户甲") }, data: { assignLock: "人工锁定" } });
    await raw.customer.update({ where: { id: await id("再导客户乙") }, data: { assignWay: "个人自持" } });
    await raw.customer.update({ where: { id: await id("再导客户丙") }, data: { assignWay: "公海捞取", assignLock: "公海捞取" } });
    await 导([行("暂不分配")]);
    expect(await 按名("再导客户甲")).toBe("指定分配");
    expect(await 按名("再导客户乙")).toBe("个人自持");
    expect(await 按名("再导客户丙")).toBe("公海捞取");
    expect(await 按名("再导客户丁")).toBe("暂不分配");
  });

  it("1213A-small4 第 6 条：再导入遇到分配方式已锁定的客户，这一格不改、结果明细写明原因，同一行别的格照写；没锁的不记", async () => {
    const 头 = ["记录ID", "客户名称", "手机号码", "客户负责人", "分配方式", "备注"];
    const 行 = (方式: string, 备注: string) => 表("客户.xlsx", "customer", 头, [["C1", "说明客户甲", "13800000061", "张伟", 方式, 备注], ["C2", "说明客户乙", "13800000062", "张伟", 方式, 备注], ["C3", "说明客户丙", "13800000063", "张伟", 方式, 备注]]);
    await 导([行("指定分配", "旧备注")]);
    const 客 = (n: string) => raw.customer.findFirstOrThrow({ where: { name: n } });
    await raw.customer.update({ where: { id: (await 客("说明客户甲")).id }, data: { assignLock: "人工锁定" } });
    await raw.customer.update({ where: { id: (await 客("说明客户乙")).id }, data: { assignWay: "个人自持" } }); // 老数据没标记
    const 批 = await 导([行("暂不分配", "新备注")]);
    for (const n of ["说明客户甲", "说明客户乙", "说明客户丙"]) expect((await 客(n)).remark).toBe("新备注");
    expect(await 按名("说明客户甲")).toBe("指定分配");
    expect(await 按名("说明客户乙")).toBe("个人自持");
    expect(await 按名("说明客户丙")).toBe("暂不分配");
    const 明细 = JSON.parse((await raw.entImportBatch.findUniqueOrThrow({ where: { id: 批 }, select: { note: true } })).note ?? "[]") as { 外部ID: string; 原因: string }[];
    // 审后修 3：锁定的几位合成一条（写明多少位 + 前若干个编号），不再一位一条
    const 锁条 = 明细.filter((x) => x.原因.startsWith(导入分配方式已锁话));
    expect(锁条).toHaveLength(1);
    expect(锁条[0].原因).toContain("共 2 位");
    expect(锁条[0].原因).toContain("C1");
    expect(锁条[0].原因).toContain("C2");
    expect(锁条[0].原因).not.toContain("C3");
    expect(导入分配方式已锁话).toBe("分配方式已锁定，没有改");
  });

  it("审后修 3：锁定合并条只占一条、不占 200 条明细名额；位数照实累加，编号只留前 10 个", async () => {
    const 头 = ["记录ID", "客户名称", "手机号码", "客户负责人"];
    const 批 = await 导([表("客户.xlsx", "customer", 头, [["C1", "合并客户甲", "13800000081", "张伟"]])]);
    await raw.$transaction(async (tx) => {
      for (let i = 0; i < 250; i++) await 记没写的格(tx, 批, { 实体: "customer", 外部ID: `X${i}` }, 导入分配方式已锁话);
      for (let i = 0; i < 205; i++) await 记没写的格(tx, 批, { 实体: "customer", 外部ID: `Y${i}` }, "别的原因");
    }, { timeout: 60_000 });
    const 明细 = JSON.parse((await raw.entImportBatch.findUniqueOrThrow({ where: { id: 批 }, select: { note: true } })).note ?? "[]") as { 外部ID: string; 原因: string }[];
    const 锁条 = 明细.filter((x) => x.原因.startsWith(导入分配方式已锁话));
    expect(锁条).toHaveLength(1);
    expect(锁条[0].原因).toContain("共 250 位");
    expect(锁条[0].原因).toContain("X9");
    expect(锁条[0].原因).not.toContain("X10");
    expect(明细.filter((x) => x.原因 === "别的原因")).toHaveLength(200);
  }, 90_000);

  it("M2 改名：「公海捞取」在设置里改成展会项目后，现名的客户再导入不盖、撤回也不盖回旧值", async () => {
    await raw.entDictItem.upsert({ where: { id: "dict-assign-2" }, create: { id: "dict-assign-2", kind: "assign", name: "展会项目", sort: 2, active: true }, update: { name: "展会项目" } });
    const 头 = ["记录ID", "客户名称", "手机号码", "客户负责人", "分配方式"];
    const 行 = (方式: string) => 表("客户.xlsx", "customer", 头, [["C1", "改名客户甲", "13800000061", "张伟", 方式], ["C2", "改名客户乙", "13800000062", "张伟", 方式]]);
    await 导([行("指定分配")]);
    const id = async (n: string) => (await raw.customer.findFirstOrThrow({ where: { name: n } })).id;
    await raw.customer.update({ where: { id: await id("改名客户甲") }, data: { assignWay: "展会项目" } }); // 改名后新领的，没标记
    await raw.customer.update({ where: { id: await id("改名客户乙") }, data: { assignWay: "公海捞取" } }); // 改名前领的，存着原名
    const 批 = await 导([行("暂不分配")]);
    expect(await 按名("改名客户甲")).toBe("展会项目");
    expect(await 按名("改名客户乙")).toBe("公海捞取");
    await 撤回一批(批, 我);
    expect(await 按名("改名客户甲")).toBe("展会项目");
    expect(await 按名("改名客户乙")).toBe("公海捞取");
  });

  it("M2 改名后原名被别的项占了：存着原名的客户不再算锁，现名 / 个人自持 / 人工锁定仍锁；同一事务字典只读一次（撤回「一致吗」复用这份缓存、不再自己读字典）", async () => {
    await raw.entDictItem.upsert({ where: { id: "dict-assign-2" }, create: { id: "dict-assign-2", kind: "assign", name: "展会项目", sort: 2, active: true }, update: { name: "展会项目" } });
    await raw.entDictItem.create({ data: { id: "occupy-item", kind: "assign", name: "公海捞取", sort: 9, active: true } }); // 设置里又新加了一项叫「公海捞取」
    const 头 = ["记录ID", "客户名称", "手机号码", "客户负责人", "分配方式"];
    await 导([表("客户.xlsx", "customer", 头, [["C1", "占名客户甲", "13800000071", "张伟", "指定分配"], ["C2", "占名客户乙", "13800000072", "张伟", "指定分配"]])]);
    const 甲 = (await raw.customer.findFirstOrThrow({ where: { name: "占名客户甲" } })).id;
    const 乙 = (await raw.customer.findFirstOrThrow({ where: { name: "占名客户乙" } })).id;
    await raw.customer.update({ where: { id: 乙 }, data: { assignLock: "人工锁定" } });
    const 数: Record<string, number> = {};
    const 计 = (表: object) => new Proxy(表, { get: (t, m) => (typeof (t as never)[m] === "function" ? (...a: never[]) => { 数[String(m)] = (数[String(m)] ?? 0) + 1; return ((t as never)[m] as (...x: never[]) => unknown)(...a); } : (t as never)[m]) });
    const 结 = await raw.$transaction(async (tx) => {
      const t = { customer: tx.customer, entDictItem: 计(tx.entDictItem) } as unknown as typeof tx;
      return [
        await 分配方式被锁(t, 甲, "公海捞取"), // 原名被别的项占了：不再认
        await 分配方式被锁(t, 甲, "展会项目"), // 现名：锁
        await 分配方式被锁(t, 甲, "个人自持"), // 没改名的另一类：锁
        await 分配方式被锁(t, 甲, "指定分配"),
        await 分配方式被锁(t, 乙, "指定分配"), // 人工锁定标记：锁
        await 分配方式被锁(t, 甲, ""),
      ];
    });
    expect(结).toEqual([false, true, true, false, true, false]);
    expect(数.findMany).toBe(1); // 同一个事务里整趟只读一次字典
    // 撤回比对拆到了 revert-followup-back.ts：复用缓存那份的调用在那里，两个撤回文件都不许自己读字典
    const 读源 = (f: string) => fs.readFileSync(path.join(__dirname, "../src/lib/enterprise-import", f), "utf8");
    expect(读源("revert-followup-back.ts")).toContain("锁定名们(tx)");
    for (const f of ["revert.ts", "revert-followup-back.ts"]) expect(读源(f), f).not.toContain("读锁定名表");
  });

  it("审后修 1：遇锁没写的不记进导入记录，同一行别的格照样撤得回；撤回再恢复不盖锁定的值", async () => {
    const 头 = ["记录ID", "客户名称", "手机号码", "客户负责人", "分配方式", "备注"];
    const 行 = (方式: string, 备注: string) => 表("客户.xlsx", "customer", 头, [["C1", "锁行客户甲", "13800000041", "张伟", 方式, 备注], ["C2", "锁行客户乙", "13800000042", "张伟", 方式, 备注]]);
    await 导([行("指定分配", "旧备注")]);
    const 客 = (n: string) => raw.customer.findFirstOrThrow({ where: { name: n } });
    await raw.customer.update({ where: { id: (await 客("锁行客户甲")).id }, data: { assignLock: "人工锁定" } });
    await raw.customer.update({ where: { id: (await 客("锁行客户乙")).id }, data: { assignWay: "公海捞取" } }); // 老数据没标记
    const 批 = await 导([行("暂不分配", "新备注")]);
    expect((await 客("锁行客户甲")).remark).toBe("新备注");
    expect(await 撤回一批(批, 我)).toMatchObject({ 完了: true, 留下数: 0 });
    expect((await 客("锁行客户甲")).remark).toBe("旧备注");
    await 恢复一批(批, 我);
    for (const [n, 值] of [["锁行客户甲", "指定分配"], ["锁行客户乙", "公海捞取"]] as const) expect(await 客(n)).toMatchObject({ remark: "新备注", assignWay: 值 });
  });

  it("审后修 2：导入改过分配方式、之后从公海领走（公海捞取、没标记）的，撤回不盖回旧值", async () => {
    const 头 = ["记录ID", "客户名称", "手机号码", "客户负责人", "分配方式"];
    const 行 = (方式: string) => 表("客户.xlsx", "customer", 头, [["C1", "领走客户", "13800000051", "张伟", 方式]]);
    await 导([行("指定分配")]);
    const 批 = await 导([行("暂不分配")]);
    expect(await 按名("领走客户")).toBe("暂不分配");
    await raw.customer.updateMany({ where: { name: "领走客户" }, data: { assignWay: "公海捞取" } });
    await 撤回一批(批, 我);
    expect(await 按名("领走客户")).toBe("公海捞取");
  });

  describe("T-0710：撤回 / 恢复写回前归一成五值", () => {
    const 头 = ["记录ID", "客户名称", "手机号码", "客户负责人", "分配方式", "备注"];
    const 行 = (方式: string, 备注: string) => 表("客户.xlsx", "customer", 头, [["C1", "归一客户", "13800000081", "张伟", 方式, 备注]]);
    const 客 = () => raw.customer.findFirstOrThrow({ where: { name: "归一客户" } });
    const 改导入记录 = async (批: string, 格: "before" | "written", 值: string) => {
      const r = await raw.entImportRow.findFirstOrThrow({ where: { batchId: 批, entity: "customer" } });
      await raw.entImportRow.update({ where: { id: r.id }, data: { [格]: JSON.stringify({ ...JSON.parse(r[格] as string), assignWay: 值 }) } });
    };
    it("改过的：导入前是旧值「自持」，撤回写成个人自持；恢复回导入后的值，再撤一次也撤得动", async () => {
      await 导([行("指定分配", "旧备注")]);
      const 批 = await 导([行("暂不分配", "新备注")]);
      await 改导入记录(批, "before", "自持");
      expect(await 撤回一批(批, 我)).toMatchObject({ 完了: true, 留下数: 0 });
      expect(await 客()).toMatchObject({ assignWay: "个人自持", remark: "旧备注" });
      expect(await 恢复一批(批, 我)).toMatchObject({ 完了: true, 留下数: 0 });
      expect(await 客()).toMatchObject({ assignWay: "暂不分配", remark: "新备注" });
      expect(await 撤回一批(批, 我)).toMatchObject({ 完了: true, 留下数: 0 });
      expect((await 客()).assignWay).toBe("个人自持");
    });
    it("改过的：归不进五种的留现值、记进「留下」，同一行别的格照撤", async () => {
      await 导([行("指定分配", "旧备注")]);
      const 批 = await 导([行("暂不分配", "新备注")]);
      await 改导入记录(批, "before", "乱写");
      expect(await 撤回一批(批, 我)).toMatchObject({ 完了: true, 留下数: 1 });
      expect(await 客()).toMatchObject({ assignWay: "暂不分配", remark: "旧备注" });
    });
    it("恢复：导入记录里是旧值也归一", async () => {
      await 导([行("指定分配", "旧备注")]);
      const 批 = await 导([行("暂不分配", "新备注")]);
      expect(await 撤回一批(批, 我)).toMatchObject({ 留下数: 0 });
      await 改导入记录(批, "written", "非自持");
      expect(await 恢复一批(批, 我)).toMatchObject({ 完了: true, 留下数: 0 });
      expect((await 客()).assignWay).toBe("指定分配");
    });
    it("建回客户：快照里的旧值归一后再建、之后还能再撤；归不进的留空并记进「留下」", async () => {
      const 改快照 = async (批: string, 值: string) => {
        const t = await raw.entTrash.findFirstOrThrow({ where: { batchId: 批, entity: "customer", restoredAt: null } });
        await raw.entTrash.update({ where: { id: t.id }, data: { data: JSON.stringify({ ...JSON.parse(t.data), assignWay: 值 }) } });
      };
      const 批 = await 导([行("指定分配", "备注")]);
      expect(await 撤回一批(批, 我)).toMatchObject({ 留下数: 0 });
      await 改快照(批, "公海领取");
      await 改导入记录(批, "written", "公海领取");
      expect(await 恢复一批(批, 我)).toMatchObject({ 完了: true, 留下数: 0 });
      expect((await 客()).assignWay).toBe("公海捞取");
      expect(await 撤回一批(批, 我)).toMatchObject({ 完了: true, 留下数: 0 });
      await 改快照(批, "乱写");
      expect(await 恢复一批(批, 我)).toMatchObject({ 完了: true, 留下数: 1 });
      expect((await 客()).assignWay).toBeNull();
    });
  });

  it("撤回只导项目的那一批：客户按剩下的项目重算；恢复回来再重算", async () => {
    const 头 = ["记录ID", "客户名称", "手机号码", "客户负责人"];
    await 导([表("客户.xlsx", "customer", 头, [["C1", "撤回客户甲", "13800000011", "张伟"]])]);
    const c = (await raw.customer.findFirstOrThrow({ where: { name: "撤回客户甲" } })).id;
    await 项目(c, 4_000_000_000, "指定分配"); // 远在之后建的一个项目（固定毫秒数），导入的项目更早
    const 批 = await 导([表("商机.xlsx", "opportunity", ["商机ID", "客户ID", "商机名称", "商机阶段", "商机金额", "负责人"], [["O1", "C1", "撤回客户的导入项目", "需求确认", "1万", "张伟"]])]);
    expect(await 现值(c)).toBe("自动分配");
    expect(await 撤回一批(批, 我)).toMatchObject({ 状态: "reverted", 完了: true });
    expect(await 现值(c)).toBe("指定分配");
    expect(await 恢复一批(批, 我)).toMatchObject({ 状态: "done", 完了: true });
    expect(await 现值(c)).toBe("自动分配");
  });
});

/* ───────── 5,000 行量级（编造库）：重算那一步几句、多花几毫秒 ───────── */
describe("量级：5,000 位客户各一个项目，一趟收集后重算", () => {
  it("发出去的库调用是个位到两位数（按段），不随人数线性涨；耗时只打印、不设阈值", async () => {
    const 数量 = 5000;
    const 段 = 500;
    for (let 起点 = 0; 起点 < 数量; 起点 += 段) {
      await raw.customer.createMany({ data: Array.from({ length: 段 }, (_, i) => ({ id: `perf-c${起点 + i}`, name: `量级${起点 + i}`, phone: "", salesOwnerId: 乙.id, assignWay: "暂不分配" })) });
      await raw.project.createMany({ data: Array.from({ length: 段 }, (_, i) => ({ id: `perf-p${起点 + i}`, name: `量级项${起点 + i}`, customerId: `perf-c${起点 + i}`, ownerId: 乙.id, creatorId: 乙.id, assignMode: "自动分配", createdAt: new Date(起 + i * 1000) })) });
    }
    const ids = Array.from({ length: 数量 }, (_, i) => `perf-c${i}`);
    const 数: Record<string, number> = {};
    const 计 = (名: string, t: object) => new Proxy(t, { get: (o, m) => (typeof (o as never)[m] === "function" ? (...a: never[]) => { 数[`${名}.${String(m)}`] = (数[`${名}.${String(m)}`] ?? 0) + 1; return ((o as never)[m] as (...x: never[]) => unknown)(...a); } : (o as never)[m]) });
    const 开始 = process.hrtime.bigint();
    await prisma.$transaction(async (tx) => {
      const 包 = { customer: 计("customer", tx.customer), project: 计("project", tx.project), entDictItem: 计("entDictItem", tx.entDictItem) } as unknown as typeof tx;
      await 收集后重算(包, async () => { await 项目变了(包, ids); });
    }, { timeout: 120_000 });
    const 毫秒 = Number(process.hrtime.bigint() - 开始) / 1e6;
    const 总 = Object.values(数).reduce((a, b) => a + b, 0);
    console.log(`[1213A-B4 量级] ${数量} 位客户重算一趟：${毫秒.toFixed(0)} 毫秒，库调用 ${总} 次`, JSON.stringify(数));
    expect(await raw.customer.count({ where: { assignWay: "自动分配" } })).toBe(数量);
    expect(总).toBeLessThanOrEqual(60);
  });
});
