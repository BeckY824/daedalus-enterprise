/**
 * 财务板块到期提醒（T-1056，方案二-10）：提前 / 当天 / 每周、付清不发、丢单取消停、停用改发上级、催验收、每人每天一行、不重发、关着不查。
 * 数据都是编的；时间用注入的固定毫秒数。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "测试s1", email: "s1@x", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日 } from "@/lib/enterprise/cn-workday";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 财务提醒扫一遍, 财务合并键前缀 } from "@/lib/project/finance-board/due-remind";
import { 存付款阶段, 算应收日 } from "@/lib/project/finance-board/stage-db";
import { 勾交付 } from "@/lib/project/db";
import { 改项目附件类型 } from "@/lib/project/attach-kind-db";
import { POST as 传附件 } from "@/app/api/attachments/route";

const T0 = 1_900_000_000_000, 时 = 3_600_000, 天 = 24 * 时;
/** T0 + n 天的北京 10:46（T0 本身是周一凌晨） */
const 第 = (n: number) => new Date(T0 + n * 天 + 9 * 时);
const 零点 = (n: number) => new Date(`${北京日(第(n))}T00:00:00+08:00`);
let 管: string, 上级: string, 销售: string, 财务: string, 客户id: string, 项目id: string;

const 造人 = async (key: string, role: string, bizRole: string, managerId?: string) => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, managerId: managerId ?? null } });
  return u.id;
};
const 开 = async (板块: boolean) => { await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", 板块); await 写能力开关("finance-proof", true); await 写能力开关("invoice-by-amount", true); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关(); };
const 建项目 = async (name: string) => (await prisma.project.create({ data: { name, customerId: 客户id, ownerId: 销售, creatorId: 销售, phase: "订单", node: "签订合同", contractAmount: 1000, contractCurrency: "CNY" } })).id;
const 建段 = (projectId: string, amount: number, due: number, sort = 1) => prisma.entPaymentStage.create({ data: { projectId, sort, name: `第${sort}段`, amount, currency: "CNY", dueAt: 零点(due) } });
const 到账 = (projectId: string, amount: number) => prisma.entProjectPayment.create({ data: { projectId, paidAt: 第(0), currency: "CNY", amount, userId: 销售, confirmedAt: 第(0), confirmedById: 财务 } });
const 记号 = (userId: string) => prisma.entNotice.findMany({ where: { userId, dedupeKey: { startsWith: "dueitem:fin:" } }, orderBy: [{ createdAt: "asc" }, { dedupeKey: "asc" }] });
const 铃 = (userId: string) => prisma.entNotice.findMany({ where: { userId, dedupeKey: { startsWith: 财务合并键前缀 } } });

beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "ADMIN", "director"); 上级 = await 造人("boss", "SALES", "sales");
  销售 = await 造人("s1", "SALES", "sales", 上级); 财务 = await 造人("fin", "SALES", "admin");
  开票列表财务.add(财务);
  await setSetting("business", { projectMode: true });
  await setSetting(可标已开票键, [财务]);
  客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售 } })).id;
  项目id = await 建项目("编造订单一");
  忘掉企业版范围();
  await 开(true);
});
afterEach(() => { 开票列表财务.delete(财务); vi.unstubAllEnvs(); vi.restoreAllMocks(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("付款阶段到期", () => {
  it("提前 7 天、当天、逾期每周各一次，别的日子和重跑都不发；负责人和财务都收", async () => {
    await 建段(项目id, 1000, 20);
    for (const n of [12, 13, 13, 16, 20, 20, 23, 27, 30, 34]) await 财务提醒扫一遍(第(n));
    const 题 = (await 记号(销售)).map((r) => r.title);
    expect(题).toEqual(["款项还有 7 天到期：编造订单一", "款项今天到期：编造订单一", "款项已逾期 7 天：编造订单一", "款项已逾期 14 天：编造订单一"]);
    expect((await 记号(财务)).map((r) => r.title)).toEqual(题);
    expect((await 记号(销售))[0].body).toContain("还欠 1,000 CNY");
    expect(await 记号(上级)).toEqual([]);
  });
  it("付清的那段不发，付了一部分只说还欠的；登记了还没确认的也算付过，不再催", async () => {
    await 建段(项目id, 300, 20, 1); await 建段(项目id, 700, 20, 2);
    await 到账(项目id, 500);
    await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: 第(0), currency: "CNY", amount: 300, userId: 销售 } });
    await 财务提醒扫一遍(第(20));
    const 们 = await 记号(销售);
    expect(们.map((r) => r.body)).toEqual([expect.stringContaining("第2段")]);
    expect(们[0].body).toContain("还欠 200 CNY");
  });
  it("丢单、纠纷取消没核的停；项目停滞不算取消", async () => {
    await 建段(项目id, 1000, 20);
    const 停 = async (data: Record<string, unknown>) => { await prisma.project.update({ where: { id: 项目id }, data }); expect(await 财务提醒扫一遍(第(20))).toBe(0); };
    await 停({ result: "丢单" });
    for (const [id, 名] of [["dispute-cancel", "纠纷取消"], ["stalled", "项目停滞"]]) await prisma.projectExceptionCategory.upsert({ where: { id }, create: { id, name: 名 }, update: {} });
    await 停({ result: "异常状态", exceptionCategoryId: "dispute-cancel" });
    await prisma.project.update({ where: { id: 项目id }, data: { exceptionCategoryId: "stalled" } });
    expect(await 财务提醒扫一遍(第(20))).toBe(2);
  });
  it("取消：待核停，已核没留停，已核有留照常；丢单核过留下多少也不催（T-1396）", async () => {
    await 建段(项目id, 200, 20);
    await prisma.entProjectFinance.create({ data: { projectId: 项目id, cancelStatus: "待核" } });
    expect(await 财务提醒扫一遍(第(20))).toBe(0);
    await prisma.entProjectFinance.update({ where: { projectId: 项目id }, data: { cancelStatus: "已核" } });
    expect(await 财务提醒扫一遍(第(20))).toBe(0);
    await prisma.entProjectFinance.update({ where: { projectId: 项目id }, data: { cancelKeepAmount: 200 } });
    await prisma.project.update({ where: { id: 项目id }, data: { result: "丢单" } });
    expect(await 财务提醒扫一遍(第(20))).toBe(0);
    await prisma.projectExceptionCategory.upsert({ where: { id: "dispute-cancel" }, create: { id: "dispute-cancel", name: "纠纷取消" }, update: {} });
    await prisma.project.update({ where: { id: 项目id }, data: { result: "异常状态", exceptionCategoryId: "dispute-cancel" } });
    expect(await 财务提醒扫一遍(第(20))).toBe(2);
  });
  it("合同全作废先不催、各段不动；重签一份又接着催；结算确认过的照催", async () => {
    await 写能力开关("multi-contract", true); await 开(true);
    await 建段(项目id, 1000, 20);
    const 加合同 = (kind: string) => prisma.entProjectContract.create({ data: { projectId: 项目id, kind, amount: 1000, currency: "CNY", createdById: 销售 } });
    const c = await 加合同("主合同");
    expect(await 财务提醒扫一遍(第(20))).toBe(2);
    await prisma.entProjectContract.update({ where: { id: c.id }, data: { status: "作废", voidedAt: 第(21), voidedById: 销售 } });
    expect(await 财务提醒扫一遍(第(27))).toBe(0);
    expect((await prisma.entPaymentStage.findMany({ where: { projectId: 项目id } })).map((x) => x.amount)).toEqual([1000]);
    await prisma.project.update({ where: { id: 项目id }, data: { settleStatus: "已确认", settleAmount: 1000, settleCurrency: "CNY" } });
    expect(await 财务提醒扫一遍(第(27))).toBe(2);
    await prisma.project.update({ where: { id: 项目id }, data: { settleStatus: null, settleAmount: null, settleCurrency: null } });
    expect(await 财务提醒扫一遍(第(34))).toBe(0);
    await 加合同("补充协议");
    expect(await 财务提醒扫一遍(第(34))).toBe(2);
  });
  it("负责人停用还没换人：发给直属上级和系统管理员，上级那条不带金额", async () => {
    await 建段(项目id, 1000, 20);
    await prisma.user.update({ where: { id: 销售 }, data: { active: false } });
    忘掉企业版范围();
    await 财务提醒扫一遍(第(20));
    expect(await 记号(销售)).toEqual([]);
    expect((await 记号(上级))[0].body).not.toContain("还欠");
    expect((await 记号(管))[0].body).toContain("还欠");
  });
  it("每人每天并成 1 行，点开到单子；两遍同时跑不重发；后来的并进同一行", async () => {
    await 建段(项目id, 1000, 20);
    const 二 = await 建项目("编造订单二");
    await 建段(二, 1000, 20);
    await Promise.all([财务提醒扫一遍(第(20)), 财务提醒扫一遍(第(20))]);
    expect(await 记号(销售)).toHaveLength(2);
    const [行, ...多] = await 铃(销售);
    expect(多).toEqual([]);
    expect(行.title).toBe("今天有 2 条财务提醒");
    expect(行.link).toMatch(/^\/projects\//);
    const 三 = await 建项目("编造订单三");
    await 建段(三, 1000, 20);
    await 财务提醒扫一遍(new Date(第(20).getTime() + 时));
    const 后 = await 铃(销售);
    expect(后).toHaveLength(1);
    expect(后[0].title).toBe("今天有 3 条财务提醒");
  });
  it.each(["合同全作废", "收齐", "取消", "删段"] as const)("当天提醒过又%s：下一遍从合并行拿掉、不重标未读；后来的新条不带它；一条不剩就标已读", async (怎么) => {
    await 写能力开关("multi-contract", true); await 开(true);
    const 段 = await 建段(项目id, 1000, 20);
    const c = await prisma.entProjectContract.create({ data: { projectId: 项目id, kind: "主合同", amount: 1000, currency: "CNY", createdById: 销售 } });
    const 二 = await 建项目("编造订单二");
    const 段二 = await 建段(二, 1000, 20);
    const 点 = (n: number) => new Date(第(20).getTime() + n * 时);
    await 财务提醒扫一遍(点(0));
    expect((await 铃(销售))[0].body).toContain("编造订单一");
    await prisma.entNotice.updateMany({ where: { dedupeKey: { startsWith: 财务合并键前缀 } }, data: { readAt: 点(0) } });
    if (怎么 === "合同全作废") await prisma.entProjectContract.update({ where: { id: c.id }, data: { status: "作废", voidedAt: 点(0), voidedById: 销售 } });
    if (怎么 === "收齐") await 到账(项目id, 1000);
    if (怎么 === "取消") await prisma.project.update({ where: { id: 项目id }, data: { result: "丢单" } });
    if (怎么 === "删段") await prisma.entPaymentStage.update({ where: { id: 段.id }, data: { voidedAt: 点(0) } });
    expect(await 财务提醒扫一遍(点(1))).toBe(0);
    for (const u of [销售, 财务]) {
      const [行] = await 铃(u);
      expect(行.title).toBe("款项今天到期：编造订单二");
      expect(行.readAt).toEqual(点(0));
    }
    const 三 = await 建项目("编造订单三");
    const 段三 = await 建段(三, 1000, 20);
    await 财务提醒扫一遍(点(2));
    const [后] = await 铃(销售);
    expect(后.title).toBe("今天有 2 条财务提醒");
    expect(后.body).not.toContain("编造订单一");
    expect(后.readAt).toBeNull();
    await prisma.entPaymentStage.updateMany({ where: { id: { in: [段二.id, 段三.id] } }, data: { voidedAt: 点(2) } });
    await 财务提醒扫一遍(点(3));
    expect((await 铃(销售))[0].readAt).not.toBeNull();
  });
  it.each(["系统刚标的", "人先读过"] as const)("收齐拿光、到账误记删掉又该催（%s）：同一行重标未读；之后人点已读、内容没变不翻回", async (读法) => {
    await 建段(项目id, 1000, 20);
    const 点 = (n: number) => new Date(第(20).getTime() + n * 时);
    await 财务提醒扫一遍(点(0));
    const [原] = await 铃(销售);
    if (读法 === "人先读过") await prisma.entNotice.update({ where: { id: 原.id }, data: { readAt: 点(0) } });
    const 款 = await 到账(项目id, 1000);
    await 财务提醒扫一遍(点(1));
    expect((await 铃(销售))[0].readAt).not.toBeNull();
    await prisma.entProjectPayment.delete({ where: { id: 款.id } });
    expect(await 财务提醒扫一遍(点(2))).toBe(0);
    const [回] = await 铃(销售);
    expect([回.id, 回.body, 回.readAt]).toEqual([原.id, 原.body, null]);
    await prisma.entNotice.update({ where: { id: 原.id }, data: { readAt: 点(2) } });
    await 财务提醒扫一遍(点(3));
    expect((await 铃(销售))[0].readAt).toEqual(点(2));
  });
  it("合并行少写了几条（两边同时扫、先扫的后写完）：下一遍按记号行改回来，不重标未读", async () => {
    await 建段(项目id, 1000, 20);
    await 财务提醒扫一遍(第(20));
    const 读过 = 第(20);
    const [行] = await 铃(销售);
    await prisma.entNotice.update({ where: { id: 行.id }, data: { body: "旧的", readAt: 读过 } });
    await 财务提醒扫一遍(new Date(第(20).getTime() + 时));
    const [后] = await 铃(销售);
    expect(后.body).toBe(行.body);
    expect(后.readAt).toEqual(读过);
  });
  it("北京 09:00 前不发；总开关关着一条不发、不查库", async () => {
    await 建段(项目id, 1000, 20);
    expect(await 财务提醒扫一遍(new Date(第(20).getTime() - 2 * 时))).toBe(0);
    await 开(false);
    const 查 = [vi.spyOn(prisma.entPaymentStage, "findMany"), vi.spyOn(prisma.entShipment, "findMany"), vi.spyOn(prisma.entNotice, "findMany")];
    expect(await 财务提醒扫一遍(第(20))).toBe(0);
    for (const q of 查) expect(q).not.toHaveBeenCalled();
    expect(await prisma.entNotice.count()).toBe(0);
  });
});

describe("发货后没填验收日期", () => {
  const 发货 = () => prisma.entShipment.create({ data: { projectId: 项目id, status: "已发货", shippedAt: 第(0) } });
  it("满 15 天提醒负责人，财务不收", async () => {
    await 发货();
    expect(await 财务提醒扫一遍(第(14))).toBe(0);
    expect(await 财务提醒扫一遍(第(15))).toBe(1);
    expect((await 记号(销售))[0].title).toBe("验收日期还没填：编造订单一");
    expect(await 记号(财务)).toEqual([]);
    expect((await 记号(销售))[0].body).toContain("勾上验收通过，或传验收报告");
  });
  it("取消的单一律不催验收，核了留下金额也一样", async () => {
    await 发货();
    await prisma.entProjectFinance.create({ data: { projectId: 项目id, cancelStatus: "已核", cancelKeepAmount: 200 } });
    expect(await 财务提醒扫一遍(第(15))).toBe(0);
  });
  it("填过（勾了验收通过 / 记到验收事件）不发", async () => {
    await 发货();
    await prisma.entPaymentStage.create({ data: { projectId: 项目id, name: "尾款", amount: 1, currency: "CNY", triggerEvent: "验收", eventAt: 第(1) } });
    expect(await 财务提醒扫一遍(第(15))).toBe(0);
    await prisma.entPaymentStage.deleteMany({});
    await prisma.project.update({ where: { id: 项目id }, data: { acceptancePassed: true } });
    expect(await 财务提醒扫一遍(第(15))).toBe(0);
  });
});

describe("验收事件和发货、验收起算", () => {
  const 原数据夹 = process.env.CRM_DATA_DIR;
  let 夹: string;
  beforeEach(() => {
    夹 = mkdtempSync(path.join(tmpdir(), "fin-accept-"));
    process.env.CRM_DATA_DIR = 夹;
    mocks.user = { ...mocks.user, id: 销售 };
  });
  afterEach(() => {
    rmSync(夹, { recursive: true, force: true });
    if (原数据夹 === undefined) delete process.env.CRM_DATA_DIR; else process.env.CRM_DATA_DIR = 原数据夹;
  });
  const 我 = () => ({ id: 销售, role: "SALES", name: "测试s1", email: "s1@x", title: "", avatar: null });
  const 验收段 = () => prisma.entPaymentStage.create({ data: { projectId: 项目id, name: "尾款", amount: 1000, currency: "CNY", triggerEvent: "验收", days: 3 } });
  const 附件 = (tag: string, at = 第(4)) => prisma.attachment.create({ data: { projectId: 项目id, name: "编造.pdf", mime: "application/pdf", size: 1, sha256: "a", userId: 销售, tag, createdAt: at } });
  const 核记上 = async (id: string) => {
    const s = await prisma.entPaymentStage.findUniqueOrThrow({ where: { id } });
    expect(s.eventAt).not.toBeNull();
    expect(s.dueAt).toEqual(算应收日(s.eventAt!, 3, null));
    return s;
  };

  it("勾验收通过记事件；取消再勾，应收日不改", async () => {
    const 段 = await 验收段();
    expect(await 勾交付(我(), 项目id, "acceptancePassed", true)).toMatchObject({ ok: true });
    await 核记上(段.id);
    await prisma.entPaymentStage.update({ where: { id: 段.id }, data: { eventAt: 第(1), dueAt: 零点(4) } });
    await 勾交付(我(), 项目id, "acceptancePassed", false);
    await 勾交付(我(), 项目id, "acceptancePassed", true);
    expect((await 核记上(段.id)).dueAt).toEqual(零点(4));
  });
  const 勾 = async (v: boolean) => expect(await 勾交付(我(), 项目id, "acceptancePassed", v)).toMatchObject({ ok: true });
  const 读段 = (id: string) => prisma.entPaymentStage.findUniqueOrThrow({ where: { id }, select: { eventAt: true, dueAt: true } });
  it("误勾验收通过再取消：这次记出来的应收日清掉、催款停；再勾照常记", async () => {
    const 段 = await 验收段();
    await 勾(true);
    await 核记上(段.id);
    await 勾(false);
    expect(await 读段(段.id)).toEqual({ eventAt: null, dueAt: null });
    for (const n of [3, 10, 17]) await 财务提醒扫一遍(第(n));
    expect((await 记号(销售)).filter((r) => r.title.startsWith("款项"))).toEqual([]);
    await 勾(true);
    await 核记上(段.id);
  });
  it("取消验收：人手改过应收日的、已经有到账冲在上面的不动", async () => {
    const 手 = await 验收段(), 冲 = await 验收段();
    await 勾(true);
    await prisma.entPaymentStage.update({ where: { id: 手.id }, data: { dueAt: 零点(9), dueManual: true } });
    const 款 = await 到账(项目id, 100);
    await prisma.entPaymentAlloc.create({ data: { projectId: 项目id, paymentId: 款.id, stageId: 冲.id, amount: 100 } });
    const 前 = [await 读段(手.id), await 读段(冲.id)];
    await 勾(false);
    expect([await 读段(手.id), await 读段(冲.id)]).toEqual(前);
  });
  it("取消验收：还有验收报告的，按报告那天算", async () => {
    await 附件("验收报告", 第(4));
    const 段 = await 验收段();
    await 勾(true);
    await 勾(false);
    expect((await 读段(段.id)).eventAt).toEqual(第(4));
  });
  it("取消验收：板块关着时什么都不动", async () => {
    const 段 = await 验收段();
    await 勾(true);
    const 前 = await 读段(段.id);
    await 开(false);
    await 勾(false);
    expect(await 读段(段.id)).toEqual(前);
  });
  it("传验收报告记事件；传别的不记", async () => {
    const 段 = await 验收段();
    const 传 = (tag: string) => 传附件(new Request(`http://x/api/attachments?projectId=${项目id}&name=a.pdf&tag=${encodeURIComponent(tag)}`, { method: "POST", body: new Uint8Array([1, 2]), headers: { "Content-Type": "application/pdf", "Content-Length": "2" } }));
    expect((await 传("其它")).status).toBe(200);
    expect((await prisma.entPaymentStage.findUniqueOrThrow({ where: { id: 段.id } })).eventAt).toBeNull();
    expect((await 传("验收报告")).status).toBe(200);
    await 核记上(段.id);
  });
  it("附件类型改成验收记事件，按这份附件传上来的时间", async () => {
    const 段 = await 验收段();
    const a = await 附件("其它");
    expect(await 改项目附件类型(我(), a.id, "验收")).toMatchObject({ ok: true });
    expect((await 核记上(段.id)).eventAt).toEqual(第(4));
  });
  const 存段 = async (triggerEvent: string) => {
    expect(await 存付款阶段(我(), 项目id, [{ name: "尾款", amount: 1000, triggerEvent, days: 3 }], { 原因: "编造原因" })).toEqual({ ok: true });
    return prisma.entPaymentStage.findFirstOrThrow({ where: { projectId: 项目id, voidedAt: null } });
  };
  it("发过货以后才补发货起算的段：按最后一批发货（E-1703）", async () => {
    for (const [seq, n] of [[1, 2], [2, 0]]) await prisma.entShipment.create({ data: { projectId: 项目id, seq, status: "已签收", shippedAt: 第(n) } });
    expect((await 存段("发货")).dueAt).toEqual(零点(5));
  });
  it("验收过以后才补验收起算的段：有验收通过时间按它", async () => {
    await prisma.project.update({ where: { id: 项目id }, data: { acceptancePassed: true, acceptancePassedAt: 第(2) } });
    await 附件("验收报告");
    expect((await 存段("验收")).dueAt).toEqual(零点(5));
  });
  it("没勾验收通过、只有验收报告：按最早一份", async () => {
    await 附件("验收报告", 第(8));
    await 附件("验收报告", 第(4));
    expect((await 存段("验收")).dueAt).toEqual(零点(7));
  });
});
