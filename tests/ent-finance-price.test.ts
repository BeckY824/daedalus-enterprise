/**
 * T-1056 建议成交价：只有负责人 / 财务 / 系统管理员能看能存；比价拦各条改成交金额的路；低价附同意；
 * 总开关开着时「方案敲定」必填。总开关关着：和以前一样。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import fs from "node:fs";

const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; email: string; role: string } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`redirect:${u}`); } }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("next-auth", () => ({ default: () => ({ handlers: {}, signIn: () => {}, signOut: () => {}, auth: async () => (mocks.user ? { user: mocks.user } : null) }) }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键, 权限组织 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 默认组织规则, type 组织规则 } from "@/lib/project/org-rules";
import { 改项目, 改节点, 读必填数据 } from "@/lib/project/db";
import { 还差, 节点必填, 节点推进生效 } from "@/lib/project/required";
import { 建合同, 改合同 } from "@/lib/project/contracts-db";
import { 写一步, 核对改项目钱 } from "@/lib/project/recon-steps";
import { saveContract } from "@/app/(app)/customers/actions";
import { 存建议价, 附同意, 读建议价, 查低价, type 同意图 } from "@/lib/project/finance-board/price-db";
import { 读建议价Action, 存建议价Action } from "@/app/(app)/projects/[id]/finance/price-actions";
import { 读财务挂载 } from "@/app/(app)/projects/[id]/finance/load";
import { 改价记录们 } from "@/lib/project/finance-board/price-read";
import { 设低价办法 } from "@/lib/project/finance-board/settings";
import { 设低价办法动作 } from "@/app/(app)/settings/finance-gate-actions";
import { 要附同意话, 不能低于话, 币种不同话 } from "@/lib/project/finance-board/price-rules";
import { 附件文件 } from "@/lib/attachments";
import { POST as 传同意图 } from "@/app/api/finance/price-agree/route";
import { 看全部 } from "@/lib/team-scope";
import { 改项目附件类型 } from "@/lib/project/attach-kind-db";
import { 改价截图不能改类型话 } from "@/lib/project/attach-kind-rules";
import { DELETE as 删附件接口 } from "@/app/api/attachments/[id]/route";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 别的销售: 人, 上级: 人, 销管: 人, 条线管: 人, 只读: 人, 财务: 人, 项目id: string;
const T0 = new Date(1_900_000_000_000);
const 后 = (分: number) => new Date(T0.getTime() + 分 * 60_000);import { 要走改合同话 } from "@/lib/project/finance-board/change-guard";

const 造人 = async (key: string, name: string, role: string, bizRole: string, 补: Record<string, unknown> = {}): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...补 } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = async <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; try { return await 以谁的身份(u.id, fn); } finally { mocks.user = { ...管 }; } }; // 用例自己查库按系统管理员看
const 刷 = () => { invalidateSettingsCache(); 清能力缓存(); };
const 开 = async (板块: boolean) => { for (const k of ["finance-mgmt", "finance-proof", "multi-contract"] as const) await 写能力开关(k, true); await 写能力开关("finance-board", 板块); 刷(); await 载入能力开关(); };
const 图: 同意图 = { name: "同意截图.png", mime: "image/png", 字节: new Uint8Array([137, 80, 78, 71]) };
// 用例自己查库不受数据范围限
const 订单 = () => 看全部(() => prisma.project.update({ where: { id: 项目id }, data: { phase: "订单", node: "生产备货" } }));
const 项目 = async () => (await 看全部(() => prisma.project.findUnique({ where: { id: 项目id } })))!;
const 改金额 = (amount: number, 补: Record<string, unknown> = {}) => 以(销售, () => 改项目(销售, 项目id, { amount, ...补 }));
const 定价 = (price = 100000, currency = "CNY", 时 = T0) => 以(销售, () => 存建议价(销售, 项目id, { price, currency, quotedBy: "编造报价人" }, 时));
const 同意 = (amount: number, 时 = 后(1), 谁: 人 = 销售) => 以(谁, () => 附同意(谁, 项目id, { moment: "填预计金额", amount, currency: "CNY", reason: "编造原因", 图: [图] }, 时));
const 录合同 = (amount: number) => 以(销售, () => 建合同(销售, 项目id, { amount, currency: "CNY" }));

beforeEach(async () => {
  await resetDb(); 刷(); mocks.user = null;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  上级 = await 造人("up", "测试上级", "MANAGER", "sales_mgr");
  销售 = await 造人("s1", "测试销售甲", "SALES", "sales", { managerId: 上级.id, line: "内贸" });
  别的销售 = await 造人("s2", "测试销售乙", "SALES", "sales");
  销管 = await 造人("sm", "测试销管", "MANAGER", "sales_mgr");
  条线管 = await 造人("ld", "测试条线管", "ADMIN", "director", { line: "内贸" });
  只读 = await 造人("ro", "测试只读", "SALES", "admin");
  财务 = await 造人("fin", "测试财务甲", "SALES", "admin");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  const c = await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售.id } });
  项目id = (await prisma.project.create({ data: { name: "编造项目甲", customerId: c.id, ownerId: 销售.id, creatorId: 销售.id, phase: "商机", node: "成交推进", amount: 120000, currency: "CNY" } })).id;
  刷(); 忘掉企业版范围(); mocks.user = { ...管 };
});
afterEach(async () => {
  for (const a of await prisma.attachment.findMany({ select: { id: true } })) fs.rmSync(附件文件(a.id), { force: true });
  开票列表财务.delete(财务.id); vi.restoreAllMocks(); vi.unstubAllEnvs(); 刷();
});
afterAll(async () => { await resetDb(); await prisma.$disconnect(); });

describe("存价和可见范围", () => {
  it("负责人、财务、系统管理员能存能看，改价留一行；操作日志里没有数", async () => {
    await 开(true);
    for (const [i, u] of [销售, 财务, 管].entries()) {
      expect(await 以(u, () => 存建议价(u, 项目id, { price: 90001 + i, currency: "CNY", quotedBy: "编造报价人" }, 后(i))), u.name).toEqual({ ok: true });
      expect(await 以(u, () => 读建议价(u, 项目id)), u.name).toMatchObject({ 能看: true, 价: { price: 90001 + i, currency: "CNY", quotedBy: "编造报价人" } });
    }
    expect(await prisma.entPriceLog.count({ where: { kind: "改价" } })).toBe(3);
    const 日志 = await 看全部(() => prisma.auditLog.findMany({ where: { action: "price-set" } }));
    expect(日志).toHaveLength(3);
    expect(JSON.stringify(日志)).not.toMatch(/(?<![0-9a-z])9000\d(?![0-9a-z])/);
  });
  it("销售管理、条线总管理、直属上级、别的销售、只读管理员直接调：存不了、附不了、看不到价和记录", async () => {
    await 开(true); await 定价(88888); await 同意(80000);
    for (const u of [销管, 条线管, 上级, 别的销售, 只读]) {
      expect(await 以(u, () => 存建议价(u, 项目id, { price: 1, currency: "CNY", quotedBy: "x" })), u.name).toMatchObject({ ok: false });
      expect(await 同意(1, 后(5), u), u.name).toMatchObject({ ok: false });
      const 见 = await 以(u, () => 读建议价(u, 项目id));
      if (见) expect(见, u.name).toEqual({ 能看: false, 已附同意: true });
      expect((await 以(u, async () => 改价记录们(项目id, u, await 权限组织())))?.全 ?? false, u.name).toBe(false);
    }
    // 看得见项目的几位拿到「已附同意」这一个是否
    for (const u of [上级, 只读]) expect(await 以(u, () => 读建议价(u, 项目id)), u.name).toEqual({ 能看: false, 已附同意: true });
    expect((await prisma.entProjectFinance.findUnique({ where: { projectId: 项目id } }))!.suggestedPrice).toBe(88888);
  });
});

describe("比价：低了各条路都拦", () => {
  it("填预计金额：拦下且没写进去，话里不带价；不低放行", async () => {
    await 开(true); await 定价(88888);
    const r = await 改金额(50000);
    expect(r).toEqual({ ok: false, error: 要附同意话 });
    expect((await 项目()).amount).toBe(120000);
    expect(await 改金额(88888)).toMatchObject({ ok: true });
  });
  it("项目上合同金额那一格同样比", async () => {
    await 开(true); await 定价();
    expect(await 改金额(120000, { contractAmount: 99999, contractCurrency: "CNY" })).toEqual({ ok: false, error: 要附同意话 });
    expect((await 项目()).contractAmount).toBeNull();
  });
  it("录首份合同、改唯一一份合同；第二份和多份时不比", async () => {
    await 开(true); await 定价();
    expect(await 录合同(50000)).toEqual({ ok: false, error: 要附同意话 });
    expect(await prisma.entProjectContract.count()).toBe(0);
    const a = await 录合同(120000);
    expect(a).toMatchObject({ ok: true });
    const id = (a as { id: string }).id;
    expect(await 以(销售, () => 改合同(销售, id, { amount: 50000, currency: "CNY" }))).toEqual({ ok: false, error: 要附同意话 });
    expect((await prisma.entProjectContract.findUnique({ where: { id } }))!.amount).toBe(120000);
    expect(await 录合同(10)).toMatchObject({ ok: true });
    expect(await 以(销售, () => 改合同(销售, id, { amount: 50000, currency: "CNY" }))).toMatchObject({ ok: true });
  });
  it("对账导入：改合同、改项目上合同金额都拦", async () => {
    await 开(true); await 定价(); await 订单();
    const 钱 = () => 以(财务, () => 核对改项目钱(财务, 项目id, { contractAmount: 50000, contractCurrency: "CNY" }));
    expect(await 钱()).toEqual({ ok: false, error: 要附同意话 });
    expect((await 项目()).contractAmount).toBeNull();
    const a = (await 录合同(120000)) as { id: string };
    const 步 = { 类: "合同", 行编号: a.id, 值: { amount: 50000, currency: "CNY" } } as never;
    // 订单阶段：改合同的拦在前；退回签订合同之前，低价那道照样拦
    expect(await 以(财务, () => 写一步(财务, 步, "编造依据"))).toEqual({ ok: false, error: 要走改合同话 });
    await 看全部(() => prisma.project.update({ where: { id: 项目id }, data: { phase: "商机", node: "成交推进" } }));
    expect(await 以(财务, () => 写一步(财务, 步, "编造依据"))).toEqual({ ok: false, error: 要附同意话 });
    expect((await prisma.entProjectContract.findUnique({ where: { id: a.id } }))!.amount).toBe(120000);
  });
  it("首页 AI：改成交金额只剩客户页那笔「签约」，项目模式下本来就不让记", async () => {
    await 开(true); await 定价();
    const 客 = (await 项目()).customerId;
    expect(await 以(销售, () => saveContract({ customerId: 客, amount: 1, signedAt: T0, remark: null }))).toMatchObject({ ok: false });
  });
  it("附过同意、不低于那次：放；更低再拦；改过价要重附", async () => {
    await 开(true); await 定价();
    expect(await 同意(60000)).toMatchObject({ ok: true });
    expect(await prisma.attachment.count({ where: { priceLogId: { not: null } } })).toBe(1);
    expect(await 改金额(60000)).toMatchObject({ ok: true });
    expect(await 改金额(59999)).toEqual({ ok: false, error: 要附同意话 });
    await 定价(100001, "CNY", 后(10));
    expect(await 改金额(60001)).toEqual({ ok: false, error: 要附同意话 });
  });
  it("通知财务，通知里不带价", async () => {
    await 开(true); await 定价(88888); await 同意(60000);
    const 通知 = await prisma.entNotice.findMany({ where: { kind: "财务待办" } });
    expect(通知.map((x) => x.userId)).toContain(财务.id);
    expect(JSON.stringify(通知)).not.toMatch(/88888|60000/);
  });
  it("币种不同：不比，页面上写明", async () => {
    await 开(true); await 定价(100000, "USD");
    expect(await 改金额(1)).toMatchObject({ ok: true });
    expect(await 以(销售, () => 读建议价(销售, 项目id))).toMatchObject({ 提示: 币种不同话 });
  });
  it("两选一：只有系统管理员能改；一律不能低于时附了也不放", async () => {
    await 开(true); await 定价(); await 同意(60000);
    for (const u of [销售, 财务, 条线管]) expect(await 以(u, () => 设低价办法动作("一律不能低于")), u.name).toMatchObject({ ok: false });
    expect(await 以(管, () => 设低价办法动作("一律不能低于"))).toEqual({ ok: true });
    expect(await 改金额(60000)).toEqual({ ok: false, error: 不能低于话 });
    expect(await 同意(50000)).toEqual({ ok: false, error: 不能低于话 });
  });
});

function 规(必填: Record<string, string[]>): 组织规则 {
  return { ...默认组织规则, 节点推进: { 开: true, 必填, 生效于: null, 范围: "全部" } } as 组织规则;
}
const 方案项目 = () => 看全部(() => prisma.project.update({ where: { id: 项目id }, data: { phase: "商机", node: "方案敲定" } }));
const 差 = async (r: 组织规则) => 还差(r, await 读必填数据(prisma as never, await 项目(), r));
const 推 = () => 以(销售, () => 改节点(销售, 项目id, { phase: "商机", node: "成交推进", result: null }));

describe("方案敲定必填建议成交价（不用配）", () => {
  it("开着：什么都没配也要；填了就齐；配着底价也不再拦底价；别的节点不加", async () => {
    await 开(true); await 方案项目();
    for (const r of [规({}), 规({ 方案敲定: ["底价"] })]) {
      await setSetting("orgRules", r); 刷(); await 载入能力开关();
      expect(节点推进生效(r)).toBe(true);
      expect(await 差(r)).toEqual(["建议成交价"]);
      expect(await 推()).toMatchObject({ ok: false, error: expect.stringContaining("建议成交价") });
    }
    expect(节点必填(规({}), "成交推进")).toEqual([]);
    expect(节点必填(规({ 方案敲定: ["建议成交价"] }), "方案敲定")).toEqual(["建议成交价"]);
    await 定价();
    expect(await 差(规({ 方案敲定: ["底价"] }))).toEqual([]);
  });
  it("关着：不加，配了建议成交价也不拦，底价照旧要", async () => {
    await 开(false); await 方案项目();
    expect(节点推进生效(规({}))).toBe(false);
    expect(节点必填(规({}), "方案敲定")).toEqual([]);
    expect(await 差(规({ 方案敲定: ["建议成交价", "底价"] }))).toEqual(["底价"]);
  });
});

describe("总开关关着 = 和以前一样", () => {
  it("存不了、读不到、不比价，改项目 / 录合同 / 改合同 / 核对改钱照旧写进去", async () => {
    await 开(true); await 定价(); await 开(false); await 订单();
    expect(await 定价(1)).toMatchObject({ ok: false });
    expect(await 同意(1)).toMatchObject({ ok: false });
    expect(await 以(销售, () => 读建议价(销售, 项目id))).toBeNull();
    const 查 = vi.spyOn(prisma.entProjectFinance, "findUnique");
    expect(await 查低价(prisma, 项目id, { amount: 1, currency: "CNY" })).toBeNull();
    expect(await 改金额(2, { contractAmount: 2, contractCurrency: "CNY" })).not.toMatchObject({ error: 要附同意话 });
    expect(await 以(财务, () => 核对改项目钱(财务, 项目id, { contractAmount: 3, contractCurrency: "CNY" }))).toEqual({ ok: true });
    const a = (await 录合同(4)) as { id: string };
    expect(await 以(销售, () => 改合同(销售, a.id, { amount: 5, currency: "CNY" }))).toMatchObject({ ok: true });
    await 设低价办法("一律不能低于");
    expect(await 以(管, () => 设低价办法动作("附同意可继续"))).toMatchObject({ ok: false });
    expect(查).not.toHaveBeenCalled();
  });
});

const 传 = (q: Record<string, string>, 字节: Uint8Array = 图.字节, mime = 图.mime) =>
  传同意图(new Request(`http://x/api/finance/price-agree?${new URLSearchParams({ projectId: 项目id, name: 图.name, ...q })}`, { method: "POST", headers: { "Content-Type": mime }, body: 字节 as Uint8Array<ArrayBuffer> }));
const 首张 = (amount: number) => ({ moment: "签合同", amount: String(amount), currency: "CNY", reason: "编造原因" });
const 传回 = async (...a: Parameters<typeof 传>) => (await 传(...a)).json() as Promise<{ ok: boolean; error?: string; 记录号?: string }>;
const 挂载 = async (u: 人) => 以(u, async () => 读财务挂载({ me: u as never, 规则: 默认组织规则, org: await 权限组织(), p: await 项目() as never }));

describe("页面用的动作和挂载口", () => {
  it("负责人能存、能传图附同意（走上传接口）；看不了价的人直接调被拒", async () => {
    await 开(true);
    expect(await 以(销售, () => 存建议价Action(项目id, { price: 88888, currency: "CNY", quotedBy: "编造报价人" }))).toEqual({ ok: true });
    for (const u of [销管, 条线管, 上级, 别的销售, 只读]) {
      expect(await 以(u, () => 存建议价Action(项目id, { price: 1, currency: "CNY", quotedBy: "x" })), u.name).toMatchObject({ ok: false });
      expect(await 以(u, () => 传回(首张(1))), u.name).toMatchObject({ ok: false });
      const 见 = await 以(u, () => 读建议价Action(项目id));
      expect(JSON.stringify(见), u.name).not.toMatch(/88888/);
    }
    expect(await 以(销售, () => 传回(首张(60000), new TextEncoder().encode("x"), "text/plain"))).toMatchObject({ ok: false });
    // 原图照存：12 MB 超过老的单张 10 MB，也远超动作请求体默认的 1 MB
    const 大图 = new Uint8Array(12 * 1024 * 1024).fill(7);
    const 一 = await 以(销售, () => 传回(首张(60000), 大图));
    expect(一).toMatchObject({ ok: true, 记录号: expect.any(String) });
    expect(await 以(销售, () => 传回({ logId: 一.记录号! }))).toMatchObject({ ok: true });
    // 别人拿着记录号也补不了
    expect(await 以(财务, () => 传回({ logId: 一.记录号! }))).toMatchObject({ ok: false });
    const 超 = await 以(销售, () => 传({ logId: 一.记录号! }, new Uint8Array(20 * 1024 * 1024 + 1)));
    expect(超.status).toBe(413);
    const 存的 = await prisma.attachment.findMany({ where: { priceLogId: 一.记录号! }, select: { size: true } });
    expect(存的.map((a) => a.size).sort((x, y) => x - y)).toEqual([图.字节.byteLength, 大图.byteLength]);
    expect(await prisma.entPriceLog.count({ where: { projectId: 项目id, kind: "低价" } })).toBe(1);
    // 一个项目最多 100 个附件
    await prisma.attachment.createMany({ data: Array.from({ length: 98 }, (_, i) => ({ projectId: 项目id, name: `占位${i}.png`, mime: "image/png", size: 1, sha256: "0" })) });
    for (const q of [{ logId: 一.记录号! }, 首张(50000)]) expect(await 以(销售, () => 传回(q))).toMatchObject({ ok: false, error: expect.stringContaining("100") });
    expect(await prisma.entPriceLog.count({ where: { projectId: 项目id, kind: "低价" } })).toBe(1);
    const 见 = await 以(销售, () => 读建议价Action(项目id));
    expect(见).toMatchObject({ 能看: true, 记录: [{ kind: "低价", moment: "签合同", dealAmount: 60000 }, { kind: "改价", price: 88888 }] });
  });
  it("挂载口：负责人有卡；看不了价的人没附过同意就没有卡；总开关关着整块没有", async () => {
    await 开(true);
    expect((await 挂载(销售)).财务板块?.卡.建议成交价).toMatchObject({ 能看: true });
    expect((await 挂载(只读)).财务板块?.卡.建议成交价).toBeUndefined();
    await 定价(); await 同意(60000);
    expect((await 挂载(只读)).财务板块?.卡.建议成交价).toEqual({ 能看: false, 已附同意: true });
    await 开(false);
    expect((await 挂载(销售)).财务板块).toBeUndefined();
    expect(await 以(销售, () => 读建议价Action(项目id))).toBeNull();
  });
});

describe("同意截图不能当项目附件用", () => {
  const 截图号 = async () => { await 开(true); await 定价(); await 同意(90000); return (await 看全部(() => prisma.attachment.findFirstOrThrow({ where: { priceLogId: { not: null } } }))).id; };
  const 数 = async () => { const d = await 读必填数据(prisma, await 项目()); return [d.合同附件数, d.项目方案数, d.验收报告数]; };

  it.each([true, false])("负责人拿编号改类型：拒掉、不算合同附件（总开关=%s）", async (板块) => {
    const id = await 截图号();
    await 开(板块);
    for (const 类 of ["合同", "方案", "验收", "其它"]) expect(await 以(销售, () => 改项目附件类型(销售, id, 类))).toEqual({ ok: false, error: 板块 ? 改价截图不能改类型话 : expect.any(String) });
    expect((await 看全部(() => prisma.attachment.findUniqueOrThrow({ where: { id } }))).tag).toBeNull();
    expect(await 以(销售, 数)).toEqual([0, 0, 0]);
  });

  it("没权限的人拿编号改类型：不告诉他这是什么", async () => {
    const id = await 截图号();
    const r = await 以(别的销售, () => 改项目附件类型(别的销售, id, "合同"));
    expect(r.ok).toBe(false);
    expect(r).not.toEqual({ ok: false, error: 改价截图不能改类型话 });
  });

  it.each([true, false])("改价的凭据谁都删不掉（总开关=%s）", async (板块) => {
    const id = await 截图号();
    await 开(板块);
    const 删 = (u: 人) => 以(u, async () => { const r = await 删附件接口(new Request("http://x"), { params: Promise.resolve({ id }) }); return [r.status, (await r.json()).error]; });
    // 关着时改价记录整个看不到，删也照旧答「找不到」
    const 应 = 板块 ? [403, "这是改价的凭据，不能删；要换请重新登记一次改价"] : [404, "找不到这个附件"];
    for (const u of [销售, 财务, 管]) expect(await 删(u), u.name).toEqual(应);
    expect((await 删(别的销售))[0]).toBe(404);
    expect(await 看全部(() => prisma.attachment.count({ where: { id } }))).toBe(1);
  });

  it.each(["合同", "方案", "验收报告"])("以前已经改成「%s」的截图也不算数", async (类) => {
    const id = await 截图号();
    await 看全部(() => prisma.attachment.update({ where: { id }, data: { tag: 类 } }));
    expect(await 以(销售, 数)).toEqual([0, 0, 0]);
  });
});
