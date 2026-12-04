/**
 * 有效沟通二期（P-沟通-16）存库那一半：保存动作放行能存、回醒目原因；③ 记标记；三条无效的沟通对钟不生效（不拨钟、不重置额度），
 * 和拨钟 / 额度同一个函数（tri-state-quota.ts 无效沟通原因of）。纯判定见 ent-meaningless-p2.test.ts
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const 记 = vi.hoisted(() => ({ 开: false, 句: [] as string[], 们: new Set<{ $queryRawUnsafe: (sql: string) => Promise<unknown> }>() }));
vi.mock("@/generated/prisma", async (原) => {
  const m = await 原<typeof import("@/generated/prisma")>();
  class 记数Client extends m.PrismaClient {
    async $disconnect() {
      记.们.delete(this as never);
      return super.$disconnect();
    }
    constructor(o: ConstructorParameters<typeof m.PrismaClient>[0] = {}) {
      super({ ...o, log: [{ emit: "event", level: "query" }, ...((o?.log as never[]) ?? [])] } as never);
      (this as unknown as { $on: (e: string, f: (x: { query: string }) => void) => void }).$on("query", (e) => { if (记.开) 记.句.push(e.query); });
      // 量的时候每个客户端都要等日志齐（tests/query-log.ts 都等齐）；断开的不再算
      记.们.add(this as never);
    }
  }
  return { ...m, PrismaClient: 记数Client };
});
const mocks = vi.hoisted(() => ({ user: { id: "", name: "乙", email: "乙", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
/** 同事的客户（团队互看「加跟进」档）那条拼接 SQL 分支：单测里凑不出团队互看，开了这个开关就让 只读客户 直接说「加跟进」 */
const 互看 = vi.hoisted(() => ({ 加跟进: false }));
vi.mock("@/lib/team-scope", async (原) => {
  const m = await 原<typeof import("@/lib/team-scope")>();
  return { ...m, 只读客户: async (...a: Parameters<typeof m.只读客户>) => (互看.加跟进 ? ("加跟进" as const) : m.只读客户(...a)) };
});
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 二期起键, 首条起键, 首条状态of } from "@/lib/enterprise/tri-state-quota";
import { 读沟通判定须知 } from "@/lib/enterprise/meaningless-follow";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { saveFollowUp, 读同客户上一条 } from "@/app/(app)/customers/[id]/actions";
import { 读项目客户上一条 } from "@/app/(app)/projects/actions";
import { beijingDay } from "@/lib/business-clock";

/**
 * E-843：客户页状态条要比的「同客户上一条」（读同客户上一条）和保存时服务端 记重复标记 同口径；
 * 保存后固化（EntFollowJudgeNote）说的和状态条（首条状态of 带 复制）逐字一致
 */
const 句 = "客户在忙回头联系下周再约时间";
let 乙: string, 丙: string, 客户: string;
const 记一条 = (content: string) => saveFollowUp({ customerId: 客户, type: "PHONE", status: "已完成", content, occurredAt: `${beijingDay(new Date())} 00:00` });

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  乙 = (await prisma.user.create({ data: { email: "乙", name: "乙", title: "", role: "SALES", password: "x" } })).id;
  丙 = (await prisma.user.create({ data: { email: "丙", name: "丙", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: 乙, bizRole: "sales", line: "内贸" } });
  mocks.user = { ...mocks.user, id: 乙 };
  客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "", salesOwnerId: 乙, contacts: { create: { name: "甲联系人", phone: "13800000001", isPrimary: true } } } })).id;
  await prisma.project.create({ data: { name: "项目", customerId: 客户, ownerId: 乙, creatorId: 乙, phase: "线索", node: "线索验证" } });
  await setSetting(规则.无意义沟通拦.key, false);
  await setSetting(二期起键, new Date(Date.now() - 3600_000).toISOString());
  invalidateSettingsCache();
});
afterEach(async () => { await 等通知推完(); vi.unstubAllEnvs(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("读同客户上一条（只回布尔，不回上一条原文）", () => {
  it("没有上一条 = 不复制；不存在的客户说不在了；内容不是字符串不给", async () => {
    expect(await 读同客户上一条(客户, 句)).toEqual({ ok: true, 复制: false });
    expect((await 读同客户上一条("不存在", 句)).ok).toBe(false);
    expect((await 读同客户上一条(客户, undefined as never)).ok).toBe(false);
  });
  it("新口径（首条已启用）：状态条的布尔 = 保存时服务端比的结论，固化说和状态条同一句；跳过任务 / 提醒、同号留痕、已删；同事也一样；接口里没有原文字段", async () => {
    await setSetting(首条起键, new Date(Date.now() - 3600_000).toISOString());
    invalidateSettingsCache();
    expect(await 记一条(句)).toMatchObject({ ok: true });
    await prisma.followUp.create({ data: { type: "TASK", title: "待办", content: "别的内容别的内容", customerId: 客户, ownerId: 乙 } });
    await prisma.followUp.create({ data: { type: "PHONE", title: "同号再次录入", content: "留痕留痕留痕留痕", customerId: 客户, ownerId: 乙 } });
    await prisma.followUp.create({ data: { type: "PHONE", title: "", content: "删掉的删掉的删掉的", customerId: 客户, ownerId: 乙, deletedAt: new Date() } });
    const r = await 读同客户上一条(客户, ` ${句} `);
    expect(r).toEqual({ ok: true, 复制: true });
    expect(Object.keys(r).sort()).toEqual(["ok", "复制"]);
    expect(JSON.stringify(r)).not.toContain("客户在忙");
    for (const 噪声 of ["别的内容别的内容", "留痕留痕留痕留痕", "删掉的删掉的删掉的", "另一句"]) expect(await 读同客户上一条(客户, 噪声)).toEqual({ ok: true, 复制: false });
    expect(await 读同客户上一条(客户, "")).toEqual({ ok: true, 复制: false });
    mocks.user = { ...mocks.user, id: 丙 };
    const 同事 = await 读同客户上一条(客户, 句);
    if (同事.ok) { expect(Object.keys(同事).sort()).toEqual(["ok", "复制"]); expect(同事.复制).toBe(true); }
    mocks.user = { ...mocks.user, id: 乙 };
    const 须知 = await 读沟通判定须知();
    const 预览 = 首条状态of(句, "PHONE", { 占位词: 须知.占位词, 敷衍词: 须知.敷衍词, 门槛: 须知.门槛, 重复上一条: r.ok && r.复制 });
    expect(await 记一条(句)).toMatchObject({ ok: true });
    const 新 = await prisma.followUp.findFirstOrThrow({ where: { customerId: 客户, content: 句 }, orderBy: { createdAt: "desc" } });
    const 固化 = await prisma.entFollowJudgeNote.findUniqueOrThrow({ where: { followUpId: 新.id } });
    expect(固化.ok).toBe(false);
    expect(固化.text).toBe(预览.话);
    expect(固化.text).toBe("和同客户上一条一字不差（复制），不算");
  });
  it("不同句：布尔 false，固化也是有效", async () => {
    await setSetting(首条起键, new Date(Date.now() - 3600_000).toISOString());
    invalidateSettingsCache();
    await 记一条(句);
    const 另 = "另一句客户在忙回头联系下周再约时间";
    expect(await 读同客户上一条(客户, 另)).toEqual({ ok: true, 复制: false });
    expect(await 记一条(另)).toMatchObject({ ok: true });
    const 新 = await prisma.followUp.findFirstOrThrow({ where: { customerId: 客户, content: 另 } });
    expect((await prisma.entFollowJudgeNote.findUniqueOrThrow({ where: { followUpId: 新.id } })).ok).toBe(true);
  });
  it("老口径（首条没启用）：只认自己的、24 小时内的上一条；同事写的不算", async () => {
    await 记一条(句);
    expect(await 读同客户上一条(客户, 句)).toEqual({ ok: true, 复制: true });
    mocks.user = { ...mocks.user, id: 丙 };
    const r = await 读同客户上一条(客户, 句);
    if (r.ok) expect(r.复制).toBe(false);
  });
  it("公海未领的客户：回的也只有布尔（接口没有原文字段）", async () => {
    await setSetting(首条起键, new Date(Date.now() - 3600_000).toISOString());
    invalidateSettingsCache();
    await 记一条(句);
    await prisma.project.updateMany({ where: { customerId: 客户 }, data: { pooledAt: new Date() } });
    mocks.user = { ...mocks.user, id: 丙 };
    const r = await 读同客户上一条(客户, 句);
    expect(Object.keys(r).sort()).toEqual(r.ok ? ["ok", "复制"] : ["error", "ok"]);
    expect(JSON.stringify(r)).not.toContain("客户在忙");
  });
});

describe("读项目客户上一条（首页回收预警 / AI 项目沟通卡只有项目 id）", () => {
  it("按项目找到客户、给和 读同客户上一条 同一个布尔；项目不存在说不在了；没有原文字段", async () => {
    const 项目 = (await prisma.project.findFirstOrThrow({ where: { customerId: 客户 } })).id;
    expect(await 读项目客户上一条(项目, 句)).toEqual({ ok: true, 复制: false });
    await setSetting(首条起键, new Date(Date.now() - 3600_000).toISOString());
    invalidateSettingsCache();
    await 记一条(句);
    expect(await 读项目客户上一条(项目, 句)).toEqual(await 读同客户上一条(客户, 句));
    const r = await 读项目客户上一条(项目, 句);
    expect(r).toEqual({ ok: true, 复制: true });
    expect(Object.keys(r).sort()).toEqual(["ok", "复制"]);
    expect((await 读项目客户上一条("不存在", 句)).ok).toBe(false);
    expect((await 读项目客户上一条("", 句)).ok).toBe(false);
  });
  it("状态条（布尔 + 首条状态of）说的和保存后固化同一句", async () => {
    await setSetting(首条起键, new Date(Date.now() - 3600_000).toISOString());
    invalidateSettingsCache();
    await 记一条(句);
    const 项目 = (await prisma.project.findFirstOrThrow({ where: { customerId: 客户 } })).id;
    const r = await 读项目客户上一条(项目, 句);
    const 须知 = await 读沟通判定须知();
    const 复制 = r.ok === true && r.复制;
    expect(复制).toBe(true);
    const 预览 = 首条状态of(句, "PHONE", { 占位词: 须知.占位词, 敷衍词: 须知.敷衍词, 门槛: 须知.门槛, 重复上一条: 复制 });
    expect(await 记一条(句)).toMatchObject({ ok: true });
    const 新 = await prisma.followUp.findFirstOrThrow({ where: { customerId: 客户, content: 句 }, orderBy: { createdAt: "desc" } });
    expect((await prisma.entFollowJudgeNote.findUniqueOrThrow({ where: { followUpId: 新.id } })).text).toBe(预览.话);
  });
});
