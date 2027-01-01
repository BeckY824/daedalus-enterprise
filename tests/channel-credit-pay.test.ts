/**
 * T-1629：撞单奖励的比例和金额能存，归属名单按它算该给多少。数据全是编造的，时刻用固定时钟。
 * 登录走真的会话票（切换视图那一条要靠库层拒写，不能把 requireUser 换掉）。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { SignJWT } from "jose";

const 罐 = vi.hoisted(() => ({ 票: new Map<string, string>() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (k: string) => (罐.票.has(k) ? { name: k, value: 罐.票.get(k)! } : undefined),
    set: (k: string, v: string) => void 罐.票.set(k, v),
    delete: (k: string) => void 罐.票.delete(k),
  }),
  headers: async () => new Headers(),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
const 开关 = vi.hoisted(() => ({ 看不到金额: false }));
vi.mock("@/lib/project/amount-mask", async (原) => ({
  ...(await 原<typeof import("@/lib/project/amount-mask")>()),
  金额遮角色: () => (开关.看不到金额 ? { 市场管理: false, 渠道运营: true } : null),
  项目金额遮: () => 开关.看不到金额,
}));

import { resetDb } from "./reset";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { readSecret } from "@/lib/secret";
import { invalidateSettingsCache, setSetting, getSetting } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 规则 } from "@/lib/biz-core/rules";
import { 视图票, 签视图票, 视图只读错误 } from "@/lib/biz-core/view-as";
import { listChannelCredits, readCreditPay, saveCreditPay } from "@/packs/channels/ui/credit-actions";
import { 该给多少, 认奖励设置, 奖励设置键, type 奖励设置 } from "@/packs/channels/lib/credit-pay";

const 起 = 1_700_020_000_000;
const 天 = (n: number) => new Date(起 + n * 86_400_000);
const 空: 奖励设置 = { 提成比例: null, 贡献奖: null, 协助奖: null, 小额奖: null };
let 老板 = "", 市管 = "", 销售 = "";

async function 建人(email: string, role: string, bizRole: string) {
  const id = (await prisma.user.create({ data: { email, name: email, title: "", role, password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: id, bizRole } });
  return id;
}
async function 登录成(id: string) {
  罐.票.clear();
  罐.票.set("crm_session", await new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject(id).setIssuedAt().setExpirationTime("1h").sign(new TextEncoder().encode(readSecret())));
  忘掉企业版范围();
}
const 名单 = async () => {
  const r = await listChannelCredits();
  if (!r.ok) throw new Error(r.error);
  return r.行;
};

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  开关.看不到金额 = false;
  罐.票.clear(); // 上一条留下的视图票会让清库按「只读」被拦
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  老板 = await 建人("boss", "ADMIN", "director");
  市管 = await 建人("m1", "MEMBER", "marketing_mgr");
  const 运营 = await 建人("c1", "MEMBER", "channel_ops");
  销售 = await 建人("s1", "SALES", "sales");
  // 市场管理按组织看客户：渠道运营是他的下级、项目由运营建，这位客户才看得到
  await prisma.entMember.update({ where: { userId: 运营 }, data: { managerId: 市管 } });
  const ch = await prisma.channel.create({ data: { name: "编造渠道", channelOwnerId: 运营, createdById: 销售 } });
  await prisma.entChannelTenure.create({ data: { channelId: ch.id, userId: 运营, startAt: 天(-200), byUserId: 老板 } });
  const k = await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售, channelId: ch.id, channelOwnerId: 运营, createdAt: 天(0) } });
  const p = await prisma.project.create({ data: { name: "编造项目", customerId: k.id, ownerId: 销售, creatorId: 运营, phase: "订单", contractAmount: 10_000, contractCurrency: "USD", createdAt: 天(1) } });
  await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 销售, kind: "node", fromPhase: "商机", toPhase: "订单", toNode: "", at: 天(5) } });
  await 登录成(市管);
});
afterEach(() => vi.unstubAllEnvs());

describe("撞单奖励算钱", () => {
  it("四格都没填：每行该给是 null", async () => {
    const 行 = await 名单();
    expect(行.length).toBeGreaterThan(0);
    expect(行.map((x) => x.该给)).toEqual(行.map(() => null));
  });

  it("比例 1、成交 10,000 美元：该给 100 美元，不折人民币；保存留改前改后", async () => {
    expect(await saveCreditPay({ ...空, 提成比例: 1 })).toEqual({ ok: true });
    expect((await 名单()).find((x) => x.种类 === "渠道提成")!.该给).toEqual([{ 币种: "USD", 数: 100 }]);
    expect(await readCreditPay()).toEqual({ ok: true, 设置: { ...空, 提成比例: 1 }, 能改: true });
    const 记 = await prisma.auditLog.findMany({ where: { action: "channel-credit-pay" } });
    expect(记).toHaveLength(1);
    expect(记[0].summary).toContain("提成比例 没填");
    expect(记[0].summary).toContain("提成比例 1%");
  });

  it("一单两种币各算各的，逐币种四舍五入到分", () => {
    const 金额 = [{ 币种: "USD", 数: 10.05 }, { 币种: "CNY", 数: 333.33 }];
    expect(该给多少({ 种类: "渠道提成", 金额 }, { ...空, 提成比例: 10 })).toEqual([{ 币种: "USD", 数: 1.01 }, { 币种: "CNY", 数: 33.33 }]);
    expect(该给多少({ 种类: "渠道提成", 金额: [] }, { ...空, 提成比例: 10 })).toBeNull();
  });

  it("贡献奖填 200：每条贡献奖 200 人民币", () => {
    expect(该给多少({ 种类: "贡献奖", 金额: null }, { ...空, 贡献奖: 200 })).toEqual([{ 币种: "CNY", 数: 200 }]);
    expect(该给多少({ 种类: "小额奖", 金额: null }, { ...空, 贡献奖: 200 })).toBeNull();
  });

  it("协助奖市场管理还没确认：该给照算，要市场管理确认仍为真", async () => {
    const 他 = await 建人("c2", "MEMBER", "channel_ops");
    const ch = await prisma.channel.create({ data: { name: "编造渠道二", channelOwnerId: 他, createdById: 销售 } });
    const k = await 看全部(() => prisma.customer.findFirstOrThrow());
    await prisma.entChannelVisit.create({ data: { customerId: k.id, channelId: ch.id, channelOwnerId: 他, at: 天(2), state: "活跃", byUserId: 销售, entry: "lead" } });
    await saveCreditPay({ ...空, 协助奖: 50.5 });
    const 协 = (await 名单()).find((x) => x.种类 === "协助奖")!;
    expect([协.该给, 协.要市场管理确认]).toEqual([[{ 币种: "CNY", 数: 50.5 }], true]);
  });

  it("负数、101%、三位小数、0 元奖：存不进，回一句话；库里认不出的格当没填", async () => {
    for (const 坏 of [{ 提成比例: -1 }, { 提成比例: 101 }, { 提成比例: 1.234 }, { 贡献奖: -5 }, { 协助奖: 0 }, { 小额奖: 1.001 }, { 贡献奖: "200" as unknown as number }]) {
      const r = await saveCreditPay({ ...空, ...坏 });
      expect(r.ok, JSON.stringify(坏)).toBe(false);
      if (!r.ok) expect(r.error).toMatch(/要填/);
    }
    expect(await getSetting(奖励设置键)).toBeNull();
    expect(认奖励设置({ 提成比例: 101, 贡献奖: "1", 协助奖: 8 })).toEqual({ ...空, 协助奖: 8 });
  });

  it("传数组、少一格、多一格：拒收并说清楚，原来的设置不变", async () => {
    await saveCreditPay({ ...空, 贡献奖: 200 });
    const { 小额奖: _, ...少 } = 空;
    for (const 坏 of [[], [1, 2, 3, 4], 少, { ...空, 别的: 1 }, {}]) {
      const r = await saveCreditPay(坏 as unknown as 奖励设置);
      expect(r.ok, JSON.stringify(坏)).toBe(false);
      if (!r.ok) expect(r.error).toMatch(/没有收到|正好是/);
    }
    expect(认奖励设置(await getSetting(奖励设置键))).toEqual({ ...空, 贡献奖: 200 });
  });

  it("销售调保存、读取都被拒", async () => {
    await 登录成(销售);
    expect((await saveCreditPay({ ...空, 提成比例: 1 })).ok).toBe(false);
    expect((await readCreditPay()).ok).toBe(false);
    expect(await getSetting(奖励设置键)).toBeNull();
  });

  it("切换视图看市场管理时保存：拒绝", async () => {
    await 登录成(老板);
    罐.票.set(视图票, await 签视图票(老板, 市管));
    忘掉企业版范围();
    await expect(saveCreditPay({ ...空, 提成比例: 1 })).rejects.toThrow(视图只读错误);
    expect(await getSetting(奖励设置键)).toBeNull();
  });

  it("看不到金额的人：提成那行该给是 null", async () => {
    await saveCreditPay({ ...空, 提成比例: 1 });
    开关.看不到金额 = true;
    const 提 = (await 名单()).find((x) => x.种类 === "渠道提成")!;
    expect([提.金额, 提.该给]).toEqual([null, null]);
  });
});
