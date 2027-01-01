/**
 * 客户在公海时，项目详情带出的沟通文字和客户页同一把尺打码；只有项目在公海、都不在公海一字不变。
 * 覆盖没领取的销售、项目负责人、项目组员、系统管理员。改沟通：打码样子交回来绝不落库（服务端挡）。
 * 名单「最近一句」、飞书收件页已关联的客户 / 项目名同一把尺。号码、人名全是编的；时刻从注入的时钟往前推。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const 桩 = vi.hoisted(() => ({ 我: "" }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/packs/feishu/lib/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书直写开着: () => true }));
vi.mock("@/lib/auth", async (原) => {
  const 谁 = async () => ({ id: 桩.我, name: `名${桩.我}`, email: `${桩.我}@t`, role: "SALES", title: "", avatar: null });
  return { ...(await 原<object>()), requireUser: 谁, getCurrentUser: 谁 };
});
vi.mock("@/app/(app)/projects/[id]/ProjectDetail", () => ({ default: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { 改项目沟通 } from "@/app/(app)/projects/actions";
import { saveFollowUp } from "@/app/(app)/customers/[id]/actions";
import { 读名单项目 } from "@/lib/project/list";
import { 字典of } from "@/lib/project-core/stage-dict";
import { 角色字典, 异常类别字典 } from "@/lib/project/db";
import { 可选原因们 } from "@/lib/project/blocker";
import { 客户沟通汇总 } from "@/lib/enterprise/customer-follow-feed";
import { 待确认列表 } from "@/packs/feishu/lib/feishu-inbox";

const 现在 = new Date("2001-01-31T04:00:00.000Z");
const 刚才 = new Date(现在.getTime() - 600_000);
const 旁人 = "pd_other", 负责 = "pd_owner", 组员 = "pd_member", 管理员 = "pd_admin", 原主 = "pd_prev";
const 号 = "13800001234", 码 = "138****1234", 座 = "010-55551234", 座码 = "010-****";
const 文 = `改打 ${号}，座机 ${座}`, 码文 = `改打 ${码}，座机 ${座码}`;
type 哪里 = "都不在" | "客户在" | "都在" | "只项目在";

async function 造(在: 哪里, 客户名 = "编造客户") {
  const 客户在 = 在 === "客户在" || 在 === "都在", 项目在 = 在 === "都在" || 在 === "只项目在";
  const c = await prisma.customer.create({ data: { name: 客户名, phone: "13900000021", salesOwnerId: 在 === "只项目在" ? 旁人 : 客户在 ? 原主 : 负责 } });
  const p = await prisma.project.create({ data: {
    name: 客户名, customerId: c.id, ownerId: 项目在 ? "" : 负责, creatorId: 原主, phase: "线索", node: "潜客培育", nextStepText: 文, exceptionReason: 文,
    ...(项目在 ? { pooledAt: 刚才, poolPrevOwnerId: 原主 } : {}), members: { create: { userId: 组员, inviteStatus: "JOINED" } },
    logs: { create: { userId: 原主, kind: "node", toPhase: "线索", toNode: "潜客培育", reason: 文, at: 刚才 } },
  } });
  if (客户在) await prisma.customerPool.create({ data: { customerId: c.id, userId: 原主, at: 刚才 } });
  const f = await prisma.followUp.create({ data: { type: "PHONE", title: "", content: 文, customerId: c.id, ownerId: 负责, occurredAt: 刚才, createdAt: 刚才, projectNode: { create: { projectId: p.id, node: "潜客培育" } } } });
  await prisma.entLeadVerifyLog.create({ data: { projectId: p.id, userId: 原主, step: "销售初判", verdict: "无效", reason: 文, note: 文, at: 刚才 } });
  await prisma.entBlocker.create({ data: { code: `BLK_${p.id}`, customerId: c.id, obstacle: "客户", dueDays: 3, dueAt: 现在, title: 文, description: 文, projectId: p.id, creatorId: 负责, phase: "线索", type: "内部", impact: "高", status: "待解决", logs: { create: { userId: 负责, action: "publish", note: 文 } } } });
  return { c, p, f };
}
const 用 = async <T,>(人: string, fn: () => Promise<T>) => { 桩.我 = 人; 忘掉企业版范围(); return 以谁的身份(人, fn); };
const 我 = (id: string) => ({ id, name: id, email: `${id}@t`, role: "SALES", title: "", avatar: null }) as never;
const 详情 = async (人: string, id: string) => {
  const r = await 用(人, () => 读项目详情(我(人), id));
  if (r.种 !== "有") throw new Error(`${人} 打不开`);
  return r.props;
};
const 库里 = async (id: string) => (await prisma.followUp.findUniqueOrThrow({ where: { id } })).content;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(现在);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
  for (const [id, bizRole] of [[旁人, "sales"], [负责, "sales_mgr"], [组员, "sales"], [管理员, "admin"], [原主, "sales"]] as const) {
    await prisma.user.create({ data: { id, name: `名${id}`, email: `${id}@t`, password: "x", title: "", role: "SALES", feishuOpenId: `ou_${id}` } });
    await prisma.entMember.create({ data: { userId: id, bizRole } });
  }
  // 三份字典空着时头一次读会先建默认的，系统管理员只读建不了：先建好
  await 角色字典();
  await 异常类别字典();
  await 可选原因们();
  忘掉企业版范围();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(() => prisma.$disconnect());

describe("项目详情带出的沟通文字", () => {
  it.each([["没领取的销售", 旁人, "都在"], ["系统管理员", 管理员, "都在"], ["项目负责人", 负责, "客户在"], ["项目组员", 组员, "客户在"], ["系统管理员", 管理员, "客户在"]] as const)("%s（%s）%s公海：都打码", async (_名, 人, 在) => {
    const { p, c } = await 造(在);
    const { p: d, 卡点 } = await 详情(人, p.id);
    if (人 === 负责) expect.soft(卡点?.们.map((k) => [k.title, k.description, k.流转[0].note])).toEqual([[码文, 码文, 码文]]);
    expect.soft(JSON.stringify(卡点)).not.toContain(号);
    expect.soft(d.followUps.map((f) => f.content)).toEqual([码文]);
    expect.soft(d.logs.map((l) => l.reason)).toEqual([码文]);
    expect.soft(d.nextStepText).toBe(码文);
    expect.soft(d.exceptionReason).toBe(码文);
    expect.soft(d.线索验证?.痕.map((x) => [x.reason, x.note])).toEqual([[码文, 码文]]);
    expect.soft(JSON.stringify(d)).not.toContain(号);
    // 客户页给得出这一条的，和项目详情一个样
    const 客页 = await 用(人, () => 客户沟通汇总(我(人), c.id));
    for (const r of 客页.rows) expect.soft(r.content).toBe(码文);
  });
  it.each([["项目负责人", 负责, "都不在"], ["项目组员", 组员, "都不在"], ["系统管理员", 管理员, "都不在"], ["客户负责人", 旁人, "只项目在"]] as const)("%s（%s）%s公海：一字不变", async (_名, 人, 在) => {
    const { p } = await 造(在);
    const { p: d } = await 详情(人, p.id);
    expect.soft(d.followUps.map((f) => f.content)).toEqual([文]);
    expect.soft(d.logs.map((l) => l.reason)).toEqual([文]);
    expect.soft(d.nextStepText).toBe(文);
  });
  it("关联客户记的那条看它自己的客户在不在公海", async () => {
    const { p } = await 造("都不在");
    const 别家 = await prisma.customer.create({ data: { name: "编造别家", phone: "13900000022", salesOwnerId: 原主 } });
    await prisma.customerPool.create({ data: { customerId: 别家.id, userId: 原主, at: 刚才 } });
    await prisma.followUp.create({ data: { type: "PHONE", title: "", content: 文, customerId: 别家.id, ownerId: 负责, occurredAt: new Date(刚才.getTime() - 1000), projectNode: { create: { projectId: p.id, node: "潜客培育" } } } });
    expect((await 详情(负责, p.id)).p.followUps.map((f) => f.content)).toEqual([文, 码文]);
  });
});

describe("改沟通：打码样子不落库", () => {
  const 改 = (id: string, fid: string, content: string, 别的: object = {}) => 用(负责, () => 改项目沟通(id, fid, { type: "PHONE", content, occurredAt: 刚才.toISOString(), ...别的 }));
  it("客户在公海、项目还在负责人手里：框打得开，内容没动原样保存，库里仍是原文", async () => {
    const { p, f } = await 造("客户在");
    const { p: d } = await 详情(负责, p.id);
    expect(!!d.可改沟通 || !!d.followUps[0].本人可改到).toBe(true);
    const 早 = new Date(刚才.getTime() - 3600_000);
    expect(await 改(p.id, f.id, d.followUps[0].content, { occurredAt: 早.toISOString() })).toMatchObject({ ok: true });
    expect(await 库里(f.id)).toBe(文);
    expect((await prisma.followUp.findUniqueOrThrow({ where: { id: f.id } })).occurredAt).toEqual(早);
  });
  it("改了字、打码段还在：整条拒，库里不动；客户页保存同样挡", async () => {
    const { p, f, c } = await 造("客户在");
    expect(await 改(p.id, f.id, `${码文}，明天再打`)).toMatchObject({ ok: false, error: expect.stringContaining("打码") });
    const r = await 用(负责, () => saveFollowUp({ id: f.id, customerId: c.id, type: "PHONE", title: "", content: `${码文}，明天再打`, status: "已完成", occurredAt: 刚才.toISOString() } as never));
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("打码") });
    expect(await 库里(f.id)).toBe(文);
  });
  it("页面开着时客户被领走：旧页面的打码样子照样不落库", async () => {
    const { p, f, c } = await 造("客户在");
    await prisma.customerPool.deleteMany({ where: { customerId: c.id } });
    expect(await 改(p.id, f.id, 码文)).toMatchObject({ ok: true });
    expect(await 改(p.id, f.id, `${码文}，明天再打`)).toMatchObject({ ok: false });
    expect(await 库里(f.id)).toBe(文);
  });
  it("下一步跟着改：只动时间，打码样子的下一步文字换回原文；动过还带码的拒", async () => {
    const { 公海码换回 } = await import("@/lib/enterprise/pool-mask-restore");
    const { c } = await 造("客户在");
    expect(await 公海码换回(码文, 文, c.id)).toBe(文);
    expect(await 公海码换回(`${码文}。`, 文, c.id)).toBeNull();
    expect(await 公海码换回("改打 138***，座机没人接", 文, c.id)).toBeNull();
    expect(await 公海码换回("换个说法，不带号", 文, c.id)).toBe("换个说法，不带号");
  });
  it("自己重写成没有打码段的内容：照存；不在公海的照旧改", async () => {
    const 甲 = await 造("客户在");
    expect(await 改(甲.p.id, 甲.f.id, "约了下周看样品，报价单已经发过去")).toMatchObject({ ok: true });
    expect(await 库里(甲.f.id)).toBe("约了下周看样品，报价单已经发过去");
    const 乙 = await 造("都不在");
    expect(await 改(乙.p.id, 乙.f.id, `${文}，明天再打`)).toMatchObject({ ok: true });
    expect(await 库里(乙.f.id)).toBe(`${文}，明天再打`);
  });
});

describe("同类入口", () => {
  it.each([["客户在", 码文], ["都不在", 文]] as const)("项目名单「最近一句」「下一步」：%s公海", async (在, 要) => {
    await 造(在);
    const { rows } = await 用(负责, () => 读名单项目({ id: 负责, role: "SALES" }, 字典of(true)));
    expect(rows).toMatchObject([{ lastNote: 要, nextText: 要 }]);
  });
  it.each([["客户在", 码], ["都不在", 号]] as const)("飞书收件页已关联的客户、项目名整串是号码：%s公海", async (在, 要) => {
    const { c, p } = await 造(在, 号);
    await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: "m_pd", senderExternalId: `ou_${负责}`, status: "confirmed", customerId: c.id, projectId: p.id, receivedAt: 刚才, rawContent: "在", draftJson: "{}" } });
    const [行] = await 用(负责, () => 待确认列表({ id: 负责 }, 现在.getTime()));
    expect(行.项目?.name).toBe(要);
    if (行.客户) expect(行.客户.name).toBe(要);
  });
});
