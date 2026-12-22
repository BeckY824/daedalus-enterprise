/**
 * T-0796（P-公海-04「回避优先于创建人能看」）：甲建客户并负责 → 放回公海 → 乙领走，90 天回避期内甲不能凭「创建人」身份再看到这位客户和自己写的沟通；
 * 满 90 天照旧能看。转让给同事、不算冷却的收回、市场 / 渠运创建人、上级、系统管理员看到的不能变少。名字、文字全是编的；时刻从注入的时钟往前推。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "x@x", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 冷却过完 } from "./helpers/cooldown-elapsed";
import { invalidateSettingsCache } from "@/lib/settings";
import { getBusiness, saveBusiness } from "@/lib/business";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 现在的创建人客户 } from "@/lib/team-scope";
import { 规则 } from "@/lib/enterprise/rules";
import { 冷却设置键, 导入入池理由 } from "@/lib/enterprise/return-cooldown";
import { 客户沟通汇总, 列表最近一句们 } from "@/lib/enterprise/customer-follow-feed";
import { 认附件父记录 } from "@/app/api/attachments/access";
import { 客户筛选条件, 关键词分页 } from "@/app/(app)/customers/query";
import { 创建人看的项目们 } from "@/app/(app)/customers/[id]/project-zone";
import { 放进公海, 领取, 退回原因选项 } from "@/app/(app)/customers/pool-actions";
import { TOOLS } from "@/lib/agent/tools";

const 甲 = "cc_a", 乙 = "cc_b", 丙 = "cc_c", 经理 = "cc_mgr", 总管 = "cc_boss", 管理员 = "cc_admin", 渠运 = "cc_ops", 市管 = "cc_mk", 占位 = "cc_none";
const 名 = "编造学校客户", 密 = "甲写的密文";
const 当 = (id: string) => { mocks.user = { ...mocks.user, id, name: id, role: id === 总管 || id === 管理员 ? "ADMIN" : "SALES" }; };
const 作为 = <T,>(id: string, f: () => Promise<T>) => { 当(id); 忘掉企业版范围(); return 以谁的身份(id, f); };
const 存 = async (key: string, v: unknown) => {
  await raw.setting.upsert({ where: { key }, update: { value: JSON.stringify(v) }, create: { key, value: JSON.stringify(v) } });
  invalidateSettingsCache(); 忘掉企业版范围();
};

/** 创建人建的客户 + 一个项目 + 创建人自己写的一条带附件的沟通 */
async function 造(创建人: string, 负责人 = 创建人, name = 名) {
  const c = (await raw.customer.create({ data: { name, phone: "", salesOwnerId: 负责人, lastFollowAt: 现在, creator: { create: { userId: 创建人 } }, contacts: { create: { name: "编造联系人", phone: `139${String(++序).padStart(8, "0")}`, isPrimary: true } } } })).id;
  const p = (await raw.project.create({ data: { name: `${name}项目`, customerId: c, ownerId: 负责人, creatorId: 总管 } })).id;
  const f = (await raw.followUp.create({ data: { customerId: c, ownerId: 创建人, type: "PHONE", title: "编造标题", content: `${密}口令`, occurredAt: new Date(现在.getTime() - 60_000), projectNode: { create: { projectId: p, node: "潜客培育" } } } })).id;
  await raw.attachment.create({ data: { followUpId: f, name: "编造.png", mime: "image/png", size: 1, sha256: f, userId: 创建人 } });
  return { c, p, f };
}
let 序 = 0;
/** 注入的钟（北京 12 点） */
const 现在 = new Date("2001-06-30T04:00:00.000Z");

/** 直接造「被收回后归了别人」：一条留痕 + 换负责人 */
async function 换手(c: string, 从: string, 到: string, 痕: { kind: string; userId?: string; reason?: string }) {
  await raw.customerOwnerLog.create({ data: { customerId: c, userId: 痕.userId ?? 从, fromOwnerId: 从, toOwnerId: 到, at: 现在, kind: 痕.kind, reason: 痕.reason ?? null } });
  await raw.customer.update({ where: { id: c }, data: { salesOwnerId: 到 } });
  await raw.project.updateMany({ where: { customerId: c }, data: { ownerId: 到 } });
}

async function 用工具(看: string, 名字: string, 参: Record<string, unknown>) {
  const r = await TOOLS.find((t) => t.name === 名字)!.run(参, { userId: 看, userName: 看, b: await getBusiness(), recordOffset: 0, proposals: [] });
  return JSON.stringify(r);
}
/** 每个读的入口看一遍 */
async function 看(谁: string, x: { c: string; f: string }) {
  return 作为(谁, async () => {
    const 我 = { id: 谁, role: mocks.user.role };
    const 附 = await 认附件父记录({ opportunityId: null, leadId: null, contactId: null, projectId: null, followUpId: x.f }, false);
    const 客户页 = !!(await prisma.customer.findUnique({ where: { id: x.c }, select: { id: true } }));
    return {
      列表: (await prisma.customer.findMany({ select: { id: true } })).some((r) => r.id === x.c),
      参与的: (await prisma.customer.count({ where: { AND: [await 客户筛选条件({ scope: "joined" }), { id: x.c }] } })) > 0,
      客户页,
      联系人: (await prisma.contact.count({ where: { customerId: x.c } })) > 0,
      搜索: (await 关键词分页({ keyword: 名 }, 1, 50))?.ids.includes(x.c) ?? (await prisma.customer.count({ where: { AND: [await 客户筛选条件({ keyword: 名 }), { id: x.c }] } })) > 0,
      // 客户页看不到时整页 404、列表没有这一行，不会去取沟通和最近一句
      沟通正文: 客户页 && JSON.stringify(await 客户沟通汇总(我, x.c)).includes(密),
      最近一句: 客户页 && JSON.stringify(await 列表最近一句们(我, [{ id: x.c, lastFollowAt: 现在 }], false)).includes(密),
      附件: !("错" in 附),
      项目行: (await 创建人看的项目们({ id: 谁 } as never, x.c, [])).length > 0,
      X3搜客户: (await 用工具(谁, "search_customers", { query: "编造学校", scope: "team" })).includes(名),
      X3看客户: (await 用工具(谁, "get_customer", { id: x.c })).includes("编造联系人"),
      // 限定层本来就不给创建人放开沟通表，不在 能看 里：这格 false 不算本单钉住的
      X3搜沟通: (await 用工具(谁, "search_followups", { keyword: "口令" })).includes(密),
    };
  });
}
const 全无 = { 列表: false, 参与的: false, 客户页: false, 联系人: false, 搜索: false, 沟通正文: false, 最近一句: false, 附件: false, 项目行: false, X3搜客户: false, X3看客户: false, X3搜沟通: false };
const 能看 = { 列表: true, 参与的: true, 客户页: true, 联系人: true, 搜索: true, 沟通正文: true, 最近一句: true, 附件: true, 项目行: true, X3搜客户: true, X3看客户: true };

/** 走真动作：从 放回，到 领走 */
async function 放回领走(c: string, 从: string, 到: string) {
  expect(await 作为(从, async () => 放进公海([c], (await 退回原因选项())[0]))).toMatchObject({ ok: true, updated: 1 });
  expect(await 作为(到, () => 领取([c]))).toMatchObject({ ok: true, updated: 1 });
}

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  序 = 0;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(现在);
  await raw.user.create({ data: { id: 占位, email: "no-owner@placeholder.local", name: "无负责人", role: "SALES", password: "x", active: false } });
  for (const [id, bizRole, managerId] of [[总管, "director", null], [管理员, "admin", null], [经理, "sales_mgr", null], [甲, "sales", 经理], [乙, "sales", null], [丙, "sales", null], [市管, "marketing_mgr", null], [渠运, "channel_ops", 市管]] as const) {
    await raw.user.create({ data: { id, name: id, email: `${id}@t`, title: "", password: "x", role: id === 总管 || id === 管理员 ? "ADMIN" : "SALES" } });
    await raw.entMember.create({ data: { userId: id, bizRole, managerId } });
  }
  当(总管);
  await saveBusiness({ ...(await getBusiness()), projectMode: true });
  await 存(规则.按组织看客户.key, true);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); invalidateSettingsCache(); 忘掉企业版范围(); });

describe("放回、被别人领走后的创建人", () => {
  it("90 天内哪个入口都看不到；第 89 天仍挡，满 90 天照旧能看；接手人、总管理、系统管理员不受影响", async () => {
    const x = await 造(甲);
    await 放回领走(x.c, 甲, 乙);
    expect(await 看(甲, x)).toEqual(全无);
    for (const 人 of [乙, 总管, 管理员]) expect(await 看(人, x), 人).toMatchObject({ 列表: true, 客户页: true, 搜索: true, 沟通正文: true });
    await raw.customerOwnerLog.updateMany({ data: { at: 现在 } }); // 留痕的 at 是库里写的真实时刻，拨到注入的钟上再往前推
    await 冷却过完(raw, 89);
    expect(await 看(甲, x)).toEqual(全无);
    await 冷却过完(raw, 1);
    expect(await 看(甲, x)).toMatchObject(能看);
  });

  it("乙又放回、再被别人领走：经手洗不掉，甲仍挡", async () => {
    const x = await 造(甲);
    await 放回领走(x.c, 甲, 乙);
    await 放回领走(x.c, 乙, 丙);
    expect(await 看(甲, x)).toEqual(全无);
  });

  it("系统超时收回、转给别人（overdue-assign）：挡；设置「超时转走也记」关着不算冷却：照看", async () => {
    const x = await 造(甲);
    await 换手(x.c, 甲, 乙, { kind: "overdue-assign", userId: "system" });
    expect(await 看(甲, x)).toEqual(全无);
    await 存(冷却设置键, { 超时转走也记: false });
    expect(await 看(甲, x)).toMatchObject(能看);
  });

  it("创建的客户超过 300 位、名单退回按条件：冷却中的照样挡，别的照看", async () => {
    const x = await 造(甲), 别 = await 造(甲, 乙, "另一家编造");
    await 换手(x.c, 甲, 乙, { kind: "pool-release" });
    const ids = Array.from({ length: 301 }, (_, i) => `cc_many_${i}`);
    await raw.customer.createMany({ data: ids.map((id) => ({ id, name: `编造${id}`, phone: "", salesOwnerId: 乙 })) });
    await raw.customerCreator.createMany({ data: ids.map((customerId) => ({ customerId, userId: 甲 })) });
    expect(await 作为(甲, () => 现在的创建人客户(raw))).toBeNull();
    expect(await 看(甲, x)).toEqual(全无);
    expect(await 看(甲, 别)).toMatchObject({ 列表: true, 客户页: true, 沟通正文: true });
  });
});

describe("不误伤：看到的不变少", () => {
  it("只是转让给同事的创建人：照看", async () => {
    const x = await 造(甲);
    await 换手(x.c, 甲, 乙, { kind: "assign" });
    expect(await 看(甲, x)).toMatchObject(能看);
  });
  it("别人放回的（创建人没被收回过）：照看", async () => {
    const x = await 造(甲, 乙);
    await 换手(x.c, 乙, 总管, { kind: "pool-release" });
    expect(await 看(甲, x)).toMatchObject(能看);
  });
  it("导入时放进公海的不算冷却：照看", async () => {
    const x = await 造(甲);
    await 换手(x.c, 甲, 乙, { kind: "pool-release", reason: 导入入池理由 });
    expect(await 看(甲, x)).toMatchObject(能看);
  });
  it("放回后又回到自己名下：照常是负责人", async () => {
    const x = await 造(甲);
    await 换手(x.c, 甲, 甲, { kind: "pool-release" });
    expect(await 看(甲, x)).toMatchObject({ 列表: true, 客户页: true, 搜索: true, 沟通正文: true, 附件: true });
  });
  it("渠道运营录入后分给销售：渠运、他的市场管理照看；销售放回、别人领走后也不变", async () => {
    const x = await 造(渠运, 甲);
    const 前 = [await 看(渠运, x), await 看(市管, x)];
    for (const r of 前) expect(r).toMatchObject({ 列表: true, 客户页: true, 沟通正文: true });
    await 放回领走(x.c, 甲, 乙);
    expect([await 看(渠运, x), await 看(市管, x)]).toEqual(前);
  });
  it("接手的是自己下属：上级按下属看，不受创建人这条影响", async () => {
    const x = await 造(经理);
    await 换手(x.c, 经理, 甲, { kind: "pool-release" });
    expect(await 看(经理, x)).toMatchObject({ 列表: true, 客户页: true, 搜索: true });
  });
});
