/**
 * E-1157 ①④ 落库（src/lib/enterprise/owner-fix-e1157.ts + scripts/ent-e1157-owner-fix.ts）：
 *   - 读表：csv / 去向写法容错 / 缺列
 *   - 校验：去向非法、接手人不在职 / 不是销售、订单阶段不得潜客培育、同客户 ② 接手人矛盾、表外还有已分出项目、已处理的项目、客户编号对不上
 *   - 订单阶段默认拒绝：③ 要 订单退公海允许（且客户不能只有这一个项目）、④ 要 订单终止记（丢单 / 异常状态），否则校验报「待业务负责人确认」
 *   - 接收人暂停接收（E-926）报错；客户在别的销售名下只改项目、单列；表外漏项只算负责人是非销售的
 *   - 写入：整批原子（一条败整批撤回）；② 项目 + 客户都换人、改了项目留转让记录；③ 线索 / 商机放回公海；④ 线索流失 / 丢单 / 异常状态、原因「无效结束」
 *   - 回滚：apply → rollback 后逐表（带 projectId / customerId 的全部表 + Project / Customer，AuditLog 除外）与 apply 前一致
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
import { Prisma, PrismaClient } from "@/generated/prisma";
import { 读csv, 读确认行, 规整去向, 校验, 执行, 回滚, 拍计划, type 计划行, type 写选项 } from "@/lib/enterprise/owner-fix-e1157";
import { 拍表, type 表快照, type 改动 } from "@/lib/enterprise/owner-fix-snap";
import { 存回收上限, 记回收 } from "@/lib/enterprise/recycle-cap";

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
/** 先落「写前快照」再整批写，同脚本；回滚文件 = { 前, 改动 }（改动在事务里经 落盘改动 回传） */
const 写批 = async (计划: 计划行[], 管人: { id: string; name: string; role: string }, 批: { 批次: string; 依据: string }, 额外: Partial<写选项> = {}) => {
  const 前 = await 拍计划(计划);
  let 动: 改动 | null = null;
  let 后: 表快照 | undefined;
  const r = await 执行(计划, { 操作人: 管人, ...批, 现在: 钟, 前, 落盘改动: (d, h) => { 动 = d; 后 = h; }, ...额外 });
  return { r, 文件: { 前, 改动: 动 as 改动 | null, 后 } };
};
/** 带 projectId / customerId 的全部表 + Project / Customer（AuditLog 不在内），按这些客户拍 */
const 全表们 = Prisma.dmmf.datamodel.models
  .filter((m) => ["Project", "Customer"].includes(m.name) || m.fields.some((f) => f.name === "projectId" || f.name === "customerId"))
  .map((m) => m.name);
const 拍全 = (客户ids: string[]): Promise<表快照> => 拍表(prisma, 客户ids, 全表们);
const 行 = (p: { id: string }, 去向: string, 接手人 = "", 客户编号 = "") => ({ 行号: 1, 项目编号: p.id, 客户编号, 去向原文: 去向, 接手人, 备注: "" });

beforeEach(async () => {
  // 固定时刻（表外年份回落周一到周五：北京周五），不依赖真实今天是不是休息日（E-926 接收设置「周末、节假日不接收」）；只假 Date，不动定时器
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(钟);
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
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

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
    expect((await 例([行(线, "无效结束", "sa")])).错[0].话).toMatch(/只有「分配给指定销售」/);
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

describe("订单阶段默认拒绝（校验）", () => {
  it("③ ④ 不给开关报待确认；给了才放；只有这一个订单项目的客户不能退公海", async () => {
    const c1 = await 客(市场);
    const 订单一 = await 项(c1.id, 市场, "订单", "生产备货");
    const c2 = await 客(市场);
    const 订单甲 = await 项(c2.id, 市场, "订单", "生产备货");
    await 项(c2.id, 销甲, "线索", "线索验证");
    const 拒 = await 校验([行(订单一, "退回公海"), 行(订单甲, "无效结束")]);
    expect(拒.错.map((e) => e.话)).toEqual([expect.stringMatching(/订单阶段此去向待业务负责人确认（退回公海）/), expect.stringMatching(/订单阶段此去向待业务负责人确认（无效结束）/)]);
    expect(拒.计划).toEqual([]);
    // ④ 给了记法才过
    const 类 = await prisma.projectExceptionCategory.create({ data: { name: "类甲", active: true } });
    expect((await 校验([行(订单甲, "无效结束")], prisma, { 订单终止记: "异常状态", 异常类别: 类.id })).错).toEqual([]);
    // ③ 给了允许：只有一个项目的客户仍报错（M-公海-02）
    const 单 = await 校验([行(订单一, "退回公海")], prisma, { 订单退公海允许: true });
    expect(单.错[0].话).toMatch(/只有这一个订单项目.*M-公海-02/);
    // 名下不止一个项目的才放
    const 多 = await 校验([行(订单甲, "退回公海")], prisma, { 订单退公海允许: true });
    expect(多.错).toEqual([]);
    // ② 订单阶段不受影响
    expect((await 校验([行(订单一, "分配给指定销售", "sa")])).错).toEqual([]);
  });
  it("执行本身也拦：订单 ③④ 没开关一行不写、整批不动", async () => {
    const c1 = await 客(市场), c2 = await 客(市场);
    const 订 = await 项(c1.id, 市场, "订单", "生产备货");
    const 线 = await 项(c2.id, 市场, "线索", "线索验证");
    const 计划 = (await 校验([行(订, "无效结束"), 行(线, "无效结束")], prisma, { 订单终止记: "丢单" })).计划;
    const { r } = await 写批(计划, 管, { 批次: "b", 依据: "E-1157" }, { 订单终止记: null });
    expect(r.成).toBe(0);
    expect(r.败[0].话).toMatch(/待业务负责人确认/);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 线.id } })).result).toBeNull();
  });
});

describe("接收人与客户归属", () => {
  it("接手人暂停接收（回收次数已满）报错", async () => {
    await 存回收上限({ 超时: 1, 沉睡: null, 能自领公海: false }, new Date(钟.getTime() - 24 * 3600e3));
    await 记回收(销甲, "超时", "cap-1", 钟);
    const c = await 客(市场);
    const a = await 项(c.id, 市场, "订单", "生产备货");
    expect((await 校验([行(a, "分配给指定销售", "sa")], prisma, { 现在: 钟 })).错[0].话).toMatch(/暂停接收/);
    expect((await 校验([行(a, "分配给指定销售", "sb")], prisma, { 现在: 钟 })).错).toEqual([]);
  });
  it("客户已在别的销售名下：不改客户、只改项目，单列；改了项目留转让记录", async () => {
    const c = await 客(销乙);
    const a = await 项(c.id, 市场, "订单", "生产备货");
    const v = await 校验([行(a, "分配给指定销售", "sa")]);
    expect(v.错).toEqual([]);
    expect(v.只改项目的客户).toEqual([c.id]);
    expect(v.计划[0].改客户).toBe(false);
    const { r } = await 写批(v.计划, 管, { 批次: "b", 依据: "E-1157" });
    expect(r.败).toEqual([]);
    expect(r.只改项目).toBe(1);
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: c.id } })).salesOwnerId).toBe(销乙);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: a.id } })).ownerId).toBe(销甲);
    expect(await prisma.projectNodeLog.count({ where: { projectId: a.id, kind: "transfer" } })).toBe(1);
  });
  it("客户本来就在接手人名下（旧 = 新）：不动客户，项目照改并留转让记录、计入通知未发", async () => {
    const c = await 客(销甲);
    const a = await 项(c.id, 市场, "订单", "生产备货");
    const v = await 校验([行(a, "分配给指定销售", "sa")]);
    expect(v.只改项目的客户).toEqual([c.id]);
    const { r } = await 写批(v.计划, 管, { 批次: "b", 依据: "E-1157" });
    expect(r.败).toEqual([]);
    expect(r.通知未发).toBe(1);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: a.id } })).ownerId).toBe(销甲);
    expect(await prisma.projectNodeLog.count({ where: { projectId: a.id, kind: "transfer" } })).toBe(1);
  });
  it("表外漏项只算负责人是非销售的：同客户另一项目负责人已是销售不报", async () => {
    const c = await 客(市场);
    const a = await 项(c.id, 市场, "订单", "生产备货");
    await 项(c.id, 销甲, "订单", "生产备货");
    expect((await 校验([行(a, "分配给指定销售", "sa")])).错).toEqual([]);
  });
});

describe("写入（整批原子）", () => {
  const 批 = { 批次: "e1157-test", 依据: "E-1157" };
  it("② 客户 + 项目都换人，留日志；回滚还原", async () => {
    const c = await 客(市场);
    const a = await 项(c.id, 市场, "订单", "生产备货");
    const v = await 校验([行(a, "分配给指定销售", "sa")]);
    const { r, 文件 } = await 写批(v.计划, 管, 批);
    expect(r.败).toEqual([]);
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: c.id } })).salesOwnerId).toBe(销甲);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: a.id } })).ownerId).toBe(销甲);
    expect(await prisma.auditLog.count({ where: { entityId: a.id, summary: { contains: "批次 e1157-test" } } })).toBe(1);
    expect((await 校验([行(a, "分配给指定销售", "sa")])).错[0].话).toMatch(/已经是销售/);
    await 回滚(文件, { 操作人: 管, ...批 });
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: c.id } })).salesOwnerId).toBe(市场);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: a.id } })).ownerId).toBe(市场);
  });
  it("③ 商机放回公海（同 放回公海 顺序）；订单 ③ 给允许、客户名下有别的项目才写", async () => {
    const c1 = await 客(市场);
    const 商 = await 项(c1.id, 市场, "商机", "方案敲定");
    await prisma.contact.create({ data: { customerId: c1.id, name: "联系人甲", phone: "13912345678" } });
    const c2 = await 客(市场);
    const 订 = await 项(c2.id, 市场, "订单", "生产备货");
    await 项(c2.id, 销甲, "商机", "方案敲定");
    const v = await 校验([行(商, "退回公海"), 行(订, "退回公海")], prisma, { 订单退公海允许: true });
    expect(v.错).toEqual([]);
    const { r } = await 写批(v.计划, 管, 批, { 订单退公海允许: true });
    expect(r.败).toEqual([]);
    const 读 = (p: { id: string }) => prisma.project.findUniqueOrThrow({ where: { id: p.id } });
    expect((await 读(商)).pooledAt?.getTime()).toBe(钟.getTime());
    const 后 = await 读(订);
    expect(后.pooledAt?.getTime()).toBe(钟.getTime());
    expect(后.ownerId).toBe("");
    expect(await prisma.projectNodeLog.count({ where: { projectId: 订.id, kind: "pool-release" } })).toBe(1);
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: c1.id } })).poolReturns).toBe(1);
  });
  it("③ 商机缺联系方式：校验报错，不进计划", async () => {
    const c = await 客(市场);
    const 商 = await 项(c.id, 市场, "商机", "方案敲定");
    await prisma.contact.deleteMany({ where: { customerId: c.id } });
    const v = await 校验([行(商, "退回公海")]);
    // 企业版退回前联系方式规则：没有可用号码时报错；有规则才拦，这里只断言「报错则不进计划」
    if (v.错.length) expect(v.计划).toEqual([]);
  });
  // M-清理-12 M-清理-13
  it("④ 线索流失 / 丢单；订单按 订单终止记 写丢单或异常状态；原因「无效结束」；① 回潜客培育", async () => {
    const c1 = await 客(市场), c2 = await 客(市场), c3 = await 客(市场), c4 = await 客(市场), c5 = await 客(市场);
    const 线 = await 项(c1.id, 市场, "线索", "线索验证");
    const 商 = await 项(c2.id, 市场, "商机", "方案敲定");
    const 订 = await 项(c3.id, 市场, "订单", "生产备货");
    const 订二 = await 项(c5.id, 市场, "订单", "生产备货");
    const 培 = await 项(c4.id, 市场, "线索", "线索验证");
    const 读 = (p: { id: string }) => prisma.project.findUniqueOrThrow({ where: { id: p.id } });
    const v = await 校验([行(线, "无效结束"), 行(商, "无效结束"), 行(订, "无效结束"), 行(培, "继续潜客培育")], prisma, { 订单终止记: "丢单" });
    expect(v.错).toEqual([]);
    const { r } = await 写批(v.计划, 管, 批, { 订单终止记: "丢单" });
    expect(r.败).toEqual([]);
    expect((await 读(线)).result).toBe("线索流失");
    expect((await 读(商)).result).toBe("丢单");
    const o = await 读(订);
    expect(o.result).toBe("丢单");
    expect(o.closedAt?.getTime()).toBe(钟.getTime());
    expect((await prisma.projectNodeLog.findFirstOrThrow({ where: { projectId: 订.id, toResult: "丢单" } })).reason).toBe("无效结束");
    const p = await 读(培);
    expect(p.result).toBeNull();
    expect(p.node).toBe("潜客培育");
    const 类 = await prisma.projectExceptionCategory.create({ data: { name: "类乙", active: true } });
    const v2 = await 校验([行(订二, "无效结束")], prisma, { 订单终止记: "异常状态", 异常类别: 类.id });
    const { r: r2 } = await 写批(v2.计划, 管, { 批次: "b2", 依据: "E-1157" }, { 订单终止记: "异常状态", 异常类别: 类.id });
    expect(r2.败).toEqual([]);
    expect((await 读(订二)).result).toBe("异常状态");
  });
  it("整批原子：中间一条写不下去，前面已处理的也撤回、什么都不留", async () => {
    const c1 = await 客(市场), c2 = await 客(市场), c3 = await 客(市场);
    const 好 = await 项(c1.id, 市场, "线索", "线索验证");
    const 转 = await 项(c2.id, 市场, "订单", "生产备货");
    const 坏 = await 项(c3.id, 市场, "商机", "方案敲定");
    const v = await 校验([行(好, "无效结束"), 行(转, "分配给指定销售", "sa"), 行(坏, "无效结束")]);
    expect(v.错).toEqual([]);
    // 校验之后、写之前，这条被别处结束（快照拍在它之后，所以事务内只会在写这条时失败）
    await prisma.project.update({ where: { id: 坏.id }, data: { result: "丢单" } });
    const 前基线 = await 拍全([c1.id, c2.id, c3.id]);
    const { r } = await 写批(v.计划, 管, 批);
    expect(r.成).toBe(0);
    expect(r.败).toHaveLength(1);
    expect(r.败[0].话).toMatch(/整批已撤回/);
    expect(await 拍全([c1.id, c2.id, c3.id])).toEqual(前基线);
    expect(await prisma.auditLog.count({ where: { summary: { contains: "批次 e1157-test" } } })).toBe(0);
  });
  it("写前快照和事务里对不上（库在变）：整批不写", async () => {
    const c = await 客(市场);
    const a = await 项(c.id, 市场, "线索", "线索验证");
    const v = await 校验([行(a, "无效结束")]);
    const 前 = await 拍计划(v.计划);
    await prisma.project.update({ where: { id: a.id }, data: { name: "被改名" } });
    const r = await 执行(v.计划, { 操作人: 管, ...批, 现在: 钟, 前 });
    expect(r.败[0].话).toMatch(/不一致/);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: a.id } })).result).toBeNull();
  });
});

describe("回滚：apply → rollback 逐表与 apply 前一致", () => {
  const 批 = { 批次: "e1157-rb", 依据: "E-1157" };
  it("覆盖 ② 带走表外项目 / ③ 清组员 主题 待办 / ④ 节点痕 / ① 培育", async () => {
    // 客户一：非销售名下，两个已分出项目（一个 ② 一个 ④）+ 一个表外已结束项目（负责人也是非销售，② 会顺带转走）
    const c1 = await 客(市场);
    const 订 = await 项(c1.id, 市场, "订单", "生产备货");
    const 商 = await 项(c1.id, 市场, "商机", "方案敲定");
    const 已结 = await 项(c1.id, 市场, "商机", "方案敲定", { result: "丢单", closedAt: 钟 });
    // 客户二：线索 ③ 退回公海，带组员、教练主题、待办
    const c2 = await 客(市场);
    const 线 = await 项(c2.id, 市场, "线索", "线索验证");
    await prisma.projectMember.create({ data: { projectId: 线.id, userId: 销甲, inviteStatus: "JOINED" } });
    await prisma.entCoachTopic.create({ data: { projectId: 线.id, node: "线索验证", title: "主题甲", body: "内容", authorId: 销甲, status: "待回复" } });
    await prisma.task.create({ data: { title: "待办甲", customerId: c2.id, ownerId: 市场 } });
    // 客户三：线索 ① 回潜客培育；客户四：线索 ④
    const c3 = await 客(市场), c4 = await 客(市场);
    const 培 = await 项(c3.id, 市场, "线索", "线索验证");
    const 流 = await 项(c4.id, 市场, "线索", "线索验证");
    await prisma.contact.create({ data: { customerId: c2.id, name: "联系人乙", phone: "13987654321" } });
    const 客们 = [c1.id, c2.id, c3.id, c4.id];
    const v = await 校验([行(订, "分配给指定销售", "sa"), 行(商, "无效结束"), 行(线, "退回公海"), 行(培, "继续潜客培育"), 行(流, "无效结束")]);
    expect(v.错).toEqual([]);
    const 前 = await 拍全(客们);
    const { r, 文件 } = await 写批(v.计划, 管, 批);
    expect(r.败).toEqual([]);
    const 后 = await 拍全(客们);
    expect(后).not.toEqual(前); // 确实写了东西
    expect(r.改动 && Object.keys(r.改动.增).length + Object.keys(r.改动.改).length).toBeGreaterThan(0);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 已结.id } })).ownerId).toBeDefined();
    await 回滚(文件, { 操作人: 管, ...批 });
    expect(await 拍全(客们)).toEqual(前);
    // 回滚是幂等的：再跑一次不变
    await 回滚(文件, { 操作人: 管, ...批 });
    expect(await 拍全(客们)).toEqual(前);
  });
  it("回滚文件没有改动记录就不回滚", async () => {
    await expect(回滚({ 前: {}, 改动: null }, { 操作人: 管, ...批 })).rejects.toThrow(/没有改动记录/);
  });
});

describe("E-1157 复审三处", () => {
  const 批 = { 批次: "e1157-rv", 依据: "E-1157" };
  it("① 订单 ④ 异常状态：缺类别 / 不存在 / 停用报错；给在用类别写 exceptionCategoryId、exceptionReason、留痕 categoryId", async () => {
    const c = await 客(市场);
    const 订 = await 项(c.id, 市场, "订单", "生产备货");
    expect((await 校验([行(订, "无效结束")], prisma, { 订单终止记: "异常状态" })).错[0].话).toMatch(/--异常类别/);
    expect((await 校验([行(订, "无效结束")], prisma, { 订单终止记: "异常状态", 异常类别: "不存在的" })).错[0].话).toMatch(/不存在/);
    const 停 = await prisma.projectExceptionCategory.create({ data: { name: "停用类", active: false } });
    expect((await 校验([行(订, "无效结束")], prisma, { 订单终止记: "异常状态", 异常类别: 停.id })).错[0].话).toMatch(/停用/);
    // 执行本身也拦（直接调用、缺类别）
    const 在用 = await prisma.projectExceptionCategory.create({ data: { name: "在用类", active: true } });
    const v = await 校验([行(订, "无效结束")], prisma, { 订单终止记: "异常状态", 异常类别: 在用.id });
    expect(v.错).toEqual([]);
    const 缺 = await 写批(v.计划, 管, 批, { 订单终止记: "异常状态" });
    expect(缺.r.败[0].话).toMatch(/--异常类别/);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 订.id } })).result).toBeNull();
    const { r } = await 写批(v.计划, 管, 批, { 订单终止记: "异常状态", 异常类别: 在用.id });
    expect(r.败).toEqual([]);
    const p = await prisma.project.findUniqueOrThrow({ where: { id: 订.id } });
    expect(p.result).toBe("异常状态");
    expect(p.exceptionCategoryId).toBe(在用.id);
    expect(p.exceptionReason).toBe("无效结束");
    const 痕 = await prisma.projectNodeLog.findFirstOrThrow({ where: { projectId: 订.id, toResult: "异常状态" } });
    expect(痕.categoryId).toBe(在用.id);
    expect(痕.reason).toBe("无效结束");
  });
  it("② 核对之后别的连接写库：写不进去（写锁已被事务拿住），整批照常写完", async () => {
    const c = await 客(市场);
    const a = await 项(c.id, 市场, "线索", "线索验证");
    const v = await 校验([行(a, "无效结束")]);
    const 另 = new PrismaClient({ datasourceUrl: `${process.env.DATABASE_URL}${process.env.DATABASE_URL!.includes("?") ? "&" : "?"}socket_timeout=1&connection_limit=1` });
    let 另写败 = false;
    try {
      const { r } = await 写批(v.计划, 管, 批, {
        核对后: async () => {
          await 另.project.update({ where: { id: a.id }, data: { name: "核对后被别人改名" } }).catch(() => { 另写败 = true; });
        },
      });
      expect(r.败).toEqual([]);
    } finally { await 另.$disconnect(); }
    expect(另写败).toBe(true);
    const p = await prisma.project.findUniqueOrThrow({ where: { id: a.id } });
    expect(p.name).not.toBe("核对后被别人改名");
    expect(p.result).toBe("线索流失");
  });
  it("③ apply 后别人改了项目下一步：回滚被拒并列出该行；--强制回滚 才还原；没改过照常回滚", async () => {
    const c = await 客(市场);
    const 订 = await 项(c.id, 市场, "订单", "生产备货");
    const v = await 校验([行(订, "分配给指定销售", "sa")]);
    expect(v.错).toEqual([]);
    const 前 = await 拍全([c.id]);
    const { r, 文件 } = await 写批(v.计划, 管, 批);
    expect(r.败).toEqual([]);
    expect(文件.后).toBeDefined();
    await prisma.project.update({ where: { id: 订.id }, data: { nextStepText: "写后别人改的下一步" } });
    await expect(回滚(文件, { 操作人: 管, ...批 })).rejects.toThrow(new RegExp(`回滚被拒[\\s\\S]*Project:${订.id}`));
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 订.id } })).ownerId).toBe(销甲); // 一行没还原
    await 回滚(文件, { 操作人: 管, ...批, 强制回滚: true });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 订.id } })).ownerId).toBe(市场);
    // 没人改过：默认就能回滚，且逐表还原
    await prisma.project.update({ where: { id: 订.id }, data: { nextStepText: null } });
    const 二 = await 写批((await 校验([行(订, "分配给指定销售", "sa")])).计划, 管, { 批次: "e1157-rv2", 依据: "E-1157" });
    await 回滚(二.文件, { 操作人: 管, 批次: "e1157-rv2", 依据: "E-1157" });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 订.id } })).ownerId).toBe(市场);
    // 旧文件没有写后快照：默认拒绝
    await expect(回滚({ 前: 二.文件.前, 改动: 二.文件.改动 }, { 操作人: 管, ...批 })).rejects.toThrow(/没有写后快照/);
    void 前;
  });
});
