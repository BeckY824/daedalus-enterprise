/**
 * 按人三个率（T-0865）：首通响应、有效沟通响应、转化。时刻一律固定毫秒注入：
 * 周一 = 按纪元毫秒推出来的一个普通上班周的周一（不读今天、不写日历日期），墙钟按北京时间。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 按人三率, 带三率 } from "@/lib/enterprise/response-rates";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 写能力开关 } from "@/lib/capability-store";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 执行项目合并, 撤回项目合并 } from "@/lib/enterprise/project-merge";
import { 设停表开关, 存停表设置 } from "@/lib/enterprise/stop-clock-settings";
import { 设公司自定日, 设免打扰 } from "@/lib/enterprise/cn-workday";

const 天 = 86_400_000;
/** 北京时间周一 00:00（纪元第 0 天是周四，+4 天是周一） */
const 周一 = (4 + 3205 * 7) * 天 - 8 * 3_600_000;
const 时 = (第几天: number, 点: number, 分 = 0) => new Date(周一 + 第几天 * 天 + 点 * 3_600_000 + 分 * 60_000);
const 段 = { from: 时(-7, 0), to: 时(21, 0) };
const 现在 = 时(14, 12);

let 王: { id: string }, 李: { id: string }, 客户: { id: string };
let 序 = 0;

async function 分(o: { to?: string; at: Date; replyStartAt?: Date; phase?: string }) {
  const to = o.to ?? 王.id;
  const p = await prisma.project.create({ data: { customerId: 客户.id, creatorId: 李.id, ownerId: to, name: `p${++序}`, phase: o.phase ?? "线索", node: "线索验证", createdAt: o.at, replyStartAt: o.replyStartAt } });
  await prisma.entLeadAssign.create({ data: { projectId: p.id, toUserId: to, byUserId: 李.id, createdAt: o.at, month: "m" } });
  return p;
}
async function 记(projectId: string, at: Date, o: { content?: string; ownerId?: string; type?: string } = {}) {
  await prisma.followUp.create({ data: {
    customerId: 客户.id, ownerId: o.ownerId ?? 王.id, type: o.type ?? "CALL", title: "电话沟通", content: o.content ?? "和客户确认了型号和交期，下周发方案", createdAt: at,
    projectNode: { create: { projectId, node: "线索验证" } },
  } });
}
const 王的 = async (at = 现在) => (await 按人三率([王.id], { ...段, 现在: at })).get(王.id)!;

beforeEach(async () => {
  await resetDb();
  王 = await prisma.user.create({ data: { email: "w@t", password: "x", name: "王", role: "SALES" } });
  李 = await prisma.user.create({ data: { email: "l@t", password: "x", name: "李", role: "SALES" } });
  客户 = await prisma.customer.create({ data: { name: "云帆科技", phone: "13900000001", salesOwnerId: 王.id } });
});
afterAll(async () => void (await prisma.$disconnect()));

describe("响应", () => {
  it("时限内算、时限外不算；别人代记、跟进任务不算", async () => {
    const 内 = await 分({ at: 时(0, 10) });
    await 记(内.id, 时(0, 11, 20)); // 30 + 30 + 30 分钟内
    const 外 = await 分({ at: 时(0, 10) });
    await 记(外.id, 时(0, 11, 40));
    const 代 = await 分({ at: 时(0, 10) });
    await 记(代.id, 时(0, 10, 5), { ownerId: 李.id });
    await 记(代.id, 时(0, 10, 6), { type: "TASK" });
    expect(await 王的()).toMatchObject({ 首通: { 分子: 1, 分母: 3 }, 有效: { 分子: 1, 分母: 3 } });
  });

  it("时限内只记占位词：首通算、有效不算", async () => {
    const p = await 分({ at: 时(0, 10) });
    await 记(p.id, 时(0, 10, 10), { content: "已联系" });
    expect(await 王的()).toMatchObject({ 首通: { 分子: 1, 分母: 1 }, 有效: { 分子: 0, 分母: 1 } });
  });

  it("夜里分的顺延到次日早上算时限内", async () => {
    const p = await 分({ at: 时(0, 23) });
    await 记(p.id, 时(1, 9, 20));
    expect(await 王的()).toMatchObject({ 首通: { 分子: 1, 分母: 1 } });
  });

  it("时限没到不进分母", async () => {
    await 分({ at: 时(0, 10) });
    expect((await 王的(时(0, 11))).首通).toEqual({ 分子: 0, 分母: 0 });
    expect((await 王的(时(0, 12))).首通).toEqual({ 分子: 0, 分母: 1 });
  });

  it("指定了回复时间：那一刻 +60 再 +30 分钟；还没到不进分母", async () => {
    const p = await 分({ at: 时(0, 10), replyStartAt: 时(1, 14) });
    await 记(p.id, 时(1, 15, 20));
    expect((await 王的(时(1, 15))).首通.分母).toBe(0);
    expect((await 王的()).首通).toEqual({ 分子: 1, 分母: 1 });
  });

  it("同一项目分给同一人两次只算一次；时段外的分配不算", async () => {
    const p = await 分({ at: 时(0, 10) });
    await prisma.entLeadAssign.create({ data: { projectId: p.id, toUserId: 王.id, byUserId: 李.id, createdAt: 时(2, 10), month: "m" } });
    await 分({ at: 时(-10, 10) });
    expect((await 王的()).首通.分母).toBe(1);
  });
});

describe("转化与挂行", () => {
  it("同 渠道转化：从线索起步里进了商机的；只给传进来的行挂，不加行、不换序", async () => {
    await 分({ at: 时(0, 10), phase: "商机" });
    for (let i = 0; i < 4; i++) await 分({ at: 时(0, 10) });
    await 分({ to: 李.id, at: 时(0, 10) });
    const 出 = await 带三率({ 按人: [{ id: 王.id }], 别的: 1 }, { ...段, 现在 });
    expect(出.别的).toBe(1);
    expect(出.按人.map((r) => r.id)).toEqual([王.id]);
    expect(出.按人[0].三率.转化).toEqual({ 分子: 1, 分母: 5 });
  });
});

describe("看的人不同、项目合并、按人停表", () => {
  beforeEach(() => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    invalidateSettingsCache();
    忘掉企业版范围();
    设公司自定日([]);
    设免打扰({ 起: 22, 止: 8.5 }, undefined);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    忘掉企业版范围();
  });

  it("总管理和主管看同一个人，三个率相同（没按时回的那条已转到主管圈外）", async () => {
    const 建 = async (email: string, role: string) => (await prisma.user.create({ data: { email, password: "x", name: email, role } })).id;
    const 老板 = await 建("boss@t", "ADMIN");
    const 主管 = await 建("mgr@t", "SALES");
    await prisma.entMember.createMany({ data: [{ userId: 老板, bizRole: "director" }, { userId: 主管, bizRole: "sales_mgr" }, { userId: 王.id, bizRole: "sales", managerId: 主管 }, { userId: 李.id, bizRole: "sales" }] });
    await setSetting("enterprise.rule.org_scope", true);
    const 回了 = await 分({ at: 时(0, 10), phase: "商机" });
    await 记(回了.id, 时(0, 10, 20));
    const 走了 = await 分({ at: 时(0, 10) });
    const 别家 = await prisma.customer.create({ data: { name: "远帆科技", phone: "13900000002", salesOwnerId: 李.id } });
    await prisma.project.update({ where: { id: 走了.id }, data: { ownerId: 李.id, customerId: 别家.id } });
    const 看 = (id: string) => 以谁的身份(id, async () => 王的());
    const 总 = await 看(老板);
    expect(总.首通).toEqual({ 分子: 1, 分母: 2 });
    expect(await 看(主管)).toEqual(总);
  });

  describe("合并（走真合并）", () => {
    const 并 = async (留: string, 掉: string) => {
      await prisma.entMember.upsert({ where: { userId: 王.id }, create: { userId: 王.id, bizRole: "sales" }, update: {} });
      await setSetting("business", { projectMode: true });
      const r = await 执行项目合并(prisma, 留, 掉, { id: 王.id, name: "王", role: "SALES" }, { 已核未开票: true, 现在: 时(0, 10, 30) });
      if (!r.ok) throw new Error(r.error);
      return r.mergeId;
    };
    const 撤 = async (id: string) => expect(await 撤回项目合并(prisma, id, { id: 王.id, name: "王", role: "SALES" }, 时(0, 13))).toMatchObject({ ok: true });

    it.each([["留下的也分给了他", true], ["留下的没分给他", false]] as const)("按时回过的项目并进另一条（%s）：合并前后首通、有效不变，撤回后也不变", async (_, 留也分) => {
      const 留 = await 分({ at: 时(0, 10) });
      if (!留也分) await prisma.entLeadAssign.deleteMany({ where: { projectId: 留.id } });
      const 掉 = await 分({ at: 时(0, 10) });
      await 记(掉.id, 时(0, 10, 20));
      const 前 = await 王的();
      expect(前).toMatchObject({ 首通: { 分子: 1, 分母: 留也分 ? 2 : 1 }, 有效: { 分子: 1, 分母: 留也分 ? 2 : 1 } });
      const id = await 并(留.id, 掉.id);
      expect(await prisma.followUpProject.count({ where: { projectId: 掉.id } })).toBe(0);
      expect(await 王的()).toEqual(前);
      await 撤(id);
      expect(await 王的()).toEqual(前);
    });

    it("合并后在留下的项目上按时回的，并掉的那条也算", async () => {
      const 留 = await 分({ at: 时(0, 10) });
      const 掉 = await 分({ at: 时(0, 10) });
      await 并(留.id, 掉.id);
      await 记(留.id, 时(0, 11));
      expect((await 王的()).首通).toEqual({ 分子: 2, 分母: 2 });
    });

    it("多层合并（甲并进乙、乙再并进丙）：按时回的仍算按时，合并后在丙上按时回的三条都算", async () => {
      const 丙 = await 分({ at: 时(0, 10) });
      const 乙 = await 分({ at: 时(0, 10) });
      const 甲 = await 分({ at: 时(0, 10) });
      await 记(甲.id, 时(0, 10, 20));
      const 前 = await 王的();
      expect(前).toMatchObject({ 首通: { 分子: 1, 分母: 3 }, 有效: { 分子: 1, 分母: 3 } });
      await 并(乙.id, 甲.id);
      await 并(丙.id, 乙.id);
      expect(await 王的()).toEqual(前);
      await 记(丙.id, 时(0, 11));
      expect(await 王的()).toMatchObject({ 首通: { 分子: 3, 分母: 3 }, 有效: { 分子: 3, 分母: 3 } });
    });
  });

  describe("按人停表", () => {
    const 开停表 = async () => {
      await 写能力开关("receive-calendar", true);
      invalidateSettingsCache();
      await 设停表开关(true, 时(-7, 0));
    };

    it("关接收两天、打开当天按时回的算按时；停表关着时照旧算没回；还没打开时限未到", async () => {
      await 存停表设置(王.id, { 接收: false }, 时(0, 9));
      await 存停表设置(王.id, { 接收: true }, 时(2, 9));
      const p = await 分({ at: 时(0, 10) });
      await 记(p.id, 时(2, 9, 20));
      expect((await 王的()).首通).toEqual({ 分子: 0, 分母: 1 });
      await 开停表();
      expect((await 王的()).首通).toEqual({ 分子: 1, 分母: 1 });
      expect((await 王的(时(1, 15))).首通).toEqual({ 分子: 0, 分母: 0 });
    });

    it("开着、这人没有停表时段：结果和关着一样", async () => {
      const 内 = await 分({ at: 时(0, 10) });
      await 记(内.id, 时(0, 11, 20));
      const 外 = await 分({ at: 时(0, 10) });
      await 记(外.id, 时(0, 11, 40));
      const 约 = await 分({ at: 时(0, 10), replyStartAt: 时(1, 14) });
      await 记(约.id, 时(1, 15, 20));
      const 关 = await 王的();
      expect(关.首通).toEqual({ 分子: 2, 分母: 3 });
      await 开停表();
      expect(await 王的()).toEqual(关);
    });
  });
});
