/**
 * T-0811：自动分配（付费开关）关着时，市场成员查重撞上公海客户改成「领取并指定分配」。
 *   - 能指定谁 = 平时指定分配那份名单和判断（同线、没暂停、在职），另去掉原负责人、自己；服务端核，不信页面
 *   - 领取和分配一个事务：任何一步不成，客户还在公海、一行不写
 *   - 计数、日志、通知、回复时限同自动那条路，分配方式记「指定分配」
 *   - 开着（含没设）照旧自动分，交了人也不认
 * 时钟固定（只换 Date），数据全是编的
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "t", role: "SALES", title: "", avatar: null as string | null }, 核完后: null as null | (() => Promise<unknown>) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
// 核完人到真写之间插一脚（并发）
vi.mock("@/lib/enterprise/dedupe-claim-designate", async (原) => {
  const m = await 原<typeof import("@/lib/enterprise/dedupe-claim-designate")>();
  return { ...m, 指定领问题: async (...a: Parameters<typeof m.指定领问题>) => { const r = await m.指定领问题(...a); await mocks.核完后?.(); return r; } };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 回填放回人列 } from "./helpers/pool-prev-owner-seed";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 只看某人键 } from "@/lib/enterprise/org-core";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 自动分配不参与key, 不设配额key, 本月已分 } from "@/lib/enterprise/lead-assign";
import { 查重领取口径 } from "@/lib/enterprise/dedupe-claim";
import { 默认组织规则 } from "@/lib/project/org-rules";
import { 盘点超时链, 超时提醒到期, 超时转生效key } from "@/lib/enterprise/reply-overdue";
import { 查重领取, 查重领取框数据 } from "@/app/(app)/customers/pool-actions";

const 此刻 = new Date(1_700_013_600_000); // 编的工作日上午
const 键 = "auto-assign", 库键 = "enterprise.cap.auto-assign";
type 人 = { id: string; name: string };
let 总管: 人, 市场: 人, 市场二: 人, 甲: 人, 乙: 人, 丙: 人, 渠道: string;
let 序 = 0;
async function 造人(key: string, bizRole: string, line?: string): Promise<人> {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role: "SALES", password: "x", createdAt: new Date(此刻.getTime() - (100 - ++序) * 86_400_000) } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(line ? { line } : {}) } });
  return { id: u.id, name: u.name };
}
const 当 = (u: 人) => { mocks.user = { ...mocks.user, id: u.id, name: u.name }; 忘掉企业版范围(); };
const 拨 = async (开: boolean | undefined) => { await 写能力开关(键, 开); invalidateSettingsCache(); };
const 设 = async (k: string, v: unknown) => { await setSetting(k, v); invalidateSettingsCache(); };
async function 公海客户(原: 人 = 总管, bizLine = "内贸") {
  序++;
  const 号 = `1390000${String(序).padStart(4, "0")}`;
  const c = await prisma.customer.create({ data: { name: `编的公海客户${序}`, phone: "", salesOwnerId: 原.id, channelId: 渠道, bizLine } });
  await prisma.customerPool.create({ data: { customerId: c.id, userId: 原.id, reason: "手动", at: new Date(此刻.getTime() - 86_400_000) } });
  await 回填放回人列(prisma);
  const 联 = await prisma.contact.create({ data: { name: "王经理", phone: 号, isPrimary: true, customerId: c.id } });
  return {
    id: c.id,
    框: () => 查重领取框数据("手机号", 号),
    领: (给?: string | null) => 查重领取("手机号", 号, { type: "PHONE", content: "客户来电咨询报价", occurredAt: "2023-11-15 09:00" }, c.id, { 渠道, 对接人: { 原id: 联.id } }, undefined, 给),
  };
}
/** 一行不写：还在公海，没有新项目、沟通、分配记录、通知 */
async function 没动(id: string, 原: 人 = 总管) {
  const c = await prisma.customer.findUniqueOrThrow({ where: { id }, include: { pool: true } });
  expect([!!c.pool, c.salesOwnerId]).toEqual([true, 原.id]);
  expect([await prisma.project.count({ where: { customerId: id } }), await prisma.followUp.count({ where: { customerId: id } }), await prisma.entLeadAssign.count(), await prisma.entNotice.count({ where: { kind: { in: ["分配", "自动分配"] } } })]).toEqual([0, 0, 0, 0]);
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: 此刻 });
  mocks.核完后 = null;
  await resetDb();
  清能力缓存();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  序 = 0;
  总管 = await 造人("zong", "director");
  市场 = await 造人("shi", "channel_ops");
  市场二 = await 造人("shier", "marketing_mgr");
  甲 = await 造人("jia", "sales", "内贸");
  乙 = await 造人("yi", "sales", "内贸");
  丙 = await 造人("bing", "sales", "外贸");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.线索分配.key, true);
  await setSetting(超时转生效key, "2020-01-01T00:00:00.000Z");
  渠道 = (await prisma.channel.create({ data: { name: "展会", channelOwnerId: 总管.id } })).id;
  await 拨(false);
  当(市场);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 清能力缓存(); 忘掉企业版范围(); 查重领取口径.新建线索项目 = true; });
afterAll(async () => { await prisma.$disconnect(); });

const 选项 = async (x: { 框: () => ReturnType<typeof 查重领取框数据> }) => {
  const r = await x.框();
  if (!r.ok) throw new Error(r.error);
  return r.指定?.选项;
};

describe("关着：领取并指定分配", () => {
  it("选人框只列同线、能接的销售：别的线、市场、总管理、原负责人、停用的不列，暂停的灰着写原因；开着没有选人框", async () => {
    const x = await 公海客户();
    expect((await 选项(x))?.map((o) => o.value).sort()).toEqual([甲.id, 乙.id].sort());
    await 设(自动分配不参与key, { [乙.id]: "暂停" });
    expect(await 选项(x)).toMatchObject([{ value: 甲.id }, { value: 乙.id, disabled: true, label: expect.stringContaining("暂停") }]);
    expect((await 选项(await 公海客户(总管, "外贸")))?.map((o) => o.value)).toEqual([丙.id]);
    expect((await 选项(await 公海客户(甲)))?.map((o) => o.value)).toEqual([乙.id]);
    await 拨(undefined);
    expect(await 选项(x)).toBeUndefined();
  });

  it("领成：客户和新线索都给选的人（不是轮到的那位），记指定分配、计本月已分，沟通、日志、通知都在", async () => {
    const x = await 公海客户();
    expect(await x.领(乙.id)).toMatchObject({ ok: true, 接手人: 乙.name, 提示: expect.stringContaining("已领取并指定分配给") });
    expect(await prisma.customer.findUniqueOrThrow({ where: { id: x.id }, include: { pool: true } })).toMatchObject({ salesOwnerId: 乙.id, pool: null });
    const p = await prisma.project.findFirstOrThrow({ where: { customerId: x.id } });
    expect(p).toMatchObject({ ownerId: 乙.id, creatorId: 市场.id, assignMode: "指定分配", bizLine: "内贸" });
    expect(await prisma.entLeadAssign.findMany()).toMatchObject([{ projectId: p.id, toUserId: 乙.id, byUserId: 市场.id, way: "指定分配", counted: true, line: "内贸" }]);
    expect(await 本月已分(乙.id)).toBe(1);
    expect(await prisma.followUpProject.count({ where: { projectId: p.id } })).toBe(1);
    expect(await prisma.entNotice.findMany({ where: { userId: 乙.id, kind: "分配" } })).toMatchObject([{ title: expect.stringContaining("分给你") }]);
    expect((await prisma.auditLog.findFirstOrThrow({ where: { action: "claim", entityId: x.id } })).summary).toContain(`指定分配给「${乙.name}」`);
  });

  it("回复时限和自动那条路一样：从分配那一刻起算进提醒链", async () => {
    const 链 = async (给?: string) => {
      const x = await 公海客户();
      expect(await x.领(给)).toMatchObject({ ok: true });
      const p = await prisma.project.findFirstOrThrow({ where: { customerId: x.id } });
      const 记 = await prisma.entLeadAssign.findFirstOrThrow({ where: { projectId: p.id } });
      const 行 = (await 盘点超时链(超时提醒到期(new Date(记.createdAt.getTime() + 60_000)))).find((y) => y.id === p.id);
      return { 按分配: 行?.按分配, 回了: 行?.回了, 下一步: 行?.下一步, 从分配起: 行?.基?.getTime() === 记.createdAt.getTime(), 节点: p.node };
    };
    const 指 = await 链(甲.id);
    await 拨(true);
    expect(指).toEqual(await 链());
    expect(指).toMatchObject({ 按分配: true, 从分配起: true, 下一步: "提醒" });
  });

  it("只领旧项目那条路：选的人接手，方式记指定分配", async () => {
    查重领取口径.新建线索项目 = false;
    const x = await 公海客户();
    expect(await x.领(乙.id)).toMatchObject({ ok: true, 接手人: 乙.name });
    expect(await prisma.project.findMany({ where: { customerId: x.id } })).toMatchObject([{ ownerId: 乙.id, assignMode: "指定分配" }]);
  });
});

describe("服务端拒，一行不写", () => {
  it("没选人、自己、别的市场成员、总管理、别的线、原负责人、停用、暂停", async () => {
    const x = await 公海客户();
    for (const [给, 话] of [[undefined, /请选一位销售/], ["", /请选一位销售/], [市场.id, /不能指定给自己/], [市场二.id, /只能分给销售/], [总管.id, /只能分给销售/], [丙.id, /内贸/], ["没这人", /停用|不在组织/]] as const) {
      expect(await x.领(给)).toMatchObject({ ok: false, error: expect.stringMatching(话) });
      await 没动(x.id);
    }
    const y = await 公海客户(甲);
    expect(await y.领(甲.id)).toMatchObject({ ok: false, error: expect.stringContaining("原负责人") });
    await 没动(y.id, 甲);
    await 设(自动分配不参与key, { [乙.id]: "暂停" });
    expect(await x.领(乙.id)).toMatchObject({ ok: false, error: expect.stringContaining("暂停") });
    await prisma.user.update({ where: { id: 甲.id }, data: { active: false } });
    忘掉企业版范围();
    expect(await x.领(甲.id)).toMatchObject({ ok: false, error: expect.stringContaining("停用") });
    await 没动(x.id);
  });

  it("设了「只看某人」的销售：选人框不列，直接交也拒", async () => {
    const x = await 公海客户();
    await 设(只看某人键, { [乙.id]: 甲.id });
    忘掉企业版范围();
    expect((await 选项(x))?.map((o) => o.value)).toEqual([甲.id]);
    expect(await x.领(乙.id)).toMatchObject({ ok: false, error: expect.stringContaining("只看某人") });
    await 没动(x.id);
  });
  it("外贸客户不能给内贸销售；销售自己不能走这条路", async () => {
    const x = await 公海客户(总管, "外贸");
    expect(await x.领(甲.id)).toMatchObject({ ok: false, error: expect.stringContaining("外贸") });
    await 没动(x.id);
    当(甲);
    expect((await x.领(丙.id)).ok).toBe(false);
    当(总管); // 总管理也走这张卡：一样不能跨线
    const y = await 公海客户(市场二, "外贸");
    expect(await y.领(甲.id)).toMatchObject({ ok: false, error: expect.stringContaining("外贸") });
    await 没动(y.id, 市场二);
  });

  it("本月名额满、持有到上限：整笔回滚、不顺延给别人；名额满说和线索页同一句（T-0835），持有上限不露数", async () => {
    const x = await 公海客户();
    await 设(不设配额key, false);
    await prisma.entLeadQuota.create({ data: { userId: 甲.id, quota: 0, setById: 总管.id } });
    expect(await x.领(甲.id)).toMatchObject({ ok: false, error: expect.stringContaining("分满了：找他的上级调配额，或者分给别人") });
    await 没动(x.id);
    await 设("orgRules", { ...默认组织规则, 公海: { ...默认组织规则.公海, 持有上限开: true, 默认上限: 10, 每人上限: { [乙.id]: 0 } } });
    const r = await x.领(乙.id);
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("持有上限") });
    expect(r.ok ? "" : r.error).not.toMatch(/\d/);
    await 没动(x.id);
  });
});

describe("开关和并发", () => {
  it("开着（没设 / true）交了人也不认、说清重开；不交人照旧自动分", async () => {
    const x = await 公海客户();
    for (const v of [undefined, true]) {
      await 拨(v);
      expect(await x.领(乙.id)).toMatchObject({ ok: false, error: expect.stringMatching(/刚打开了自动分配.*重新打开/) });
      await 没动(x.id);
    }
    expect(await x.领()).toMatchObject({ ok: true, 接手人: 甲.name, 提示: expect.stringContaining("自动分配给") });
    expect(await prisma.entLeadAssign.findFirstOrThrow()).toMatchObject({ way: "自动分配" });
  });

  it("核完到写入之间：开关刚打开、人刚停用、刚暂停、客户刚被领走，都说得清、整笔不动", async () => {
    const 例: [string, () => Promise<unknown>, RegExp][] = [
      ["开关", () => prisma.setting.update({ where: { key: 库键 }, data: { value: "true" } }), /刚打开了自动分配/],
      ["停用", () => prisma.user.update({ where: { id: 乙.id }, data: { active: false } }), /停用/],
      ["暂停", () => prisma.setting.upsert({ where: { key: 自动分配不参与key }, create: { key: 自动分配不参与key, value: JSON.stringify({ [乙.id]: "暂停" }) }, update: { value: JSON.stringify({ [乙.id]: "暂停" }) } }), /刚被设成「暂停」/],
    ];
    for (const [名, 插, 话] of 例) {
      const x = await 公海客户();
      mocks.核完后 = 插;
      expect(await x.领(乙.id), 名).toMatchObject({ ok: false, error: expect.stringMatching(话) });
      mocks.核完后 = null;
      await 没动(x.id);
      await 拨(false);
      await prisma.user.update({ where: { id: 乙.id }, data: { active: true } });
      await 设(自动分配不参与key, {});
      忘掉企业版范围();
    }
    const y = await 公海客户();
    mocks.核完后 = async () => { await prisma.customer.update({ where: { id: y.id }, data: { salesOwnerId: 甲.id } }); await prisma.customerPool.delete({ where: { customerId: y.id } }); };
    expect(await y.领(乙.id)).toMatchObject({ ok: false, error: expect.stringContaining("刚被别人领走") });
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: y.id } })).salesOwnerId).toBe(甲.id);
    expect([await prisma.project.count(), await prisma.entLeadAssign.count(), await prisma.followUp.count()]).toEqual([0, 0, 0]);
  });
});
