/**
 * E-850 审查必改 5：已批准二次新建在向导第一步放行；名撞 / 号码撞「出卡循环跳过点过不是的、往下给下一位出卡」，不出卡的不要求点过。数据全是编造的。
 */
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; role: string; email: string } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, currentUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { resetDb } from "./reset";
import { prisma } from "@/lib/prisma";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 建档向导, type 建档向导输入 } from "@/app/(app)/projects/actions";
import { 确认重复咨询 } from "@/app/(app)/customers/number-actions";
import { 客户名查重, 号码撞上, 名撞放行 } from "@/lib/enterprise/dupe-ledger";
import { 企业号码查重 } from "@/lib/enterprise/contact-dedupe";
import { 验号码 } from "@/lib/enterprise/contact-format";
import { 无负责人占位邮箱 } from "@/lib/pool";

const 号码 = "13800138000";
let 负责人 = "";
let 录入人 = "";
let 客户id = "";
let 渠道 = "";

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  await setSetting("business", { projectMode: true } as never);
  await setSetting(规则.按组织看客户.key, true);
  负责人 = (await prisma.user.create({ data: { id: "own1", email: "own1@x.test", name: "小甲", title: "", role: "SALES", password: "x" } })).id;
  录入人 = (await prisma.user.create({ data: { id: "rec1", email: "rec1@x.test", name: "小乙", title: "", role: "SALES", password: "x" } })).id;
  // 录入人有直属上级（审批人）；没审批人时二次新建自动放行，另见 ent-repeat-inquiry-v1.test.ts
  const 上级 = (await prisma.user.create({ data: { id: "mgr1", email: "mgr1@x.test", name: "小管", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.createMany({ data: [{ userId: 上级, bizRole: "sales_mgr", line: "内贸" }, { userId: 负责人, bizRole: "sales", line: "内贸" }, { userId: 录入人, bizRole: "sales", line: "内贸", managerId: 上级 }] });
  渠道 = (await prisma.channel.create({ data: { name: "展会", channelOwnerId: 负责人 } })).id;
  const 客户 = await prisma.customer.create({ data: { name: "编的客户甲", phone: "", salesOwnerId: 负责人, createdAt: new Date(Date.now() - 400 * 864e5), contacts: { create: { name: "", phone: 号码, isPrimary: true } } } });
  客户id = 客户.id;
  await prisma.project.create({ data: { name: "编的项目甲", customerId: 客户id, ownerId: 负责人, creatorId: 负责人, phase: "线索", node: "潜客培育", bizLine: "内贸", createdAt: new Date(Date.now() - 400 * 864e5), updatedAt: new Date(Date.now() - 400 * 864e5) } });
  mocks.user = { id: 录入人, name: "小乙", role: "SALES", email: "rec1@x.test" };
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });
afterAll(async () => { await prisma.$disconnect(); });


const 输入 = (name: string): 建档向导输入 => ({
  客户: { name, phone: 号码, school: null, grade: null, major: null, followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null, salesOwnerId: 录入人, channelId: 渠道, referrerCustomerId: null },
  联系人: { name: "王经理", position: "采购", phone: 号码 },
  项目: { name: "一期", amount: 0, currency: "CNY", ownerId: 录入人, 业务线: "内贸", channelId: 渠道 },
  跟进: { type: "PHONE", content: "电话聊了需求", occurredAt: "2026-10-20 10:00", 节点: "潜客培育", 明确回复: false },
} as 建档向导输入);
const 点不是 = async (撞号id: string) => expect(await 确认重复咨询(撞号id, false, "不是同一家，只是同名")).toMatchObject({ ok: true });
const 另一位同事 = async (id: string, 名: string, extra: { name?: string; phone?: string; placeholder?: boolean } = {}) => {
  const u = await prisma.user.create({ data: { id, email: extra.placeholder ? 无负责人占位邮箱 : `${id}@x.test`, name: 名, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole: "sales", line: "内贸" } });
  const c = await prisma.customer.create({ data: { name: extra.name ?? "编的客户甲", phone: "", salesOwnerId: u.id, createdAt: new Date(Date.now() - 300 * 864e5), contacts: { create: { name: "", phone: extra.phone ?? "", isPrimary: true } } } });
  await prisma.project.create({ data: { name: `项目${id}`, customerId: c.id, ownerId: u.id, creatorId: u.id, phase: "线索", node: "潜客培育", bizLine: "内贸", createdAt: new Date(Date.now() - 300 * 864e5), updatedAt: new Date(Date.now() - 300 * 864e5) } });
  return c;
};

describe("必改 1：已批准二次新建在向导第一步放行", () => {
  it("点不是超 24 小时、二次新建已批准：走向导第一步 → 建成，不给同事客户写重复咨询沟通", async () => {
    const hit = await prisma.entDupeHit.create({ data: { userId: 录入人, keyType: "手机号", keyValue: 号码, customerId: 客户id, ownerId: 负责人, repeatChoice: "填理由新建", createdAt: new Date(Date.now() - 30 * 3600_000) } });
    expect(hit.id).toBeTruthy();
    await prisma.entRepeatCreateGate.create({ data: { numberValue: 号码, userId: 录入人, payload: "{}", prevAt: new Date(), approverId: 负责人, status: "已批准", decidedAt: new Date() } });
    const before = await prisma.followUp.count({ where: { customerId: 客户id } });
    const r = await 建档向导(输入("编的客户乙"));
    expect(r).toMatchObject({ ok: true });
    expect(await prisma.customer.count({ where: { name: "编的客户乙" } })).toBe(1);
    expect(await prisma.followUp.count({ where: { customerId: 客户id } })).toBe(before);
    await 等通知推完();
  });
});

describe("必改 2：名撞出卡循环跳过点过不是的、不出卡的不要求", () => {
  it("同名里混占位负责人客户：对真同事客户点不是后 名撞放行 = true", async () => {
    await 另一位同事("ph1", "占位", { placeholder: true });
    const 撞 = await 客户名查重(录入人, null, "编的客户甲");
    expect(撞).toMatchObject({ 撞: { 键类型: "客户名" } });
    await 点不是((撞 as { 撞: { 撞号id: string } }).撞.撞号id);
    expect(await 名撞放行(录入人, "编的客户甲")).toBe(true);
    expect(await 客户名查重(录入人, null, "编的客户甲")).toBeNull();
  });

  it("两位同事各一个同名客户：依次出两张不同的卡，都点不是后能保存", async () => {
    await 另一位同事("own2", "小丙");
    const 一 = await 客户名查重(录入人, null, "编的客户甲");
    const 卡一 = (一 as { 撞: { 撞号id: string; 负责人: { 姓名: string } } }).撞;
    await 点不是(卡一.撞号id);
    expect(await 名撞放行(录入人, "编的客户甲")).toBe(false);
    const 二 = await 客户名查重(录入人, null, "编的客户甲");
    const 卡二 = (二 as { 撞: { 撞号id: string; 负责人: { 姓名: string } } }).撞;
    expect(卡二.撞号id).not.toBe(卡一.撞号id);
    expect(卡二.负责人.姓名).not.toBe(卡一.负责人.姓名);
    await 点不是(卡二.撞号id);
    expect(await 客户名查重(录入人, null, "编的客户甲")).toBeNull();
    expect(await 名撞放行(录入人, "编的客户甲")).toBe(true);
  });
});

describe("必改 3：号码线同结构", () => {
  it("同号撞两位同事客户：依次两张卡，都点不是后 撞的都点过否 通过、不再出卡", async () => {
    await 另一位同事("own3", "小丁", { name: "编的客户丁", phone: 号码 });
    const 验 = 验号码("手机号", 号码);
    if (!验.ok) throw new Error("号码不合格");
    const 号 = { 类型: "手机号" as const, 值: 验.值, 键: 验.键 };
    const 一 = await 号码撞上(录入人, null, 号);
    await 点不是(一!.撞号id!);
    const 结论二 = await 企业号码查重(prisma, 号, 录入人, null);
    expect(结论二.状态).toBe("重复");
    const 二 = await 号码撞上(录入人, null, 号);
    expect(二!.撞号id).not.toBe(一!.撞号id);
    expect(二!.客户id).not.toBe(一!.客户id);
    await 点不是(二!.撞号id!);
    expect((await 企业号码查重(prisma, 号, 录入人, null)).状态).toBe("首次录入");
    const { 撞的都点过否 } = await import("@/lib/enterprise/repeat-inquiry-v1");
    const { 全公司查号 } = await import("@/lib/enterprise/contact-dedupe");
    expect(await 撞的都点过否(prisma, 录入人, await 全公司查号(prisma, 号.类型, 号.值, 号.键), 号.值)).toBe(true);
    expect(await 建档向导(输入("编的客户戊"))).toMatchObject({ ok: true });
    await 等通知推完();
  });
});
