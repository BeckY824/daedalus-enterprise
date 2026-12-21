/**
 * T-0704 审后修复（opus 必改 1）：不能领公海的人（渠道运营 / 市场管理）碰同线同名公海客户，走 E-850 第三条的「查重领取」，钥匙是客户名 / 公司名：
 *   - 同线公海同名：给「查重领取」种（不是「找销售领」那句死话）；用名字钥匙能建线索项目，创建人是市场成员本人、客户按规则自动分给销售、写了沟通
 *   - 别线公海同名（公海按业务线开着）：服务端拒，回话不带客户名和 id；客户还在公海、什么都没写
 *   - 客户id 不在同名命中里 / 缺 id / 标了无效：一律拒
 *   - 能领公海的销售碰同线同名公海客户：仍是「可领」（界面摆领取键）
 * 数据全是编的；时钟固定在启动时刻，不写日历日期。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "t", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { 回填放回人列 } from "./helpers/pool-prev-owner-seed";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { 公海按线开关key } from "@/lib/enterprise/pool-by-line-switch";
import { 客户名查重, 名撞说法 } from "@/lib/enterprise/dupe-ledger";
import { 查重领取, 查重领取框数据, type 查重领取沟通 } from "@/app/(app)/customers/pool-actions";

type 人 = { id: string; name: string };
let 总管: 人, 市场管理: 人, 渠运: 人, 销售管理甲: 人, 甲: 人, 乙: 人;
let 老渠道: string, 新渠道: string;
const 名 = "编的同名公海客户";
const 当 = (u: 人) => { mocks.user = { ...mocks.user, id: u.id, name: u.name }; };
async function 造人(key: string, name: string, bizRole: string, line: string): Promise<人> {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line } });
  return { id: u.id, name };
}
/** 公海客户：负责人是总管（部署前进公海的老数据），主联系人王经理 */
async function 公海客户(bizLine: string, 客户名 = 名) {
  const c = await prisma.customer.create({ data: { name: 客户名, phone: "", salesOwnerId: 总管.id, bizLine, channelId: 老渠道, attributionChannelId: 老渠道 } });
  await prisma.customerPool.create({ data: { customerId: c.id, userId: 总管.id, reason: "手动" } });
  await 回填放回人列(prisma);
  const 王 = await prisma.contact.create({ data: { name: "王经理", position: "采购", phone: "13900001111", isPrimary: true, customerId: c.id } });
  return { id: c.id, 王: 王.id };
}
const 两位 = (n: number) => String(n).padStart(2, "0");
const 沟通 = (): 查重领取沟通 => {
  const t = new Date();
  return { type: "PHONE", content: "客户来电咨询报价", occurredAt: `${t.getFullYear()}-${两位(t.getMonth() + 1)}-${两位(t.getDate())} ${两位(t.getHours())}:${两位(t.getMinutes())}` };
};
const 设线开关 = async (on: boolean) => { await setSetting(公海按线开关key, on); invalidateSettingsCache(); };

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  // 固定注入时钟：只冻 Date，取启动时刻
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(Date.now()));
  总管 = await 造人("boss", "总管某", "director", "内贸");
  市场管理 = await 造人("mm", "市场管理某", "marketing_mgr", "内贸");
  渠运 = await 造人("ops", "渠运某", "channel_ops", "内贸");
  销售管理甲 = await 造人("sm", "销售管理某", "sales_mgr", "内贸");
  甲 = await 造人("jia", "销售甲某", "sales", "内贸");
  乙 = await 造人("yi", "销售乙某", "sales", "内贸");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.线索分配.key, true);
  await setSetting(自动分配不参与key, { [总管.id]: "禁止", [销售管理甲.id]: "禁止" });
  invalidateSettingsCache();
  老渠道 = (await prisma.channel.create({ data: { name: "展会|首次", channelOwnerId: 总管.id } })).id;
  新渠道 = (await prisma.channel.create({ data: { name: "小红书|笔记", channelOwnerId: 总管.id } })).id;
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("T-0704 必改 1：市场管理 / 渠运碰同线同名公海客户，走查重领取（名字钥匙）建线索项目", () => {
  it("同线公海同名：结论是「查重领取」、带客户id、说法指向「按规则分配」，不再叫他找销售领", async () => {
    const c = await 公海客户("内贸");
    for (const 人 of [市场管理, 渠运]) {
      当(人);
      const r = await 客户名查重(人.id, null, 名);
      expect(r).toMatchObject({ 公海同名: { 种: "查重领取", 客户id: c.id, 按: "客户名" } });
      expect(名撞说法(r!)).toContain("按规则分配");
      expect(名撞说法(r!)).not.toContain("找销售或销售管理领取");
    }
  });

  it("市场管理用客户名钥匙领：建线索项目、创建人是他本人、客户自动分给销售、写了沟通、日志钥匙记「客户名」", async () => {
    const c = await 公海客户("内贸");
    当(市场管理);
    expect(await 查重领取框数据("客户名", 名, c.id)).toMatchObject({ ok: true, 新建线索项目: true });
    const r = await 查重领取("客户名", 名, 沟通(), c.id, { 渠道: 新渠道, 对接人: { 原id: c.王 } });
    if (!r.ok) throw new Error(r.error);
    expect([甲.name, 乙.name]).toContain(r.接手人);
    const 客 = await prisma.customer.findUniqueOrThrow({ where: { id: c.id }, include: { pool: true } });
    expect(客.pool).toBeNull();
    expect([甲.id, 乙.id]).toContain(客.salesOwnerId);
    const 项目们 = await prisma.project.findMany({ where: { customerId: c.id } });
    expect(项目们).toHaveLength(1);
    expect(项目们[0]).toMatchObject({ creatorId: 市场管理.id, ownerId: 客.salesOwnerId, assignMode: "自动分配", channelId: 新渠道, contactId: c.王 });
    expect(await prisma.followUp.count({ where: { customerId: c.id } })).toBe(1);
    const 日志 = await prisma.auditLog.findFirstOrThrow({ where: { action: "claim", entityId: c.id } });
    expect(JSON.parse(日志.detail ?? "{}")).toMatchObject({ 查重领取: true, 号码类型: "客户名" });
    expect(日志.summary).toContain("同名查重");
  });

  it("渠运用公司名钥匙同样能领（客户名没撞、公司撞上）", async () => {
    const c = await 公海客户("内贸", "编的另一个名字");
    await prisma.customer.update({ where: { id: c.id }, data: { school: "编的同名公司" } });
    当(渠运);
    expect(await 客户名查重(渠运.id, null, "没撞上的名字", "编的同名公司")).toMatchObject({ 公海同名: { 种: "查重领取", 客户id: c.id, 按: "公司名" } });
    const r = await 查重领取("公司名", "编的同名公司", 沟通(), c.id, { 渠道: 新渠道, 对接人: { 原id: c.王 } });
    expect(r.ok).toBe(true);
  });

  it("没写沟通：整笔不做，客户还在公海", async () => {
    const c = await 公海客户("内贸");
    当(市场管理);
    const r = await 查重领取("客户名", 名, { type: "PHONE", content: "  ", occurredAt: 沟通().occurredAt }, c.id, { 渠道: 新渠道, 对接人: { 原id: c.王 } });
    expect(r.ok).toBe(false);
    expect(await prisma.customerPool.count({ where: { customerId: c.id } })).toBe(1);
    expect(await prisma.project.count({ where: { customerId: c.id } })).toBe(0);
  });

  it("别线公海同名（公海按线开着）：结论只说别线；用名字钥匙领被服务端拒，回话没有客户名和 id，客户原样在公海", async () => {
    const c = await 公海客户("外贸");
    await 设线开关(true);
    当(市场管理);
    const 结论 = await 客户名查重(市场管理.id, null, 名);
    expect(结论).toMatchObject({ 公海同名: { 种: "别线", 客户名: null, 客户id: null } });
    const 框 = await 查重领取框数据("客户名", 名, c.id);
    const r = await 查重领取("客户名", 名, 沟通(), c.id, { 渠道: 新渠道, 对接人: { 原id: c.王 } });
    for (const 回 of [框, r]) {
      expect(回.ok).toBe(false);
      const 话 = JSON.stringify(回);
      expect(话).not.toContain(c.id);
      expect(话).not.toContain(名);
    }
    expect(await prisma.customerPool.count({ where: { customerId: c.id } })).toBe(1);
    expect(await prisma.project.count({ where: { customerId: c.id } })).toBe(0);
    expect(await prisma.followUp.count({ where: { customerId: c.id } })).toBe(0);
  });

  it("客户id 对不上同名命中（别的公海客户的 id）/ 不交 id：拒，那位客户没动", async () => {
    const 同名 = await 公海客户("内贸");
    const 别名 = await 公海客户("内贸", "编的完全不同的名字");
    当(市场管理);
    for (const id of [别名.id, null, "不存在的id"]) {
      const r = await 查重领取("客户名", 名, 沟通(), id, { 渠道: 新渠道, 对接人: { 原id: 同名.王 } });
      expect(r.ok).toBe(false);
    }
    expect(await prisma.customerPool.count()).toBe(2);
    expect(await prisma.project.count()).toBe(0);
  });

  it("标了无效的同名公海客户：不给「查重领取」种，也领不了", async () => {
    const c = await 公海客户("内贸");
    await prisma.customer.update({ where: { id: c.id }, data: { poolInvalidAt: new Date() } });
    当(市场管理);
    expect(await 客户名查重(市场管理.id, null, 名)).toMatchObject({ 公海同名: { 种: "不能领" } });
    expect((await 查重领取("客户名", 名, 沟通(), c.id, { 渠道: 新渠道, 对接人: { 原id: c.王 } })).ok).toBe(false);
    expect(await prisma.project.count()).toBe(0);
  });

  it("销售不走这条：能领公海的销售 / 销售管理仍是「可领」，名字钥匙对他们被拒（他们去公海领取）", async () => {
    const c = await 公海客户("内贸");
    for (const 人 of [甲, 销售管理甲]) {
      当(人);
      expect(await 客户名查重(人.id, null, 名)).toMatchObject({ 公海同名: { 种: "可领", 客户id: c.id } });
      expect((await 查重领取("客户名", 名, 沟通(), c.id, { 渠道: 新渠道, 对接人: { 原id: c.王 } })).ok).toBe(false);
    }
    expect(await prisma.project.count()).toBe(0);
  });
});
