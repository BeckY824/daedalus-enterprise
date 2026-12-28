/**
 * T-1360 待办选填项目：只收这位客户没结束的项目；不传不动；看不到只写「有项目」；结束写明、删了不出
 */
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: null as unknown as { id: string; name: string; email: string; role: string; title: string; avatar: null } }));
vi.mock("@/generated/prisma", async (o) => {
  const m = await o<typeof import("@/generated/prisma")>();
  const g = globalThis as unknown as { 句数: number };
  g.句数 = 0;
  class P extends m.PrismaClient {
    constructor(a: object = {}) {
      super({ ...a, log: [{ emit: "event", level: "query" }] } as never);
      (this as unknown as { $on: (e: string, f: () => void) => void }).$on("query", () => { g.句数++; });
    }
  }
  return { ...m, PrismaClient: P };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); }, redirect: () => { throw new Error("REDIRECT"); } }));

import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { saveTask, savePlan } from "@/app/(app)/customers/[id]/actions";

// 固定时钟（某个周三北京 10:00；只假 Date，定时器照走）
vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(1_949_767_200_000);

const 项目选错话 = "这个项目不属于这位客户，或已经结束，请重选";
const 有项目话 = "有项目";
const 项目字 = async (...a: Parameters<typeof import("@/lib/enterprise/todo-project").项目字>) => (await import("@/lib/enterprise/todo-project")).项目字(...a);

const 原开关 = process.env.CRM_ENTERPRISE;
let 主 = "", 客 = "", 别客 = "", 项 = "", 别项 = "";
const 明天 = () => new Date(Date.now() + 864e5).toISOString();
const 项目 = async (customerId: string, name: string) => (await raw.project.create({ data: { customerId, ownerId: 主, creatorId: 主, name, node: "初步接洽" } })).id;

beforeEach(async () => {
  process.env.CRM_ENTERPRISE = "1";
  await resetDb();
  主 = (await raw.user.create({ data: { name: "负责人", email: "o@t.local", password: "x", role: "ADMIN" } })).id;
  await raw.entMember.create({ data: { userId: 主, bizRole: "director" } });
  mocks.user = { id: 主, name: "负责人", email: "o@t.local", role: "ADMIN", title: "", avatar: null };
  客 = (await raw.customer.create({ data: { name: "测试客户", phone: "13900001301", salesOwnerId: 主 } })).id;
  别客 = (await raw.customer.create({ data: { name: "另一客户", phone: "13900001302", salesOwnerId: 主 } })).id;
  项 = await 项目(客, "项目甲");
  别项 = await 项目(别客, "项目乙");
});
afterAll(() => { if (原开关 === undefined) delete process.env.CRM_ENTERPRISE; else process.env.CRM_ENTERPRISE = 原开关; });

describe("待办选填项目", () => {
  it("建、改、清掉；不传不动；别家项目拦下", async () => {
    expect(await saveTask({ customerId: 客, title: "别家", tagProjectId: 别项 })).toMatchObject({ ok: false, error: 项目选错话 });
    expect(await saveTask({ customerId: 客, title: "跟一下", tagProjectId: 项 })).toMatchObject({ ok: true });
    const t = await raw.task.findFirstOrThrow({ where: { title: "跟一下" } });
    expect(t.tagProjectId).toBe(项);
    await saveTask({ id: t.id, customerId: 客, title: "改名" });
    expect((await raw.task.findUniqueOrThrow({ where: { id: t.id } })).tagProjectId).toBe(项);
    await saveTask({ id: t.id, customerId: 客, title: "改名", tagProjectId: null });
    expect((await raw.task.findUniqueOrThrow({ where: { id: t.id } })).tagProjectId).toBeNull();
  });

  it("计划同样；程序顺带的对不上就空着；项目结束后原值照留", async () => {
    const 参 = { customerId: 客, subject: "回访", plannedAt: 明天(), method: "电话沟通" };
    expect(await savePlan({ ...参, tagProjectId: 别项 })).toMatchObject({ ok: false });
    const r = await savePlan({ ...参, tagProjectId: 别项, 项目带的: true });
    expect(r.ok).toBe(true);
    const 有 = await savePlan({ ...参, subject: "带项目", tagProjectId: 项 });
    const id = (有 as { id: string }).id;
    expect((await raw.followPlan.findUniqueOrThrow({ where: { id } })).projectId).toBeNull();
    await raw.project.update({ where: { id: 项 }, data: { result: "丢单" } });
    expect(await savePlan({ ...参, id, subject: "结束后改", tagProjectId: 项 })).toMatchObject({ ok: true });
    expect((await raw.followPlan.findUniqueOrThrow({ where: { id } })).tagProjectId).toBe(项);
  });

  it("显示：名字、已结束、删了不出、别家不出、看不到只写有项目", async () => {
    const 我 = mocks.user;
    expect(await 项目字(我, 客, 项)).toBe("项目甲");
    expect(await 项目字(我, 客, 别项)).toBeNull();
    const 外人 = (await raw.user.create({ data: { name: "外人", email: "x@t.local", password: "x", role: "SALES" } })).id;
    const { 以谁的身份, 忘掉企业版范围 } = await import("@/lib/enterprise/visibility");
    忘掉企业版范围();
    expect(await 以谁的身份(外人, () => 项目字({ id: 外人, role: "SALES" }, 客, 项))).toBe(有项目话);
    忘掉企业版范围();
    await raw.project.update({ where: { id: 项 }, data: { result: "丢单" } });
    expect(await 项目字(我, 客, 项)).toBe("项目甲（已结束）");
    await raw.project.update({ where: { id: 项 }, data: { deletedAt: new Date() } });
    expect(await 项目字(我, 客, 项)).toBeNull();
  });

  it("一批取名：首页待办带项目名，没选的、别家的不出这一格", async () => {
    await saveTask({ customerId: 客, title: "有项目的", tagProjectId: 项 });
    await saveTask({ customerId: 客, title: "没选的", tagProjectId: null });
    await raw.task.create({ data: { customerId: 客, ownerId: 主, title: "挂错的", tagProjectId: 别项 } });
    const { 取首页待办 } = await import("@/app/(app)/dashboard/todo-actions");
    const 按题 = new Map((await 取首页待办()).项.map((x) => [x.标题, x]));
    expect(按题.get("有项目的")?.项目).toBe("项目甲");
    expect(按题.get("没选的")).not.toHaveProperty("项目");
    expect(按题.get("挂错的")).not.toHaveProperty("项目");
  });
});

describe("计划页的项目名", () => {
  it("整页、补详情、做完的都带名字，编号不给页面；没选的不出这一格", async () => {
    const { 取计划页属性 } = await import("@/app/(app)/follow-ups/plans/load");
    const { 补计划详情 } = await import("@/app/(app)/follow-ups/plans/plan-rows");
    await saveTask({ customerId: 客, title: "有项目的", tagProjectId: 项 });
    await saveTask({ customerId: 客, title: "没选的", tagProjectId: null });
    await raw.task.create({ data: { customerId: 客, ownerId: 主, title: "做完的", tagProjectId: 项, done: true, doneAt: new Date() } });
    await savePlan({ customerId: 客, subject: "回访", plannedAt: 明天(), method: "电话沟通", tagProjectId: 项 });

    const 页 = await 取计划页属性(mocks.user as never, {});
    const 按题 = new Map(页.tasks.map((x) => [x.title, x]));
    expect(按题.get("有项目的")?.项目).toBe("项目甲");
    expect(按题.get("有项目的")).not.toHaveProperty("tagProjectId");
    expect(按题.get("没选的")).not.toHaveProperty("项目");
    expect(页.plans[0]?.项目).toBe("项目甲");
    expect(页.done.find((x) => x.标题 === "做完的")?.项目).toBe("项目甲");

    const 补 = await 补计划详情([`task:${按题.get("有项目的")!.id}`, `plan:${页.plans[0]!.id}`]);
    expect(补.tasks[0]?.项目).toBe("项目甲");
    expect(补.plans[0]?.项目).toBe("项目甲");
    expect(补.plans[0]).not.toHaveProperty("tagProjectId");
  });
});

describe("到期提醒（飞书 / 铃铛）的项目名", () => {
  it("按收件人判：看得到写名字，看不到只写有项目，没选的不写；项目段在到期日前面", async () => {
    const { 到期提醒扫一遍, 忘掉到期提醒节流 } = await import("@/lib/enterprise/due-notice");
    const { calendarDay } = await import("@/lib/schedule-date");
    const { dayjs } = await import("@/lib/utils");
    忘掉到期提醒节流();
    const 今早 = dayjs().startOf("day").hour(10).toDate();
    const 外人 = (await raw.user.create({ data: { name: "外人", email: "x@t.local", password: "x", role: "SALES" } })).id;
    const 建 = (subject: string, ownerId: string, tagProjectId: string | null) => raw.followPlan.create({ data: { customerId: 客, ownerId, subject, method: "电话沟通", plannedAt: 今早, plannedOn: calendarDay(今早), tagProjectId } });
    await 建("有项目的", 主, 项);
    await 建("没选的", 主, null);
    await 建("看不到的", 外人, 项);
    await 到期提醒扫一遍(今早);
    const 行们 = await raw.entNotice.findMany({ where: { title: { contains: "跟进计划今天到期" } } });
    const 文 = (题: string) => 行们.find((r) => r.title.endsWith(题))?.body;
    expect(文("有项目的")).toContain(" · 项目 项目甲 · 到期日 ");
    expect(文("没选的")).not.toContain("项目");
    expect(文("看不到的")).toContain(` · ${有项目话} · 到期日 `);
    expect(文("看不到的")).not.toContain("项目甲");
  });
});

describe("AI 拟的跟进计划", () => {
  const 卡 = (subject: string, projectId?: string) => ({ id: subject, kind: "add_plan" as const, customerId: 客, customerName: "测试客户", subject, plannedAt: 明天(), method: "电话沟通", reason: "约好了", ...(projectId ? { projectId } : {}) });
  const 挂在 = async (subject: string) => (await raw.followPlan.findFirstOrThrow({ where: { subject } })).tagProjectId;

  it("写客户计划时：卡上或来源沟通明确是哪个项目才带；别家的、没说的空着", async () => {
    const { applyProposal } = await import("@/app/(app)/dashboard/apply");
    // 同批已占客户 = 项目下一步这一批里写过了；现有那件同一天（不比它远），这几张才退回写客户跟进计划（T-1364）
    await raw.project.update({ where: { id: 项 }, data: { nextStepText: "这批先写的", nextStepAt: new Date(明天()) } });
    const 写 = (c: ReturnType<typeof 卡>, 来源项目?: string) => applyProposal(c as never, { 同批已占客户: [客], ...(来源项目 ? { 来源项目 } : {}) });
    expect(await 写(卡("卡上选了", 项))).toMatchObject({ ok: true });
    expect(await 挂在("卡上选了")).toBe(项);
    expect(await 写(卡("来源沟通的"), 项)).toMatchObject({ ok: true });
    expect(await 挂在("来源沟通的")).toBe(项);
    expect(await 写(卡("别家的"), 别项)).toMatchObject({ ok: true });
    expect(await 挂在("别家的")).toBeNull();
    expect(await 写(卡("没说"))).toMatchObject({ ok: true });
    expect(await 挂在("没说")).toBeNull();
  });

  it("项目模式开着写项目下一步，不另建客户计划", async () => {
    const { applyProposal } = await import("@/app/(app)/dashboard/apply");
    expect(await applyProposal(卡("下一步做这个", 项) as never)).toMatchObject({ ok: true });
    expect((await raw.project.findUniqueOrThrow({ where: { id: 项 } })).nextStepText).toContain("下一步做这个");
    expect(await raw.followPlan.count()).toBe(0);
  });
});

/** 一位只是销售的外人：自己的客户上，项目都是别人负责 */
const 建外人 = async () => {
  const id = (await raw.user.create({ data: { name: "外人", email: "w@t.local", password: "x", role: "SALES" } })).id;
  await raw.entMember.create({ data: { userId: id, bizRole: "sales" } });
  // 不开这条规则时有业务角色的人看得到全部客户，「看不到」就造不出来
  const { 规则 } = await import("@/lib/enterprise/rules");
  await raw.setting.create({ data: { key: 规则.按组织看客户.key, value: "true" } });
  return id;
};

describe("看不到原项目的人", () => {
  it("接口里没有编号；改标题原项目不丢；代号存到别的待办上当没选", async () => {
    const { 待办项目选项 } = await import("@/app/(app)/customers/[id]/todo-project-actions");
    const { 以谁的身份, 忘掉企业版范围 } = await import("@/lib/enterprise/visibility");
    const 外 = await 建外人();
    // 外人是这位客户的负责人（能改客户下的待办），「项目甲」是别人的、自己没进组，看不到
    await raw.customer.update({ where: { id: 客 }, data: { salesOwnerId: 外 } });
    const t = await raw.task.create({ data: { customerId: 客, ownerId: 外, title: "原题", tagProjectId: 项 } });
    mocks.user = { id: 外, name: "外人", email: "w@t.local", role: "SALES", title: "", avatar: null };
    忘掉企业版范围();
    await 以谁的身份(外, async () => {
      const r = await 待办项目选项(客, { 种: "task", id: t.id });
      expect(r.当前?.名).toBe(有项目话);
      expect(JSON.stringify(r)).not.toContain(项);
      const 代号 = r.当前!.id;
      expect(await saveTask({ id: t.id, customerId: 客, title: "改题", tagProjectId: 代号 })).toMatchObject({ ok: true });
      expect(await raw.task.findUniqueOrThrow({ where: { id: t.id } })).toMatchObject({ title: "改题", tagProjectId: 项 });
      expect(await saveTask({ customerId: 客, title: "新的", tagProjectId: 代号 })).toMatchObject({ ok: true });
      expect((await raw.task.findFirstOrThrow({ where: { title: "新的" } })).tagProjectId).toBeNull();
    });
    忘掉企业版范围();
  });
});

describe("一批客户取名", () => {
  it("语句数不随客户数涨；看得到的结果和逐位判一致", async () => {
    const { 项目字们 } = await import("@/lib/enterprise/todo-project");
    const { 客户页可见项目ids } = await import("@/lib/enterprise/customer-follow-feed");
    const { 以谁的身份, 忘掉企业版范围 } = await import("@/lib/enterprise/visibility");
    const g = globalThis as unknown as { 句数: number };
    const 外 = await 建外人();
    const 条: { id: string; customerId: string; tagProjectId: string }[] = [];
    for (let i = 0; i < 40; i++) {
      // 轮着来：自己的客户 / 别人的客户；项目自己负责、别人在推、别人交付结清、交付结清但客户在公海
      const c = (await raw.customer.create({ data: { name: `量${i}`, phone: `139${String(i).padStart(8, "0")}`, salesOwnerId: i % 5 === 4 ? 主 : 外 } })).id;
      const 型 = i % 4;
      const p = await raw.project.create({ data: { customerId: c, ownerId: 型 === 0 ? 外 : 主, creatorId: 主, name: `项${i}`, node: "初步接洽", ...(型 >= 2 ? { result: "交付结清" } : {}) } });
      if (型 === 3) await raw.customerPool.create({ data: { customerId: c, reason: "测试" } });
      条.push({ id: String(i), customerId: c, tagProjectId: p.id });
    }
    const 我 = { id: 外, role: "SALES" };
    mocks.user = { id: 外, name: "外人", email: "w@t.local", role: "SALES", title: "", avatar: null };
    const 量 = async (n: number) => {
      忘掉企业版范围();
      return 以谁的身份(外, async () => {
        g.句数 = 0;
        const 字 = await 项目字们(我, 条.slice(0, n));
        return { 字, 句: g.句数 };
      });
    };
    const 一位 = await 量(1);
    const 四十 = await 量(40);
    expect(一位.句).toBeGreaterThan(0);
    expect(四十.句).toBeLessThanOrEqual(一位.句 + 5);
    忘掉企业版范围();
    const 逐位 = await 以谁的身份(外, async () => {
      const 出: boolean[] = [];
      for (const x of 条) 出.push((await 客户页可见项目ids(我, x.customerId)).has(x.tagProjectId));
      return 出;
    });
    忘掉企业版范围();
    expect(条.map((x) => 四十.字.get(x.id) !== 有项目话)).toEqual(逐位);
    expect(new Set(逐位)).toEqual(new Set([true, false]));
    // 别人交付结清、我是客户负责人那一类也在看得到里
    expect(逐位[2]).toBe(true);
  });
});

describe("客户页默认项目", () => {
  it("网址带着的项目才预选；页面自己挑的页签不算", async () => {
    const { 网址指明的项目 } = await import("@/app/(app)/customers/[id]/TodoProjectField");
    const 网址 = (search: string) => vi.stubGlobal("window", { location: { search } });
    网址("");
    expect(网址指明的项目("p1")).toBeUndefined();
    网址("?project=p1");
    expect(网址指明的项目("p1")).toBe("p1");
    expect(网址指明的项目("p2")).toBeUndefined();
    vi.unstubAllGlobals();
  });

  it("带了默认项目、但它不在可选里（已结束）：框里空着，不改带别的", async () => {
    const { 新建默认项目 } = await import("@/app/(app)/customers/[id]/TodoProjectField");
    expect(新建默认项目([{ id: "a" }], "已结束的")).toBeUndefined();
    expect(新建默认项目([{ id: "a" }, { id: "b" }], "b")).toBe("b");
    expect(新建默认项目([{ id: "a" }])).toBe("a");
    expect(新建默认项目([{ id: "a" }, { id: "b" }])).toBeUndefined();
  });
});
