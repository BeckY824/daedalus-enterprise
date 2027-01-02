/**
 * 换公司带联系人（T-1335 第一段）：核换公司 —— 老客户归我、不在公海、我能改，联系人还在它名下且带这个号。号码全是编造的
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  核后: null as null | (() => Promise<unknown>),
  user: { id: "", name: "甲", email: "a@x", role: "SALES", title: "", avatar: null } as { id: string; name: string; email: string; role: string; title: string; avatar: null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => mocks.user, requireUser: async () => mocks.user }));

vi.mock("@/lib/enterprise/change-company", async (原样) => {
  const 真 = await 原样<typeof import("@/lib/enterprise/change-company")>();
  return { ...真, 核换公司: async (...a: Parameters<typeof 真.核换公司>) => { const r = await 真.核换公司(...a); await mocks.核后?.(); return r; } };
});

import { 建档向导, 建档只建客户, type 建档向导输入, type 只建客户输入 } from "@/actions/project-create-actions";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 核换公司 } from "@/lib/enterprise/change-company";
import { 剩下的稿, 还原换带 } from "@/app/(app)/projects/new/wizard-t1214";
import { 补内贸线 } from "./helpers/seed-line";

const 此刻 = new Date(1_700_020_000_000);
const 号 = "13800000001";
const 另号 = "13800000002";
let 我: string, 别人: string, A: string;

const 核 = (交的: Parameters<typeof 核换公司>[2] = { phone: 号 }, id = A) => 核换公司(mocks.user, id, 交的);
const 客户 = async (salesOwnerId: string, phone = "") => (await prisma.customer.create({ data: { name: `客户${phone}${salesOwnerId.slice(-4)}`, phone, salesOwnerId } })).id;
const 人 = async (customerId: string, name: string, 补: { phone?: string; isPrimary?: boolean } = {}) =>
  (await prisma.contact.create({ data: { customerId, name, ...补 } })).id;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: 此刻 });
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  const 造 = async (email: string) => {
    const id = (await prisma.user.create({ data: { email, name: email, title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole: "sales" } });
    return id;
  };
  我 = await 造("cc-a");
  别人 = await 造("cc-b");
  await 补内贸线();
  mocks.user = { ...mocks.user, id: 我, name: 我 };
  A = await 客户(我);
});
afterEach(() => { mocks.核后 = null; vi.useRealTimers(); vi.unstubAllEnvs(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("核换公司", () => {
  it("过：回老客户和带这个号的联系人，主要联系人优先", async () => {
    await 人(A, "先建的", { phone: 号 });
    const 主 = await 人(A, "主要的", { phone: 号, isPrimary: true });
    expect(await 核()).toMatchObject({ ok: true, 原: { id: A }, 号: { 类型: "手机号", 值: 号 }, 联系人: { id: 主, name: "主要的" } });
  });

  it("号只记在号码几行里的联系人也认；企业号码优先于联系人电话", async () => {
    const id = await 人(A, "张三", { phone: 另号 });
    const 第二位 = await 人(A, "李四");
    await prisma.contactMethod.create({ data: { customerId: A, contactId: 第二位, kind: "phone", value: 号, numberKey: 号, formatStatus: "ok" } });
    expect(await 核({ 企业号码: { 类型: "手机号", 值: 号 }, phone: 另号 })).toMatchObject({ ok: true, 联系人: { id: 第二位 } });
    expect(await 核({ phone: 另号 })).toMatchObject({ ok: true, 联系人: { id } });
  });

  it("不是企业版、号码格式不对：拒", async () => {
    await 人(A, "张三", { phone: 号 });
    expect(await 核({ phone: "123" })).toMatchObject({ ok: false });
    vi.stubEnv("CRM_ENTERPRISE", "0");
    expect(await 核()).toMatchObject({ ok: false });
  });

  it("老客户不归我、在公海、我不能改：拒", async () => {
    const 他的 = await 客户(别人);
    await 人(他的, "张三", { phone: 号 });
    expect(await 核({ phone: 号 }, 他的)).toMatchObject({ ok: false, error: expect.stringMatching(/自己名下/) });
    await 人(A, "李四", { phone: 另号 });
    await prisma.customerPool.create({ data: { customerId: A, reason: "测试" } });
    expect(await 核({ phone: 另号 })).toMatchObject({ ok: false, error: expect.stringMatching(/自己名下/) });
    await prisma.customerPool.deleteMany({});
    await prisma.entMember.deleteMany({ where: { userId: 我 } });
    invalidateSettingsCache();
    const r = await 核({ phone: 另号 });
    expect(r).toMatchObject({ ok: false });
    expect(r).not.toMatchObject({ error: expect.stringMatching(/自己名下|联系人/) });
  });

  it("号码只记在客户本身、没有对应联系人", async () => {
    await prisma.customer.update({ where: { id: A }, data: { phone: 号 } });
    await 人(A, "张三");
    expect(await 核()).toMatchObject({ ok: false, error: expect.stringMatching(/只记在客户本身/) });
  });

  it("联系人已不在这家名下（含删掉的）", async () => {
    const id = await 人(A, "张三", { phone: 号 });
    await prisma.contact.update({ where: { id }, data: { customerId: await 客户(我, 另号) } });
    const 话 = { ok: false, error: expect.stringMatching(/已不在这家名下/) };
    expect(await 核()).toMatchObject(话);
    await prisma.contact.update({ where: { id }, data: { customerId: A, deletedAt: 此刻 } });
    expect(await 核()).toMatchObject(话);
  });

  it("号码还撞到别人的客户：拒", async () => {
    await 人(A, "张三", { phone: 号 });
    await 人(await 客户(别人), "王五", { phone: 号 });
    const r = await 核();
    expect(r).toMatchObject({ ok: false });
    expect(r).not.toMatchObject({ error: expect.stringMatching(/客户本身|名下/) });
  });

  it("撞到的别人客户本人点过「不是」：不再拦", async () => {
    await 人(A, "张三", { phone: 号 });
    const 他的 = await 客户(别人);
    await 人(他的, "王五", { phone: 号 });
    await prisma.entDupeHit.create({ data: { userId: 我, customerId: 他的, keyType: "手机号", keyValue: 号, entry: "手工建档", action: "拦截", repeatChoice: "填理由新建", createdAt: 此刻 } });
    expect(await 核()).toMatchObject({ ok: true });
  });

  it("同号客户负责人是我、已在公海：拦，话同撞公海客户", async () => {
    await 人(A, "张三", { phone: 号 });
    const 公 = await 客户(我, 另号);
    await 人(公, "王五", { phone: 号 });
    await prisma.customerPool.create({ data: { customerId: 公, reason: "测试" } });
    expect(await 核()).toMatchObject({ ok: false, error: expect.stringMatching(/公海/) });
  });

  it("同事的客户点过「不是」、之后进了公海：拦", async () => {
    await 人(A, "张三", { phone: 号 });
    const 他的 = await 客户(别人);
    await 人(他的, "王五", { phone: 号 });
    await prisma.entDupeHit.create({ data: { userId: 我, customerId: 他的, keyType: "手机号", keyValue: 号, entry: "手工建档", action: "拦截", repeatChoice: "填理由新建", createdAt: 此刻 } });
    await prisma.customerPool.create({ data: { customerId: 他的, reason: "测试" } });
    expect(await 核()).toMatchObject({ ok: false, error: expect.stringMatching(/公海/) });
  });

  it("同号客户在我名下、不在公海：不因它拦", async () => {
    await 人(A, "张三", { phone: 号 });
    await 人(await 客户(我, 另号), "王五", { phone: 号 });
    expect(await 核()).toMatchObject({ ok: true });
  });
});


function 输入(补: Partial<只建客户输入> = {}, 名 = "新东家"): 只建客户输入 {
  return {
    客户: {
      name: 名, phone: 号, school: null, grade: null, major: null,
      followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null,
      salesOwnerId: 我, channelId: null, referrerCustomerId: null, touchpoint: "公司资源",
      企业资料: { bizLine: "内贸" },
      企业号码: { 类型: "手机号", 值: 号 },
    },
    联系人: { name: "张三", position: "总监", phone: 号 },
    跟进: { type: "PHONE", content: "换了东家，约下周再聊一次需求", occurredAt: 此刻.toISOString() },
    换公司: { 原客户id: A },
    ...补,
  };
}

describe("只建客户带换公司", () => {
  let 人id: string, 旧跟进: string;
  beforeEach(async () => {
    人id = await 人(A, "张三", { phone: 号, isPrimary: true });
    await prisma.contactCustomer.create({ data: { contactId: 人id, customerId: A } });
    await prisma.contactMethod.create({ data: { customerId: A, contactId: 人id, kind: "phone", value: 号, numberKey: 号, formatStatus: "ok" } });
    旧跟进 = (await prisma.followUp.create({ data: { type: "沟通", method: "电话", content: "旧的一条", title: "", status: "已完成", occurredAt: 此刻, customerId: A, contactId: 人id, ownerId: 我 } })).id;
  });

  const 没动 = async (客户数 = 1) => {
    expect(await prisma.customer.count()).toBe(客户数);
    expect(await prisma.contact.count()).toBe(1);
    expect(await prisma.contact.findUnique({ where: { id: 人id } })).toMatchObject({ customerId: A });
    expect(await prisma.followUp.count()).toBe(1);
  };

  it("建出新客户，原联系人换过去当主要联系人、号码跟过去；老客户留关联、旧跟进不动", async () => {
    const r = await 建档只建客户(输入());
    expect(r).toMatchObject({ ok: true, contactId: 人id });
    const B = (r as { customerId: string }).customerId;
    expect(await prisma.contact.count()).toBe(1);
    expect(await prisma.contact.findUnique({ where: { id: 人id } })).toMatchObject({ customerId: B, isPrimary: true, position: "总监", phone: 号 });
    expect((await prisma.contactMethod.findMany({ where: { numberKey: 号 } })).map((m) => [m.customerId, m.contactId])).toEqual([[B, 人id]]);
    expect((await prisma.contactCustomer.findMany({ where: { contactId: 人id } })).map((g) => g.customerId).sort()).toEqual([A, B].sort());
    expect(await prisma.followUp.findUnique({ where: { id: 旧跟进 } })).toMatchObject({ customerId: A, contactId: 人id });
    expect(await prisma.followUp.findFirst({ where: { customerId: B } })).toMatchObject({ contactId: 人id });
    expect(await prisma.customerCreator.count({ where: { customerId: B } })).toBe(1);
    expect(await prisma.customer.findUnique({ where: { id: B } })).toMatchObject({ phone: "" });
  });

  it("交的号码几行里有同一个号：不撞号，已有的同类同号不重复记，没有的那类记上", async () => {
    const r = await 建档只建客户(输入({ 联系人: { name: "张三", phone: 号, 号码们: [{ kind: "phone", value: 号 }, { kind: "wechat", value: 号 }] } }));
    expect(r).toMatchObject({ ok: true });
    const 行 = await prisma.contactMethod.findMany({ where: { contactId: 人id } });
    expect(行.filter((m) => m.kind === "phone")).toHaveLength(1);
    expect(行.filter((m) => m.kind === "wechat")).toHaveLength(1);
  });

  it("联系人原来填着的不覆盖，空着的补上", async () => {
    await prisma.contact.update({ where: { id: 人id }, data: { wechat: "old_wx_001" } });
    expect(await 建档只建客户(输入({ 联系人: { name: "张三", phone: 号, wechat: "new_wx_002", email: "zs@example.com" } }))).toMatchObject({ ok: true });
    expect(await prisma.contact.findUnique({ where: { id: 人id } })).toMatchObject({ wechat: "old_wx_001", email: "zs@example.com" });
  });

  it("填了新姓名就写进联系人，操作记录写新名、多记一格原名；没改名的不记", async () => {
    const r = await 建档只建客户(输入({ 联系人: { name: "张小三", phone: 号 } }));
    expect(r).toMatchObject({ ok: true, contactId: 人id });
    expect(await prisma.contact.findUnique({ where: { id: 人id } })).toMatchObject({ name: "张小三" });
    const 记 = await prisma.auditLog.findFirstOrThrow({ where: { action: "create", entity: "Customer", entityId: (r as { customerId: string }).customerId, summary: { contains: "连同主要联系人" } } });
    expect(记.summary).toContain("连同主要联系人「张小三」");
    expect(JSON.parse(记.detail!)).toMatchObject({ 联系人: "张小三", 联系人原名: "张三" });
  });

  it("建档向导带换公司改了名：操作记录同样写新名和原名", async () => {
    const r = await 建档向导(向导入({ 联系人: { name: "张小三", phone: 号 } }));
    expect(r, r.ok ? "" : r.error).toMatchObject({ ok: true });
    expect(await prisma.contact.findUnique({ where: { id: 人id } })).toMatchObject({ name: "张小三" });
    const 记 = await prisma.auditLog.findFirstOrThrow({ where: { action: "create", entity: "Project", summary: { contains: "连同主要联系人" } } });
    expect(记.summary).toContain("连同主要联系人「张小三」");
    expect(JSON.parse(记.detail!)).toMatchObject({ 联系人: "张小三", 联系人原名: "张三" });
  });

  it("姓名一样：名字不动，操作记录不记原名", async () => {
    const r = await 建档只建客户(输入({ 联系人: { name: "张三", phone: 号 } }));
    expect(r).toMatchObject({ ok: true });
    expect(await prisma.contact.findUnique({ where: { id: 人id } })).toMatchObject({ name: "张三" });
    const 记 = await prisma.auditLog.findFirstOrThrow({ where: { action: "create", entity: "Customer", summary: { contains: "连同主要联系人" } } });
    expect(JSON.parse(记.detail!)).not.toHaveProperty("联系人原名");
  });

  it("姓名没填：名字不动", async () => {
    const r = await 建档只建客户(输入({ 联系人: { name: "", phone: 号 } }));
    expect(r, r.ok ? "" : r.error).toMatchObject({ ok: true, contactId: 人id });
    expect(await prisma.contact.findUnique({ where: { id: 人id } })).toMatchObject({ name: "张三" });
  });

  it("核不过：回核对的话，什么都不建", async () => {
    await prisma.customer.update({ where: { id: A }, data: { salesOwnerId: 别人 } });
    expect(await 建档只建客户(输入())).toMatchObject({ ok: false, error: expect.stringMatching(/自己名下/) });
    await 没动();
  });

  it("写的时候老客户已转走：整笔回滚，新客户不留", async () => {
    mocks.核后 = () => prisma.customer.update({ where: { id: A }, data: { salesOwnerId: 别人 } });
    expect(await 建档只建客户(输入())).toMatchObject({ ok: false, error: expect.stringMatching(/刚有变动/) });
    await 没动();
  });

  it("写的时候老客户已进公海：整笔回滚", async () => {
    mocks.核后 = () => prisma.customerPool.create({ data: { customerId: A, reason: "测试" } });
    expect(await 建档只建客户(输入())).toMatchObject({ ok: false, error: expect.stringMatching(/刚有变动/) });
    await 没动();
  });

  it("连点两次（两次都过了核对才写）：只成一个，另一个整笔回滚", async () => {
    let 到 = 0, 放!: () => void;
    const 齐 = new Promise<void>((ok) => { 放 = ok; });
    mocks.核后 = () => { if (++到 === 2) 放(); return 齐; };
    const 们 = await Promise.all([建档只建客户(输入()), 建档只建客户(输入({}, "另一家东家"))]);
    expect(们.filter((r) => r.ok)).toHaveLength(1);
    expect(们.find((r) => !r.ok)).toMatchObject({ error: expect.stringMatching(/刚有变动/) });
    expect(await prisma.customer.count()).toBe(2);
    expect(await prisma.contact.count()).toBe(1);
    expect(await prisma.followUp.count()).toBe(2);
  });

  it("没带换公司：照旧按撞号拦，联系人不动", async () => {
    // 现有行为：撞到在跟的客户走同号再次录入，内容记进老客户，不建
    expect(await 建档只建客户(输入({ 换公司: undefined }))).toMatchObject({ ok: false, 同号协同: true });
    expect(await prisma.customer.count()).toBe(1);
    expect(await prisma.contact.findUnique({ where: { id: 人id } })).toMatchObject({ customerId: A });
    expect(await prisma.followUp.count()).toBe(2);
  });

  it("TA 身上的微信、邮箱、第二个手机一起跟过去，不算撞号", async () => {
    await prisma.contact.update({ where: { id: 人id }, data: { wechat: "old_wx_001", email: "zs@example.com" } });
    await prisma.contactMethod.create({ data: { customerId: A, contactId: 人id, kind: "phone", value: 另号, numberKey: 另号, formatStatus: "ok" } });
    const r = await 建档只建客户(输入({ 联系人: { name: "张三", phone: 号, wechat: "old_wx_001", email: "zs@example.com", 号码们: [{ kind: "phone", value: 另号 }] } }));
    expect(r).toMatchObject({ ok: true, contactId: 人id });
    expect(await prisma.contactMethod.count({ where: { contactId: 人id, numberKey: 另号 } })).toBe(1);
  });

  it("第二个手机还记在别人的客户上：照旧拦，什么都不建", async () => {
    await prisma.contactMethod.create({ data: { customerId: A, contactId: 人id, kind: "phone", value: 另号, numberKey: 另号, formatStatus: "ok" } });
    const 别家 = await 客户(别人);
    await prisma.contact.create({ data: { customerId: 别家, name: "李四", phone: 另号 } });
    const r = await 建档只建客户(输入({ 联系人: { name: "张三", phone: 号, 号码们: [{ kind: "phone", value: 另号 }] } }));
    expect(r.ok).toBe(false);
    expect(await prisma.contact.findUnique({ where: { id: 人id } })).toMatchObject({ customerId: A });
  });

  const 向导入 = (补: Partial<建档向导输入> = {}): 建档向导输入 => ({
    ...输入(), 项目: { name: "一期", amount: 0, currency: "CNY", ownerId: 我, 业务线: "内贸" },
    跟进: { type: "PHONE", content: "换了东家，约下周再聊一次需求", occurredAt: 此刻.toISOString(), 节点: "潜客培育", 明确回复: false }, ...补,
  }) as 建档向导输入;

  it("建档向导带换公司：新客户、新项目、首条跟进都挂这位联系人，老客户留关联", async () => {
    await prisma.contact.update({ where: { id: 人id }, data: { wechat: "old_wx_001" } });
    const r = await 建档向导(向导入({ 联系人: { name: "张三", position: "总监", phone: 号, wechat: "old_wx_001" } }));
    expect(r, r.ok ? "" : r.error).toMatchObject({ ok: true });
    const 新 = await prisma.contact.findUniqueOrThrow({ where: { id: 人id } });
    expect(新.customerId).not.toBe(A);
    expect(await prisma.contact.count()).toBe(1);
    expect(await prisma.project.count({ where: { customerId: 新.customerId! } })).toBe(1);
    expect(await prisma.followUp.findFirst({ where: { customerId: 新.customerId! } })).toMatchObject({ contactId: 人id });
    expect(await prisma.contactCustomer.count({ where: { contactId: 人id } })).toBe(2);
  });

  it("建档向导：写的时候人已被带走，整笔退回，客户和项目都没有建", async () => {
    mocks.核后 = () => prisma.customer.update({ where: { id: A }, data: { salesOwnerId: 别人 } });
    expect(await 建档向导(向导入())).toMatchObject({ ok: false });
    await 没动();
    expect(await prisma.project.count()).toBe(0);
  });

  it("建档向导没带换公司：照旧按撞号拦，联系人不动", async () => {
    expect((await 建档向导(向导入({ 换公司: undefined }))).ok).toBe(false);
    expect(await prisma.contact.findUnique({ where: { id: 人id } })).toMatchObject({ customerId: A });
  });

  it("只填微信当主号，带过去的手机号 30 天内刚新建过：和直接填手机号一样转审批", async () => {
    const 管 = await prisma.user.create({ data: { email: "cc-admin", name: "cc-admin", title: "", role: "ADMIN", password: "x" } });
    await prisma.entMember.create({ data: { userId: 管.id, bizRole: "director" } }); // 有审批人才拦，没有就自动放行
    await prisma.contactMethod.create({ data: { customerId: A, contactId: 人id, kind: "wechat", value: "old_wx_001", numberKey: "old_wx_001", formatStatus: "ok" } });
    await prisma.project.create({ data: { name: "编的项目", customerId: A, ownerId: 我, creatorId: 我, phase: "线索", node: "潜客培育", bizLine: "内贸", createdAt: 此刻 } });
    await prisma.entDupeHit.create({ data: { userId: 我, customerId: A, keyType: "手机号", keyValue: 号, entry: "手工建档", action: "拦截", repeatChoice: "填理由新建", createdAt: 此刻 } });
    const 微信交 = 输入().客户;
    const r = await 建档只建客户(输入({ 客户: { ...微信交, phone: "", 企业号码: { 类型: "微信", 值: "old_wx_001" } }, 联系人: { name: "张三", wechat: "old_wx_001" } }));
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/30 天内已经新建过/) });
    await 没动();
    expect((await 建档向导(向导入({ 客户: { ...微信交, phone: "", 企业号码: { 类型: "微信", 值: "old_wx_001" } }, 联系人: { name: "张三", wechat: "old_wx_001" } }))).ok).toBe(false);
    await 没动();
  });

  it("只走建档向导：只填微信当主号，带过去的手机号 30 天内刚新建过，同样转审批", async () => {
    const 管 = await prisma.user.create({ data: { email: "cc-admin", name: "cc-admin", title: "", role: "ADMIN", password: "x" } });
    await prisma.entMember.create({ data: { userId: 管.id, bizRole: "director" } }); // 有审批人才拦，没有就自动放行
    await prisma.contactMethod.create({ data: { customerId: A, contactId: 人id, kind: "wechat", value: "old_wx_001", numberKey: "old_wx_001", formatStatus: "ok" } });
    await prisma.project.create({ data: { name: "编的项目", customerId: A, ownerId: 我, creatorId: 我, phase: "线索", node: "潜客培育", bizLine: "内贸", createdAt: 此刻 } });
    await prisma.entDupeHit.create({ data: { userId: 我, customerId: A, keyType: "手机号", keyValue: 号, entry: "手工建档", action: "拦截", repeatChoice: "填理由新建", createdAt: 此刻 } });
    const r = await 建档向导(向导入({ 客户: { ...输入().客户, phone: "", 企业号码: { 类型: "微信", 值: "old_wx_001" } }, 联系人: { name: "张三", wechat: "old_wx_001" } }));
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/30 天内已经新建过/) });
    await 没动();
    expect(await prisma.project.count()).toBe(1);
  });
});

describe("带进来的姓名职位：撤掉、存成剩下的稿都换回本人原填的", () => {
  const 空人 = { name: "", position: "", phone: "", email: "", wechat: "" };
  const 稿 = (联系人: object, 换带?: object) => ({ phone: "13800000001", 联系人: { ...空人, ...联系人 }, 换带, 客户: { name: "示例", school: "", remark: "" }, 项目: { name: "", ownerId: "", amount: null, currency: "CNY", remark: "" }, 跟进: { type: "", content: "", occurredAt: "" } }) as unknown as Parameters<typeof 还原换带>[0];
  const 换带 = { 带: { name: "张三", position: "总监" }, 原: { name: "王五", position: "" } };
  it("没改过的两格都换回；改过的姓名留着、职位照退；没带过的原样", () => {
    expect(还原换带(稿({ name: "张三", position: "总监" }, 换带))).toMatchObject({ 换带: undefined, 联系人: { name: "王五", position: "" } });
    expect(还原换带(稿({ name: "李四", position: "总监" }, 换带)).联系人).toMatchObject({ name: "李四", position: "" });
    const 没带 = 稿({ name: "张三", position: "总监" });
    expect(还原换带(没带)).toBe(没带);
  });
  it("带人后改选另一家老客户、办完留下的草稿里没有老联系人", () => {
    const 剩 = 剩下的稿(稿({ name: "张三", position: "总监" }, 换带), 稿({}), true);
    expect(剩.联系人).toMatchObject({ name: "王五", position: "" });
    expect(剩.换带).toBeUndefined();
  });
});
