/**
 * E-577 补的两个入口（opus 审查）：
 *   - 公海领取零项目客户时补建的潜客培育项目（带过来.培育）也起首条 30 / 60 / 90 链：领取回的 沟通限时 要有
 *   - 只建客户（新建弹窗没开项目）建出的潜客培育项目也起链：返回的 提示 带「请在 X 前记录一条有效沟通」；转走的不写
 * 以及：自建后在截止前 1 分钟不转、截止那一刻转（提示钟点 = 真转走钟点）、整批版和逐条结果一致。名字、号码全是编造的
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null } as { id: string; name: string; email: string; role: string; title: string; avatar: null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => mocks.user, requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 首条起键 } from "@/lib/enterprise/tri-state-quota";
import { 超时转扫一遍, 超时转生效key, 起链话, 起链截止, 起链截止们 } from "@/lib/enterprise/reply-overdue";
import { 领取 } from "@/app/(app)/customers/pool-actions";
import { 建档只建客户 } from "@/app/(app)/projects/actions";

afterAll(() => prisma.$disconnect());

const 京 = (s: string) => new Date(`${s.replace(" ", "T")}:00+08:00`);
let 老板: string, 甲: string, 乙: string;
const 当 = (id: string) => { mocks.user = { ...mocks.user, id, name: id }; };
let 号 = 0;
async function 造人(email: string, bizRole: string): Promise<string> {
  const u = await prisma.user.create({ data: { email, name: email, title: "", role: bizRole === "director" ? "ADMIN" : "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(bizRole === "sales" ? { line: "内贸" } : {}) } });
  return u.id;
}

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  老板 = await 造人("boss", "director");
  甲 = await 造人("jia", "sales");
  乙 = await 造人("yi", "sales");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.线索分配.key, true);
  await setSetting(超时转生效key, 京("2026-01-01 00:00").toISOString());
  invalidateSettingsCache();
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });

const 限时句 = /^请在 .+ 前记录一条有效沟通$/;

describe("公海领取零项目客户（补的潜客培育项目）", () => {
  it("乙领零项目客户：补的培育项目起首条 30 / 60 / 90 链，回 沟通限时；撤销用的 带过来.培育 就是它", async () => {
    const c = (await prisma.customer.create({ data: { name: "零项目客户", phone: "13900010001", salesOwnerId: 甲 } })).id;
    await prisma.customerPool.create({ data: { customerId: c, userId: 甲, reason: "手动" } });
    当(乙);
    const r = await 领取([c]);
    if (!r.ok) throw new Error(r.error);
    expect(r.带过来?.培育).toHaveLength(1);
    expect(r.沟通限时).toMatch(限时句);
  });
});

describe("只建客户（新建弹窗没开项目）", () => {
  const 只建 = (负责人: string) => {
    号++;
    return 建档只建客户({
      客户: {
        name: `弹窗客户${号}`, phone: `1360000${String(号).padStart(4, "0")}`, school: null, grade: null, major: null,
        followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null,
        salesOwnerId: 负责人, channelId: null, referrerCustomerId: null, touchpoint: "公司资源", 企业资料: { bizLine: "内贸" },
      },
      联系人: { name: "王经理", position: "采购", phone: "" },
      跟进: { type: "PHONE", content: "电话聊了需求", occurredAt: "2026-10-20 10:00" },
    } as never);
  };

  it("销售给自己建：建档带的首条太短算无效 → 提示带限时句（E-843：首条有效就不提示，所以先启用新门槛）", async () => {
    await setSetting(首条起键, 京("2026-01-01 00:00").toISOString());
    invalidateSettingsCache();
    当(甲);
    const r = await 只建(甲);
    if (!r.ok) throw new Error((r as { error: string }).error);
    expect((r as { 提示?: string }).提示).toMatch(限时句);
  });

  it("总管理建给销售（客户转走）：不写限时句", async () => {
    当(老板);
    const r = await 只建(乙);
    if (!r.ok) throw new Error((r as { error: string }).error);
    expect((r as { 提示?: string }).提示 ?? "").not.toMatch(/请在 .+ 前记录/);
  });
});

describe("提示钟点 = 真转走钟点；整批版和逐条一致", () => {
  async function 自建(owner: string, t: Date) {
    号++;
    const cid = (await prisma.customer.create({ data: { name: `客户${号}`, phone: "", salesOwnerId: owner, contacts: { create: { name: `联系人${号}`, phone: `1390002${String(号).padStart(4, "0")}`, isPrimary: true } } } })).id;
    return (await prisma.project.create({ data: { name: `线索${号}`, customerId: cid, ownerId: owner, creatorId: owner, phase: "线索", node: "潜客培育", bizLine: "内贸", createdAt: t } })).id;
  }

  it("自建 09:00：截止前 1 分钟扫一遍不转，截止那一刻转走", async () => {
    const t = 京("2026-11-30 09:00");
    const id = await 自建(甲, t);
    const 止 = await 起链截止(id, new Date(t.getTime() + 3_000));
    expect(止?.getTime()).toBe(京("2026-11-30 10:30").getTime());
    await 超时转扫一遍(京("2026-11-30 09:30")); // 提醒
    await 超时转扫一遍(京("2026-11-30 10:00")); // 再提醒
    expect(await 超时转扫一遍(new Date(止!.getTime() - 60_000))).toMatchObject({ 转出: 0 });
    expect((await prisma.project.findUniqueOrThrow({ where: { id } })).ownerId).toBe(甲);
    expect(await 超时转扫一遍(止!)).toMatchObject({ 转出: 1 });
    expect((await prisma.project.findUniqueOrThrow({ where: { id } })).ownerId).not.toBe(甲);
  });

  it("整批版和逐条结果一致（含不会起链的、不存在的）", async () => {
    const t = 京("2026-11-30 09:00");
    const a = await 自建(甲, t), b = await 自建(乙, new Date(t.getTime() + 120_000)), 老 = await 自建(老板, t);
    const 现在 = new Date(t.getTime() + 300_000);
    const 批 = await 起链截止们([a, b, 老, "不存在"], 现在);
    for (const id of [a, b, 老, "不存在"]) expect(批.get(id)?.getTime() ?? null).toBe((await 起链截止(id, 现在))?.getTime() ?? null);
    expect(批.size).toBe(2);
    // 钟点不同的两组，每组只 1 个：写「1 个线索项目请在 X 前…」（去「各」）
    expect(await 起链话([a, b], 现在)).toBe("1 个线索项目请在 今天 10:30 前记录一条有效沟通；1 个线索项目请在 今天 10:32 前记录一条有效沟通");
    expect(await 起链话([a], 现在)).toBe("请在 今天 10:30 前记录一条有效沟通");
  });
});
