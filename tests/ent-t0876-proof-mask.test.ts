/**
 * 客户终止凭证和沟通附件同一套遮挡（T-0876）：同一条线索上，沟通截图打不开的人，当终止凭证也打不开、列表里也没有；
 * 本人上传的、市场自己（含直属下级）建的客户（E-745）、审批人、销售这边的人照旧看得到。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "t", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); }, redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); } }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { prisma, defaultClient } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 认凭证附件, 认附件父记录 } from "@/app/api/attachments/access";
import { 列无效凭证, 需附件的无效原因 } from "@/lib/enterprise/invalid-attach-gate";
import { 市场复核, 待我复核的 } from "@/lib/project/lead-verify";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { DELETE as 删附件口 } from "@/app/api/attachments/[id]/route";
import { 无主线索复核人键, 只看某人键 } from "@/lib/enterprise/org-core";

type 人 = { id: string; name: string; role: string };
const 刻 = new Date(1_000_000_000_000);
let 老板: 人, 销管: 人, 市管: 人, 外市管: 人, 渠运: 人, 甲: 人, 乙: 人;

async function 造人(name: string, role: string, bizRole: string, managerId?: string): Promise<人> {
  const u = await prisma.user.create({ data: { email: `${name}@x.com`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(managerId ? { managerId } : {}) } });
  return { id: u.id, name, role };
}
const 作为 = <T,>(u: 人, fn: () => Promise<T>) => { mocks.user = { ...mocks.user, ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };

/** 一位客户 + 一条线索 + 一条带截图的沟通 + 一份已挂上的凭证（沟通、凭证都是负责人传的） */
async function 造(建客户: 人, 负责: 人, 建项目: 人, 进组: 人[] = []) {
  const c = (await prisma.customer.create({ data: { name: "客户甲", phone: "", salesOwnerId: 负责.id, creator: { create: { userId: 建客户.id } } } })).id;
  const p = (await prisma.project.create({ data: { name: "一号线索", customerId: c, ownerId: 负责.id, creatorId: 建项目.id, phase: "线索", node: "线索验证" } })).id;
  // 另一条进了组的线索：让他们看得到这位客户，但进不了一号线索
  if (进组.length) {
    const q = (await prisma.project.create({ data: { name: "二号线索", customerId: c, ownerId: 负责.id, creatorId: 负责.id, phase: "线索", node: "线索验证" } })).id;
    for (const u of 进组) await prisma.projectMember.create({ data: { projectId: q, userId: u.id, inviteStatus: "JOINED" } });
  }
  const f = (await prisma.followUp.create({ data: { type: "PHONE", title: "沟通", content: "聊了", customerId: c, ownerId: 负责.id, occurredAt: 刻 } })).id;
  await prisma.followUpProject.create({ data: { followUpId: f, projectId: p, node: "线索验证" } });
  const 图 = await prisma.attachment.create({ data: { followUpId: f, name: "聊天截图.png", mime: "image/png", size: 10, sha256: "a".repeat(64), userId: 负责.id } });
  const 证 = await prisma.attachment.create({ data: { name: "聊天截图.png", mime: "image/png", size: 10, sha256: "a".repeat(64), userId: 负责.id } });
  await prisma.entInvalidProof.create({ data: { customerId: c, projectId: p, attachmentId: 证.id, createdById: 负责.id, usedAt: 刻, reason: 需附件的无效原因 } });
  return { c, p, 图, 证 };
}
type 料 = Awaited<ReturnType<typeof 造>>;
const 沟通图 = async (u: 人, x: 料) => !("错" in (await 作为(u, () => 认附件父记录(x.图, false))));
const 凭证图 = async (u: 人, x: 料) => { const r = await 作为(u, () => 认凭证附件(x.证.id, false)); return !!r && !("错" in r); };
const 列表 = async (u: 人, x: 料) => {
  const { 看得到的凭证们 } = await import("@/lib/enterprise/invalid-proof-view");
  return (await 作为(u, async () => 看得到的凭证们(u, await 列无效凭证({ customerId: x.c })))).length;
};

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  老板 = await 造人("老板", "ADMIN", "director");
  销管 = await 造人("销管", "SALES", "sales_mgr");
  市管 = await 造人("市管", "SALES", "marketing_mgr");
  外市管 = await 造人("外市管", "SALES", "marketing_mgr");
  渠运 = await 造人("渠运", "SALES", "channel_ops", 市管.id);
  甲 = await 造人("甲", "SALES", "sales", 销管.id);
  乙 = await 造人("乙", "SALES", "sales", 销管.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });

describe("[P-线索-10] 市场看不到的沟通，当凭证也看不到", () => {
  it("别人建的客户、线索已在销售手里：渠运、市管沟通图打不开，凭证也打不开、列表不出", async () => {
    const x = await 造(甲, 甲, 甲, [渠运, 市管]);
    for (const u of [渠运, 市管]) {
      expect(await 沟通图(u, x), u.name).toBe(false);
      expect(await 凭证图(u, x), u.name).toBe(false);
      expect(await 列表(u, x), u.name).toBe(0);
    }
  });
  it("自己（市场管理含直属下级）建的客户：沟通、凭证都看得到（E-745）", async () => {
    const x = await 造(渠运, 甲, 甲, [渠运, 市管, 外市管]);
    for (const u of [渠运, 市管]) {
      expect(await 沟通图(u, x), u.name).toBe(true);
      expect(await 凭证图(u, x), u.name).toBe(true);
      expect(await 列表(u, x), u.name).toBe(1);
    }
    expect(await 凭证图(外市管, x)).toBe(false);
  });
  it("只因创建人身份看得到客户的销售（E-613）：别人的沟通打不开，凭证也打不开", async () => {
    const x = await 造(乙, 甲, 甲);
    expect(await 沟通图(乙, x)).toBe(false);
    expect(await 凭证图(乙, x)).toBe(false);
    expect(await 列表(乙, x)).toBe(0);
  });
  it("负责人（上传人）、销售管理、系统管理员照旧看得到", async () => {
    const x = await 造(甲, 甲, 甲, [渠运]);
    for (const u of [甲, 销管, 老板]) {
      expect(await 凭证图(u, x), u.name).toBe(true);
      expect(await 列表(u, x), u.name).toBe(1);
    }
  });
});

describe("终止审批人看得到凭证", () => {
  it("等他复核时看得到；他判完无效、线索结束了，凭证仍看得到；不相干的市场管理看不到", async () => {
    const x = await 造(甲, 甲, 渠运, [市管, 外市管]);
    await prisma.entLeadVerify.create({ data: { projectId: x.p, verdict: "初验无效", pending: "市场复核", invalidReason: 需附件的无效原因, verifiedById: 甲.id, verifiedAt: 刻 } });
    expect(await 凭证图(市管, x)).toBe(true);
    expect(await 列表(市管, x)).toBe(1);
    expect(await 凭证图(外市管, x)).toBe(false);
    expect(await 作为(市管, () => 市场复核(市管, x.p, false))).toMatchObject({ ok: true });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: x.p } })).result).toBe("线索流失");
    expect(await 凭证图(市管, x)).toBe(true);
    expect(await 列表(市管, x)).toBe(1);
    expect(await 凭证图(外市管, x)).toBe(false);
  });
});

/** 除凭证外的三样：客户页（带限定的客户取得到）、项目页、沟通附件 */
const 客户页 = async (u: 人, x: 料) => !!(await 作为(u, () => prisma.customer.findFirst({ where: { id: x.c }, select: { id: true } })));
const 项目页 = (u: 人, x: 料) => 作为(u, () => 读项目详情(mocks.user as never, x.p));
const 等市场复核 = (x: 料) => prisma.entLeadVerify.create({ data: { projectId: x.p, verdict: "初验无效", pending: "市场复核", invalidReason: 需附件的无效原因, verifiedById: 甲.id, verifiedAt: 刻 } });

describe("看不到客户的审批人：只多看到凭证这一样", () => {
  it("建线索的渠道运营：等他判、判完都打得开凭证，只读项目页上列出；客户页、沟通附件仍打不开", async () => {
    const x = await 造(甲, 甲, 渠运);
    expect(await 凭证图(渠运, x), "没轮到他判").toBe(false);
    await 等市场复核(x);
    const 核 = async (时: string) => {
      expect(await 凭证图(渠运, x), 时).toBe(true);
      expect(await 客户页(渠运, x), 时).toBe(false);
      expect(await 沟通图(渠运, x), 时).toBe(false);
      const 页 = await 项目页(渠运, x);
      expect(页.种, 时).toBe("有");
      const 文 = JSON.stringify(页);
      expect(文, 时).toContain(x.证.id);
      expect(文, 时).not.toContain(x.图.id);
    };
    await 核("等他判");
    expect(await 作为(渠运, () => 市场复核(渠运, x.p, false))).toMatchObject({ ok: true });
    await 核("判完");
  });
  it("无主线索复核人：等他判、判完都打得开凭证；客户页、项目页、沟通附件仍打不开", async () => {
    const 兜底 = await 造人("兜底", "SALES", "channel_ops");
    const 旁人 = await 造人("旁人", "SALES", "channel_ops");
    await setSetting(无主线索复核人键, 兜底.id);
    invalidateSettingsCache();
    const x = await 造(甲, 甲, 老板);
    expect(await 凭证图(兜底, x), "没轮到他判").toBe(false);
    await 等市场复核(x);
    const 核 = async (时: string) => {
      expect(await 凭证图(兜底, x), 时).toBe(true);
      expect(await 凭证图(旁人, x), 时).toBe(false);
      expect(await 客户页(兜底, x), 时).toBe(false);
      expect((await 项目页(兜底, x)).种, 时).not.toBe("有");
      expect(await 沟通图(兜底, x), 时).toBe(false);
    };
    await 核("等他判");
    expect(await 作为(兜底, () => 市场复核(兜底, x.p, false))).toMatchObject({ ok: true });
    await 核("判完");
  });
  it("只给他审的那条线索上、已经挂上的凭证：同客户别的线索的、还没挂上的、客户或项目进了回收站的都不给", async () => {
    const x = await 造(甲, 甲, 渠运);
    await 等市场复核(x);
    const q = (await prisma.project.create({ data: { name: "二号线索", customerId: x.c, ownerId: 甲.id, creatorId: 甲.id, phase: "线索", node: "线索验证" } })).id;
    const 改 = (data: object) => prisma.entInvalidProof.update({ where: { attachmentId: x.证.id }, data });
    await 改({ projectId: q });
    expect(await 凭证图(渠运, x), "别的线索").toBe(false);
    await 改({ projectId: x.p, usedAt: null });
    expect(await 凭证图(渠运, x), "没挂上").toBe(false);
    await 改({ usedAt: 刻 });
    expect(await 凭证图(渠运, x)).toBe(true);
    await defaultClient.project.update({ where: { id: x.p }, data: { deletedAt: 刻 } });
    expect(await 凭证图(渠运, x), "项目已删").toBe(false);
    await defaultClient.project.update({ where: { id: x.p }, data: { deletedAt: null } });
    await prisma.customer.update({ where: { id: x.c }, data: { deletedAt: 刻 } });
    expect(await 凭证图(渠运, x), "客户已删").toBe(false);
  });
});

const 待办里 = async (u: 人) => (await 作为(u, () => 待我复核的(u))).map((r) => ({ 线索: r.projectId, 证: (r.无效凭证 ?? []).map((c) => c.attachmentId) }));

describe("「待复核的线索」里直接摆凭证", () => {
  it("无主线索复核人、建线索的渠道运营、终判的系统管理员：轮到自己的那条带着凭证，每份都打得开；没凭证的不带", async () => {
    const 兜底 = await 造人("兜底", "SALES", "channel_ops");
    await setSetting(无主线索复核人键, 兜底.id);
    invalidateSettingsCache();
    const 无主 = await 造(甲, 甲, 老板), 渠建 = await 造(甲, 甲, 渠运), 没证 = await 造(甲, 甲, 老板);
    for (const x of [无主, 渠建, 没证]) await 等市场复核(x);
    await prisma.entInvalidProof.deleteMany({ where: { attachmentId: 没证.证.id } });
    const 兜 = await 待办里(兜底);
    expect(兜).toHaveLength(2);
    expect(兜).toEqual(expect.arrayContaining([{ 线索: 无主.p, 证: [无主.证.id] }, { 线索: 没证.p, 证: [] }]));
    expect(await 凭证图(兜底, 无主)).toBe(true);
    expect(await 待办里(渠运)).toEqual([{ 线索: 渠建.p, 证: [渠建.证.id] }]);
    await prisma.entLeadVerify.update({ where: { projectId: 无主.p }, data: { pending: "总管理终判" } });
    expect(await 待办里(老板)).toContainEqual({ 线索: 无主.p, 证: [无主.证.id] });
  });
  it("没挂上的凭证不带；客户在公海时文件名里的号码打码", async () => {
    const x = await 造(甲, 甲, 渠运);
    await 等市场复核(x);
    await prisma.entInvalidProof.update({ where: { attachmentId: x.证.id }, data: { usedAt: null } });
    expect(await 待办里(渠运)).toEqual([{ 线索: x.p, 证: [] }]);
    await prisma.entInvalidProof.update({ where: { attachmentId: x.证.id }, data: { usedAt: 刻 } });
    const 号 = "139" + "0".repeat(7) + "1";
    await prisma.attachment.update({ where: { id: x.证.id }, data: { name: `${号}.png` } });
    await prisma.customerPool.create({ data: { customerId: x.c, reason: "x" } as never });
    const 名 = (await 作为(渠运, () => 待我复核的(渠运)))[0].无效凭证![0].name;
    expect(名).not.toContain(号);
  });
  it.each([false, true])("条数多了不逐条查库（公海按业务线=%s）：1 条和 12 条查凭证相关的句数一样", async (开) => {
    await setSetting("enterprise.pool_by_line.on", 开);
    await prisma.entMember.update({ where: { userId: 渠运.id }, data: { line: "外贸" } });
    invalidateSettingsCache();
    const { 待复核带凭证 } = await import("@/lib/enterprise/invalid-proof-view");
    const 们: { projectId: string; 步: string }[] = [];
    const 加 = async () => { const x = await 造(甲, 甲, 渠运); await 等市场复核(x); 们.push({ projectId: x.p, 步: "市场复核" }); };
    const 数 = async () => {
      const 表 = ["customer", "project", "entInvalidProof", "attachment", "customerPool", "entLeadVerify", "entLeadVerifyLog", "projectMember", "customerCreator"] as const;
      const 盯 = 表.map((t) => vi.spyOn(defaultClient[t] as unknown as { findMany: () => unknown }, "findMany"));
      const 限 = 表.map((t) => vi.spyOn(prisma[t] as unknown as { findMany: () => unknown }, "findMany"));
      const r = await 作为(渠运, () => 待复核带凭证(渠运, 们));
      const n = [...盯, ...限].reduce((a, s) => a + s.mock.calls.length, 0);
      [...盯, ...限].forEach((s) => s.mockRestore());
      expect(r.every((x) => x.无效凭证?.length === 1)).toBe(true);
      return n;
    };
    await 加();
    await 数(); // 热一遍，组织、规则进缓存
    const 一 = await 数();
    for (let i = 0; i < 11; i++) await 加();
    expect(一).toBeGreaterThan(0);
    expect(await 数()).toBe(一);
  });
});

describe("能管公海：客户或项目真在公海才算（末轮总控定 A）", () => {
  it.each([false, true])("公海按业务线=%s：不带他的销售管理、别线总管理，没进公海打不开；客户或项目进了公海照旧（别线按线遮）", async (开) => {
    await setSetting("enterprise.pool_by_line.on", 开);
    const 外销管 = await 造人("外销管", "SALES", "sales_mgr"), 别线总管 = await 造人("别线总管", "SALES", "director");
    await prisma.entMember.update({ where: { userId: 别线总管.id }, data: { line: "外贸" } });
    invalidateSettingsCache();
    const x = await 造(甲, 甲, 甲);
    await prisma.customer.update({ where: { id: x.c }, data: { bizLine: "内贸" } });
    await prisma.project.update({ where: { id: x.p }, data: { bizLine: "内贸" } });
    for (const u of [外销管, 别线总管]) {
      expect(await 沟通图(u, x), u.name).toBe(false);
      expect(await 凭证图(u, x), u.name).toBe(false);
    }
    for (const u of [销管, 老板]) expect(await 凭证图(u, x), u.name).toBe(true);
    // 只有项目在公海
    await prisma.project.update({ where: { id: x.p }, data: { pooledAt: 刻 } });
    expect(await 凭证图(外销管, x), "项目在公海").toBe(true);
    expect(await 凭证图(别线总管, x), "项目在公海、别线").toBe(!开);
    // 只有客户在公海
    await prisma.project.update({ where: { id: x.p }, data: { pooledAt: null } });
    await prisma.customerPool.create({ data: { customerId: x.c, reason: "x" } as never });
    expect(await 凭证图(外销管, x), "客户在公海").toBe(true);
    expect(await 凭证图(别线总管, x), "客户在公海、别线").toBe(!开);
  });
  it.each([false, true])("公海按业务线=%s：公海里的无效客户，本线普通销售看得到凭证（总控定 B，行为不动）；别线的按线遮", async (开) => {
    await setSetting("enterprise.pool_by_line.on", 开);
    const 外贸销售 = await 造人("外贸销售", "SALES", "sales");
    await prisma.entMember.update({ where: { userId: 外贸销售.id }, data: { line: "外贸" } });
    invalidateSettingsCache();
    const x = await 造(甲, 甲, 甲);
    await prisma.customer.update({ where: { id: x.c }, data: { bizLine: "内贸" } });
    await prisma.project.update({ where: { id: x.p }, data: { bizLine: "内贸", result: "线索流失" } });
    await prisma.customerPool.create({ data: { customerId: x.c, reason: "x" } as never });
    expect(await 凭证图(乙, x)).toBe(true);
    expect(await 列表(乙, x)).toBe(1);
    expect(await 凭证图(外贸销售, x)).toBe(!开);
  });
});

describe("旧复核人（末轮总控定 C）", () => {
  it("判完换了角色照给；设了「只看某人」的，不在他范围里的不给、在范围里的照给", async () => {
    const x = await 造(甲, 甲, 渠运);
    await 等市场复核(x);
    expect(await 作为(市管, () => 市场复核(市管, x.p, false))).toMatchObject({ ok: true });
    await prisma.entMember.update({ where: { userId: 市管.id }, data: { bizRole: "sales" } });
    expect(await 凭证图(市管, x), "换角色").toBe(true);
    await prisma.entMember.update({ where: { userId: 市管.id }, data: { bizRole: "marketing_mgr" } });
    await setSetting(只看某人键, { [市管.id]: 乙.id });
    invalidateSettingsCache();
    expect(await 凭证图(市管, x), "只看乙").toBe(false);
    expect((await 作为(市管, () => 读项目详情(mocks.user as never, x.p)).then((r) => JSON.stringify(r)).catch(() => ""))).not.toContain(x.证.id);
    await setSetting(只看某人键, { [市管.id]: 甲.id });
    invalidateSettingsCache();
    expect(await 凭证图(市管, x), "只看甲").toBe(true);
  });
  it("只看某人、又在同客户别的线索组里：他判过的那条不在范围里，也不给", async () => {
    const x = await 造(甲, 甲, 渠运, [市管]);
    await prisma.entLeadVerifyLog.create({ data: { projectId: x.p, step: "市场复核", verdict: "无效", userId: 市管.id } });
    expect(await 凭证图(市管, x)).toBe(true);
    await setSetting(只看某人键, { [市管.id]: 乙.id });
    invalidateSettingsCache();
    expect(await 凭证图(市管, x)).toBe(false);
    expect(await 列表(市管, x)).toBe(0);
  });
});

describe("同客户另一条项目的组员（总控定 A）", () => {
  it("只在二号线索当组员：一号线索的沟通图、凭证都打不开、列表不出；进了一号线索的组就看得到", async () => {
    const x = await 造(甲, 甲, 甲, [乙]);
    expect(await 客户页(乙, x)).toBe(true);
    expect(await 沟通图(乙, x)).toBe(false);
    expect(await 凭证图(乙, x)).toBe(false);
    expect(await 列表(乙, x)).toBe(0);
    await prisma.projectMember.create({ data: { projectId: x.p, userId: 乙.id, inviteStatus: "JOINED" } });
    expect(await 沟通图(乙, x)).toBe(true);
    expect(await 凭证图(乙, x)).toBe(true);
  });
  it("客户负责人、他的销售管理照给：项目是别人负责的、自己又在二号线索的组里也一样", async () => {
    const 丙 = await 造人("丙", "SALES", "sales");
    const x = await 造(丙, 丙, 丙, [乙, 销管]);
    await prisma.customer.update({ where: { id: x.c }, data: { salesOwnerId: 乙.id } });
    for (const u of [乙, 销管]) {
      expect(await 凭证图(u, x), u.name).toBe(true);
      expect(await 列表(u, x), u.name).toBe(1);
    }
  });
});

it("删凭证：不该看的人回 404，看得到但不是上传人的回 403，都没删掉", async () => {
  const x = await 造(甲, 甲, 甲);
  const 删 = async (u: 人) => (await 作为(u, () => 删附件口(new Request("http://x/a", { method: "DELETE" }), { params: Promise.resolve({ id: x.证.id }) }))).status;
  expect(await 删(渠运)).toBe(404);
  expect(await 删(销管)).toBe(403);
  expect(await 删(甲)).toBe(403); // 已挂上的，上传人也不能删
  expect(await prisma.attachment.count({ where: { id: x.证.id } })).toBe(1);
});

it("页面上列凭证的地方都先过这一道遮挡", () => {
  for (const f of ["src/app/(app)/customers/[id]/page.tsx", "src/app/(app)/projects/[id]/load.ts"]) {
    const 行 = fs.readFileSync(f, "utf8").split("\n").filter((l) => l.includes("列无效凭证({"));
    expect(行.length, f).toBeGreaterThan(0);
    for (const l of 行) expect(l, f).toContain("看得到的凭证们(");
  }
});
