/**
 * T-1056：发给财务名单的通知统一先过「能看项目」。打不开这单的财务收不到；一个能看的都没有告诉系统管理员（每单每天一条）。
 * 最后一组是静态守门：以后新加的发给财务名单的地方没过筛就红。数据都是编的；时间用注入的固定毫秒数。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; email: string; role: string } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键, 读组织 } from "@/lib/enterprise/org";
import { 指定人键 } from "@/lib/enterprise/finance-people-core";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 看全部 } from "@/lib/team-scope";
import { 建合同 } from "@/lib/project/contracts-db";
import { 页面财务等待, 拦的话与提醒 } from "@/packs/finance/lib/finance-required-db";
import { 财务等待话, 财务提醒话 } from "@/packs/finance/lib/finance-required";
import { 默认组织规则 } from "@/lib/project-core/org-rules";
import { 提开票申请 } from "@/packs/finance/lib/board/invoice-ask-db";
import { 通知作废 } from "@/packs/finance/lib/board/refund-db";
import { 发起退款 } from "@/packs/finance/lib/board/refund-new";
import { 发起变更 } from "@/packs/finance/lib/board/contract-change-db";
import * as 货 from "@/packs/finance/lib/board/shipment-db";
import { 内容版本 } from "@/packs/finance/lib/board/content-version";
import { 改回清取消 } from "@/packs/finance/lib/board/cancel-revert";
import { 财务提醒扫一遍 } from "@/packs/finance/lib/board/due-remind";
import { 等处理条们 } from "@/packs/finance/lib/board/waiting";
import { 告管理员没财务, 财务收件, 财务收件于, 没财务话, 名单空话 } from "@/packs/finance/lib/board/finance-send";
import { 提醒补底价 } from "@/packs/finance/lib/commission-db";
import { 进方案敲定问财务 } from "@/packs/finance/lib/board/price-ask";
import { 附同意 } from "@/packs/finance/lib/board/price-db";
import { 设低价办法 } from "@/packs/finance/lib/board/settings";
import { 北京日 } from "@/lib/enterprise/cn-workday";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 财务: 人, 外: 人, 生产: 人, 项目id: string;
const T0 = new Date(1_900_000_000_000), 天 = 24 * 3_600_000;
const 后 = (n: number) => new Date(T0.getTime() + n * 天 + 9 * 3_600_000);

const 造人 = async (key: string, name: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = async <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; try { return await 以谁的身份(u.id, fn); } finally { mocks.user = { ...管 }; } };
const 刷 = () => { invalidateSettingsCache(); 清能力缓存(); };
const 名单 = async (...们: 人[]) => { await setSetting(可标已开票键, 们.map((u) => u.id)); 开票列表财务.clear(); 们.forEach((u) => 开票列表财务.add(u.id)); 刷(); 忘掉企业版范围(); await 载入能力开关(); };
const 通知 = (u: 人) => 看全部(() => prisma.entNotice.findMany({ where: { userId: u.id } }));
const 告警 = async () => (await 通知(管)).filter((n) => n.title === 没财务话);
const 项 = () => 看全部(() => prisma.project.findUniqueOrThrow({ where: { id: 项目id } }));

beforeEach(async () => {
  await resetDb(); 刷(); mocks.user = null; 开票列表财务.clear();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  销售 = await 造人("s1", "测试销售甲", "SALES", "sales");
  财务 = await 造人("fin", "测试财务甲", "SALES", "admin");
  外 = await 造人("fin2", "测试财务乙", "SALES", "sales"); // 在财务名单里，但打不开别人的项目
  生产 = await 造人("p1", "测试生产甲", "SALES", "admin");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(指定人键, { 生产: [生产.id], 发运: [] });
  const c = await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售.id } });
  项目id = (await prisma.project.create({ data: { productNeeds: JSON.stringify(["硬件定制"]), name: "编造项目甲", customerId: c.id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 10000, currency: "CNY", contractAmount: 10000, contractCurrency: "CNY" } })).id;
  for (const k of ["finance-mgmt", "invoice-by-amount", "finance-proof", "multi-contract", "finance-board"] as const) await 写能力开关(k, true);
  刷(); mocks.user = { ...管 };
});
afterEach(() => { 开票列表财务.clear(); vi.restoreAllMocks(); vi.unstubAllEnvs(); 刷(); });
afterAll(async () => { await resetDb(); await prisma.$disconnect(); });

/** 发给财务的入口各走一遍 */
const 入口: Record<string, () => Promise<unknown>> = {
  拦下提醒: async () => (await 看全部(async () => 拦的话与提醒(prisma, await 读组织(), { id: 项目id, name: "编造项目甲" }, "首款到账", ["编造缺项"]))).发提醒(),
  开票申请: async () => {
    await prisma.entProjectFinance.create({ data: { projectId: 项目id, invoiceWish: "要票" } });
    const r = await 以(销售, () => 提开票申请(销售, 项目id, { amount: 5000, currency: "CNY", invoiceKind: "普票", title: "编造抬头", taxNo: "T0", taxRate: 13 }, T0));
    expect(r).toMatchObject({ ok: true });
  },
  退款单作废: () => 看全部(() => 通知作废(项目id, ["编造单号"])),
  合同变更: async () => {
    await 以(销售, () => 建合同(销售, 项目id, { amount: 10000, currency: "CNY" }));
    expect(await 以(销售, () => 发起变更(销售, 项目id, { kind: "补充协议", amount: 30, currency: "CNY", reason: "编造原因" }, T0))).toMatchObject({ ok: true });
  },
  发货待放行: async () => {
    const r = await 以(销售, () => 货.需要发货(销售, 项目id, { expectedDay: 北京日(T0), method: "自提", receiverName: "收货甲", receiverPhone: "13800000009", content: "设备一套" }, T0));
    if (!r.ok) throw new Error(r.error);
    const 单 = await 看全部(() => prisma.entShipment.findUniqueOrThrow({ where: { id: r.id } }));
    expect(await 以(生产, () => 货.货已备好(生产, r.id, 内容版本(单), T0))).toMatchObject({ ok: true });
  },
  退款申请: async () => {
    const 款 = await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: T0, currency: "CNY", amount: 20000, userId: 销售.id, confirmedAt: T0 } });
    expect(await 以(销售, () => 发起退款(销售, 项目id, { paymentId: 款.id, amount: 100, currency: "CNY", reason: "编造原因" }, T0))).toMatchObject({ ok: true });
  },
  取消改回: async () => {
    await prisma.entProjectFinance.create({ data: { projectId: 项目id, cancelStatus: "待核", cancelAt: T0 } });
    await 看全部(() => prisma.$transaction((tx) => 改回清取消(tx, 项目id, T0)));
  },
  补底价: () => 看全部(() => prisma.$transaction((tx) => 提醒补底价(tx, 项目id))),
  进方案敲定: () => 看全部(() => prisma.$transaction((tx) => 进方案敲定问财务(tx, 项目id, { node: "编造上一步" }, { node: "方案敲定", result: null }))),
  低价附同意: async () => {
    await 设低价办法("附同意可继续"); // 板块开着默认一律不能低于
    await prisma.entProjectFinance.create({ data: { projectId: 项目id, suggestedPrice: 20000, suggestedCurrency: "CNY", quotedBy: "编造定价人" } });
    const 图 = { name: "同意截图.png", mime: "image/png", 字节: new Uint8Array([137, 80, 78, 71]) };
    expect(await 以(销售, () => 附同意(销售, 项目id, { moment: "签合同", amount: 100, currency: "CNY", reason: "编造原因", 图: [图] }, T0))).toMatchObject({ ok: true });
  },
};

describe("发给财务的通知只给打得开这单的", () => {
  for (const [名, 走] of Object.entries(入口)) {
    it(`${名}：打不开的不发，打得开的照发`, async () => {
      await 名单(财务, 外);
      await 走();
      expect(await 通知(外)).toEqual([]);
      expect((await 通知(财务)).length).toBeGreaterThan(0);
      expect(await 告警()).toEqual([]);
    });
    it(`${名}：一个能看的都没有，系统管理员收到一条`, async () => {
      await 名单(外);
      await 走();
      expect(await 通知(外)).toEqual([]);
      const n = await 告警();
      expect(n).toHaveLength(1);
      expect(n[0].title + n[0].body).not.toContain("编造");
    });
  }
  it("没财务的告知：同一单同一天只一条，隔天再发", async () => {
    await 名单(外);
    const org = await 读组织();
    for (const 时 of [后(1), 后(1), 后(2)]) await 告管理员没财务(org, 项目id, 时);
    expect(await 告警()).toHaveLength(2);
  });
  it("名单整个为空：不管几单，一天只告诉管理员一条总的；板块关着一条不发", async () => {
    await 名单();
    const org = await 读组织(), 总 = async () => (await 通知(管)).filter((n) => n.title === 名单空话);
    const { customerId } = await 项();
    const 二 = (await 看全部(() => prisma.project.create({ data: { name: "编造乙", customerId, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "首款到账" } }))).id;
    const 走两单 = async (时: Date) => { for (const id of [项目id, 二]) { expect(await 财务收件(org, [], id, 时)).toEqual([]); expect(await 财务收件于(prisma, org, [], id, 时)).toEqual([]); } };
    await 写能力开关("finance-board", false); 刷(); await 载入能力开关();
    await 走两单(后(1));
    expect(await 总()).toHaveLength(0);
    await 写能力开关("finance-board", true); 刷(); await 载入能力开关();
    await 走两单(后(1)); await 走两单(后(2));
    expect(await 总()).toHaveLength(2);
    expect(await 告警()).toEqual([]);
  });
});

describe("板块关着和原来一样", () => {
  it("名单里打不开这单的人：补底价、首款拦下照收，话和页面照旧点名，管理员不收", async () => {
    await 名单(外);
    await 写能力开关("finance-board", false); 刷(); await 载入能力开关();
    await 入口.补底价();
    const x = await 看全部(async () => 拦的话与提醒(prisma, await 读组织(), { id: 项目id, name: "编造项目甲" }, "首款到账", ["编造缺项"]));
    expect(x.话).toBe("「首款到账」还差财务项：编造缺项；已提醒财务名单里的测试财务乙，等财务处理，处理好再推");
    expect(await x.发提醒()).toBeNull(); // 回 null = 发到了、话照说（回字 = 没提醒到）
    expect((await 通知(外)).map((n) => n.title).sort()).toEqual(["项目「编造项目甲」已进订单，还没填结算底价，请补上", "项目「编造项目甲」首款到账在等财务：编造缺项"].sort());
    expect(await 通知(管)).toHaveLength(0);
    await prisma.project.update({ where: { id: 项目id }, data: { node: "首款到账" } });
    const 规整 = { ...默认组织规则, 节点推进: { ...默认组织规则.节点推进, 开: true } };
    const w = await 看全部(async () => 页面财务等待(规整, await 读组织(), await 项()));
    expect(w).toMatchObject({ 步: "首款到账", 等谁: ["测试财务乙"] });
    expect(w).not.toHaveProperty("没人能打开");
  });
});

describe("项目页等财务", () => {
  const 规整 = { ...默认组织规则, 节点推进: { ...默认组织规则.节点推进, 开: true } };
  const 等 = async () => 看全部(async () => 页面财务等待(规整, await 读组织(), { ...(await 项()), node: "首款到账" }));
  it("只点名打得开的；一个都没有写没有能打开这单的财务", async () => {
    await 名单(财务, 外);
    expect((await 等())!.等谁).toEqual(["测试财务甲"]);
    await 名单(外);
    const w = (await 等())!;
    expect(w.等谁).toEqual([]);
    for (const 话 of [财务等待话(w), 财务提醒话(w)]) expect(话).toContain("没有能打开这单的财务");
  });
});

describe("夜扫", () => {
  it("付款到期：打不开的不收；一个能看的都没有改发系统管理员", async () => {
    await prisma.entPaymentStage.create({ data: { projectId: 项目id, sort: 1, name: "第1段", amount: 1000, currency: "CNY", dueAt: 后(20) } });
    await 名单(外);
    await 财务提醒扫一遍(后(20));
    expect(await 通知(外)).toEqual([]);
    expect((await 通知(管)).length).toBeGreaterThan(0);
  });
  it("没人处理：打不开的不收，打得开的照收", async () => {
    await prisma.entInvoiceRequest.create({ data: { projectId: 项目id, amount: 5000, currency: "CNY", invoiceKind: "普票", title: "编造抬头", byUserId: 销售.id, createdAt: T0 } });
    await setSetting("enterprise.finance_board_since", T0.toISOString()); invalidateSettingsCache();
    await 名单(财务, 外);
    const 条们 = await 看全部(async () => 等处理条们({ 财务: [财务.id, 外.id], 管: [管.id] }, await 读组织(), 后(3)));
    expect(条们.flatMap((t) => t.人们)).toContain(财务.id);
    expect(条们.flatMap((t) => t.人们)).not.toContain(外.id);
  });
});

/* ───────── 静态守门 ───────── */

/** 能拿到财务名单的几个来源。每处调用要在同一行或下一行过筛，否则要在下面写明为什么不用 */
const 来源 = /(财务名单们|财务收件人们|在职财务们|可标已开票的人)\(|指定人们\("财务"/;
const 过筛 = /打得开的\(|能看的财务\(|财务收件(于)?\(/;
const 不用筛: readonly (readonly [string, string])[] = [
  ["lib/enterprise/permissions.ts", "是可标已开票的人(org, me.id)"], // 判这个人能不能办，不是收件
  ["packs/finance/lib/invoiced.ts", "可标已开票的人(org).includes(me.id)"], // 同上
  ["packs/finance/lib/board/shipment-db.ts", '!指定人们("财务", org).includes(me.id)'], // 同上
  ["packs/finance/lib/board/remind-live.ts", '!指定人们("财务", org).includes(me.id)'], // 同上；单子下面逐单再过 能看的财务
  ["packs/finance/lib/board/price-rules.ts", "export const 没设财务"], // 只判有没有设
  ["packs/finance/lib/finance-required-db.ts", "const ids = 可标已开票的人(org)"], // 名单本身的定义
  ["packs/finance/lib/board/recipients.ts", "return 可标已开票的人(org)"], // 同上
  ["packs/finance/lib/board/todo-notice.ts", "const 能办的 ="], // 到账、结算、取消都再过 财务收件；平台批款不属于哪一单，能办财务的都看得到
  ["packs/finance/lib/board/due-remind.ts", "const 财务 = 在职财务们(org), 管"], // 下面逐单 能看的财务
  ["packs/finance/lib/board/due-remind.ts", "const 人 = { 财务: 在职财务们(org)"], // 交给 waiting 逐单筛
  ["app/(app)/settings/actions.ts", 'const 原财务 = !之前.active && input.active ? 指定人们("财务"'], // 记改之前的名单给 财务换人补到账，不发通知
  ["app/(app)/settings/actions.ts", 'const 原财务 = 指定人们("财务", await 读组织于(prisma));'], // 同上
  ["app/(app)/settings/member-status-actions.ts", 'const 原财务 = 指定人们("财务", await 读组织于(prisma));'], // 同上，成员抽屉底部「恢复」那条路
  ["app/(app)/settings/org-actions.ts", '前 = 指定人们("财务", org), r = await 存指定人('], // 同上
  ["packs/finance/lib/board/finance-swap.ts", 'const 后 = 指定人们("财务", org);'], // 和改之前比出新来、走掉的；发之前逐单再过 能看的财务
];
const 定义行 = /^\s*(export )?(async )?(function|const) (财务名单们|财务收件人们|在职财务们|可标已开票的人)(?=[ (=])|^\s*(\/\/|\*|\/\*)|^import /;
function 漏筛(文件: string, 源: string): string[] {
  const 行们 = 源.split("\n");
  return 行们.flatMap((行, i) =>
    !来源.test(行) || 定义行.test(行) || 过筛.test(行) || 过筛.test(行们[i + 1] ?? "") || 不用筛.some(([f, s]) => f === 文件 && 行.includes(s)) ? [] : [`${文件}:${i + 1} ${行.trim()}`]);
}
const 全部源 = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) =>
  e.name === "generated" ? [] : e.isDirectory() ? 全部源(path.join(d, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(d, e.name)] : []);

describe("守门：发给财务名单的地方都过筛", () => {
  const 根 = path.join(__dirname, "../src");
  it("src 里没有漏筛的", () => {
    expect(全部源(根).flatMap((f) => 漏筛(path.relative(根, f), fs.readFileSync(f, "utf8")))).toEqual([]);
  });
  it("守门自己认得出漏筛", () => {
    expect(漏筛("lib/x.ts", "await notify((await 财务名单们(prisma, org)).map((u) => u.id), n);")).toHaveLength(1);
    expect(漏筛("lib/x.ts", 'const 收 = 指定人们("财务", org);')).toHaveLength(1);
    expect(漏筛("lib/x.ts", 'const 收 = await 财务收件(org, 指定人们("财务", org), p.id);')).toEqual([]);
  });
});
