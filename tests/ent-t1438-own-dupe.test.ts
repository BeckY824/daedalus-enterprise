/**
 * T-1438：老客户在自己名下时，撞号码写明理由也能另建；不能点「是」。数据全是编造的。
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
import { 号码撞上, 分类撞客户 } from "@/lib/enterprise/dupe-ledger";
import { 查号码 } from "@/app/(app)/customers/number-actions";
import { 记撞号确认, 审二次新建 } from "@/lib/enterprise/repeat-inquiry-v1";
import { AI建档查重详 } from "@/lib/enterprise/ai-lead-dedupe";
import { 验号码 } from "@/lib/enterprise/contact-format";

const 号码 = "13900001380";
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
  const 客户 = await prisma.customer.create({ data: { name: "编的客户甲", phone: "", salesOwnerId: 录入人, createdAt: new Date(Date.now() - 400 * 864e5), contacts: { create: { name: "", phone: 号码, isPrimary: true } } } });
  客户id = 客户.id;
  await prisma.project.create({ data: { name: "编的项目甲", customerId: 客户id, ownerId: 录入人, creatorId: 录入人, phase: "线索", node: "潜客培育", bizLine: "内贸", createdAt: new Date(Date.now() - 400 * 864e5), updatedAt: new Date(Date.now() - 400 * 864e5) } });
  mocks.user = { id: 录入人, name: "小乙", role: "SALES", email: "rec1@x.test" };
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });
afterAll(async () => { await prisma.$disconnect(); });



const 验 = () => { const v = 验号码("手机号", 号码); if (!v.ok) throw new Error("号码不合格"); return { 类型: "手机号" as const, 值: v.值, 键: v.键 }; };
const 理由 = "不是同一家，联系人换公司了";
const 交 = (name = "编的新客户") => ({ name, phone: 号码, followStatus: "待跟进", 企业资料: { bizLine: "内贸" }, decisionStatus: "了解中", salesOwnerId: 录入人, channelId: 渠道, 企业号码: { 类型: "手机号", 值: 号码 } }) as never;
const 存 = (name?: string) => 以谁的身份(录入人, () => saveCustomer(交(name)));
const 出卡 = () => 以谁的身份(录入人, () => 号码撞上(录入人, null, 验()));
const 点 = (id: string, 是: boolean, 话?: string) => 以谁的身份(录入人, () => 确认重复咨询(id, 是, 话));
const 新数 = () => prisma.customer.count({ where: { name: "编的新客户" } });
const 老样 = () => prisma.customer.findUnique({ where: { id: 客户id }, include: { pool: true, contacts: true } });

describe("老客户在自己名下（T-1438）", () => {
  it("写明理由：能建，台账一条，老客户不动，新客户按新客户算", async () => {
    const 前 = await 老样();
    const 卡 = await 出卡();
    expect(卡).toMatchObject({ 本人: true });
    expect(await 点(卡!.撞号id!, false, 理由)).toMatchObject({ ok: true });
    expect(await 存()).toMatchObject({ ok: true });
    expect(await 新数()).toBe(1);
    expect(await prisma.entDupeHit.count({ where: { customerId: 客户id } })).toBe(1);
    expect(await 老样()).toEqual(前);
    const 新 = await prisma.customer.findFirst({ where: { name: "编的新客户" }, include: { followUps: true } });
    expect(新?.salesOwnerId).toBe(录入人);
    expect(新?.followUps).toHaveLength(0);
    await 等通知推完();
  });
  it("查号码：出本人卡，不给自己和上级发撞号预警", async () => {
    const r = await 以谁的身份(录入人, () => 查号码("手机号", 号码));
    expect(r).toMatchObject({ ok: true, 状态: "我的通讯录已有", 挂靠: { 本人: true, 客户id } });
    for (let i = 0; i < 6; i++) await 出卡();
    await 等通知推完();
    expect(await prisma.entNotice.count({ where: { userId: { in: [录入人, "mgr1"] } } })).toBe(0);
  });
  it("没过卡直接保存：照旧写进自己名下的项目，不建新客户", async () => {
    expect(await 存()).toMatchObject({ ok: false, 同号协同: true });
    expect(await 新数()).toBe(0);
    await 等通知推完();
  });
  it("没写理由：不放行", async () => {
    const 卡 = await 出卡();
    expect(await 点(卡!.撞号id!, false, "  ")).toMatchObject({ ok: false });
    expect(await 存()).not.toMatchObject({ ok: true });
    expect(await 新数()).toBe(0);
  });
  it("点「是」服务端拒收，客户不进公海", async () => {
    const 卡 = await 出卡();
    expect(await 点(卡!.撞号id!, true)).toMatchObject({ ok: false });
    expect(await 记撞号确认(卡!.撞号id!, 录入人, true)).toMatchObject({ ok: false });
    expect((await 老样())?.pool).toBeNull();
  });
  it("老客户在公海：照旧不出卡、不能另建", async () => {
    await prisma.customerPool.create({ data: { customerId: 客户id, reason: "手动" } });
    expect(await 出卡()).toBeNull();
    expect(await 存()).not.toMatchObject({ ok: true });
    expect(await 新数()).toBe(0);
  });
  it("同时撞上自己的和公海的：照公海拦", async () => {
    const 卡 = await 出卡();
    expect(await 点(卡!.撞号id!, false, 理由)).toMatchObject({ ok: true });
    const 海 = await prisma.customer.create({ data: { name: "编的公海客户", phone: 号码, salesOwnerId: 负责人 } });
    await prisma.customerPool.create({ data: { customerId: 海.id, reason: "手动" } });
    expect((await 分类撞客户(prisma, 录入人, [客户id, 海.id])).绕不过).toEqual([海.id]);
    expect(await 存()).not.toMatchObject({ ok: true });
    expect(await 新数()).toBe(0);
  });
  it("停用同事名下：照旧出同事的卡（不带本人），写理由能建", async () => {
    await prisma.customer.update({ where: { id: 客户id }, data: { salesOwnerId: 负责人 } });
    await prisma.project.updateMany({ data: { ownerId: 负责人 } });
    await prisma.user.update({ where: { id: 负责人 }, data: { active: false } });
    忘掉企业版范围();
    const 卡 = await 出卡();
    expect(卡?.撞号id).toBeTruthy();
    expect(卡?.本人).toBeUndefined();
    expect(await 点(卡!.撞号id!, false, 理由)).toMatchObject({ ok: true });
    expect(await 存()).toMatchObject({ ok: true });
  });
  it("连点两下、回包丢了再点：只建一位", async () => {
    const 卡 = await 出卡();
    await 点(卡!.撞号id!, false, 理由);
    await Promise.all([存().catch(() => null), 存().catch(() => null)]);
    await 存();
    expect(await 新数()).toBe(1);
    await 等通知推完();
  });
  it("名字和号码都一样（真是同一家）：照旧按同名拦", async () => {
    const 卡 = await 出卡();
    await 点(卡!.撞号id!, false, 理由);
    expect(await 存("编的客户甲")).not.toMatchObject({ ok: true });
    expect(await prisma.customer.count({ where: { name: "编的客户甲" } })).toBe(1);
  });
});

describe("写过理由后再查号（T-1438）", () => {
  const 查 = async () => { const { 向导查号码 } = await import("@/app/(app)/customers/number-actions"); return 以谁的身份(录入人, () => 向导查号码("手机号", 号码)); };
  it("没建成过：24 小时内再查同号直接放行，能另建", async () => {
    const 卡 = await 出卡();
    await 点(卡!.撞号id!, false, 理由);
    expect(await 查()).toMatchObject({ ok: true, 状态: "首次录入" });
    expect(await 存()).toMatchObject({ ok: true });
    expect(await 新数()).toBe(1);
    await 等通知推完();
  });

  it("建成过一位再来：给新那位的卡、要重新写理由（走 30 天内第二次）", async () => {
    const 卡 = await 出卡();
    await 点(卡!.撞号id!, false, 理由);
    expect(await 存()).toMatchObject({ ok: true });
    const r = await 查();
    const 露 = r.ok ? r.挂靠 : null;
    expect(露?.本人).toBe(true);
    expect(露?.客户id).not.toBe(客户id);
    expect(露?.重复咨询已选).toBeUndefined();
    await 等通知推完();
  });
});

describe("30 天内同号第二次另建（T-1438）", () => {
  it("照旧转上级，不直接建第二位", async () => {
    const 卡 = await 出卡();
    await 点(卡!.撞号id!, false, 理由);
    expect(await 存()).toMatchObject({ ok: true });
    for (let i = 0; i < 2; i++) {
      const 下 = await 出卡();
      if (下?.撞号id && !下.重复咨询已选) await 点(下.撞号id, false, 理由);
    }
    expect(await 存("编的第三家")).not.toMatchObject({ ok: true });
    expect(await prisma.customer.count({ where: { name: "编的第三家" } })).toBe(0);
    expect(await prisma.entRepeatCreateGate.count({ where: { userId: 录入人 } })).toBe(1);
    await 等通知推完();
  });
});

describe("AI 卡（首页粘贴、飞书）撞到本人名下（T-1438）", () => {
  const 查 = () => 以谁的身份(录入人, () => AI建档查重详([验()], mocks.user!, { 入口: "AI建档", 来源: "展会", 内容: "编的询价内容" }));
  it("没点过带本人卡；点「不是」写理由后放行", async () => {
    // 没过卡时这次内容照旧写进自己名下的项目（协同走了不带卡）；不带内容查才出卡
    const 一 = await 以谁的身份(录入人, () => AI建档查重详([验()], mocks.user!));
    expect(一).toMatchObject({ 挂靠: { 本人: true } });
    expect(await 点(一!.挂靠!.撞号id!, false, 理由)).toMatchObject({ ok: true });
    expect(await 查()).toBeNull();
    await 等通知推完();
  });
});

const 改归同事 = async () => {
  await prisma.customer.update({ where: { id: 客户id }, data: { salesOwnerId: 负责人 } });
  await prisma.project.updateMany({ data: { ownerId: 负责人 } });
};
const 点掉卡 = async () => {
  for (let i = 0; i < 4; i++) {
    const 卡 = await 出卡();
    if (!卡?.撞号id || 卡.重复咨询已选) return;
    expect(await 点(卡.撞号id, false, 理由)).toMatchObject({ ok: true });
  }
};

describe.each([["本人名下", async () => {}], ["同事名下", 改归同事]] as const)("批准只管批准那刻已有的客户（E-876）：老客户在%s", (_, 摆) => {
  it("批准后建成第二位，换个名字再交不成", async () => {
    await 摆();
    await 点掉卡();
    expect(await 存("编的第一家")).toMatchObject({ ok: true });
    await 点掉卡();
    expect(await 存("编的第二家")).not.toMatchObject({ ok: true });
    const 申 = await prisma.entRepeatCreateGate.findFirstOrThrow({ where: { userId: 录入人, status: "待审批" } });
    expect(await 以谁的身份("mgr1", () => 审二次新建({ id: "mgr1" }, 申.id, true))).toEqual({ ok: true });
    expect(await 存("编的第二家")).toMatchObject({ ok: true });
    expect(await 存("编的第三家")).not.toMatchObject({ ok: true });
    await 点掉卡();
    expect(await 存("编的第三家")).not.toMatchObject({ ok: true });
    expect(await prisma.customer.count({ where: { name: "编的第三家" } })).toBe(0);
    expect(await prisma.entRepeatCreateGate.count({ where: { userId: 录入人, status: "待审批" } })).toBe(1);
    await 等通知推完();
  });
});

describe.each([["一位本人加一位同事", () => 负责人], ["两位本人", () => 录入人]] as const)("同号撞上%s（T-1438）", (_, 主) => {
  it("写一次理由后保存：不往老客户写沟通，出下一位的卡；都写完能建成", async () => {
    const 早 = new Date(Date.now() - 400 * 864e5);
    const 乙 = await prisma.customer.create({ data: { name: "编的客户乙", phone: "", salesOwnerId: 主(), createdAt: 早, contacts: { create: { name: "", phone: 号码, isPrimary: true } } } });
    await prisma.project.create({ data: { name: "编的项目乙", customerId: 乙.id, ownerId: 主(), creatorId: 主(), phase: "线索", node: "潜客培育", bizLine: "内贸", createdAt: 早, updatedAt: 早 } });
    const 一 = await 出卡();
    expect(await 点(一!.撞号id!, false, 理由)).toMatchObject({ ok: true });
    const 前 = await prisma.followUp.count();
    const r = await 存();
    expect(r).not.toMatchObject({ ok: true });
    expect(r).not.toMatchObject({ 同号协同: true });
    expect(await prisma.followUp.count()).toBe(前);
    const 二 = await 出卡();
    expect(二?.客户id).toBe(一!.客户id === 客户id ? 乙.id : 客户id);
    expect(二?.重复咨询已选).toBeUndefined();
    expect(await 点(二!.撞号id!, false, 理由)).toMatchObject({ ok: true });
    expect(await 存()).toMatchObject({ ok: true });
    await 等通知推完();
  });
});

const 查AI = () => 以谁的身份(录入人, () => AI建档查重详([验()], mocks.user!, { 入口: "AI建档", 来源: "展会", 内容: "编的询价内容" }));

describe.each([["本人名下", async () => {}], ["同事名下", 改归同事]] as const)("理由满 24 小时后才获批（T-1438）：老客户在%s", (_, 摆) => {
  afterEach(() => { vi.useRealTimers(); });
  // 写理由、建第一位、提第二次申请，25 小时后才批准
  async function 迟批() {
    await 摆();
    await 点掉卡();
    expect(await 存("编的第一家")).toMatchObject({ ok: true });
    await 点掉卡();
    expect(await 存("编的第二家")).not.toMatchObject({ ok: true });
    const 申 = await prisma.entRepeatCreateGate.findFirstOrThrow({ where: { userId: 录入人, status: "待审批" } });
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 25 * 3600_000 });
    expect(await 以谁的身份("mgr1", () => 审二次新建({ id: "mgr1" }, 申.id, true))).toEqual({ ok: true });
    return { 沟通: await prisma.followUp.count({ where: { customerId: 客户id } }), 待办: await prisma.task.count({ where: { ownerId: 负责人 } }) };
  }
  async function 核(前: { 沟通: number; 待办: number }) {
    expect(await prisma.followUp.count({ where: { customerId: 客户id } })).toBe(前.沟通);
    expect(await prisma.task.count({ where: { ownerId: 负责人 } })).toBe(前.待办);
    expect(await prisma.customer.count({ where: { name: "编的第二家" } })).toBe(1);
    expect(await 存("编的第三家")).not.toMatchObject({ ok: true });
    await 等通知推完();
  }
  it("直接保存就能建成", async () => {
    const 前 = await 迟批();
    expect(await 存("编的第二家")).toMatchObject({ ok: true });
    await 核(前);
  });
  it("走 AI 查重放行，再保存建成", async () => {
    const 前 = await 迟批();
    expect(await 查AI()).toBeNull();
    expect(await 存("编的第二家")).toMatchObject({ ok: true });
    await 核(前);
  });
});

describe.each([["一位本人加一位同事", () => 负责人], ["两位同事", () => 负责人]] as const)("网页点过一位再走 AI：%s（T-1438）", (名, 主) => {
  it("AI 跳过点过的出下一位的卡；都点过放行", async () => {
    if (名 === "两位同事") await 改归同事();
    const 早 = new Date(Date.now() - 400 * 864e5);
    const 乙 = await prisma.customer.create({ data: { name: "编的客户乙", phone: "", salesOwnerId: 主(), createdAt: 早, contacts: { create: { name: "", phone: 号码, isPrimary: true } } } });
    await prisma.project.create({ data: { name: "编的项目乙", customerId: 乙.id, ownerId: 主(), creatorId: 主(), phase: "线索", node: "潜客培育", bizLine: "内贸", createdAt: 早, updatedAt: 早 } });
    const 一 = await 出卡();
    expect(await 点(一!.撞号id!, false, 理由)).toMatchObject({ ok: true });
    const 二 = await 查AI();
    // 同事的客户不给客户 id（露出里是 null），按台账行认是哪一位
    const 首 = await prisma.entDupeHit.findUniqueOrThrow({ where: { id: 一!.撞号id! } });
    const 次 = await prisma.entDupeHit.findUniqueOrThrow({ where: { id: 二!.挂靠!.撞号id! } });
    expect(次.customerId).toBe(首.customerId === 客户id ? 乙.id : 客户id);
    expect(await 点(二!.挂靠!.撞号id!, false, 理由)).toMatchObject({ ok: true });
    expect(await 查AI()).toBeNull();
    await 等通知推完();
  });
});
