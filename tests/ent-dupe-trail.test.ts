/**
 * 客户详情「查重留痕」只读卡（二阶段 4.4，lib/enterprise/dupe-trail.ts + DupeTrailCard.tsx；方案 CRM/wt/p2-44-计划.md）。
 * 开关默认关（新功能开着）；谁能看（系统管理员 / 负责人 / 负责人直属上级）；取数不带号码原文；时间用注入的钟。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import fs from "node:fs";
import path from "node:path";

const mocks = vi.hoisted(() => ({ 谁: "own" }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), getCurrentUser: async () => ({ id: mocks.谁, role: "SALES" }) }));

import { resetDb } from "./reset";
import { prisma } from "@/lib/prisma";
import { 注入授权读取, 注入开关读取, 注入现状放行, 现状放行新增, 新功能开着, 轻量预设, type 授权状态 } from "@/lib/capability";
import { 能力表, 新功能默认关 } from "@/lib/capability-data";
import { beijingWallIso } from "@/lib/business-clock";
import { 无负责人占位邮箱 } from "@/lib/pool";
import { 读组织于 } from "@/lib/enterprise/org";
import { 查重留痕卡开着, 能看留痕卡, 读留痕卡, 留痕卡条数 } from "@/lib/enterprise/dupe-trail";
import DupeTrailCard from "@/app/(app)/customers/[id]/DupeTrailCard";
import { 以谁的身份 } from "@/lib/enterprise/visibility";
import { 忘掉兼教练号码缓存 } from "@/lib/enterprise/coach-union-phone";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";

// 固定的钟（远期毫秒数）：UTC 05:06 = 北京 13:06
const 钟 = new Date(3_792_287_160_000);
const 现 = (n: number) => new Date(钟.getTime() + n * 60_000);
const KEY = 能力表.查重留痕卡;
const 授权全开: 授权状态 = { 状态: "有效", 授权: { 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能: ["*"], 签发时间: 钟.toISOString() } };

async function 人(id: string, name: string, bizRole: string, managerId?: string) {
  await prisma.user.create({ data: { id, email: `${id}@x.test`, name, title: "", role: "SALES", password: "x", active: true } });
  await prisma.entMember.create({ data: { userId: id, bizRole, managerId: managerId ?? null } });
}

async function 现场() {
  await 人("adm", "总管", "director");
  await 人("mgr", "主管", "sales_mgr");
  await 人("own", "小甲", "sales", "mgr");
  await 人("oth", "小乙", "sales");
  const c = await prisma.customer.create({ data: { name: "编的客户", phone: "", salesOwnerId: "own" } });
  return c;
}

const 环境 = process.env.CRM_ENTERPRISE;
beforeEach(async () => {
  await resetDb();
  process.env.CRM_ENTERPRISE = "1";
});
afterEach(() => {
  if (环境 === undefined) delete process.env.CRM_ENTERPRISE; else process.env.CRM_ENTERPRISE = 环境;
});

describe("开关：默认关，显式 true 才开", () => {
  it("没设 = 关；设 true 且授权含它 = 开；设 false = 关", () => {
    const 还1 = 注入授权读取(() => 授权全开);
    try {
      const 还2 = 注入开关读取(() => undefined);
      expect(查重留痕卡开着()).toBe(false);
      还2();
      const 还3 = 注入开关读取((k) => (k === KEY ? true : undefined));
      expect(查重留痕卡开着()).toBe(true);
      还3();
      const 还4 = 注入开关读取((k) => (k === KEY ? false : undefined));
      expect(查重留痕卡开着()).toBe(false);
      还4();
    } finally { 还1(); }
  });
  it("没有授权文件（现状）：本 key 在「现状放行新增」白名单里，开关没设 = 关、显式 true 才开、false = 关", () => {
    expect(现状放行新增).toContain(KEY);
    const 还1 = 注入授权读取(() => ({ 状态: "缺失", 原因: "无" }));
    try {
      const 还2 = 注入开关读取(() => undefined);
      try { expect(新功能开着(KEY)).toBe(false); } finally { 还2(); }
      const 还3 = 注入开关读取((k) => (k === KEY ? true : undefined));
      try { expect(新功能开着(KEY)).toBe(true); } finally { 还3(); }
      const 还4 = 注入开关读取((k) => (k === KEY ? false : undefined));
      try { expect(新功能开着(KEY)).toBe(false); } finally { 还4(); }
    } finally { 还1(); }
  });
  it("没有授权文件（现状）：不在白名单的新增类能力一律关，哪怕开关 true", () => {
    const 还1 = 注入授权读取(() => ({ 状态: "缺失", 原因: "无" }));
    const 还2 = 注入现状放行(现状放行新增.filter((k) => k !== KEY));
    const 还3 = 注入开关读取(() => true);
    try { expect(新功能开着(KEY)).toBe(false); } finally { 还3(); 还2(); 还1(); }
  });
  it("不是企业版 = 关", () => {
    delete process.env.CRM_ENTERPRISE;
    const 还1 = 注入授权读取(() => 授权全开);
    const 还2 = 注入开关读取(() => true);
    try { expect(查重留痕卡开着()).toBe(false); } finally { 还2(); 还1(); }
  });
  it("轻量预设给新客户写 false（不被预设成开）", () => {
    expect(新功能默认关).toContain(KEY);
    expect(轻量预设[KEY]).toBe(false);
  });
});

describe("谁能看（待总控定的默认：系统管理员 / 负责人 / 负责人直属上级）", () => {
  it("系统管理员、负责人、负责人直属上级能看；别的销售、别的销售管理看不到", async () => {
    const c = await 现场();
    await 人("mgr2", "别线主管", "sales_mgr");
    const org = await 读组织于(prisma);
    expect(能看留痕卡({ id: "adm" }, org, c)).toBe(true);
    expect(能看留痕卡({ id: "own" }, org, c)).toBe(true);
    expect(能看留痕卡({ id: "mgr" }, org, c)).toBe(true);
    expect(能看留痕卡({ id: "oth" }, org, c)).toBe(false);
    expect(能看留痕卡({ id: "mgr2" }, await 读组织于(prisma), c)).toBe(false);
  });
  it("客户在市场手里（负责人只有市场角色）：负责人本人、直属上级都不能看，系统管理员仍能看", async () => {
    await 现场();
    await 人("mk", "市场甲", "marketing_mgr", "mgr");
    const c = await prisma.customer.create({ data: { name: "市场的客户", phone: "", salesOwnerId: "mk" } });
    const org = await 读组织于(prisma);
    expect(能看留痕卡({ id: "mk" }, org, c)).toBe(false);
    expect(能看留痕卡({ id: "mgr" }, org, c)).toBe(false);
    expect(能看留痕卡({ id: "adm" }, org, c)).toBe(true);
  });
  it("负责人是公海占位账号：只有系统管理员能看", async () => {
    await 现场();
    await prisma.user.create({ data: { id: "ph", email: 无负责人占位邮箱, name: "占位", title: "", role: "SALES", password: "x", active: true } });
    const c = await prisma.customer.create({ data: { name: "公海的客户", phone: "", salesOwnerId: "ph" } });
    const org = await 读组织于(prisma);
    expect(能看留痕卡({ id: "adm" }, org, c)).toBe(true);
    for (const id of ["own", "mgr", "oth"]) expect(能看留痕卡({ id }, org, c)).toBe(false);
  });
  it("没负责人的客户（公海占位）只有系统管理员；没读到组织一律不看", async () => {
    await 现场();
    const org = await 读组织于(prisma);
    expect(能看留痕卡({ id: "adm" }, org, { salesOwnerId: null })).toBe(true);
    expect(能看留痕卡({ id: "own" }, org, { salesOwnerId: null })).toBe(false);
    expect(能看留痕卡({ id: "adm" }, null, { salesOwnerId: "own" })).toBe(false);
  });
});

describe("取数", () => {
  it("近 20 条按时间倒序、总数全量；不带号码原文；查的人姓名；结果话原样", async () => {
    const c = await 现场();
    const 行 = Array.from({ length: 留痕卡条数 + 3 }, (_, i) => ({
      userId: i === 0 ? "oth" : "adm", keyType: i % 2 ? "手机号" : "客户名", keyValue: "SECRET-VALUE-123", customerId: c.id, ownerId: "own",
      result: i === 1 ? "没人接：这条线的销售都暂停" : "拦截", createdAt: 现(i), repeatChoice: i === 2 ? "确认重复咨询" : null, entry: i === 3 ? "建档向导" : null,
    }));
    await prisma.entDupeHit.createMany({ data: 行 });
    await prisma.entDupeHit.create({ data: { userId: "oth", keyType: "邮箱", keyValue: "x", customerId: "别的客户", ownerId: "own" } });
    const r = await 读留痕卡(c.id);
    expect(r.总数).toBe(留痕卡条数 + 3);
    expect(r.近).toHaveLength(留痕卡条数);
    expect(r.近[0].时间.getTime()).toBe(现(留痕卡条数 + 2).getTime());
    expect(r.近.at(-1)!.时间.getTime()).toBe(现(3).getTime());
    expect(JSON.stringify(r)).not.toContain("SECRET-VALUE");
    expect(r.近.find((x) => x.入口 === "建档向导")).toBeTruthy();
    expect(r.近.every((x) => x.入口)).toBe(true);
    const 空 = await 读留痕卡("没有这位");
    expect(空).toEqual({ 总数: 0, 近: [] });
  });
  it("查的人账号没了：写「已删除的账号」", async () => {
    const c = await 现场();
    await prisma.entDupeHit.create({ data: { userId: "走了的人", keyType: "手机号", keyValue: "1", customerId: c.id, ownerId: "own", createdAt: 钟 } });
    expect((await 读留痕卡(c.id)).近[0].谁).toBe("已删除的账号");
  });
});

describe("卡片渲染", () => {
  it("有记录：北京时间、键类型、结果、重复咨询；无记录：暂无记录；超过条数写明", () => {
    const 有 = renderToStaticMarkup(createElement(DupeTrailCard, {
      数据: { 总数: 25, 近: [{ id: "a", 时间: 钟, 谁: "小乙", 键类型: "手机号", 入口: "建档向导", 结果: "拦截", 重复咨询: "确认重复咨询", 同组: false, 预警档: 1 }] },
    }));
    expect(有).toMatch(/\d{4}-\d{2}-\d{2} 13:06/);
    expect(有).toContain(beijingWallIso(钟).slice(0, 10));
    expect(有).toContain("按手机号撞上");
    expect(有).toContain("确认重复咨询");
    expect(有).toContain("已触发预警");
    expect(有).toContain("只显示最近 1 条，共 25 条");
    const 无 = renderToStaticMarkup(createElement(DupeTrailCard, { 数据: { 总数: 0, 近: [] } }));
    expect(无).toContain("暂无记录");
    expect(无).not.toContain("<button");
  });
});

describe("页面接线（静态）", () => {
  it("详情页只在开关开着且有权时才取台账；卡片组件不写库", () => {
    const 根 = path.resolve(__dirname, "..");
    const 页 = fs.readFileSync(path.join(根, "src/app/(app)/customers/[id]/page.tsx"), "utf8");
    expect(页).toMatch(/查重留痕卡开着\(\) && 能看留痕卡\(me, 组织, customer\) \? await 计\("查重留痕", 读留痕卡/);
    const 卡 = fs.readFileSync(path.join(根, "src/app/(app)/customers/[id]/DupeTrailCard.tsx"), "utf8");
    expect(卡).not.toMatch(/prisma|"use server"|onClick/);
    const 取数 = fs.readFileSync(path.join(根, "src/lib/enterprise/dupe-trail.ts"), "utf8");
    expect(取数).not.toMatch(/\.(create|update|delete|upsert)\w*\(/);
    expect(取数).not.toMatch(/keyValue:\s*true/);
  });
});

describe("结果里的渠道名按看的人打码（T-1312）", () => {
  const 记 = (customerId: string, result: string) => prisma.entDupeHit.create({ data: { userId: "oth", keyType: "手机号", keyValue: "-", customerId, result, createdAt: 现(0) } });
  it("兼教练的直属上级：别人的渠道号码打码，自己负责的渠道给全名", async () => {
    const c = await 现场();
    await prisma.entMember.update({ where: { userId: "mgr" }, data: { bizRole: "sales_mgr,coach" } });
    await prisma.channel.create({ data: { name: "别人渠道13900001111", channelOwnerId: "oth" } });
    await prisma.channel.create({ data: { name: "我的渠道13900002222", channelOwnerId: "mgr" } });
    await 记(c.id, "写进现有项目：渠道 别人渠道13900001111");
    await 记(c.id, "写进现有项目：渠道 我的渠道13900002222");
    // 兼教练只在「按组织看客户」开着时才分得出别人的
    await setSetting(规则.按组织看客户.key, true);
    invalidateSettingsCache();
    mocks.谁 = "mgr";
    忘掉兼教练号码缓存();
    const 话 = (await 以谁的身份("mgr", () => 读留痕卡(c.id))).近.map((r) => r.结果).join("|");
    expect(话).toContain("写进现有项目：渠道 别人渠道139****1111");
    expect(话).not.toContain("13900001111");
    expect(话).toContain("我的渠道13900002222");
  });
});
