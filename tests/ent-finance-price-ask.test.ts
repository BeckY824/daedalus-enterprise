/**
 * T-1056 参考底价乙：财务待办「待填参考底价」、进方案敲定通知财务、销售「请财务填」、填好通知负责人。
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
import { 要附同意话, 不能低于话, 币种不同话 } from "@/packs/finance/lib/board/price-rules";
import { 附件文件, 清孤儿 } from "@/lib/biz-core/attachments";
import { 彻底删除, 清过期, 回收站列表 } from "@/lib/enterprise/soft-delete";
import { 看已删 } from "@/lib/biz-core/soft-delete-core";
import { 有低价记录话 } from "@/lib/biz-core/confirmed-payment-guard";
import { POST as 传同意图 } from "@/app/api/finance/price-agree/route";
import { 看全部 } from "@/lib/team-scope";
import { 改项目附件类型 } from "@/lib/project/attach-kind-db";
import { 改价截图不能改类型话 } from "@/lib/project/attach-kind-rules";
import { DELETE as 删附件接口 } from "@/app/api/attachments/[id]/route";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 别的销售: 人, 上级: 人, 销管: 人, 条线管: 人, 只读: 人, 财务: 人, 项目id: string;
const T0 = new Date(1_900_000_000_000);
const 后 = (分: number) => new Date(T0.getTime() + 分 * 60_000);import { 要走改合同话 } from "@/packs/finance/lib/board/change-guard";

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
  项目id = (await prisma.project.create({ data: { name: "编造项目甲", customerId: c.id, ownerId: 销售.id, creatorId: 销售.id, phase: "商机", node: "成交推进", amount: 120000, currency: "CNY", productNeeds: JSON.stringify(["硬件定制"]) } })).id;
  刷(); 忘掉企业版范围(); mocks.user = { ...管 };
});
afterEach(async () => {
  for (const a of await prisma.attachment.findMany({ select: { id: true } })) fs.rmSync(附件文件(a.id), { force: true });
  开票列表财务.delete(财务.id); vi.restoreAllMocks(); vi.unstubAllEnvs(); 刷();
});
afterAll(async () => { await resetDb(); await prisma.$disconnect(); });

const 价 = () => import("@/packs/finance/ui/projects/id/finance/price-actions");
const 读待办 = (u: 人 = 财务) => 以(u, async () => (await import("@/packs/finance/lib/board/board-todo")).读财务待办(u as never, 后(10)));
const 通知 = (userId: string, 头: string) => 看全部(() => prisma.entNotice.findMany({ where: { userId, dedupeKey: { startsWith: 头 } } }));
const 敲定 = () => 看全部(() => prisma.project.update({ where: { id: 项目id }, data: { node: "方案敲定" } }));
const 走进 = async () => {
  const { 改项目节点 } = await import("@/lib/biz-core/node-write");
  await 看全部(() => prisma.$transaction((tx) => 改项目节点(tx, { projectId: 项目id, 从: { phase: "商机", node: "成交推进", result: null }, 到: { phase: "商机", node: "方案敲定", result: null }, 操作人: 销售, 另写: {}, 留痕: { userId: 销售.id } })));
};

describe("财务待办：待填参考底价", () => {
  it("停在方案敲定没填的列出、链到那一格；填好就没了", async () => {
    await 开(true); await 敲定();
    const x = (await 读待办())!.底价;
    // 看得到客户的给直达地址，带着定位（经项目页跳转会丢 #）
    const { customerId } = await 项目();
    expect(x.map((r) => [r.id, r.能办, r.链])).toEqual([[项目id, true, `/customers/${customerId}?project=${项目id}&card=project-price#project-price`]]);
    await 定价();
    expect((await 读待办())!.底价).toEqual([]);
  });
  it("公海、有结局的不列；打开前就停在这步的老单不列", async () => {
    await 开(true); await 敲定();
    await 看全部(() => prisma.project.update({ where: { id: 项目id }, data: { pooledAt: T0 } }));
    expect((await 读待办())!.底价).toEqual([]);
    await 看全部(() => prisma.project.update({ where: { id: 项目id }, data: { pooledAt: null, result: "丢单" } }));
    expect((await 读待办())!.底价).toEqual([]);
    await 看全部(() => prisma.project.update({ where: { id: 项目id }, data: { result: null, createdAt: new Date(0) } }));
    await setSetting("enterprise.finance_board_since", new Date(1000).toISOString()); invalidateSettingsCache();
    expect((await 读待办())!.底价).toEqual([]);
  });
  it("看得到项目、看不到客户的财务：链接留在项目页，不给打不开的客户页地址", async () => {
    await 开(true); await 敲定();
    // 客户归别组，项目负责人是他下属
    await 看全部(async () => { const { customerId } = await 项目(); await prisma.customer.update({ where: { id: customerId }, data: { salesOwnerId: 别的销售.id } }); });
    开票列表财务.add(上级.id);
    try {
      await setSetting(可标已开票键, [财务.id, 上级.id]); 刷(); 忘掉企业版范围(); await 开(true);
      expect(await 以(上级, () => prisma.customer.count({ where: { name: "编造客户一" } }))).toBe(0);
      expect((await 读待办(上级))!.底价.map((r) => r.链)).toEqual([`/projects/${项目id}?card=project-price#project-price`]);
    } finally { 开票列表财务.delete(上级.id); }
  });
  it("打不开这个项目的财务不列", async () => {
    await 开(true); await 敲定();
    const 外 = await 造人("fin2", "测试财务乙", "SALES", "sales");
    开票列表财务.add(外.id);
    try {
      await setSetting(可标已开票键, [财务.id, 外.id]); 刷(); 忘掉企业版范围(); await 开(true);
      expect((await 读待办(外))!.底价).toEqual([]);
      expect((await 读待办())!.底价).toHaveLength(1);
    } finally { 开票列表财务.delete(外.id); }
  });
});

describe("打不开项目的财务收不到带项目名的通知", () => {
  const 换名单 = async (ids: (外: string) => string[], 做: (外: string) => Promise<void>) => {
    const 外 = await 造人("fin2", "测试财务乙", "SALES", "sales");
    开票列表财务.add(外.id);
    try {
      await setSetting(可标已开票键, ids(外.id)); 刷(); 忘掉企业版范围(); await 开(true);
      await 做(外.id);
    } finally { 开票列表财务.delete(外.id); }
  };
  const 全部通知 = (userId: string) => 看全部(() => prisma.entNotice.findMany({ where: { userId } }));
  it("走进方案敲定、请财务填、财务阶段拦下：只发给打得开的", async () => {
    await 换名单((外) => [财务.id, 外], async (外) => {
      await 走进();
      expect(await 以(销售, async () => (await 价()).请财务填Action(项目id))).toBe("已提醒");
      const { 拦的话与提醒 } = await import("@/packs/finance/lib/finance-required-db");
      const { 读组织 } = await import("@/lib/biz-core/org");
      const r = await 看全部(async () => 拦的话与提醒(prisma, await 读组织(), { id: 项目id, name: "编造项目甲" }, "首款到账", ["编造缺项"]));
      expect(r.话).toContain("测试财务甲");
      expect(r.话).not.toContain("测试财务乙");
      await r.发提醒();
      expect(await 全部通知(外)).toEqual([]);
      expect((await 全部通知(财务.id)).length).toBeGreaterThanOrEqual(3);
    });
  });
  it("一个打得开的都没有：请财务填照实说，不说已提醒", async () => {
    await 换名单((外) => [外], async (外) => {
      开票列表财务.delete(财务.id); 忘掉企业版范围(); await 敲定();
      expect(await 以(销售, async () => (await 价()).读请财务填Action(项目id))).toBe("没人能打开");
      expect(await 以(销售, async () => (await 价()).请财务填Action(项目id))).toBe("没人能打开");
      const { 拦的话与提醒 } = await import("@/packs/finance/lib/finance-required-db");
      const { 读组织 } = await import("@/lib/biz-core/org");
      const r = await 看全部(async () => 拦的话与提醒(prisma, await 读组织(), { id: 项目id, name: "编造项目甲" }, "首款到账", ["编造缺项"]));
      expect(r.话).toContain("没有能打开这单的财务");
      expect(await 全部通知(外)).toEqual([]);
    });
  });
  it("低于底价附同意后通知财务：打不开的不发", async () => {
    await 设低价办法("附同意可继续"); // 板块开着默认一律不能低于
    await 换名单((外) => [财务.id, 外], async (外) => {
      await 定价();
      const r = await 以(销售, () => 附同意(销售, 项目id, { moment: "填预计金额", amount: 50000, currency: "CNY", reason: "编造原因", 图: [图] }, 后(1)));
      expect(r).toMatchObject({ ok: true });
      expect(await 全部通知(外)).toEqual([]);
      expect(await 通知(财务.id, "price-low:")).toHaveLength(1);
    });
  });
});

describe("通知与请财务填", () => {
  it("走进方案敲定没填：财务收到一次，再走进不重复；不带金额", async () => {
    await 开(true); await 走进(); await 走进();
    const n = await 通知(财务.id, "price-need:");
    expect(n).toHaveLength(1);
    expect([n[0].feishuStatus, n[0].feishuError]).toEqual(["没推", "只发站内"]); // 只记站内：不许停在「待推」被记成失败
    expect(n[0].title + n[0].body).not.toMatch(/120000/);
  });
  it("走进方案敲定：操作人自己不收，别的财务收到带编号的待办链接", async () => {
    const 财二 = await 造人("fin3", "测试财务丙", "SALES", "admin");
    开票列表财务.add(财二.id);
    try {
      await setSetting(可标已开票键, [财务.id, 财二.id]); 刷(); 忘掉企业版范围(); await 开(true);
      const { 进方案敲定问财务 } = await import("@/packs/finance/lib/board/price-ask");
      await 看全部(() => prisma.$transaction((tx) => 进方案敲定问财务(tx, 项目id, { node: "成交推进" }, { node: "方案敲定", result: null }, 财务.id)));
      expect(await 通知(财务.id, "price-need:")).toEqual([]);
      expect((await 通知(财二.id, "price-need:")).map((n) => n.link)).toEqual([`/invoicing?tab=${encodeURIComponent("待办")}&todo=${encodeURIComponent(`底价:${项目id}`)}`]);
    } finally { 开票列表财务.delete(财二.id); }
  });
  it("负责人点一次提醒财务，当天再看是已提醒，隔天可再请；别人和公海单没有钮", async () => {
    await 开(true); await 敲定();
    const a = await 价();
    expect(await 以(别的销售, () => a.请财务填Action(项目id))).toBeNull();
    expect(await 以(销售, () => a.读请财务填Action(项目id))).toBe("可请");
    expect(await 以(销售, () => a.请财务填Action(项目id))).toBe("已提醒");
    expect(await 以(销售, () => a.请财务填Action(项目id))).toBe("已提醒");
    expect(await 通知(财务.id, "price-ask:")).toHaveLength(1);
    await 看全部(() => prisma.project.update({ where: { id: 项目id }, data: { pooledAt: T0 } }));
    expect(await 以(销售, () => a.读请财务填Action(项目id))).toBeNull();
  });
  it("财务名单空着：销售看到还没设财务", async () => {
    await 开(true); await 敲定(); 开票列表财务.delete(财务.id); 刷(); 忘掉企业版范围(); await setSetting("orgRules", { ...默认组织规则 }); 刷(); await 载入能力开关();
    expect(await 以(销售, async () => (await 价()).读请财务填Action(项目id))).toBe("没设财务");
  });
  it("财务填好、改了通知负责人，不带金额；没变不发", async () => {
    await 开(true); await 敲定();
    await 定价(); await 定价(100000, "CNY", 后(1)); await 定价(90000, "CNY", 后(2));
    const n = await 通知(销售.id, "price-done:");
    expect(n).toHaveLength(2);
    expect(n[0].title).toContain("参考底价填好了，可以往下走");
    expect(n[1].title).toContain("参考底价改了，请重新看一眼");
    expect(n.map((x) => x.title + x.body).join()).not.toMatch(/100000|90000/);
    expect(n[0].link).toBe(`/projects/${项目id}?card=project-price#project-price`);
  });
  it("已结束的单填价后不通知负责人「可以往下走」", async () => {
    await 开(true); await 敲定();
    await 看全部(() => prisma.project.update({ where: { id: 项目id }, data: { result: "丢单" } }));
    expect(await 定价()).toMatchObject({ ok: true });
    expect(await 通知(销售.id, "price-done:")).toEqual([]);
  });
  it("名单里只剩收不到通知的人（设了只看某人）：按没设财务说，不说已提醒", async () => {
    await 开(true); await 敲定();
    await setSetting("enterprise.watch_only", JSON.stringify({ [财务.id]: 别的销售.id })); 刷(); 忘掉企业版范围(); await 开(true);
    expect(await 以(销售, async () => (await 价()).请财务填Action(项目id))).toBe("没设财务");
    expect(await 通知(财务.id, "price-ask:")).toEqual([]);
  });
  it("底价填好：催填的两类消息当场标已读", async () => {
    await 开(true); await 走进();
    await 以(销售, async () => (await 价()).请财务填Action(项目id));
    const 未读 = async () => (await prisma.entNotice.findMany({ where: { userId: 财务.id, readAt: null } })).filter((n) => /^price-(need|ask):/.test(n.dedupeKey)).length;
    expect(await 未读()).toBe(2);
    expect(await 定价()).toMatchObject({ ok: true });
    expect(await 未读()).toBe(0);
  });
  it("板块关着：待办、通知、钮都没有", async () => {
    await 开(false); await 走进();
    expect(await 读待办()).toBeNull();
    expect(await 通知(财务.id, "price-need:")).toEqual([]);
    expect(await 以(销售, async () => (await 价()).请财务填Action(项目id))).toBeNull();
  });
});
