/** 参考底价按写完以后的成交合计比，各入口和推进节点都守（T-1056 返修）。虚构数据、时钟固定 */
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
import { 规则 } from "@/lib/biz-core/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 可标已开票键, 权限组织 } from "@/lib/biz-core/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/biz-core/permissions";
import { 默认组织规则, type 组织规则 } from "@/lib/project-core/org-rules";
import { 改节点, 读必填数据 } from "@/lib/project/db"; import { 改项目 } from "@/lib/flows/edit-project";
import { 还差, 节点必填, 节点推进生效 } from "@/lib/biz-core/required";
import { 建合同, 改合同 } from "@/lib/project/contracts-db";
import { 写一步, 核对改项目钱 } from "@/packs/finance/lib/recon-steps";
import { saveContract } from "@/app/(app)/customers/actions";
import { 存建议价, 附同意, 读建议价, 查低价, type 同意图 } from "@/packs/finance/lib/board/price-db";
import { 读建议价Action, 存建议价Action } from "@/packs/finance/ui/projects/id/finance/price-actions";
import { 读财务挂载 } from "@/packs/finance/ui/projects/id/finance/load";
import { 改价记录们 } from "@/packs/finance/lib/board/price-read";
import { 设低价办法 } from "@/packs/finance/lib/board/settings";
import { 设低价办法动作 } from "@/packs/finance/ui/settings/finance-gate-actions";
import { 要附同意话, 不能低于话 } from "@/packs/finance/lib/board/price-rules";
import { 附件文件, 清孤儿 } from "@/lib/biz-core/attachments";
import { 彻底删除, 清过期, 回收站列表 } from "@/lib/enterprise/soft-delete";
import { 看已删 } from "@/lib/biz-core/soft-delete-core";
import { 有低价记录话 } from "@/lib/biz-core/confirmed-payment-guard";
import { POST as 传同意图 } from "@/app/api/finance/price-agree/route";
import { 看全部 } from "@/lib/team-scope";
import { 北京日 } from "./helpers/beijing-date";
import { 读缺汇率话 } from "@/lib/project/finance-board/price-words";
import { 读请财务填Action, 请财务填Action, 存比价汇率Action } from "@/packs/finance/ui/projects/id/finance/price-actions";
import { 改项目附件类型 } from "@/lib/project/attach-kind-db";
import { 改价截图不能改类型话 } from "@/lib/project/attach-kind-rules";
import { DELETE as 删附件接口 } from "@/app/api/attachments/[id]/route";

import { 发起变更, 审变更, 传签好件 } from "@/packs/finance/lib/board/contract-change-db";
import { 作废合同 } from "@/lib/project/contracts-db";
import { 确认订单, 读合同补充卡 } from "@/packs/finance/lib/board/contract-extra-db";
import { 按必填推进 } from "@/lib/project/db";
import { 看板推进预检, 改项目节点 } from "@/app/(app)/projects/actions";
import { 做项目卡 } from "@/lib/agent/apply-project";
import { getBusiness } from "@/lib/business";
const 缺美元话 = "请财务按 USD 填参考底价，或补 USD 的比价用汇率";
type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 别的销售: 人, 上级: 人, 销管: 人, 条线管: 人, 只读: 人, 财务: 人, 项目id: string;
const T0 = new Date(1_900_000_000_000);
const 后 = (分: number) => new Date(T0.getTime() + 分 * 60_000);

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
const 看得到项目数 = async () => prisma.project.count({ where: { id: 项目id } });
const 项目 = async () => (await 看全部(() => prisma.project.findUnique({ where: { id: 项目id } })))!;
const 改金额 = (amount: number, 补: Record<string, unknown> = {}) => 以(销售, () => 改项目(销售, 项目id, { amount, ...补 }));
const 定价 = (price = 100000, currency = "CNY", 时 = T0) => 以(财务, () => 存建议价(财务, 项目id, { price, currency, quotedBy: "编造报价人" }, 时));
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

function 规(必填: Record<string, string[]>): 组织规则 {
  return { ...默认组织规则, 节点推进: { 开: true, 必填, 生效于: null, 范围: "全部" } } as 组织规则;
}
const 差 = async (r: 组织规则) => 还差(r, await 读必填数据(prisma as never, await 项目(), r));
const 推 = () => 以(销售, () => 改节点(销售, 项目id, { phase: "商机", node: "成交推进", result: null }));


const 推到 = (node: string) => 以(销售, () => 改节点(销售, 项目id, { phase: "商机", node, result: null }));

const 严 = async (价 = 100000) => { await 开(true); await 设低价办法("一律不能低于"); 刷(); await 载入能力开关(); if (价) await 定价(价); };
const 合计 = async () => (await 看全部(() => prisma.entProjectContract.findMany({ where: { projectId: 项目id, status: "生效" } }))).reduce((n, c) => n + c.amount, 0);
const 号 = (r: unknown) => (r as { id: string }).id;
describe("一律不能低于时，成交合计不该掉到参考底价以下", () => {
  it("P0 对照：首份合同直接低，拦", async () => { await 严(); expect(await 录合同(50000)).toMatchObject({ ok: false }); });
  it("P1 改合同：发起、财务同意、传签好件", async () => {
    await 严(); const id = 号(await 录合同(120000)); await 订单();
    const r = await 以(销售, () => 发起变更(销售, 项目id, { kind: "改金额", contractId: id, amount: 50000, currency: "CNY", reason: "编造" }));
    const 审 = r.ok ? await 以(财务, () => 审变更(财务, r.id, { 同意: true, 看到的: "待审" })) : r;
    const 传 = r.ok && 审.ok ? await 以(销售, () => 传签好件(销售, r.id, { amount: 50000, currency: "CNY", 文件: { name: "a.pdf", mime: "application/pdf", 字节: new TextEncoder().encode("%PDF-1.4 x") } })) : 审;

    expect(await 合计()).toBeGreaterThanOrEqual(100000);
  });
  it("P2a 先补一份小额协议，再把主合同改低", async () => {
    await 严(); const id = 号(await 录合同(120000)); await 录合同(10);
    expect(await 以(销售, () => 改合同(销售, id, { amount: 50000, currency: "CNY" }))).toEqual({ ok: false, error: 不能低于话 });
    expect(await 合计()).toBeGreaterThanOrEqual(100000);
  });
  it("P2b 先补一份小额协议，再作废主合同", async () => {
    await 严(); const id = 号(await 录合同(120000)); await 录合同(10);
    expect(await 以(销售, () => 作废合同(销售, id))).toEqual({ ok: false, error: 不能低于话 });
    expect(await 合计()).toBeGreaterThanOrEqual(100000);
  });
  it("P2c 负数补充协议", async () => {
    await 严(); await 录合同(120000);
    expect(await 以(销售, () => 建合同(销售, 项目id, { kind: "补充协议", amount: -70000, currency: "CNY" }))).toEqual({ ok: false, error: 不能低于话 });
    expect(await 合计()).toBeGreaterThanOrEqual(100000);
  });
  it("P3 换个币种录很小的数", async () => {
    await 严(); const r = await 以(销售, () => 建合同(销售, 项目id, { amount: 1, currency: "USD" }));
 expect(r).toEqual({ ok: false, error: 缺美元话 });
  });
  it("P4 先录低价合同，财务后填底价，再往下推", async () => {
    await 严(0); await 录合同(50000); await 方案项目(); await 定价(100000);
    await setSetting("orgRules", 规({})); 刷(); await 载入能力开关();
    const r1 = await 推到("成交推进"), r2 = await 推到("合同审批"), r3 = await 推到("签订合同"), r4 = await 推到("首款到账");

    expect(r1.ok && r2.ok && r3.ok && r4.ok).toBe(false);
  });
  it("P5 合同金额 0 补正数：建合同、项目页改都守底价", async () => {
    await 严(); await 订单(); await 看全部(() => prisma.project.update({ where: { id: 项目id }, data: { contractAmount: 0 } }));
    expect(await 录合同(50000)).toEqual({ ok: false, error: 不能低于话 });
    expect(await 改金额(120000, { contractAmount: 50000, contractCurrency: "CNY" })).toEqual({ ok: false, error: 不能低于话 });
    expect(await 录合同(100000)).toMatchObject({ ok: true });
  });
  it("合计变高的不拦：低于底价的单可以往回改", async () => {
    await 严(0); const id = 号(await 录合同(50000)); await 定价(100000);
    expect(await 以(销售, () => 改合同(销售, id, { amount: 60000, currency: "CNY" }))).toMatchObject({ ok: true });
    expect(await 以(销售, () => 改合同(销售, id, { amount: 55000, currency: "CNY" }))).toEqual({ ok: false, error: 不能低于话 });
  });
  it("有这单的汇率：折算后比", async () => {
    await 严();
    await prisma.entProjectFx.create({ data: { projectId: 项目id, currency: "USD", rate: 7, day: 北京日(T0) } as never });
    expect(await 以(销售, () => 建合同(销售, 项目id, { amount: 10000, currency: "USD" }))).toEqual({ ok: false, error: 不能低于话 });
    expect(await 以(销售, () => 建合同(销售, 项目id, { amount: 20000, currency: "USD" }))).toMatchObject({ ok: true });
  });
  it("附同意可继续：附过同意的价照样录得进，不变成一律拦", async () => {
    await 开(true); await 设低价办法("附同意可继续"); await 定价(100000); // 板块开着默认一律不能低于
    expect(await 录合同(50000)).toEqual({ ok: false, error: 要附同意话 });
    expect(await 同意(50000)).toMatchObject({ ok: true });
    expect(await 录合同(50000)).toMatchObject({ ok: true });
  });
});
const 方案项目 = () => 看全部(() => prisma.project.update({ where: { id: 项目id }, data: { phase: "商机", node: "方案敲定" } }));

describe("各入口逐个守（返修 2）", () => {
  const 条数 = () => 看全部(() => prisma.entProjectContract.count({ where: { projectId: 项目id } }));
  const 放到 = (node: string) => 看全部(() => prisma.project.update({ where: { id: 项目id }, data: { phase: "商机", node } }));
  /** 先录低价合同、后填参考底价：停在签订合同 */
  const 低价停在签合同 = async () => { await 严(0); await 录合同(50000); await 放到("签订合同"); await 定价(100000); };

  it("确认订单：低于参考底价不让确认，够了就过", async () => {
    await 严(); await 订单();
    await prisma.attachment.create({ data: { projectId: 项目id, name: "订单确认.pdf", size: 1, sha256: "x", mime: "application/pdf", userId: 销售.id } as never });
    const 版 = async () => (await 以(销售, () => 读合同补充卡(销售, 项目id)))!.版;
    const 确认 = async (amount: number) => { const 看到的 = await 版(); return 以(销售, () => 确认订单(销售, 项目id, { amount, currency: "CNY", 看到的 })); };
    expect(await 确认(50000)).toEqual({ ok: false, error: 不能低于话 });
    expect(await 确认(100000)).toMatchObject({ ok: true });
  });
  it("自动推进：低价的单存了资料也不推出签订合同", async () => {
    await 低价停在签合同();
    const r = 规({ 签订合同: ["金额"] });
    const 自动 = () => 以(销售, () => prisma.$transaction((tx) => 按必填推进(tx, r, 销售, 项目id)));
    expect(await 自动()).toEqual([]);
    await 定价(40000, "CNY", 后(1));
    expect(await 自动()).toEqual(["首款到账"]); // 对照：拦住它的只是参考底价
  });
  it("看板拖动：拖之前的预检和真推是同一句", async () => {
    await 低价停在签合同();
    const 到 = { phase: "商机", node: "首款到账", result: null };
    expect(await 以(销售, () => 看板推进预检(项目id, 到, "看板拖动"))).toEqual({ ok: false, error: 不能低于话 });
    expect(await 以(销售, () => 改项目节点(项目id, 到, null, null, "看板拖动"))).toMatchObject({ ok: false, error: 不能低于话 });
    expect(await 以(别的销售, () => 看板推进预检(项目id, 到, "看板拖动"))).not.toMatchObject({ error: 不能低于话 }); // 推不了的人不能拿它探价
  });
  it("X³ 推进卡：同样拦", async () => {
    await 低价停在签合同();
    const 卡 = { id: "t", kind: "project_node", customerId: (await 项目()).customerId, customerName: "编造客户一", reason: "编造", targetId: 项目id, targetName: "编造项目甲", 目标: "首款到账", 原因: "", 异常类别: "", 到: { phase: "商机", node: "首款到账" }, 从阶段: "商机" };
    const b = await getBusiness();
    expect(await 以(销售, () => 做项目卡(卡 as never, 销售, b))).toMatchObject({ ok: false, error: expect.stringContaining(不能低于话) });
    expect((await 项目()).node).toBe("签订合同");
  });
  it("传签好件生效：同意以后参考底价调高了，签回时拦住、合同不变", async () => {
    await 严(); const id = 号(await 录合同(120000)); await 订单();
    const r = await 以(销售, () => 发起变更(销售, 项目id, { kind: "改金额", contractId: id, amount: 110000, currency: "CNY", reason: "编造" }));
    if (!r.ok) throw new Error(r.error);
    expect(await 以(财务, () => 审变更(财务, r.id, { 同意: true, 看到的: "待审" }))).toMatchObject({ ok: true });
    await 定价(115000, "CNY", 后(1));
    const 文件 = { name: "a.pdf", mime: "application/pdf", 字节: new TextEncoder().encode("%PDF-1.4 x") };
    expect(await 以(销售, () => 传签好件(销售, r.id, { amount: 110000, currency: "CNY", 文件 }))).toEqual({ ok: false, error: 不能低于话 });
    expect(await 合计()).toBe(120000);
  });
  it("发起变更的老单（只有项目上的合同金额）：先比价，拒了不补主合同", async () => {
    await 严(); await 订单(); await 看全部(() => prisma.project.update({ where: { id: 项目id }, data: { contractAmount: 120000, contractCurrency: "CNY" } }));
    const r = await 以(销售, () => 发起变更(销售, 项目id, { kind: "改金额", amount: 50000, currency: "CNY", reason: "编造" }));
    expect(r).toEqual({ ok: false, error: 不能低于话 });
    expect(await 条数()).toBe(0);
  });
  it("外币单没有汇率：按拦的话请财务换币种填，填好不用汇率就走得通", async () => {
    await 严(); const 录美元 = (amount: number) => 以(销售, () => 建合同(销售, 项目id, { amount, currency: "USD" }));
    expect(await 录美元(20000)).toEqual({ ok: false, error: 缺美元话 }); // 负责人看到的就是这句
    expect((await 以(财务, () => 读建议价(财务, 项目id)))).toMatchObject({ 能看: true, 能填: true }); // 财务在同一格能改
    expect(await 定价(15000, "USD", 后(1))).toMatchObject({ ok: true });
    expect(await 录美元(10000)).toEqual({ ok: false, error: 不能低于话 });
    expect(await 录美元(20000)).toMatchObject({ ok: true });
    await 放到("签订合同"); // 推进也不再要汇率
    expect(await 推到("首款到账")).toMatchObject({ ok: true });
    expect(await 看全部(() => prisma.entProjectFx.count({ where: { projectId: 项目id } }))).toBe(0);
  });
});

describe("成交币种和参考底价对不上：被拦 → 请财务填 → 财务补比价用汇率", () => {
  const 补 = (率: number | null, 原: number | null = null) => 以(财务, () => 存比价汇率Action(项目id, [{ 币种: "USD", 率, 原 }]));
  const 协议 = (amount: number) => 以(销售, () => 建合同(销售, 项目id, { kind: "补充协议", amount, currency: "USD" }));
  const 缺美元 = "请财务补 USD 的比价用汇率";
  const 财务通知 = () => 看全部(() => prisma.entNotice.findMany({ where: { userId: 财务.id, dedupeKey: { startsWith: "price-rate:" } } }));

  // 在旧代码上也能跑：旧代码没有比价用汇率，财务换哪个币种填价都过不去，这条红
  it("混币单不该卡死：人民币主合同上要能补一笔美元", async () => {
    await 严();
    await 录合同(120000);
    if ((await 协议(100)).ok) return;
    for (const 币 of ["USD", "CNY"]) {
      await 定价(币 === "USD" ? 14000 : 100000, 币);
      if ((await 协议(100)).ok) return;
    }
    const { 存比价汇率Action: 填汇率 } = await import("@/packs/finance/ui/projects/id/finance/price-actions");
    if (填汇率) await 以(财务, () => 填汇率(项目id, [{ 币种: "USD", 率: 7, 原: null }]));
    expect(await 协议(100)).toMatchObject({ ok: true });
  });
  it("混币种单走得通：补汇率前谁录都卡住，补完低价仍拦、够价放行", async () => {
    await 严();
    const 主 = 号(await 录合同(120000));
    expect(await 协议(100)).toEqual({ ok: false, error: 缺美元 });
    expect(读缺汇率话(缺美元)).toEqual(["USD"]);
    expect(await 以(销售, () => 读请财务填Action(项目id, ["USD"]))).toBe("可请");
    expect(await 以(别的销售, () => 请财务填Action(项目id, ["USD"]))).toBeNull();
    expect(await 以(销售, () => 请财务填Action(项目id, ["CNY"]))).toBeNull();
    expect(await 以(销售, () => 请财务填Action(项目id, ["乱"]))).toBeNull();
    expect(await 以(销售, () => 请财务填Action(项目id, ["USD"]))).toBe("已提醒");
    expect(await 财务通知()).toMatchObject([{ title: expect.stringContaining("USD"), link: `/projects/${项目id}?bj=USD&card=project-price#project-price` }]);
    for (const 谁 of [销售, 管]) expect(await 以(谁, () => 存比价汇率Action(项目id, [{ 币种: "USD", 率: 7, 原: null }]))).toMatchObject({ ok: false });
    expect(await 补(7)).toEqual({ ok: true });
    expect(await 补(8)).toMatchObject({ ok: false }); // 旧页面：看到的旧值对不上
    expect(await 协议(100)).toMatchObject({ ok: true }); // 120,700
    const 改主 = (amount: number) => 以(销售, () => 改合同(销售, 主, { amount, currency: "CNY" }));
    expect(await 改主(90000)).toEqual({ ok: false, error: 不能低于话 }); // 90,700
    expect(await 改主(99500)).toMatchObject({ ok: true }); // 100,200
    expect(await 补(7.2, 7)).toEqual({ ok: true }); // 随时能改
    expect(await 看全部(() => prisma.entPriceLog.findMany({ where: { projectId: 项目id, kind: "汇率" }, orderBy: { price: "asc" }, select: { currency: true, price: true, byUserId: true } })))
      .toEqual([{ currency: "USD", price: 7, byUserId: 财务.id }, { currency: "USD", price: 7.2, byUserId: 财务.id }]);
    expect(await 看全部(() => prisma.entProjectFx.count({ where: { projectId: 项目id } }))).toBe(0); // 不碰赢单日汇率
  });
  it("这单登记过赢单汇率的，用赢单汇率", async () => {
    await 严();
    await 看全部(() => prisma.entProjectFx.create({ data: { projectId: 项目id, currency: "USD", rate: 8, day: 北京日(T0) } as never }));
    await 补(1);
    expect(await 以(销售, () => 建合同(销售, 项目id, { amount: 13000, currency: "USD" }))).toMatchObject({ ok: true });
  });
  const 外币单 = async () => { await 严(); await 订单(); await 看全部(() => prisma.project.update({ where: { id: 项目id }, data: { contractAmount: 20000, contractCurrency: "USD" } })); };
  it("确认订单：同样给缺汇率的话，补完就过", async () => {
    await 严(); await 订单();
    await prisma.attachment.create({ data: { projectId: 项目id, name: "订单确认.pdf", size: 1, sha256: "x", mime: "application/pdf", userId: 销售.id } as never });
    const 确认 = async () => { const 看到的 = (await 以(销售, () => 读合同补充卡(销售, 项目id)))!.版; return 以(销售, () => 确认订单(销售, 项目id, { amount: 20000, currency: "USD", 看到的 })); };
    const r = await 确认();
    expect(读缺汇率话("error" in r ? r.error : "")).toEqual(["USD"]);
    await 补(7);
    expect(await 确认()).toMatchObject({ ok: true });
  });
  it("发起变更：同样", async () => {
    await 外币单();
    const 发 = () => 以(销售, () => 发起变更(销售, 项目id, { kind: "改金额", amount: 21000, currency: "USD", reason: "编造" }));
    const r = await 发();
    expect(读缺汇率话("error" in r ? r.error : "")).toEqual(["USD"]);
    await 补(7);
    expect(await 发()).toMatchObject({ ok: true });
  });
  it("完成节点、看板拖动（预检和真推）、X³ 推进卡：同样", async () => {
    await 严(0); await 录合同(50000);
    await 看全部(() => prisma.project.update({ where: { id: 项目id }, data: { phase: "商机", node: "签订合同" } }));
    await 定价(1000, "USD", 后(1)); // 成交是人民币、底价改成美元
    const 到 = { phase: "商机", node: "首款到账", result: null };
    const 是缺 = (r: unknown) => expect(读缺汇率话((r as { error: string }).error)).toEqual(["USD"]);
    是缺(await 推到("首款到账"));
    是缺(await 以(销售, () => 看板推进预检(项目id, 到, "看板拖动")));
    是缺(await 以(销售, () => 改项目节点(项目id, 到, null, null, "看板拖动")));
    const 卡 = { id: "t", kind: "project_node", customerId: (await 项目()).customerId, customerName: "编造客户一", reason: "编造", targetId: 项目id, targetName: "编造项目甲", 目标: "首款到账", 原因: "", 异常类别: "", 到: { phase: "商机", node: "首款到账" }, 从阶段: "商机" };
    const b = await getBusiness();
    是缺(await 以(销售, () => 做项目卡(卡 as never, 销售, b)));
    await 补(7);
    expect(await 推到("首款到账")).toMatchObject({ ok: true });
  });
});
