/**
 * 参考底价（T-1056）两条绕过：点结局时顺带往前挪一格再改回；负责人先被拦再标平台单。另：名单空时首款拦下只告诉管理员一条。数据全是编的。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import fs from "node:fs";

const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; email: string; role: string }, 票: new Map<string, string>() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`redirect:${u}`); } }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: (n: string) => (mocks.票.has(n) ? { name: n, value: mocks.票.get(n)! } : undefined), set: (n: string, v: string) => void mocks.票.set(n, v), delete: (n: string) => void mocks.票.delete(n) }) }));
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
import { 改项目附件类型 } from "@/lib/project/attach-kind-db";
import { 改价截图不能改类型话 } from "@/lib/project/attach-kind-rules";
import { DELETE as 删附件接口 } from "@/app/api/attachments/[id]/route";
import { SignJWT } from "jose";
import { readSecret } from "@/lib/secret";
import { 开始视图 } from "@/app/(app)/view-as-actions";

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
  // 本文件考的是「附同意」这一种做法：明确存上（没设过的默认值 = 一律不能低于，E-1631）
  await 设低价办法("附同意可继续");
  const c = await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售.id } });
  项目id = (await prisma.project.create({ data: { name: "编造项目甲", customerId: c.id, ownerId: 销售.id, creatorId: 销售.id, phase: "商机", node: "成交推进", amount: 120000, currency: "CNY" } })).id;
  刷(); 忘掉企业版范围(); mocks.user = { ...管 };
});
afterEach(async () => {
  mocks.票.clear();
  for (const a of await prisma.attachment.findMany({ select: { id: true } })) fs.rmSync(附件文件(a.id), { force: true });
  开票列表财务.delete(财务.id); vi.restoreAllMocks(); vi.unstubAllEnvs(); 刷();
});
afterAll(async () => { await resetDb(); await prisma.$disconnect(); });

import { 改项目节点 as 改节点动作, 看板推进预检 } from "@/app/(app)/projects/actions";
import { 标平台单Action, 读平台单Action, 填订单金额Action } from "@/packs/finance/ui/projects/id/finance/platform-actions";
import { 拦的话与提醒 } from "@/packs/finance/lib/finance-required-db";
import { 名单空话 } from "@/packs/finance/lib/board/finance-send";
import { 平台单照比话 } from "@/lib/project/finance-board/price-words";

const 备 = async (node: string, 板块 = true) => {
  await 开(板块);
  await 看全部(() => prisma.project.update({ where: { id: 项目id }, data: { phase: "商机", node } }));
  await setSetting("orgRules", { ...默认组织规则, 节点推进: { 开: true, 必填: {}, 生效于: null, 范围: "全部" } } as 组织规则);
  刷(); await 载入能力开关();
};
const 走 = (node: string, result: string | null = null) => 以(销售, () => 改节点动作(项目id, { phase: "商机", node, result }, result ? { 备注: "编造原因" } : null));
const 在 = async () => { const p = await 项目(); return [p.node, p.result]; };
const 标 = (u: 人) => 以(u, () => 标平台单Action(项目id, true));
const 能标 = async (u: 人) => (await 以(u, () => 读平台单Action(项目id)))?.能标;
const 低价合同在签订合同 = async () => { await 备("签订合同"); expect(await 录合同(50000)).toMatchObject({ ok: true }); expect(await 定价()).toMatchObject({ ok: true }); };

describe("点结局不能顺带往前挪", () => {
  it("没填价：丢单带下一格整笔不收；原地点丢单、改回照旧，再往前照样拦", async () => {
    await 备("方案敲定");
    expect((await 走("成交推进")).ok).toBe(false);
    expect(await 走("成交推进", "丢单")).toMatchObject({ ok: false, error: expect.stringContaining("不能同时往前推进程") });
    expect(await 在()).toEqual(["方案敲定", null]);
    expect(await 走("方案敲定", "丢单")).toMatchObject({ ok: true });
    expect(await 走("方案敲定")).toMatchObject({ ok: true });
    expect((await 走("成交推进")).ok).toBe(false);
    expect(await 在()).toEqual(["方案敲定", null]);
  });
  it("低价合同没附同意：丢单带到首款到账不收", async () => {
    await 低价合同在签订合同();
    expect((await 走("首款到账", "丢单")).ok).toBe(false);
    expect(await 在()).toEqual(["签订合同", null]);
  });
  it("板块关着：和以前一样收", async () => {
    await 备("方案敲定", false);
    expect(await 走("成交推进", "丢单")).toMatchObject({ ok: true });
    expect(await 在()).toEqual(["成交推进", "丢单"]);
  });
});

describe("平台单和参考底价", () => {
  const 平台单 = async () => (await 看全部(() => prisma.entProjectFinance.findUnique({ where: { projectId: 项目id } })))?.platformOrder ?? false;
  it("财务填过价：负责人、系统管理员、财务身份标的都照样比；财务改价才放", async () => {
    await 低价合同在签订合同();
    const 原 = await 走("首款到账");
    const 拦 = { ok: false, error: `${(原 as { error: string }).error}${平台单照比话}` };
    for (const u of [销售, 管]) {
      expect(await 标(u)).toEqual({ ok: true });
      expect(await 走("首款到账")).toMatchObject(拦);
      expect(await 以(销售, () => 看板推进预检(项目id, { phase: "商机", node: "首款到账", result: null }))).toMatchObject(拦);
    }
    // 标记人是财务名单里的人（库里直接记成财务）也一样
    await 看全部(() => prisma.entProjectFinance.update({ where: { projectId: 项目id }, data: { platformById: 财务.id } }));
    expect(await 走("首款到账")).toMatchObject(拦);
    expect(await 定价(50000, "CNY", 后(2))).toMatchObject({ ok: true });
    expect(await 走("首款到账")).toMatchObject({ ok: true });
  });
  it("不是负责人的财务标不了平台单，也没有这个钮", async () => {
    await 低价合同在签订合同();
    expect(await 能标(财务)).toBe(false);
    expect((await 标(财务)).ok).toBe(false);
    expect(await 平台单()).toBe(false);
  });
  it("标记清掉了订单确认：留着的订单金额照样比", async () => {
    await 备("签订合同"); await 定价();
    await 看全部(() => prisma.entProjectFinance.update({ where: { projectId: 项目id }, data: { orderAmount: 50000, orderCurrency: "CNY" } }));
    expect(await 标(销售)).toEqual({ ok: true });
    expect(await 走("首款到账")).toMatchObject({ ok: false, error: expect.stringContaining(平台单照比话) });
  });
  const 订单额 = (amount: number) => 看全部(() => prisma.entProjectFinance.upsert({ where: { projectId: 项目id }, create: { projectId: 项目id, orderAmount: amount, orderCurrency: "CNY", platformOrder: true }, update: { orderAmount: amount, orderCurrency: "CNY", platformOrder: true } }));
  const 走首款 = () => 走("首款到账");
  for (const 办法 of ["附同意可继续", "一律不能低于"] as const) {
    const 拦话 = 办法 === "附同意可继续" ? 要附同意话 : 不能低于话;
    const 拦 = { ok: false, error: `${拦话}${平台单照比话}` };
    const 备办 = async () => { await 备("签订合同"); await 设低价办法(办法); expect(await 定价()).toMatchObject({ ok: true }); };
    it(`${办法}：订单金额低、合同金额填得不低也拦`, async () => {
      await 备办(); await 订单额(50000);
      expect(await 录合同(100000)).toMatchObject({ ok: true });
      expect(await 走首款()).toMatchObject(拦);
      expect(await 在()).toEqual(["签订合同", null]);
    });
    it(`${办法}：订单金额够、合同金额低也拦`, async () => {
      await 备办(); await 订单额(100000);
      await 看全部(() => prisma.project.update({ where: { id: 项目id }, data: { contractAmount: 50000, contractCurrency: "CNY" } }));
      expect(await 走首款()).toMatchObject(拦);
    });
    it(`${办法}：订单金额够、不填合同金额能过`, async () => {
      await 备办(); await 订单额(100000);
      await setSetting("orgRules", { ...默认组织规则, 节点推进: { 开: true, 必填: { 签订合同: ["合同金额"] }, 生效于: null, 范围: "全部" } } as 组织规则);
      刷(); await 载入能力开关();
      expect(await 走首款()).toMatchObject({ ok: true });
    });
    it(`${办法}：不是平台单只比合同金额，订单金额不看`, async () => {
      await 备办(); await 订单额(50000);
      await 看全部(() => prisma.entProjectFinance.update({ where: { projectId: 项目id }, data: { platformOrder: false } }));
      expect(await 录合同(100000)).toMatchObject({ ok: true });
      expect(await 走首款()).toMatchObject({ ok: true });
    });
  }
  it("从没填过参考底价的平台单：不比", async () => {
    await 备("签订合同"); expect(await 录合同(50000)).toMatchObject({ ok: true });
    expect(await 标(销售)).toEqual({ ok: true });
    expect(await 走("首款到账")).toMatchObject({ ok: true });
  });
});

describe("名单空时的管理员提醒", () => {
  it("两单首款拦下只告诉管理员一条", async () => {
    await 备("首款到账"); 开票列表财务.clear(); await setSetting(可标已开票键, []); 刷(); 忘掉企业版范围(); await 载入能力开关();
    vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(T0);
    try {
      for (const id of [项目id, "bianzao-other"]) await (await 看全部(async () => 拦的话与提醒(prisma, await 权限组织(), { id, name: "编造项目" }, "首款到账", ["编造缺项"]))).发提醒();
    } finally { vi.useRealTimers(); }
    const 收 = await 看全部(() => prisma.entNotice.findMany({ where: { userId: 管.id } }));
    expect(收.map((n) => n.title)).toEqual([名单空话]);
  });
});

describe("平台单填订单金额：过了签订合同照样比，没合同金额时带到预计成交金额", () => {
  const 财行 = () => 看全部(() => prisma.entProjectFinance.findUnique({ where: { projectId: 项目id } }));
  const 填 = async (amount: number, currency = "CNY") => {
    const f = await 财行();
    return 以(销售, () => 填订单金额Action(项目id, { amount, currency, 看到金额: f?.orderAmount ?? null, 看到币种: f?.orderCurrency ?? undefined }));
  };
  const 钱 = async () => { const p = await 项目(); return [p.amount, p.currency]; };
  const 同步痕 = async () => (await 看全部(() => prisma.auditLog.findMany({ where: { action: "platform-amount-sync" }, orderBy: { at: "asc" } }))).map((l) => JSON.parse(l.detail ?? "{}"));
  const 备单 = async (node: string, 订单阶段 = false) => {
    await 备(node); expect(await 定价()).toMatchObject({ ok: true }); expect(await 标(销售)).toEqual({ ok: true });
    if (订单阶段) await 订单();
  };
  for (const 办法 of ["附同意可继续", "一律不能低于"] as const) {
    const 拦 = { ok: false, error: `${办法 === "附同意可继续" ? 要附同意话 : 不能低于话}${平台单照比话}` };
    for (const [node, 订单阶段] of [["首款到账", false], ["生产备货", true]] as const) {
      it(`${办法}：${node} 填低于底价存不上，订单金额和预计金额都不动`, async () => {
        await 备单(node, 订单阶段); await 设低价办法(办法);
        expect(await 填(50000)).toEqual(拦);
        expect((await 财行())?.orderAmount).toBeNull();
        expect(await 钱()).toEqual([120000, "CNY"]);
        expect(await 填(130000)).toEqual({ ok: true });
        expect(await 填(50000)).toEqual(拦);
        expect((await 财行())?.orderAmount).toBe(130000);
        expect(await 钱()).toEqual([130000, "CNY"]);
      });
    }
    it(`${办法}：还没过签订合同照旧能存，推进时再拦`, async () => {
      await 备单("签订合同"); await 设低价办法(办法);
      expect(await 填(50000)).toEqual({ ok: true });
      expect(await 钱()).toEqual([50000, "CNY"]);
      expect(await 走("首款到账")).toMatchObject(拦);
    });
  }
  it("过了节点：附过同意的数能存，再低一点又拦", async () => {
    await 备单("首款到账");
    expect(await 同意(60000)).toMatchObject({ ok: true });
    expect(await 填(60000)).toEqual({ ok: true });
    expect((await 填(59999)).ok).toBe(false);
  });
  it("过了节点：币种和底价不同又没汇率，请财务填汇率", async () => {
    await 备单("首款到账");
    expect(await 填(50000, "USD")).toMatchObject({ ok: false, error: expect.stringContaining("比价用汇率") });
  });
  it("没合同金额：第一次、改第二次、取消标记重标再填，预计金额都跟着走，日志记前后值", async () => {
    await 备单("成交推进");
    expect(await 填(130000)).toEqual({ ok: true });
    expect(await 钱()).toEqual([130000, "CNY"]);
    expect(await 填(140000, "USD")).toEqual({ ok: true });
    expect(await 钱()).toEqual([140000, "USD"]);
    expect(await 以(管, () => 标平台单Action(项目id, false))).toEqual({ ok: true });
    expect(await 标(销售)).toEqual({ ok: true });
    expect(await 填(150000)).toEqual({ ok: true });
    expect(await 钱()).toEqual([150000, "CNY"]);
    expect(await 同步痕()).toEqual([
      { 改前: { 预计成交金额: 120000, 币种: "CNY" }, 改后: { 预计成交金额: 130000, 币种: "CNY" } },
      { 改前: { 预计成交金额: 130000, 币种: "CNY" }, 改后: { 预计成交金额: 140000, 币种: "USD" } },
      { 改前: { 预计成交金额: 140000, 币种: "USD" }, 改后: { 预计成交金额: 150000, 币种: "CNY" } },
    ]);
  });
  it("项目上有合同金额：预计金额不动", async () => {
    await 备单("成交推进");
    await 看全部(() => prisma.project.update({ where: { id: 项目id }, data: { contractAmount: 110000, contractCurrency: "CNY" } }));
    expect(await 填(130000)).toEqual({ ok: true });
    expect(await 钱()).toEqual([120000, "CNY"]);
    expect(await 同步痕()).toEqual([]);
  });
  it("有生效合同：预计金额不动", async () => {
    await 备单("成交推进");
    expect(await 录合同(110000)).toMatchObject({ ok: true });
    const 前 = await 钱();
    expect(await 填(130000)).toEqual({ ok: true });
    expect(await 钱()).toEqual(前);
    expect(await 同步痕()).toEqual([]);
  });
});
