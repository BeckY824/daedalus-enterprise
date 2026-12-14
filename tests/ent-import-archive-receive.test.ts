/**
 * 1215A-06：归档导入（迁移导入 enterprise-import）接「接收关」和管理员暂停（E-1137 第三节：名单里写到暂停的人名下的行，预览标出、改了负责人再导）。
 * 负责人落到「手动暂停 / 回收满（1215A-06c：禁止不拦） / 本人关了接收」的人名下的新增行（客户 / 线索 / 项目）整条不导；以前导过的（更新）不拦；
 * 试跑后才暂停的（导到一半）在写的那一刻再判，记进失败明细。休息日不算（运维动作）。时钟用全局注入的接收时钟，数据全是编的。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 试跑 } from "@/lib/enterprise-import/report";
import { 写一批 as 只写一批, 定这批业务线 } from "@/lib/enterprise-import/apply";
import { 清洗, 空索引 } from "@/lib/enterprise-import/clean";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { 存回收上限, 记回收 } from "@/lib/enterprise/recycle-cap";
import { 存本人接收 } from "@/lib/enterprise/receive-self";
import { 接收现在 } from "@/lib/enterprise/receive-clock";
import { 定冲突 } from "@/lib/enterprise-import/resolve";
import { 导入落暂停话 } from "@/lib/enterprise/receive-pause";
import type { 读出的表 } from "@/lib/enterprise-import/excel";
import type { 实体, 原始记录, 映射 } from "@/lib/enterprise-import/types";

const 写一批: typeof 只写一批 = async (id, ...r) => { await 定这批业务线(id, "外贸"); return 只写一批(id, ...r); };
const 表 = (名: string, 实体: 实体, 表头: string[], 行: string[][]): 读出的表 => ({ 名, 实体, 表头, 行, 行号: 行.map((_, i) => i + 2), 提醒: [] });
const 客户表 = () => 表("客户.xlsx", "customer", ["记录ID", "客户名称", "手机号码", "客户负责人"], [
  ["C1", "编造客户甲", "13800000001", "张伟"],
  ["C2", "编造客户乙", "13800000002", "李娜"],
]);
const 线索表 = () => 表("线索.xlsx", "lead", ["线索ID", "线索名称", "联系人", "电话", "负责人"], [["L1", "编造线索", "陈总", "13600000001", "张伟"]]);
const 我 = { id: "tester-id", name: "测试员" };
const 映射样 = (): 映射 => ({ 列: {}, 负责人: { 张伟: "u-zhang", 李娜: "u-li" }, 值: { 阶段: {}, 线索状态: {}, 跟进类型: {}, 跟进状态: {} }, 默认负责人Id: "" });
let 张伟 = "";
let 李娜 = "";

type 态 = "暂停" | "禁止" | "回收满" | "关了";
const 进入 = async (id: string, t: 态) => {
  if (t === "关了") await 存本人接收(id, { 接收: false });
  else if (t === "回收满") {
    const 现在 = 接收现在();
    await 存回收上限({ 超时: 1, 沉睡: null, 能自领公海: false }, new Date(现在.getTime() - 3600_000));
    await 记回收(id, "超时", `对象-${id}`, new Date(现在.getTime() - 1800_000));
  } else {
    await setSetting(规则.线索分配.key, true);
    await setSetting(自动分配不参与key, { [id]: t });
  }
  invalidateSettingsCache();
};

afterEach(() => { vi.unstubAllEnvs(); });
beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await prisma.user.create({ data: { id: 我.id, email: "t@x", name: 我.name, title: "管理员", role: "ADMIN", password: "x" } });
  张伟 = (await prisma.user.create({ data: { email: "zw@x", name: "张伟", title: "销售", role: "SALES", password: "x" } })).id;
  李娜 = (await prisma.user.create({ data: { email: "ln@x", name: "李娜", title: "销售", role: "SALES", password: "x" } })).id;
  await prisma.entMember.createMany({ data: [{ userId: 张伟, bizRole: "sales", line: "外贸" }, { userId: 李娜, bizRole: "sales", line: "外贸" }] });
});
afterAll(() => prisma.$disconnect());

describe.each<态>(["暂停", "回收满", "关了"])("归档导入：负责人 %s", (t) => {
  it("试跑：落到他名下的新增行标「负责人暂停接收」不导，别人的行照常；正式导入只写别人的", async () => {
    await 进入(张伟, t);
    const { 批次Id } = await 试跑({ 来源: "excel", 用户Id: 我.id, 表: [客户表(), 线索表()], 建议器: null });
    const 批 = await prisma.entImportBatch.findUniqueOrThrow({ where: { id: 批次Id } });
    const 计划 = JSON.parse(批.plan ?? "[]") as { 实体: string; 外部ID: string }[];
    expect(计划.map((w) => w.外部ID).sort()).toEqual(["C2"]);
    const r = await 写一批(批次Id, 我);
    expect(r).toMatchObject({ 状态: "done", 新建: 1, 失败: 0 });
    expect(await prisma.customer.count({ where: { name: "编造客户甲" } })).toBe(0);
    expect(await prisma.lead.count({ where: { name: "编造线索" } })).toBe(0);
    expect(await prisma.customer.count({ where: { name: "编造客户乙", salesOwnerId: 李娜 } })).toBe(1);
  });
  it("导到一半：试跑时没暂停，写之前才暂停 → 写的那一刻拦，记进失败明细，别人的照写", async () => {
    const { 批次Id } = await 试跑({ 来源: "excel", 用户Id: 我.id, 表: [客户表()], 建议器: null });
    await 进入(张伟, t);
    const r = await 写一批(批次Id, 我);
    expect(r).toMatchObject({ 新建: 1, 失败: 1 });
    expect(await prisma.customer.count({ where: { name: "编造客户甲" } })).toBe(0);
    const 批 = await prisma.entImportBatch.findUniqueOrThrow({ where: { id: 批次Id } });
    expect(批.note).toContain(导入落暂停话(t));
  });
});

describe("清洗：纯函数口径", () => {
  const 映射样: 映射 = {
    列: { customer: { 外部: "id", 名称: "name", 电话: "phone", 负责人: "owner" } },
    负责人: { 张伟: "u-zhang", 李娜: "u-li" },
    值: { 阶段: {}, 线索状态: {}, 跟进类型: {}, 跟进状态: {} },
    默认负责人Id: "",
  };
  const 条 = (外部: string, 负责: string): 原始记录 => ({ 实体: "customer", 外部ID: 外部, 字段: { 外部, 名称: `客户${外部}`, 电话: `1390000${外部.padStart(4, "0")}`, 负责人: 负责 }, 行号: 2, 出处: "t.xlsx" });
  it("以前导过的（引用里有）是更新，不拦；没导过的拦；没给不接收名单 = 不查", () => {
    const 索引 = { ...空索引(), 不接收负责人: new Map([["u-zhang", "暂停" as const]]) };
    索引.引用.set("customer|1", "local-1");
    const 出 = 清洗([条("1", "张伟"), 条("2", "张伟"), 条("3", "李娜")], 映射样, 索引);
    expect(出.待写.map((w) => w.外部ID).sort()).toEqual(["1", "3"]);
    expect(出.问题.filter((p) => p.类别 === "负责人暂停接收").map((p) => [p.外部ID, p.级别])).toEqual([["2", "跳过"]]);
    expect(清洗([条("2", "张伟")], 映射样, 空索引()).待写.length).toBe(1);
  });
});

describe("1215A-06c：禁止不拦；已有的行负责人变成暂停的人不改负责人，没变的照常更新", () => {
  it("禁止：落到他名下的新增行照导（禁止只挡自动、指定）", async () => {
    await 进入(张伟, "禁止");
    const { 批次Id } = await 试跑({ 来源: "excel", 用户Id: 我.id, 表: [客户表()], 建议器: null });
    expect(await 写一批(批次Id, 我)).toMatchObject({ 状态: "done", 新建: 2, 失败: 0 });
    expect(await prisma.customer.count({ where: { name: "编造客户甲", salesOwnerId: 张伟 } })).toBe(1);
  });

  const 导 = async (表们: 读出的表[]) => { const { 批次Id } = await 试跑({ 来源: "excel", 用户Id: 我.id, 表: 表们, 建议器: null }); return { 批次Id, r: await 写一批(批次Id, 我) }; };
  const 客 = (名甲: string, 负甲: string, 名乙: string, 负乙: string) => 表("客户.xlsx", "customer", ["记录ID", "客户名称", "手机号码", "客户负责人"], [["C1", 名甲, "13800000001", 负甲], ["C2", 名乙, "13800000002", 负乙]]);

  it("客户：负责人真的换成暂停的人 → 不改负责人、记进没写进去的；没换的那行照常更新名称", async () => {
    await 导([客("编造客户甲", "李娜", "编造客户乙", "李娜")]);
    await 进入(张伟, "暂停");
    const { 批次Id } = await 导([客("编造客户甲新名", "张伟", "编造客户乙新名", "李娜")]);
    expect((await prisma.customer.findFirstOrThrow({ where: { name: "编造客户甲新名" } })).salesOwnerId).toBe(李娜);
    expect((await prisma.customer.findFirstOrThrow({ where: { name: "编造客户乙新名" } })).salesOwnerId).toBe(李娜);
    expect((await prisma.entImportBatch.findUniqueOrThrow({ where: { id: 批次Id } })).note).toContain(导入落暂停话("暂停"));
  });
  it("客户：原来就在暂停的人名下、负责人没变 → 照常更新其他格、不记没写", async () => {
    await 导([客("编造客户甲", "张伟", "编造客户乙", "李娜")]);
    await 进入(张伟, "暂停");
    const { 批次Id } = await 导([客("编造客户甲新名", "张伟", "编造客户乙", "李娜")]);
    expect((await prisma.customer.findFirstOrThrow({ where: { name: "编造客户甲新名" } })).salesOwnerId).toBe(张伟);
    expect((await prisma.entImportBatch.findUniqueOrThrow({ where: { id: 批次Id } })).note ?? "").not.toContain("负责人没改");
  });
  it("线索：负责人换成暂停的人 → 不改负责人；没换的照常更新", async () => {
    const 线 = (名: string, 负: string) => 表("线索.xlsx", "lead", ["线索ID", "线索名称", "联系人", "电话", "负责人"], [["L1", 名, "陈总", "13600000001", 负], ["L2", `${名}二`, "陈总", "13600000002", "李娜"]]);
    await 导([线("编造线索", "李娜")]);
    await 进入(张伟, "暂停");
    const { 批次Id } = await 导([线("编造线索新", "张伟")]);
    expect((await prisma.lead.findFirstOrThrow({ where: { name: "编造线索新" } })).ownerId).toBe(李娜);
    expect((await prisma.lead.findFirstOrThrow({ where: { name: "编造线索新二" } })).ownerId).toBe(李娜);
    expect((await prisma.entImportBatch.findUniqueOrThrow({ where: { id: 批次Id } })).note).toContain(导入落暂停话("暂停"));
  });
  it("项目：负责人换成暂停的人 → 不改负责人；报告里说「负责人暂停接收」，不说找不到客户（客户行被拦时）", async () => {
    const 商 = (名: string, 负: string) => 表("商机.xlsx", "opportunity", ["商机ID", "客户ID", "商机名称", "商机阶段", "负责人"], [["O1", "C2", 名, "需求确认", 负]]);
    await 导([客("编造客户甲", "李娜", "编造客户乙", "李娜"), 商("编造项目", "李娜")]);
    await 进入(张伟, "暂停");
    const { 批次Id } = await 导([客("编造客户甲", "李娜", "编造客户乙", "李娜"), 商("编造项目新", "张伟")]);
    expect((await prisma.project.findFirstOrThrow({ where: { name: "编造项目新" } })).ownerId).toBe(李娜);
    expect((await prisma.entImportBatch.findUniqueOrThrow({ where: { id: 批次Id } })).note).toContain(导入落暂停话("暂停"));
  });
  it("清洗：被拦客户名下的项目 / 联系人写「负责人暂停接收」，不写「找不到客户」", () => {
    const 索引 = { ...空索引(), 不接收负责人: new Map([["u-zhang", "暂停" as const]]) };
    const 映 = { ...映射样(), 列: { customer: { 外部: "id", 名称: "name", 电话: "phone", 负责人: "owner" }, opportunity: { 外部: "id", 客户: "customerRef", 名称: "name" } } } as unknown as 映射;
    const 客记: 原始记录 = { 实体: "customer", 外部ID: "1", 字段: { 外部: "1", 名称: "客户1", 电话: "13900000001", 负责人: "张伟" }, 行号: 2, 出处: "t.xlsx" };
    const 商记: 原始记录 = { 实体: "opportunity", 外部ID: "9", 字段: { 外部: "9", 客户: "1", 名称: "商机9" }, 行号: 2, 出处: "t.xlsx" };
    const 出 = 清洗([客记, 商记], 映, 索引);
    const 类 = 出.问题.filter((p) => p.外部ID === "9").map((p) => p.类别);
    expect(类).not.toContain("找不到客户");
    expect(类).toContain("负责人暂停接收");
  });
});

describe("1215A-06d：定冲突「采用原系统」新负责人在暂停中 = 负责人不写、其余格照写、记进没写进去的；恢复后同一份表再导能写进去", () => {
  const 导 = async (表们: 读出的表[]) => { const { 批次Id } = await 试跑({ 来源: "excel", 用户Id: 我.id, 表: 表们, 建议器: null }); return { 批次Id, r: await 写一批(批次Id, 我) }; };
  let 王五 = "";
  beforeEach(async () => {
    王五 = (await prisma.user.create({ data: { email: "ww@x", name: "王五", title: "销售", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: 王五, bizRole: "sales", line: "外贸" } });
  });
  const 客 = (名: string, 负: string) => 表("客户.xlsx", "customer", ["记录ID", "客户名称", "手机号码", "客户负责人", "备注"], [["C1", 名, "13800000001", 负, "原系统备注"]]);
  const 线 = (名: string, 负: string) => 表("线索.xlsx", "lead", ["线索ID", "线索名称", "联系人", "电话", "负责人"], [["L1", 名, "陈总", "13600000001", 负]]);
  const 商 = (名: string, 负: string) => 表("商机.xlsx", "opportunity", ["商机ID", "客户ID", "商机名称", "商机阶段", "负责人"], [["O1", "C1", 名, "需求确认", 负]]);
  const 定 = async (批次Id: string) => {
    const 冲 = await prisma.entConflict.findFirstOrThrow({ where: { status: "待定" } });
    expect(冲.batchId).toBe(批次Id);
    return 定冲突([冲.id], "采用原系统", 我);
  };
  const 没写话 = async (批次Id: string) => (await prisma.entImportBatch.findUniqueOrThrow({ where: { id: 批次Id } })).note ?? "";

  it("客户：负责人和名称都冲突，新负责人暂停 → 名称照写、负责人不写、说明进没写进去的", async () => {
    await 导([客("编造客户甲", "张伟")]);
    await prisma.customer.updateMany({ data: { name: "我们改名", salesOwnerId: 王五 } });
    const { 批次Id } = await 导([客("原系统改名", "李娜")]);
    await 进入(李娜, "暂停");
    const r = await 定(批次Id);
    expect(r.定了).toBe(1);
    const c = await prisma.customer.findFirstOrThrow();
    expect(c.name).toBe("原系统改名");
    expect(c.salesOwnerId).toBe(王五);
    expect(await 没写话(r.批次Id!)).toContain("负责人没改");
  });
  it("线索：同上", async () => {
    await 导([线("编造线索", "张伟")]);
    await prisma.lead.updateMany({ data: { name: "我们改名", ownerId: 王五 } });
    const { 批次Id } = await 导([线("原系统改名", "李娜")]);
    await 进入(李娜, "暂停");
    const r = await 定(批次Id);
    const l = await prisma.lead.findFirstOrThrow();
    expect(l.name).toBe("原系统改名");
    expect(l.ownerId).toBe(王五);
    expect(await 没写话(r.批次Id!)).toContain("负责人没改");
  });
  it("项目：同上", async () => {
    await 导([客("编造客户甲", "张伟"), 商("编造项目", "张伟")]);
    await prisma.project.updateMany({ data: { name: "我们改名", ownerId: 王五 } });
    const { 批次Id } = await 导([客("编造客户甲", "张伟"), 商("原系统改名", "李娜")]);
    await 进入(李娜, "暂停");
    const r = await 定(批次Id);
    const p = await prisma.project.findFirstOrThrow();
    expect(p.name).toBe("原系统改名");
    expect(p.ownerId).toBe(王五);
    expect(await 没写话(r.批次Id!)).toContain("负责人没改");
  });
  it("没暂停时照常把负责人换成原系统的人（对照）", async () => {
    await 导([客("编造客户甲", "张伟")]);
    await prisma.customer.updateMany({ data: { name: "我们改名", salesOwnerId: 王五 } });
    const { 批次Id } = await 导([客("原系统改名", "李娜")]);
    await 定(批次Id);
    expect((await prisma.customer.findFirstOrThrow()).salesOwnerId).toBe(李娜);
  });
  it("冲突路径：负责人没写进去的行不记完整指纹，那人恢复后同一份表再导重新比对、再点采用原系统写得进去", async () => {
    await 导([客("编造客户甲", "张伟")]);
    await prisma.customer.updateMany({ data: { name: "我们改名", salesOwnerId: 王五 } });
    const 第二份 = () => 客("原系统改名", "李娜");
    const { 批次Id } = await 导([第二份()]);
    await 进入(李娜, "暂停");
    await 定(批次Id);
    expect((await prisma.customer.findFirstOrThrow()).salesOwnerId).toBe(王五);
    await setSetting(自动分配不参与key, {});
    invalidateSettingsCache();
    // 指纹没记完整：同一份表再导会重新比对（我们改过负责人 → 照旧记一笔待定冲突，不悄悄吞掉），这次点采用原系统就写进去了
    const { 批次Id: 再 } = await 导([第二份()]);
    expect((await prisma.customer.findFirstOrThrow()).salesOwnerId).toBe(王五);
    await 定(再);
    expect((await prisma.customer.findFirstOrThrow()).salesOwnerId).toBe(李娜);
  });
  it("归档再导入（非冲突路径）：负责人暂停没写进去的行，恢复后同一份表再导，负责人变成新人", async () => {
    const 导客 = (负: string) => 导([客("编造客户甲", 负)]);
    await 导客("张伟");
    await 进入(李娜, "暂停");
    await 导客("李娜");
    expect((await prisma.customer.findFirstOrThrow()).salesOwnerId).toBe(张伟);
    await setSetting(自动分配不参与key, {});
    invalidateSettingsCache();
    await 导客("李娜");
    expect((await prisma.customer.findFirstOrThrow()).salesOwnerId).toBe(李娜);
  });
});
