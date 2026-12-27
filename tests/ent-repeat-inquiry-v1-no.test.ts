/**
 * E-850 重复咨询 v1 · 「否」路径打通：确认卡选「不是同一客户」后，建档向导后面的号码查重、事务内再查都认放行；
 * 没点否照旧拦；同人同号 30 天内第二次新建仍走二次新建挡。数据全是编造的。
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
import { 确认重复咨询, 向导查号码 } from "@/app/(app)/customers/number-actions";
import { 北京时刻话 } from "@/lib/enterprise/cn-workday";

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
const 造撞号 = (entry?: string) => prisma.entDupeHit.create({ data: { userId: 录入人, keyType: "手机号", keyValue: 号码, customerId: 客户id, ownerId: 负责人, ...(entry ? { entry } : {}) } });

describe("确认卡「否」放行", () => {
  it("没点否：照旧拦（撞号不新建）", async () => {
    await 造撞号();
    const r = await 建档向导(输入("编的客户乙"));
    expect(r.ok).toBe(false);
    expect(await prisma.customer.count({ where: { name: "编的客户乙" } })).toBe(0);
  });

  it("点否（填理由）→ 同号码能新建成功；台账记填理由新建", async () => {
    const hit = await 造撞号();
    expect(await 确认重复咨询(hit.id, false, "不是同一家，只是同一个号")).toMatchObject({ ok: true, 可新建: true });
    const r = await 建档向导(输入("编的客户乙"));
    expect(r).toMatchObject({ ok: true });
    expect(await prisma.customer.count({ where: { name: "编的客户乙" } })).toBe(1);
    expect(await prisma.entDupeHit.findUniqueOrThrow({ where: { id: hit.id } })).toMatchObject({ repeatChoice: "填理由新建" });
    await 等通知推完();
  });

  it("点否但超过 24 小时：不再放行，照旧拦", async () => {
    const hit = await 造撞号();
    await 确认重复咨询(hit.id, false, "不是同一家");
    await prisma.entDupeHit.update({ where: { id: hit.id }, data: { createdAt: new Date(Date.now() - 25 * 3600_000) } });
    const r = await 建档向导(输入("编的客户乙"));
    expect(r.ok).toBe(false);
    expect(await prisma.customer.count({ where: { name: "编的客户乙" } })).toBe(0);
  });

  it("点否新建后同人同号 30 天内第二次新建：仍走二次新建挡（转上级审批）", async () => {
    const hit = await 造撞号();
    await 确认重复咨询(hit.id, false, "不是同一家");
    expect(await 建档向导(输入("编的客户乙"))).toMatchObject({ ok: true });
    const r2 = await 建档向导(输入("编的客户丙"));
    expect(r2.ok).toBe(false);
    expect((r2 as { error: string }).error).toContain("30 天内");
    expect(await prisma.customer.count({ where: { name: "编的客户丙" } })).toBe(0);
    expect(await prisma.entRepeatCreateGate.count({ where: { userId: 录入人, numberValue: 号码, status: "待审批" } })).toBe(1);
  });
});

describe("确认重复咨询：建档向导来源材料兜底（服务端认来源，E-850 审查追加 7）", () => {
  it("台账 entry=建档向导：缺渠道 / 联系人 / 聊了什么任一样 → 拒（台账不改）；齐了过；前端传「建档向导」参数但台账不是向导来源 → 不作数（不拦）", async () => {
    const hit = await 造撞号("建档向导");
    // 号码对不上任何联系人时联系人姓名才必填（T-1266）
    await prisma.entDupeHit.update({ where: { id: hit.id }, data: { keyValue: "13900139000" } });
    const 缺 = await 确认重复咨询(hit.id, true, undefined, { 渠道: "展会", 联系人: "", 原文: "  " });
    expect(缺).toMatchObject({ ok: false, error: expect.stringContaining("联系人、聊了什么") });
    expect((await prisma.entDupeHit.findUniqueOrThrow({ where: { id: hit.id } })).repeatChoice).toBeNull();
    const hit2 = await 造撞号("建档向导");
    expect((await 确认重复咨询(hit2.id, true, undefined, { 渠道: "展会", 联系人: "王经理", 原文: "问了报价" })).ok).toBe(true);
    // 台账不是向导来源（首页 AI 卡、客户表单、首页查重框）：材料选填，前端硬传来源参数也拦不到
    const hit3 = await 造撞号();
    expect((await 确认重复咨询(hit3.id, true, undefined, {}, "建档向导")).ok).toBe(true);
  });

  it("向导查号码（服务端入口）把台账 entry 记成建档向导；普通查号码不记；同一人 10 分钟内先首页后向导 → 并成向导来源", async () => {
    const { 向导查号码, 查号码 } = await import("@/app/(app)/customers/number-actions");
    await 查号码("手机号", 号码);
    expect((await prisma.entDupeHit.findFirstOrThrow({ where: { userId: 录入人 } })).entry).toBeNull();
    await 向导查号码("手机号", 号码);
    const 行们 = await prisma.entDupeHit.findMany({ where: { userId: 录入人 } });
    expect(行们).toHaveLength(1);
    expect(行们[0].entry).toBe("建档向导");
  });

  it("同一人两个请求并发确认重复咨询：只写一条（EntRepeatEntry 1 行、重复咨询沟通 1 条），另一个被拒", async () => {
    await prisma.entDupeHit.deleteMany();
    const hit = await 造撞号();
    const 材料 = { 渠道: "展会", 联系人: "王经理", 原文: "问了报价" };
    const [甲, 乙] = await Promise.all([确认重复咨询(hit.id, true, undefined, 材料), 确认重复咨询(hit.id, true, undefined, 材料)]);
    expect([甲.ok, 乙.ok].filter(Boolean)).toHaveLength(1);
    expect(await prisma.entRepeatEntry.count()).toBe(1);
    expect(await prisma.followUp.count({ where: { customerId: 客户id, content: { contains: "来源：重复咨询" } } })).toBe(1);
  });
});

describe("确认卡来源 = 建档向导：名撞卡、交错挂靠卡的台账行也记来源（E-850 审查必改 4）", () => {
  const 材料齐 = { 渠道: "展会", 联系人: "王经理", 原文: "问了报价" };

  it("向导查客户名撞上同名客户：台账行 entry=建档向导；点「是」不带材料 → 拒、带齐 → 过；不带来源的查客户名不记", async () => {
    const { 查客户名, 向导查客户名 } = await import("@/app/(app)/customers/number-actions");
    const 普 = await 查客户名("编的客户甲", undefined);
    expect(普).toMatchObject({ ok: true, 撞: { 撞: { 键类型: "客户名" } } });
    expect((await prisma.entDupeHit.findFirstOrThrow({ where: { userId: 录入人 } })).entry).toBeNull();
    await prisma.entDupeHit.deleteMany();
    const r = await 向导查客户名("编的客户甲", undefined);
    const 撞号id = (r as { ok: true; 撞: { 撞: { 撞号id: string | null } } }).撞.撞.撞号id!;
    expect((await prisma.entDupeHit.findUniqueOrThrow({ where: { id: 撞号id } })).entry).toBe("建档向导");
    expect(await 确认重复咨询(撞号id, true, undefined, { 渠道: "展会", 联系人: "", 原文: "" })).toMatchObject({ ok: false });
    expect((await prisma.entDupeHit.findUniqueOrThrow({ where: { id: 撞号id } })).repeatChoice).toBeNull();
    expect((await 确认重复咨询(撞号id, true, undefined, 材料齐)).ok).toBe(true);
  });

  it("向导保存被拦（交错挂靠卡）：台账行 entry=建档向导，点「是」缺材料 → 拒、带齐 → 过；首页 AI 卡那条路（不带向导页）不记来源", async () => {
    const 带企业号 = (name: string, 向导页: boolean) => {
      const i = 输入(name);
      return { ...i, 客户: { ...i.客户, 企业号码: { 类型: "手机号", 值: 号码 } }, ...(向导页 ? { 向导页: true as const } : {}) } as 建档向导输入;
    };
    // 负责人停用、回退开关关着（开着时停用的直接交直属上级，T-0577）：「同号再次录入」不走（原因 负责人已停用），保存时按撞号拦在 saveCustomer、露出负责人记台账
    await prisma.user.update({ where: { id: 负责人 }, data: { active: false } });
    await setSetting("enterprise.repeat_inquiry.entry_v1", false);
    invalidateSettingsCache();
    const 拦 = await 建档向导(带企业号("编的客户乙", true));
    expect(拦.ok).toBe(false);
    const 行 = await prisma.entDupeHit.findFirstOrThrow({ where: { userId: 录入人, customerId: 客户id } });
    expect(行.entry).toBe("建档向导");
    expect(await 确认重复咨询(行.id, true, undefined, { 渠道: "展会", 联系人: "王经理", 原文: "" })).toMatchObject({ ok: false });
    expect((await 确认重复咨询(行.id, true, undefined, 材料齐)).ok).toBe(true);
    // 首页 AI 卡 / 别的入口：不带向导页 → 台账行不记来源，材料选填
    await prisma.entDupeHit.deleteMany();
    const 拦2 = await 建档向导(带企业号("编的客户丙", false));
    expect(拦2.ok).toBe(false);
    const 行2 = await prisma.entDupeHit.findFirstOrThrow({ where: { userId: 录入人, customerId: 客户id } });
    expect(行2.entry).toBeNull();
    expect((await 确认重复咨询(行2.id, true, undefined, {})).ok).toBe(true);
  });

  it("反向：向导先查出一行（entry=建档向导）后，首页「+」再查同一号码 → 另起一行（entry 空），首页那行点「是」不被要求材料；向导那行照要材料", async () => {
    const { 向导查号码, 查号码 } = await import("@/app/(app)/customers/number-actions");
    await 向导查号码("手机号", 号码);
    await 查号码("手机号", 号码);
    const 行们 = await prisma.entDupeHit.findMany({ where: { userId: 录入人 }, orderBy: { createdAt: "asc" } });
    expect(行们).toHaveLength(2);
    const 向导行 = 行们.find((r) => r.entry === "建档向导")!;
    const 首页行 = 行们.find((r) => r.entry === null)!;
    expect(await 确认重复咨询(向导行.id, true, undefined, {})).toMatchObject({ ok: false });
    expect((await 确认重复咨询(首页行.id, true, undefined, {})).ok).toBe(true);
  });
});

describe("撞上的号码就是这位客户已有的号（T-1266）", () => {
  const 料 = { 渠道: "展会", 联系人: "", 原文: "问了报价" };
  const 推过去的 = () => prisma.followUp.findFirstOrThrow({ where: { customerId: 客户id, content: { startsWith: "来源：重复咨询" } } });
  const 查 = async () => (await 向导查号码("手机号", 号码) as { 挂靠: { 撞号id: string; 联系人免填?: true } }).挂靠;

  it("联系人的号：卡上给 联系人免填，不填姓名能点「是」；正文写号码对应的联系人、北京时间，不露联系人姓名", async () => {
    await prisma.contact.updateMany({ where: { customerId: 客户id }, data: { name: "编造孙" } });
    const 卡 = await 查();
    expect(卡.联系人免填).toBe(true);
    expect(JSON.stringify(卡)).not.toContain("编造孙");
    expect(await 确认重复咨询(卡.撞号id, true, undefined, 料)).toMatchObject({ ok: true });
    const f = await 推过去的();
    expect(f.content).toContain("\n联系人：号码对应的联系人\n");
    expect(f.content).not.toContain("编造孙");
    expect(f.content).toMatch(/\n时间：\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    expect(f.content.endsWith(`时间：${北京时刻话(f.occurredAt)}`)).toBe(true);
    await 等通知推完();
  });

  it("就是客户电话（不在联系人里）：同样免填", async () => {
    await prisma.contact.deleteMany({ where: { customerId: 客户id } });
    await prisma.customer.update({ where: { id: 客户id }, data: { phone: 号码 } });
    // 现在查号不再比客户电话格（E-260），老台账行直接造
    const hit = await 造撞号("建档向导");
    expect(await 确认重复咨询(hit.id, true, undefined, 料)).toMatchObject({ ok: true });
    expect((await 推过去的()).content).toContain("\n联系人：号码对应的联系人\n");
    await 等通知推完();
  });

  it("号码对得上但人填了姓名：照写填的", async () => {
    const 卡 = await 查();
    expect(await 确认重复咨询(卡.撞号id, true, undefined, { ...料, 联系人: "王经理" })).toMatchObject({ ok: true });
    expect((await 推过去的()).content).toContain("\n联系人：王经理\n");
    await 等通知推完();
  });

  it("按客户名撞上（没有号码对应）：不填联系人照旧拦", async () => {
    const hit = await prisma.entDupeHit.create({ data: { userId: 录入人, keyType: "客户名", keyValue: "编的客户甲", customerId: 客户id, ownerId: 负责人, entry: "建档向导" } });
    expect(await 确认重复咨询(hit.id, true, undefined, 料)).toMatchObject({ ok: false, error: expect.stringContaining("先把联系人填上") });
  });
});
