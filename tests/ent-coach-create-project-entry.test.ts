/**
 * P-教练-26 真入口（1212A-12 审后修第 4 条）：兼教练的销售在「自己已加入项目组」的客户下，走客户页真入口 给客户建项目 能建、按钮也摆；
 * 待批申请 / 纯教练 / 别的客户 / 退组后都不行。只放建项目这一件：改客户、联系人、待办、沟通照拦（数据层用例见 ent-coach-role-write-block）。
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null },
  /** 事务里（建项目起点那一步）插一手：模拟中途退组、试别的写 */
  钩: null as null | ((tx: import("@/generated/prisma").Prisma.TransactionClient) => Promise<void>),
}));
vi.mock("@/lib/project/first-node-db", async (原) => {
  const m = await 原<typeof import("@/lib/project/first-node-db")>();
  return { ...m, 新项目起点: async (...a: Parameters<typeof m.新项目起点>) => { if (mocks.钩 && a[1]?.db) await mocks.钩(a[1].db); return m.新项目起点(...a); } };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma, defaultClient } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 给客户建项目, 建项目带走的项目, 新项目分配数据 } from "@/app/(app)/customers/[id]/project-actions";
import { 教练可建项目, 看全部 } from "@/lib/team-scope";
import { 北京日期 } from "./helpers/beijing-date";

let 兼: string, 纯: string, 同事: string;
let 进组客: string, 待批客: string, 别客: string;
let 序 = 0;
const 当 = (id: string) => { mocks.user = { ...mocks.user, id }; };
const 客 = async (owner: string) => (await prisma.customer.create({ data: { name: `客户${++序}`, phone: `1381111${String(序).padStart(4, "0")}`, salesOwnerId: owner, contacts: { create: { name: "联系人" } } } })).id;
const 项 = async (customerId: string, owner: string) => (await prisma.project.create({ data: { name: `项目${++序}`, customerId, ownerId: owner, creatorId: owner, phase: "商机", node: "明确需求" } })).id;
const 建 = (我: string, customerId: string) => 以谁的身份(我, () => 给客户建项目({
  customerId,
  项目: { name: `新项目${++序}`, amount: 0, currency: "CNY", ownerId: 我, 业务线: "内贸" },
  跟进: { type: "PHONE", content: "聊了需求", occurredAt: `${北京日期()} 00:00`, 节点: "潜客培育", 明确回复: false },
}));
const 重算 = () => { invalidateSettingsCache(); 忘掉企业版范围(); };

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  const 号 = async (id: string, bizRole: string) => {
    await prisma.user.create({ data: { id, email: `${id}@x.com`, name: id, title: "", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: id, bizRole } });
  };
  兼 = "cp_both"; 纯 = "cp_pure"; 同事 = "cp_peer";
  await 号(兼, "sales,coach"); await 号(纯, "coach"); await 号(同事, "sales");
  await setSetting(规则.按组织看客户.key, true);
  进组客 = await 客(同事); 待批客 = await 客(同事); 别客 = await 客(同事);
  const p1 = await 项(进组客, 同事); const p2 = await 项(待批客, 同事); await 项(别客, 同事);
  await prisma.projectMember.create({ data: { projectId: p1, userId: 兼, inviteStatus: "JOINED" } });
  await prisma.projectMember.create({ data: { projectId: p1, userId: 纯, inviteStatus: "JOINED" } });
  await prisma.projectMember.create({ data: { projectId: p2, userId: 兼, inviteStatus: "INVITED" } });
  重算();
});

describe("兼教练在已入组客户下建项目：真入口 给客户建项目", () => {
  it("已入组：能建，负责人默认本人，按钮判定也放行；待办 / 联系人仍拦", async () => {
    当(兼);
    const r = await 建(兼, 进组客);
    expect(r.ok, JSON.stringify(r)).toBe(true);
    if (!r.ok) return;
    expect((await prisma.project.findUniqueOrThrow({ where: { id: r.projectId } })).ownerId).toBe(兼);
    expect(await prisma.followUpProject.count({ where: { projectId: r.projectId } })).toBe(1); // 建项目带出的首条沟通一并落
    expect(await 以谁的身份(兼, () => 教练可建项目(defaultClient, 进组客))).toBe(true);
    const 拦 = async (f: () => Promise<unknown>) => { try { await f(); return "放行"; } catch (e) { return (e as { code?: string }).code === "CRM_READONLY" ? "拦" : "别的错"; } };
    expect(await 以谁的身份(兼, () => 拦(() => prisma.task.create({ data: { title: "x", customerId: 进组客, ownerId: 兼 } })))).toBe("拦");
    expect(await 以谁的身份(兼, () => 拦(() => prisma.contact.create({ data: { name: "x", customerId: 进组客 } })))).toBe("拦");
  });
  it("只有待批申请：不能建、按钮判定不放行", async () => {
    当(兼);
    expect(await 建(兼, 待批客)).toMatchObject({ ok: false });
    expect(await 以谁的身份(兼, () => 教练可建项目(defaultClient, 待批客))).toBe(false);
    expect(await prisma.project.count({ where: { customerId: 待批客 } })).toBe(1);
  });
  it("别的客户（没进组）：不能建", async () => {
    当(兼);
    expect(await 建(兼, 别客)).toMatchObject({ ok: false });
    expect(await 以谁的身份(兼, () => 教练可建项目(defaultClient, 别客))).toBe(false);
  });
  it("纯教练（不兼销售）即使在组里：不能建", async () => {
    当(纯);
    expect(await 建(纯, 进组客)).toMatchObject({ ok: false });
    expect(await 以谁的身份(纯, () => 教练可建项目(defaultClient, 进组客))).toBe(false);
  });
  it("退组后（成员行删掉）：不能建", async () => {
    当(兼);
    await prisma.projectMember.deleteMany({ where: { userId: 兼 } });
    重算();
    expect(await 建(兼, 进组客)).toMatchObject({ ok: false });
    expect(await 以谁的身份(兼, () => 教练可建项目(defaultClient, 进组客))).toBe(false);
  });
  it("带走预览入口（建项目带走的项目）对已入组客户不再被「同事的客户」提前打回：不抛错、回 0 个", async () => {
    当(兼);
    expect(await 以谁的身份(兼, () => 建项目带走的项目(进组客, { ownerId: 兼, 分配方式: 0 }))).toEqual({ 项目数: 0, 项目: [] });
  });
});

describe("兼教练在同事的客户下建项目：负责人只许本人、事务只放首条沟通 / 最近跟进", () => {
  let 市: string, 销: string, 市客: string, 市客别项目: string;
  const 只自己话 = "在同事的客户下建项目，只能自己负责";
  const 带方式建 = (我: string, customerId: string, 项目: Record<string, unknown>) => 以谁的身份(我, () => 给客户建项目({
    customerId,
    项目: { name: `新项目${++序}`, amount: 0, currency: "CNY", ownerId: 我, 业务线: "内贸", ...项目 } as never,
    跟进: { type: "PHONE", content: "聊了需求", occurredAt: `${北京日期()} 00:00`, 节点: "潜客培育", 明确回复: false },
  }));
  beforeEach(async () => {
    mocks.钩 = null;
    市 = "cp_market"; 销 = "cp_sales";
    await prisma.user.create({ data: { id: 市, email: `${市}@x.com`, name: 市, title: "", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: 市, bizRole: "marketing_mgr" } });
    await prisma.user.create({ data: { id: 销, email: `${销}@x.com`, name: 销, title: "", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: 销, bizRole: "sales" } });
    市客 = await 客(市);
    市客别项目 = await 项(市客, 市);
    await prisma.projectMember.create({ data: { projectId: 市客别项目, userId: 兼, inviteStatus: "JOINED" } });
    重算();
    当(兼);
  });
  const 没动 = async () => {
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: 市客 } })).salesOwnerId).toBe(市);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 市客别项目 } })).ownerId).toBe(市);
    expect(await prisma.project.count({ where: { customerId: 市客 } })).toBe(1);
    expect(await prisma.followUp.count({ where: { customerId: 市客 } })).toBe(0);
  };
  it.each([
    ["指定别人", { 分配方式: 0, ownerId: "cp_sales" }],
    ["自动分配", { 分配方式: 1 }],
    ["放进公海", { 分配方式: 2 }],
    ["指定分配 + 定时", { 分配方式: 0, ownerId: "cp_sales", 定时分配: "到点再分" }],
    ["个人自持却夹带别人的 ownerId", { 分配方式: 4, ownerId: "cp_sales" }],
    ["暂不分配却夹带别人的 ownerId", { 分配方式: 3, ownerId: "cp_sales" }],
    ["不带分配方式、负责人是别人", { ownerId: "cp_sales" }],
  ])("市场手里的客户 + %s：服务端拒，客户和别的项目负责人都不变", async (_n, 项目) => {
    const r = await 带方式建(兼, 市客, 项目);
    expect(r).toMatchObject({ ok: false });
    if (!r.ok) expect(r.error).toContain(只自己话);
    await 没动();
  });
  it("个人自持 / 暂不分配、负责人本人：能建，客户和别的项目负责人不变", async () => {
    for (const 分配方式 of [4, 3]) {
      const r = await 带方式建(兼, 市客, { 分配方式 });
      expect(r, JSON.stringify(r)).toMatchObject({ ok: true });
      if (r.ok) expect((await prisma.project.findUniqueOrThrow({ where: { id: r.projectId } })).ownerId).toBe(兼);
    }
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: 市客 } })).salesOwnerId).toBe(市);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 市客别项目 } })).ownerId).toBe(市);
  });
  it("建完按名下项目重算客户分配方式：原来空 / 和推出来的不同都跟着变，人工锁定的不动；都建得成", async () => {
    for (const [名, 原, 锁, 期望] of [["空", null, null, "个人自持"], ["不同", "自动分配", null, "个人自持"], ["锁定", "指定分配", "人工锁定", "指定分配"]] as const) {
      const c = await 客(市);
      const p = await 项(c, 市);
      await prisma.projectMember.create({ data: { projectId: p, userId: 兼, inviteStatus: "JOINED" } });
      await prisma.customer.update({ where: { id: c }, data: { assignWay: 原, assignLock: 锁 } });
      重算();
      const r = await 带方式建(兼, c, { 分配方式: 4 });
      expect(r, `${名}：${JSON.stringify(r)}`).toMatchObject({ ok: true });
      expect((await prisma.customer.findUniqueOrThrow({ where: { id: c } })).assignWay, 名).toBe(期望);
    }
  });
  it("事务中途已退组：不落项目、不落首条沟通", async () => {
    mocks.钩 = async (tx) => { await 看全部(() => tx.projectMember.deleteMany({ where: { userId: 兼 } })); };
    const r = await 带方式建(兼, 市客, { 分配方式: 4 });
    expect(r).toMatchObject({ ok: false });
    mocks.钩 = null;
    expect(await prisma.project.count({ where: { customerId: 市客 } })).toBe(1);
    expect(await prisma.followUp.count({ where: { customerId: 市客 } })).toBe(0);
    expect(await prisma.projectMember.count({ where: { userId: 兼, inviteStatus: "JOINED" } })).toBe(2); // 退组那一手随整笔回滚（兼教练有两条已加入：进组客那条 + 市客别项目那条；没回滚会是 0）
  });
  it("这条路径事务里，别的写（联系人、待办、别的项目）仍被拦", async () => {
    const 结果: string[] = [];
    const 试 = async (f: () => Promise<unknown>) => { try { await f(); 结果.push("放行"); } catch (e) { 结果.push((e as { code?: string }).code === "CRM_READONLY" ? "拦" : "别的错"); } };
    mocks.钩 = async (tx) => {
      // 事务内每试一次，失败会让 SQLite 事务照常往下走（只是抛 JS 错），所以逐个 try
      await 试(() => tx.contact.create({ data: { name: "x", customerId: 市客 } }));
      await 试(() => tx.task.create({ data: { title: "x", customerId: 市客, ownerId: 兼 } }));
      await 试(() => tx.project.update({ where: { id: 市客别项目 }, data: { name: "被改了" } }));
    };
    const r = await 带方式建(兼, 市客, { 分配方式: 4 });
    mocks.钩 = null;
    expect(r, JSON.stringify(r)).toMatchObject({ ok: true });
    expect(结果).toEqual(["拦", "拦", "拦"]);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 市客别项目 } })).name).not.toBe("被改了");
  });
  it("这条路径事务里，哪怕放开范围（看全部）也只许新建这一个项目、首条沟通、这位客户的最近跟进：别的项目 / 联系人 / 待办 / 客户其他字段 / 别的客户都拦", async () => {
    const 结果: Record<string, string> = {};
    const 他客 = await 客(同事);
    const 试 = async (名: string, f: () => Promise<unknown>) => { try { await 看全部(f); 结果[名] = "放行"; } catch (e) { 结果[名] = (e as { code?: string }).code === "CRM_READONLY" ? "拦" : "别的错"; } };
    mocks.钩 = async (tx) => {
      await 试("别的项目", () => tx.project.update({ where: { id: 市客别项目 }, data: { name: "被改了" } }));
      await 试("批量改项目", () => tx.project.updateMany({ where: { customerId: 市客 }, data: { name: "被改了" } }));
      await 试("删项目", () => tx.project.delete({ where: { id: 市客别项目 } }));
      await 试("联系人", () => tx.contact.create({ data: { name: "x", customerId: 市客 } }));
      await 试("待办", () => tx.task.create({ data: { title: "x", customerId: 市客, ownerId: 兼 } }));
      await 试("客户其他字段", () => tx.customer.update({ where: { id: 市客 }, data: { name: "被改了" } }));
      await 试("客户负责人", () => tx.customer.updateMany({ where: { id: 市客 }, data: { salesOwnerId: 兼 } }));
      await 试("分配方式夹带负责人", () => tx.customer.updateMany({ where: { id: 市客 }, data: { assignWay: "指定分配", salesOwnerId: 兼 } }));
      await 试("别的客户分配方式", () => tx.customer.updateMany({ where: { id: 他客 }, data: { assignWay: "指定分配" } }));
      await 试("别的客户最近跟进", () => tx.customer.updateMany({ where: { id: 他客 }, data: { lastFollowAt: new Date(0) } }));
      await 试("建客户", () => tx.customer.create({ data: { name: "x", phone: "13900000000", salesOwnerId: 兼 } }));
    };
    const r = await 带方式建(兼, 市客, { 分配方式: 4 });
    mocks.钩 = null;
    expect(r, JSON.stringify(r)).toMatchObject({ ok: true });
    expect(结果).toEqual({ 别的项目: "拦", 批量改项目: "拦", 删项目: "拦", 联系人: "拦", 待办: "拦", 客户其他字段: "拦", 客户负责人: "拦", 分配方式夹带负责人: "拦", 别的客户分配方式: "拦", 别的客户最近跟进: "拦", 建客户: "拦" });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 市客别项目 } })).name).not.toBe("被改了");
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: 市客 } })).name).not.toBe("被改了");
    // 放行的那三样确实落了：新项目、首条沟通、这位客户的最近跟进
    if (r.ok) {
      expect(await prisma.followUpProject.count({ where: { projectId: r.projectId } })).toBe(1);
      expect((await prisma.customer.findUniqueOrThrow({ where: { id: 市客 } })).lastFollowAt).not.toBeNull();
    }
  });
  it("事务外（非这条路径）：兼教练直接改同事客户 / 联系人 / 待办仍拦", async () => {
    const 拦 = async (f: () => Promise<unknown>) => { try { await f(); return "放行"; } catch (e) { return (e as { code?: string }).code === "CRM_READONLY" ? "拦" : "别的错"; } };
    expect(await 以谁的身份(兼, () => 拦(() => prisma.customer.update({ where: { id: 市客 }, data: { name: "x" } })))).toBe("拦");
    expect(await 以谁的身份(兼, () => 拦(() => prisma.contact.create({ data: { name: "x", customerId: 市客 } })))).toBe("拦");
    expect(await 以谁的身份(兼, () => 拦(() => prisma.task.create({ data: { title: "x", customerId: 市客, ownerId: 兼 } })))).toBe("拦");
    expect(await 以谁的身份(兼, () => 拦(() => prisma.followUp.create({ data: { type: "PHONE", content: "x", customerId: 市客, ownerId: 兼, occurredAt: new Date(0), title: "", status: "已完成" } })))).toBe("拦");
  });
  it("表单取数：兼教练在同事客户下带「只能自己负责」的原因；自己的客户没有", async () => {
    const 自客 = await 客(兼);
    expect((await 以谁的身份(兼, () => 新项目分配数据(市客)))?.只能自己负责).toContain(只自己话);
    expect((await 以谁的身份(兼, () => 新项目分配数据(自客)))?.只能自己负责).toBeUndefined();
  });
});
