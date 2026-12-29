/**
 * 新建客户表单：号码撞同事客户，确认卡点「不是」+ 理由后点保存应成功（不再弹第二张已选过的卡）。数据全是编造的。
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
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { saveCustomer } from "@/app/(app)/customers/actions";
import { 确认重复咨询 } from "@/app/(app)/customers/number-actions";
import { 号码撞上 } from "@/lib/enterprise/dupe-ledger";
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



describe("新建客户保存：点过「不是」后不再被事务内同号检查拦回", () => {
  it("同事客户电话格带同号（老数据）：点不是后 saveCustomer 建成，不再出第二张卡", async () => {
    await prisma.customer.update({ where: { id: 客户id }, data: { phone: 号码 } });
    const 交 = { name: "编的新客户", phone: 号码, followStatus: "待跟进", 企业资料: { bizLine: "内贸" }, decisionStatus: "了解中", salesOwnerId: 录入人, channelId: 渠道, 企业号码: { 类型: "手机号", 值: 号码 } } as never;
    const 验 = 验号码("手机号", 号码);
    if (!验.ok) throw new Error("号码不合格");
    const 卡 = await 号码撞上(录入人, null, { 类型: "手机号" as const, 值: 验.值, 键: 验.键 });
    expect(卡?.撞号id).toBeTruthy();
    expect(await 确认重复咨询(卡!.撞号id!, false, "不是同一家，只是同号")).toMatchObject({ ok: true });
    const 二 = await saveCustomer(交);
    expect(二).toMatchObject({ ok: true });
    expect(await prisma.customer.count({ where: { name: "编的新客户" } })).toBe(1);
    await 等通知推完();
  });
  it("点过的只放行点过的那位：另一位同事客户只在电话格带同号、没点过 → 仍拦", async () => {
    const 乙 = await prisma.customer.create({ data: { name: "编的客户乙", phone: 号码, salesOwnerId: 负责人 } });
    const 交 = { name: "编的新客户", phone: 号码, followStatus: "待跟进", 企业资料: { bizLine: "内贸" }, decisionStatus: "了解中", salesOwnerId: 录入人, channelId: 渠道, 企业号码: { 类型: "手机号", 值: 号码 } } as never;
    const 验 = 验号码("手机号", 号码);
    if (!验.ok) throw new Error("号码不合格");
    const 卡 = await 号码撞上(录入人, null, { 类型: "手机号" as const, 值: 验.值, 键: 验.键 });
    expect(await 确认重复咨询(卡!.撞号id!, false, "不是同一家，只是同号")).toMatchObject({ ok: true });
    const r = await saveCustomer(交);
    expect(r).not.toMatchObject({ ok: true });
    expect(await prisma.customer.count({ where: { name: "编的新客户" } })).toBe(0);
    expect(乙.id).toBeTruthy();
  });
  // 以录入人的身份存：撞到看不到的同事客户才带确认卡
  const 保存 = (x: never) => 以谁的身份(录入人, () => saveCustomer(x));
  const 交新 = () => ({ name: "编的新客户", phone: 号码, followStatus: "待跟进", 企业资料: { bizLine: "内贸" }, decisionStatus: "了解中", salesOwnerId: 录入人, channelId: 渠道, 企业号码: { 类型: "手机号", 值: 号码 } }) as never;
  // 乙的负责人在别的业务线、别的上级下：录入人看不到乙，撞到时才带确认卡（同组 / 看得到的只出一句话、没有卡）
  const 建乙 = async () => {
    const 他 = await prisma.user.create({ data: { id: "own2", email: "own2@x.test", name: "小丙", title: "", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: 他.id, bizRole: "sales", line: "外贸" } });
    忘掉企业版范围();
    return prisma.customer.create({ data: { name: "编的客户乙", phone: 号码, salesOwnerId: 他.id } });
  };
  const 点不是 = async (id: string) => expect(await 确认重复咨询(id, false, "不是同一家，只是同号")).toMatchObject({ ok: true });
  it("乙只在电话格带号：保存被拦出乙的卡，对乙点「不是」后再保存 → 建成 1 条", async () => {
    await 建乙();
    await prisma.customer.update({ where: { id: 客户id }, data: { salesOwnerId: 负责人, contacts: { updateMany: { where: {}, data: { phone: "13900139000" } } } } });
    const 一 = await 保存(交新());
    expect(一).toMatchObject({ ok: false, 撞号: { 撞: { 负责人: { 姓名: "小丙" } } } });
    await 点不是((一 as { 撞号: { 撞: { 撞号id: string } } }).撞号.撞.撞号id);
    expect(await 保存(交新())).toMatchObject({ ok: true });
    expect(await prisma.customer.count({ where: { name: "编的新客户" } })).toBe(1);
    await 等通知推完();
  });
  it("甲（联系人带号）点过、乙没点 → 拦乙；两个都点过 → 建成", async () => {
    await 建乙();
    const 验 = 验号码("手机号", 号码);
    if (!验.ok) throw new Error("号码不合格");
    const 卡 = await 号码撞上(录入人, null, { 类型: "手机号" as const, 值: 验.值, 键: 验.键 });
    await 点不是(卡!.撞号id!);
    const 一 = await 保存(交新());
    expect(一).toMatchObject({ ok: false, 撞号: { 撞: { 负责人: { 姓名: "小丙" } } } });
    await 点不是((一 as { 撞号: { 撞: { 撞号id: string } } }).撞号.撞.撞号id);
    expect(await 保存(交新())).toMatchObject({ ok: true });
    expect(await prisma.customer.count({ where: { name: "编的新客户" } })).toBe(1);
    await 等通知推完();
  });
  it("甲、乙电话格都带号：对甲点「不是」后再保存 → 拦出乙的卡（不是甲）；对乙点后建成 1 条", async () => {
    const 乙 = await 建乙();
    // 甲也只在电话格带号、挪到别线：去掉项目（有项目会走同号协同推送）、负责人改外贸线，录入人看不到才带卡
    await prisma.project.deleteMany({ where: { customerId: 客户id } });
    await prisma.customer.update({ where: { id: 客户id }, data: { phone: 号码, contacts: { deleteMany: {} } } });
    await prisma.entMember.update({ where: { userId: 负责人 }, data: { line: "外贸" } });
    忘掉企业版范围();
    const 一 = await 保存(交新());
    expect(一).toMatchObject({ ok: false });
    const 一id = (一 as { 撞号: { 撞: { 撞号id: string } } }).撞号.撞.撞号id;
    await 点不是(一id);
    const 二 = await 保存(交新());
    expect(二).toMatchObject({ ok: false });
    const 二id = (二 as { 撞号: { 撞: { 撞号id: string } } }).撞号.撞.撞号id;
    expect(二id).not.toBe(一id);
    // 撞号id 是命中台账的 id：两张卡对应的客户是甲、乙各一位
    const 命中 = await prisma.entDupeHit.findMany({ where: { id: { in: [一id, 二id] } }, select: { customerId: true } });
    expect(new Set(命中.map((h) => h.customerId))).toEqual(new Set([客户id, 乙.id]));
    await 点不是(二id);
    expect(await 保存(交新())).toMatchObject({ ok: true });
    expect(await prisma.customer.count({ where: { name: "编的新客户" } })).toBe(1);
    await 等通知推完();
  });
  it("已批准二次新建：整号放行建成（含只在电话格带号的同事客户）", async () => {
    const 乙 = await 建乙(); // 批准要晚于乙建档：批准只管批准时已有的客户（T-1438）
    await prisma.entRepeatCreateGate.create({ data: { numberValue: 号码, userId: 录入人, payload: "{}", prevAt: 乙.createdAt, approverId: null, status: "已批准", decidedAt: new Date(乙.createdAt.getTime() + 1) } });
    expect(await 保存(交新())).toMatchObject({ ok: true });
    expect(await prisma.customer.count({ where: { name: "编的新客户" } })).toBe(1);
    await 等通知推完();
  });
  it("批准之后同事才建的客户：旧批准不管它，照样拦下", async () => {
    const 乙 = await 建乙();
    await prisma.entRepeatCreateGate.create({ data: { numberValue: 号码, userId: 录入人, payload: "{}", prevAt: 乙.createdAt, approverId: null, status: "已批准", decidedAt: new Date(乙.createdAt.getTime() - 1) } });
    expect(await 保存(交新())).toMatchObject({ ok: false });
    expect(await prisma.customer.count({ where: { name: "编的新客户" } })).toBe(0);
    await 等通知推完();
  });
});
