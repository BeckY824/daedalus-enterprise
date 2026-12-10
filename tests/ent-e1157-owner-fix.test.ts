/**
 * E-1157 ①④ 落库（src/lib/enterprise/owner-fix-e1157.ts + scripts/ent-e1157-owner-fix.ts）：
 *   - 读表：csv / 去向写法容错 / 缺列
 *   - 校验：去向非法、接手人不在职 / 不是销售、订单阶段不得潜客培育、同客户 ② 接手人矛盾、表外还有已分出项目、已处理的项目、客户编号对不上
 *   - 写入：② 项目 + 客户都换人；③ 线索 / 商机走放回公海、订单要开关；④ 线索流失 / 丢单、原因「无效结束」；回滚还原
 * 全部编造数据；日期用注入时钟（不依赖今天）。
 * 路径写全：scripts/ent-e1157-owner-fix.ts、src/lib/enterprise/owner-fix-e1157.ts
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => ({ id: "x", name: "x", email: "x", role: "ADMIN", title: "", avatar: null }) }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 写xlsx } from "@/lib/xlsx-write";
import { 读xlsx } from "@/lib/import/xlsx";
import { 读csv, 读确认行, 规整去向, 校验, 执行, 回滚 } from "@/lib/enterprise/owner-fix-e1157";

const 钟 = new Date(4_100_000_000_000);
let 管: { id: string; name: string; role: string }, 市场: string, 销甲: string, 销乙: string, 离职销: string, 非销: string;
let 号 = 0;
const 人 = async (email: string, bizRole: string | null, role = "SALES", active = true) => {
  const u = await prisma.user.create({ data: { email, name: email, title: "", role, password: "x", active } });
  if (bizRole) await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return u.id;
};
const 客 = (owner: string) => prisma.customer.create({ data: { name: `客户${++号}`, phone: `1390000${String(号).padStart(4, "0")}`, salesOwnerId: owner, followStatus: "待跟进", customerNo: 号 } });
const 项 = (customerId: string, ownerId: string, phase: string, node: string, extra: Record<string, unknown> = {}) =>
  prisma.project.create({ data: { name: `项目${++号}`, customerId, ownerId, creatorId: ownerId, phase, node, ...extra } });
const 行 = (p: { id: string }, 去向: string, 接手人 = "", 客户编号 = "") => ({ 行号: 1, 项目编号: p.id, 客户编号, 去向原文: 去向, 接手人, 备注: "" });

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  号 = 0;
  const a = await 人("sysadmin", "director", "ADMIN");
  管 = { id: a, name: "sysadmin", role: "ADMIN" };
  市场 = await 人("mkt", "market_mgr");
  销甲 = await 人("sa", "sales");
  销乙 = await 人("sb", "sales_mgr");
  离职销 = await 人("gone", "sales", "SALES", false);
  非销 = await 人("ops", "channel_ops");
});
afterEach(() => vi.unstubAllEnvs());

describe("读表", () => {
  it("csv 引号 / 说明行 / 去向写法容错", () => {
    const t = 读csv('﻿填表说明：请选去向\n项目编号,客户编号,去向,接手人登录名,备注\np1,NO.00001,"②分配给指定销售",sa,"a,b"\n,,,,\n');
    const r = 读确认行(t);
    expect(r.错).toEqual([]);
    expect(r.行).toHaveLength(1);
    expect(r.行[0]).toMatchObject({ 项目编号: "p1", 接手人: "sa", 备注: "a,b", 行号: 3 });
    expect(规整去向("②分配给指定销售")).toBe("分配给指定销售");
    expect(规整去向("③ 退回公海")).toBe("退回公海");
    expect(规整去向("乱写")).toBeNull();
  });
  it("xlsx：第一行说明 + 表头，读得出行", () => {
    const b = 写xlsx([{ 名: "确认表", 表头: ["说明一句"], 行: [["项目编号", "项目名", "客户编号", "客户名", "当前阶段", "在跟金额", "去向", "接手人登录名", "备注"], ["p9", "n", "NO.00009", "c", "订单·生产备货", 5, "无效结束", "", ""]] }]);
    const r = 读确认行(读xlsx(b));
    expect(r.错).toEqual([]);
    expect(r.行.map((x) => [x.项目编号, x.去向原文])).toEqual([["p9", "无效结束"]]);
  });
  it("缺表头报错", () => { expect(读确认行([["a", "b"]]).错[0].话).toMatch(/表头/); });
});

describe("校验", () => {
  it("各分支", async () => {
    const c1 = await 客(市场);
    const 订 = await 项(c1.id, 市场, "订单", "生产备货");
    const c2 = await 客(市场);
    const 线 = await 项(c2.id, 市场, "线索", "线索验证");
    const c3 = await 客(市场);
    const 商 = await 项(c3.id, 市场, "商机", "方案敲定");
    const 已 = await 项(c3.id, 市场, "商机", "方案敲定", { result: "丢单" });
    const 例 = async (rows: ReturnType<typeof 行>[]) => 校验(rows);
    expect((await 例([行(订, "分配给指定销售", "sa")])).错).toEqual([]);
    expect((await 例([行(订, "②分配给指定销售", "sa", "NO.00001")])).错).toEqual([]);
    expect((await 例([行(订, "乱来")])).错[0].话).toMatch(/去向不认识/);
    expect((await 例([行(订, "分配给指定销售")])).错[0].话).toMatch(/没填/);
    expect((await 例([行(订, "分配给指定销售", "nobody")])).错[0].话).toMatch(/找不到/);
    expect((await 例([行(订, "分配给指定销售", "gone")])).错[0].话).toMatch(/停用/);
    expect((await 例([行(订, "分配给指定销售", "ops")])).错[0].话).toMatch(/不是销售/);
    expect((await 例([行(订, "退回公海", "sa")])).错[0].话).toMatch(/只有「分配给指定销售」/);
    expect((await 例([行(订, "继续潜客培育")])).错[0].话).toMatch(/只给线索阶段/);
    expect((await 例([行(线, "继续潜客培育")])).错).toEqual([]);
    expect((await 例([行(订, "无效结束", "", "NO.99999")])).错[0].话).toMatch(/对不上/);
    expect((await 例([行(已, "无效结束")])).错[0].话).toMatch(/不在「已分出」范围/);
    expect((await 例([行(商, "无效结束"), 行(商, "无效结束")])).错.some((e) => /两行/.test(e.话))).toBe(true);
    expect((await 例([行({ id: "nope" }, "无效结束")])).错[0].话).toMatch(/找不到这个项目/);
    const 空 = await 例([行(订, "")]);
    expect(空.未填).toBe(1);
    expect(空.错).toEqual([]);
  });
  it("同客户：接手人矛盾、表外已分出项目", async () => {
    const c = await 客(市场);
    const a = await 项(c.id, 市场, "订单", "生产备货");
    const b = await 项(c.id, 市场, "订单", "生产备货");
    const 矛盾 = await 校验([行(a, "分配给指定销售", "sa"), 行(b, "分配给指定销售", "sb")]);
    expect(矛盾.错.filter((e) => /不一致/.test(e.话))).toHaveLength(2);
    const 漏 = await 校验([行(a, "分配给指定销售", "sa")]);
    expect(漏.错.some((e) => /没在表里/.test(e.话))).toBe(true);
    const 好 = await 校验([行(a, "分配给指定销售", "sa"), 行(b, "分配给指定销售", "sa")]);
    expect(好.错).toEqual([]);
  });
});

describe("写入", () => {
  const 批 = { 批次: "e1157-test", 依据: "E-1157" };
  it("② 客户 + 项目都换人，留日志；回滚还原", async () => {
    const c = await 客(市场);
    const a = await 项(c.id, 市场, "订单", "生产备货");
    const v = await 校验([行(a, "分配给指定销售", "sa")]);
    const r = await 执行(v.计划, { 操作人: 管, ...批, 现在: 钟, 含订单直写: false });
    expect(r.败).toEqual([]);
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: c.id } })).salesOwnerId).toBe(销甲);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: a.id } })).ownerId).toBe(销甲);
    expect(await prisma.auditLog.count({ where: { entityId: a.id, summary: { contains: "批次 e1157-test" } } })).toBe(1);
    expect((await 校验([行(a, "分配给指定销售", "sa")])).错[0].话).toMatch(/已经是销售/);
    await 回滚(r.快照, { 操作人: 管, ...批 });
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: c.id } })).salesOwnerId).toBe(市场);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: a.id } })).ownerId).toBe(市场);
  });
  it("③ 商机走放回公海；订单没开关不写、开了才写", async () => {
    const c1 = await 客(市场);
    const 商 = await 项(c1.id, 市场, "商机", "方案敲定");
    await prisma.contact.create({ data: { customerId: c1.id, name: "联系人甲", phone: "13912345678" } });
    const c2 = await 客(市场);
    const 订 = await 项(c2.id, 市场, "订单", "生产备货");
    const v = await 校验([行(商, "退回公海"), 行(订, "退回公海")]);
    const r1 = await 执行(v.计划, { 操作人: 管, ...批, 现在: 钟, 含订单直写: false });
    expect(r1.败.map((b) => `${b.项目 === 订.id ? "订" : "商"}:${b.话}`)).toEqual([expect.stringMatching(/^订:/)]);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 商.id } })).pooledAt).not.toBeNull();
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 订.id } })).pooledAt).toBeNull();
    const r2 = await 执行(v.计划.filter((x) => x.项目 === 订.id), { 操作人: 管, ...批, 现在: 钟, 含订单直写: true });
    expect(r2.败).toEqual([]);
    const 后 = await prisma.project.findUniqueOrThrow({ where: { id: 订.id } });
    expect(后.pooledAt?.getTime()).toBe(钟.getTime());
    expect(后.ownerId).toBe("");
    expect(await prisma.projectNodeLog.count({ where: { projectId: 订.id, kind: "pool-release" } })).toBe(1);
  });
  it("④ 线索流失 / 丢单 + 原因；订单要开关；① 回潜客培育", async () => {
    const c1 = await 客(市场), c2 = await 客(市场), c3 = await 客(市场), c4 = await 客(市场);
    const 线 = await 项(c1.id, 市场, "线索", "线索验证");
    const 商 = await 项(c2.id, 市场, "商机", "方案敲定");
    const 订 = await 项(c3.id, 市场, "订单", "生产备货");
    const 培 = await 项(c4.id, 市场, "线索", "线索验证");
    const v = await 校验([行(线, "无效结束"), 行(商, "无效结束"), 行(订, "无效结束"), 行(培, "继续潜客培育")]);
    const r = await 执行(v.计划, { 操作人: 管, ...批, 现在: 钟, 含订单直写: true });
    expect(r.败).toEqual([]);
    const 读 = (p: { id: string }) => prisma.project.findUniqueOrThrow({ where: { id: p.id } });
    expect((await 读(线)).result).toBe("线索流失");
    expect((await 读(商)).result).toBe("丢单");
    const o = await 读(订);
    expect(o.result).toBe("丢单");
    expect(o.closedAt?.getTime()).toBe(钟.getTime());
    expect((await prisma.projectNodeLog.findFirstOrThrow({ where: { projectId: 订.id, toResult: "丢单" } })).reason).toBe("无效结束");
    const p = await 读(培);
    expect(p.result).toBeNull();
    expect(p.node).toBe("潜客培育");
    const 无开关 = await 校验([]);
    expect(无开关.计划).toEqual([]);
    const 另 = await 项((await 客(市场)).id, 市场, "订单", "生产备货");
    const r2 = await 执行((await 校验([行(另, "无效结束")])).计划, { 操作人: 管, ...批, 现在: 钟, 含订单直写: false });
    expect(r2.败).toHaveLength(1);
    expect((await 读(另)).result).toBeNull();
  });
});
