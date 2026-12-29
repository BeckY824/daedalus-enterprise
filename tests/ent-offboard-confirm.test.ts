/**
 * 离职交接也要接手人确认才生效（客户 11-13 原话「离职交接也必须接手人点确认才生效」「避免悄悄转过去没人知道」，企业版固定如此、不做开关）：
 *   - 「项目 → 离职交接」交一位客户 / 交一个项目 / 全部交给：只记一行待确认，负责人不换、备注不写；接手人收到「等你确认」
 *   - 接手人确认：照原来当场交的老规矩转（项目、待办跟着走、记历史负责人、操作人 = 发起人），客户备注留一行（确认当天、操作人写发起人）；发起人收到通知
 *   - 拒收、撤回：原样；只有接手人能拒收，发起人和总管理能撤回、改接手人
 *   - 同一位客户 / 同一个项目不能重复发起；单条在等时不能全部交给，全部在等时不能再单条
 *   - 交接期间被别的路径动了（进了公海、被别人领走）：确认时跳过并说清
 *   - 离职交接不作废（挂满 7 天的申请移交才作废）；看板带挂起天数；恢复启用把他所有没确认的都撤回
 *   - 三态挂起：单条交项目不把他名下客户算成「交接中」
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null as string | null },
  项目模式: true,
  /** 确认事务里后一步抛错（离职带走一批客户 炸） */
  炸: false,
  /** 确认提交之后：取落点名单（公海名打码）抛错 */
  名单炸: false,
  /** 确认提交之后：revalidatePath 抛错 */
  刷新炸: false,
  /** 确认提交之后：查原负责人名（user.findUnique 只选 name）抛错 */
  人名炸: false,
  /** 确认提交之后：发通知（交接通知）抛错 */
  通知炸: false,
  /** 确认提交之后：写审计（recordAudit）抛错 */
  审计炸: false,
}));
vi.mock("@/lib/audit", async (原) => {
  const m = await 原<typeof import("@/lib/audit")>();
  return { ...m, recordAudit: async (...a: Parameters<typeof m.recordAudit>) => { if (mocks.审计炸) throw new Error("写审计炸了"); return m.recordAudit(...a); } };
});
vi.mock("next/cache", () => ({ revalidatePath: () => { if (mocks.刷新炸) throw new Error("刷新缓存炸了"); }, revalidateTag: () => {} }));
// 并发用例里两个人同时点：按调用链各认各的（以 跑的那一路），没设就用 mocks.user
vi.mock("@/lib/auth", async (原) => {
  const { AsyncLocalStorage } = await import("node:async_hooks");
  const 谁 = new AsyncLocalStorage<typeof mocks.user>();
  (globalThis as unknown as { __谁: typeof 谁 }).__谁 = 谁;
  return { ...(await 原<object>()), requireUser: async () => 谁.getStore() ?? mocks.user, requireAdmin: async () => 谁.getStore() ?? mocks.user };
});
vi.mock("@/lib/offboard-move", async (原) => {
  const m = await 原<typeof import("@/lib/offboard-move")>();
  return { ...m, 离职带走一批客户: async (...a: Parameters<typeof m.离职带走一批客户>) => { if (mocks.炸) throw new Error("带走一位炸了"); return m.离职带走一批客户(...a); } };
});
vi.mock("@/lib/enterprise/notice-sources", async (原) => {
  const m = await 原<typeof import("@/lib/enterprise/notice-sources")>();
  return { ...m, 交接通知: async (...a: Parameters<typeof m.交接通知>) => { if (mocks.通知炸) throw new Error("发通知炸了"); return m.交接通知(...a); } };
});
/**
 * 名单 / 原负责人名抛错：mock 它们依赖的 prisma 查询（取落点名单用的 customer / project findMany、只选 name 的 user.findUnique），
 * 不 mock 名单函数本身，这样真走 try/catch 兜底的那条路（T-0305）
 */
vi.mock("@/lib/prisma", async (原) => {
  const m = await 原<typeof import("@/lib/prisma")>();
  const 名单 = (a: unknown) => { const sel = (a as { select?: object } | undefined)?.select; return !!sel && !("bizLine" in sel) && !("customerId" in sel) && ("pool" in sel || "customer" in sel); }; // 1212A-70h：同线判定（owner-same-line）那条查询也选了 pool，带 bizLine，不是取落点名单，放过
  const 包 = (模型: object, 方法: string, 炸: (a: unknown) => boolean, 话: string) => new Proxy(模型, {
    get(t, q) {
      const v = Reflect.get(t, q);
      if (q !== 方法) return typeof v === "function" ? v.bind(t) : v;
      return (a: unknown) => { if (炸(a)) throw new Error(话); return (v as (x: unknown) => unknown).call(t, a); };
    },
  });
  const prisma = new Proxy(m.prisma, {
    get(t, p) {
      const v = Reflect.get(t, p);
      if (p === "customer" || p === "project") return 包(v as object, "findMany", (a) => mocks.名单炸 && 名单(a), "取名单炸了");
      if (p === "user") return 包(v as object, "findUnique", (a) => { const sel = (a as { select?: object } | undefined)?.select; return mocks.人名炸 && !!sel && Object.keys(sel).join() === "name"; }, "取人名炸了");
      return typeof v === "function" ? v.bind(t) : v;
    },
  });
  return { ...m, prisma };
});
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: mocks.项目模式 }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { deactivateUser } from "@/app/(app)/settings/actions";
import { reactivateUser } from "@/app/(app)/settings/member-status-actions";
import { 交接客户, 交接项目, 交接全部 } from "@/app/(app)/projects/handover/actions";
import { 待确认的交接, 确认交接, 撤回交接, 拒收交接, 改接手人 } from "@/app/(app)/customers/handover-actions";
import { 读离职交接, 交接备注行 } from "@/lib/enterprise/offboard-handover";
import { 挂起移交作废 } from "@/lib/enterprise/handover-expire";
import { 离职交接中的 } from "@/lib/enterprise/tri-state-db";
import { beijingDay } from "@/lib/business-clock";
import { 交接挂起兜底 } from "@/lib/enterprise/tri-state-notice";
import { 读组织 } from "@/lib/enterprise/org";
import { 待交接理由 } from "@/lib/enterprise/tri-state-quota";

let 系统: string, 上级: string, 离职: string, 接手: string, 别的销售: string;
let 号 = 0;
const 名: Record<string, string> = {};
const 当 = (id: string, role = "SALES") => { mocks.user = { ...mocks.user, id, role, name: 名[id] ?? id }; };
const 建人 = async (email: string, bizRole: string, managerId: string | null = null, role = "SALES") => {
  const id = (await prisma.user.create({ data: { email, name: email, title: "", role, password: "x" } })).id;
  // 1212A-70h：不统一补线；销售 / 销售管理给内贸线，总管理（director）故意不设线
  await prisma.entMember.create({ data: { userId: id, bizRole, managerId, line: bizRole === "director" ? null : "内贸" } });
  名[id] = email;
  return id;
};
const 建客户 = (salesOwnerId: string, remark: string | null = null) =>
  prisma.customer.create({ data: { name: `客户${++号}`, phone: `1390000${String(号).padStart(4, "0")}`, salesOwnerId, followStatus: "待跟进", remark } });
const 建项目 = (customerId: string, ownerId: string) => prisma.project.create({ data: { name: `项目${++号}`, customerId, ownerId, creatorId: ownerId } });
const 归谁 = async (id: string) => (await prisma.customer.findUniqueOrThrow({ where: { id } })).salesOwnerId;
const 项目归谁 = async (id: string) => (await prisma.project.findUniqueOrThrow({ where: { id } })).ownerId;
const 备注 = async (id: string) => (await prisma.customer.findUniqueOrThrow({ where: { id } })).remark ?? "";
const 状态 = async (id: string) => (await prisma.entHandover.findUniqueOrThrow({ where: { id } })).status;
// 停用时给能办交接的人发的「名下等交接」（T-1220）和这里验的发起 / 确认通知分开看
const 停用提醒键 = "停用待交接:";
const 交接通知们 = (userId: string) => prisma.entNotice.findMany({ where: { userId, kind: "交接", NOT: { dedupeKey: { startsWith: 停用提醒键 } } }, orderBy: { createdAt: "asc" } });
const 发起了 = (r: { ok: boolean; 交接?: string }) => { expect(r).toMatchObject({ ok: true }); return r.交接!; };

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  mocks.项目模式 = true;
  mocks.炸 = false;
  mocks.名单炸 = false;
  mocks.通知炸 = false;
  mocks.刷新炸 = false;
  mocks.人名炸 = false;
  号 = 0;
  系统 = await 建人("sys", "director", null, "ADMIN");
  上级 = await 建人("mgr", "sales_mgr");
  离职 = await 建人("leaver", "sales", 上级);
  接手 = await 建人("taker", "sales", 上级);
  别的销售 = await 建人("other", "sales");
});
afterEach(() => { vi.unstubAllEnvs(); });

/** 离职的人名下：一位客户（带一个项目、一条待办，备注已有一行）、一个挂在别人客户上的项目、一条线索、一个渠道；办完离职 */
async function 摆数据() {
  const c = await 建客户(离职, "老备注");
  const p跟客户 = await 建项目(c.id, 离职);
  const t = await prisma.task.create({ data: { title: "回电", customerId: c.id, ownerId: 离职 } });
  const 别人客户 = await 建客户(接手);
  const p单独 = await 建项目(别人客户.id, 离职);
  const lead = await prisma.lead.create({ data: { name: "线索甲", ownerId: 离职 } });
  const ch = await prisma.channel.create({ data: { name: "渠道甲|其他", channelOwnerId: 离职 } });
  当(系统, "ADMIN");
  await deactivateUser(离职, "");
  当(上级);
  return { c, p跟客户, t, 别人客户, p单独, lead, ch };
}

describe("发起：只记一行待确认，什么都不换", () => {
  it("交一位客户：负责人、项目、待办、备注都不动；接手人「等你确认」里看得到、看板上这一行等他确认", async () => {
    const d = await 摆数据();
    const r = await 交接客户(离职, d.c.id, 接手);
    expect(r).toMatchObject({ ok: true, message: expect.stringContaining("确认后才转") });
    const id = 发起了(r);
    expect(await 归谁(d.c.id)).toBe(离职);
    expect(await 项目归谁(d.p跟客户.id)).toBe(离职);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: d.t.id } })).ownerId).toBe(离职);
    expect(await 备注(d.c.id)).toBe("老备注");
    expect(await prisma.customerOwnerLog.count()).toBe(0);
    expect(await prisma.entHandover.findUniqueOrThrow({ where: { id } })).toMatchObject({ kind: "离职", way: "客户", fromUserId: 离职, toUserId: 接手, byUserId: 上级, status: "待确认" });

    当(接手);
    const { 等我确认 } = await 待确认的交接();
    expect(等我确认).toHaveLength(1);
    expect(等我确认[0]).toMatchObject({ id, kind: "离职", 我能确认: true, 离职说: `1 位客户：${d.c.name}` });

    当(上级);
    const { 我发起的 } = await 待确认的交接();
    expect(我发起的[0]).toMatchObject({ id, 我能撤回: true, 我能改接手人: true });
    const [p] = await 读离职交接({ id: 上级, role: "SALES" });
    expect(p.客户[0].交接中).toMatchObject({ id, 接手人: "taker", 接手人id: 接手, 我能撤回: true, 挂起天数: 0 });
    expect(p).toMatchObject({ 交接中: false, 单条等确认: 1 });
  });

  it("发起时接手人收到「等你确认」：标题带离职的人和客户名，链客户页（确认在那儿），不带手机号；上级、离职的人不收", async () => {
    const d = await 摆数据();
    发起了(await 交接客户(离职, d.c.id, 接手));
    await 等通知推完();
    const 收到 = await 交接通知们(接手);
    expect(收到).toHaveLength(1);
    expect(收到[0].title).toContain("leaver 离职");
    expect(收到[0].title).toContain(d.c.name);
    expect(收到[0].title).toContain("等你确认");
    expect(收到[0].link).toBe("/customers?handover=1");
    expect(`${收到[0].title}${收到[0].body}`).not.toContain(d.c.phone!);
    expect(await prisma.entNotice.count({ where: { userId: 离职 } })).toBe(0);
    const 上级的 = await prisma.entNotice.findMany({ where: { userId: 上级 } });
    expect(上级的.map((n) => [n.title, n.dedupeKey?.startsWith(停用提醒键)])).toEqual([["leaver已停用，名下 1 位客户等交接", true]]); // 只有停用那一条，发起不通知上级
  });

  it("交一个项目、全部交给：一样只记待确认；通知说清交的是什么", async () => {
    const d = await 摆数据();
    const p = 发起了(await 交接项目(离职, d.p单独.id, 接手));
    expect(await 项目归谁(d.p单独.id)).toBe(离职);
    expect(await prisma.entHandover.findUniqueOrThrow({ where: { id: p } })).toMatchObject({ way: "项目", projectIds: JSON.stringify([d.p单独.id]) });
    await 等通知推完();
    expect((await 交接通知们(接手))[0].title).toContain(d.p单独.name);
    当(系统, "ADMIN");
    expect(await 撤回交接(p)).toMatchObject({ ok: true });
    当(上级);
    const 全 = await 交接全部(离职, 接手);
    expect(全).toMatchObject({ ok: true, message: expect.stringContaining("1 位客户、2 个项目") });
    const 全id = 发起了(全);
    expect(await 归谁(d.c.id)).toBe(离职);
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: d.lead.id } })).ownerId).toBe(离职);
    await 等通知推完();
    const 汇总 = (await 交接通知们(接手)).find((n) => n.dedupeKey === `handover:${全id}:发起`)!;
    expect(汇总.title).toContain("1 位客户、2 个项目");
    expect(汇总.body).toContain(d.c.name);
    // 看板：整张卡在等确认
    const [x] = await 读离职交接({ id: 上级, role: "SALES" });
    expect(x).toMatchObject({ 交接中: true, 整包: { id: 全id, 接手人: "taker" } });
    expect(x.客户[0].交接中?.id).toBe(全id);
    expect(x.项目[0].交接中?.id).toBe(全id);
  });

  it("名下已经没东西：全部交给不建交接", async () => {
    await 建人("empty", "sales", 上级);
    const 空 = Object.keys(名).find((k) => 名[k] === "empty")!;
    当(系统, "ADMIN");
    await deactivateUser(空, "");
    当(上级);
    expect(await 交接全部(空, 接手)).toEqual({ ok: true, message: "TA 名下已经没有要交的了" });
    expect(await prisma.entHandover.count()).toBe(0);
  });
});

describe("不能重复发起", () => {
  it("同一位客户、同一个项目在等就挡；别的客户照交；单条在等不能全部交给，全部在等不能再单条", async () => {
    const d = await 摆数据();
    const c2 = await 建客户(离职);
    const 一 = 发起了(await 交接客户(离职, d.c.id, 接手));
    expect(await 交接客户(离职, d.c.id, 别的销售)).toMatchObject({ ok: false, error: expect.stringContaining("已经交给 taker、在等确认") });
    发起了(await 交接项目(离职, d.p单独.id, 接手));
    expect(await 交接项目(离职, d.p单独.id, 别的销售)).toMatchObject({ ok: false, error: expect.stringContaining("这个项目已经交给") });
    发起了(await 交接客户(离职, c2.id, 别的销售));
    expect(await 交接全部(离职, 接手)).toMatchObject({ ok: false, error: expect.stringContaining("还有 3 笔单条交接在等接手人确认") });
    expect(await prisma.entHandover.count()).toBe(3);
    // 都了结了才能全部交给；全部在等时单条都挡
    for (const h of await prisma.entHandover.findMany({ where: { status: "待确认" } })) expect((await 撤回交接(h.id)).ok).toBe(true);
    void 一;
    发起了(await 交接全部(离职, 接手));
    expect(await 交接客户(离职, c2.id, 别的销售)).toMatchObject({ ok: false, error: expect.stringContaining("全部交给 taker、在等确认") });
  });

  it("两个人同时发起同一位客户：只成一笔", async () => {
    const d = await 摆数据();
    const [a, b] = await Promise.all([交接客户(离职, d.c.id, 接手), 交接客户(离职, d.c.id, 别的销售)]);
    expect([a, b].filter((r) => r.ok)).toHaveLength(1);
    expect(await prisma.entHandover.count({ where: { status: "待确认" } })).toBe(1);
  });
});

describe("接手人确认：才真转", () => {
  it("交一位客户：确认后换负责人，项目、待办跟着走，记历史负责人（操作人 = 发起人），备注留一行（确认当天、操作人写发起人）；发起人收到通知", async () => {
    const d = await 摆数据();
    const id = 发起了(await 交接客户(离职, d.c.id, 接手));
    // 只有接手人能确认
    当(别的销售);
    expect(await 确认交接(id)).toMatchObject({ ok: false, error: "只有接手人自己能确认" });
    expect(await 归谁(d.c.id)).toBe(离职);
    当(接手);
    const r = await 确认交接(id);
    expect(r).toMatchObject({ ok: true, 客户: 1, 说: "已接手 1 位客户", 接手: { 总数: 1 } });
    expect(await 状态(id)).toBe("已确认");
    expect(await 归谁(d.c.id)).toBe(接手);
    expect(await 项目归谁(d.p跟客户.id)).toBe(接手);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: d.t.id } })).ownerId).toBe(接手);
    expect(await 项目归谁(d.p单独.id)).toBe(离职);
    expect(await prisma.customerOwnerLog.findFirst({ where: { customerId: d.c.id } })).toMatchObject({ fromOwnerId: 离职, toOwnerId: 接手, kind: "deactivate", userId: 上级 });
    expect(await 备注(d.c.id)).toBe(`老备注\n${交接备注行(beijingDay(new Date()), "leaver", "taker", "mgr")}`);
    await 等通知推完();
    const 给发起人 = await 交接通知们(上级);
    expect(给发起人).toHaveLength(1);
    expect(给发起人[0].title).toContain("taker 确认接手了 leaver 名下的 1 位客户");
    // 接手人那条「等你确认」标已读
    expect((await prisma.entNotice.findFirstOrThrow({ where: { userId: 接手, dedupeKey: `handover:${id}:发起` } })).readAt).not.toBeNull();
    // 再确认回错
    expect(await 确认交接(id)).toMatchObject({ ok: false });
  });

  it("备注日期用确认当天：发起后隔了几天才确认，写的是确认那天", async () => {
    const d = await 摆数据();
    const id = 发起了(await 交接客户(离职, d.c.id, 接手));
    await prisma.entHandover.update({ where: { id }, data: { createdAt: new Date(Date.now() - 3 * 86_400_000) } });
    当(接手);
    expect((await 确认交接(id)).ok).toBe(true);
    expect(await 备注(d.c.id)).toContain(`${beijingDay(new Date())} 离职交接：原负责人 leaver → 接手人 taker（操作人 mgr）`);
  });

  it("交一个项目：确认后换负责人、记转让痕（操作人 = 发起人）；客户备注不写", async () => {
    const d = await 摆数据();
    const id = 发起了(await 交接项目(离职, d.p单独.id, 接手));
    当(接手);
    expect(await 确认交接(id)).toMatchObject({ ok: true, 客户: 0, 说: "已接手 1 个项目" });
    expect(await 项目归谁(d.p单独.id)).toBe(接手);
    expect(await prisma.projectNodeLog.findFirst({ where: { projectId: d.p单独.id, kind: "transfer" } })).toMatchObject({ fromOwnerId: 离职, toOwnerId: 接手, userId: 上级 });
    expect(await 备注(d.别人客户.id)).toBe("");
    expect(await 归谁(d.c.id)).toBe(离职);
  });

  it("全部交给：确认后客户、项目、待办、线索、渠道一起走，客户备注各留一行；看板上没有他了", async () => {
    const d = await 摆数据();
    const id = 发起了(await 交接全部(离职, 接手));
    当(接手);
    const r = await 确认交接(id);
    expect(r).toMatchObject({ ok: true, 客户: 1, 说: expect.stringContaining("已接手 1 位客户、2 个项目") });
    expect(await 归谁(d.c.id)).toBe(接手);
    expect(await 项目归谁(d.p跟客户.id)).toBe(接手);
    expect(await 项目归谁(d.p单独.id)).toBe(接手);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: d.t.id } })).ownerId).toBe(接手);
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: d.lead.id } })).ownerId).toBe(接手);
    expect((await prisma.channel.findUniqueOrThrow({ where: { id: d.ch.id } })).channelOwnerId).toBe(接手);
    expect(await 备注(d.c.id)).toContain("离职交接：原负责人 leaver → 接手人 taker（操作人 mgr）");
    expect(await 读离职交接({ id: 上级, role: "SALES" })).toEqual([]);
    const 日志 = await prisma.auditLog.findFirstOrThrow({ where: { action: "handover", summary: { contains: "确认接手离职成员" } } });
    expect(JSON.stringify(日志)).toContain("渠道甲"); // 只写编号认不出是哪条（T-1613）
  });

  it("全部交给：发起之后他名下又多了一位，确认时按那时候重新分拣，一起转", async () => {
    const d = await 摆数据();
    const id = 发起了(await 交接全部(离职, 接手));
    const 后来的 = await 建客户(离职);
    当(接手);
    expect(await 确认交接(id)).toMatchObject({ ok: true, 客户: 2 });
    expect(await 归谁(后来的.id)).toBe(接手);
    expect(await 归谁(d.c.id)).toBe(接手);
  });

  it("交接期间被放回公海、被别人领走：确认时跳过并说清，交接照样了结", async () => {
    const d = await 摆数据();
    const c2 = await 建客户(离职);
    const 一 = 发起了(await 交接客户(离职, d.c.id, 接手));
    const 二 = 发起了(await 交接客户(离职, c2.id, 接手));
    // 一：进了公海；二：被别人领走（负责人换成别的销售）
    await prisma.customerPool.create({ data: { customerId: d.c.id, reason: "手动" } });
    await prisma.customer.update({ where: { id: c2.id }, data: { salesOwnerId: 别的销售 } });
    当(接手);
    expect(await 确认交接(一)).toMatchObject({ ok: true, 客户: 0, 说: expect.stringContaining("没有转到你名下") });
    expect(await 确认交接(二)).toMatchObject({ ok: true, 客户: 0 });
    expect(await 归谁(d.c.id)).toBe(离职);
    expect(await 归谁(c2.id)).toBe(别的销售);
    expect(await 备注(d.c.id)).toBe("老备注");
    expect(await 状态(一)).toBe("已确认");
    await 等通知推完();
    expect((await 交接通知们(上级)).some((n) => n.title.includes("没有转到"))).toBe(true);
  });

  it("全部交给：一位被别人领走了，其余照转，提示里说跳过了几位", async () => {
    const d = await 摆数据();
    const c2 = await 建客户(离职);
    const id = 发起了(await 交接全部(离职, 接手));
    await prisma.customer.update({ where: { id: c2.id }, data: { salesOwnerId: 别的销售 } });
    当(接手);
    expect(await 确认交接(id)).toMatchObject({ ok: true, 客户: 1, 说: expect.stringContaining("另有 1 位客户在交接期间已被处理") });
    expect(await 归谁(d.c.id)).toBe(接手);
    expect(await 归谁(c2.id)).toBe(别的销售);
  });
});

describe("拒收、撤回、改接手人", () => {
  it("拒收：什么都不转，发起人收到；之后能重新交给别人", async () => {
    const d = await 摆数据();
    const id = 发起了(await 交接客户(离职, d.c.id, 接手));
    当(别的销售);
    expect(await 拒收交接(id, "手上客户太多")).toMatchObject({ ok: false, error: "只有接手人自己能拒收" });
    当(接手);
    expect(await 拒收交接(id, "手上客户太多")).toMatchObject({ ok: true });
    expect(await 状态(id)).toBe("已拒收");
    expect(await 归谁(d.c.id)).toBe(离职);
    expect(await 备注(d.c.id)).toBe("老备注");
    await 等通知推完();
    expect((await 交接通知们(上级))[0].title).toContain("拒收了你发起的离职交接（1 位客户）");
    expect((await 交接通知们(上级))[0].body).toContain("原因：手上客户太多");
    当(上级);
    发起了(await 交接客户(离职, d.c.id, 别的销售));
  });

  it("撤回：发起人、总管理能撤，别人撤不了；撤回后原样、接手人收到不用确认了、确认回错", async () => {
    const d = await 摆数据();
    const id = 发起了(await 交接客户(离职, d.c.id, 接手));
    当(别的销售);
    expect((await 撤回交接(id)).ok).toBe(false);
    当(接手);
    expect((await 撤回交接(id)).ok).toBe(false);
    当(上级);
    expect(await 撤回交接(id)).toMatchObject({ ok: true });
    expect(await 归谁(d.c.id)).toBe(离职);
    当(接手);
    expect((await 确认交接(id)).ok).toBe(false);
    await 等通知推完();
    expect((await 交接通知们(接手)).map((n) => n.title).join("|")).toContain("撤回了交给你的交接");
    // 总管理撤上级发起的
    当(上级);
    const 二 = 发起了(await 交接客户(离职, d.c.id, 接手));
    当(系统, "ADMIN");
    expect(await 撤回交接(二)).toMatchObject({ ok: true });
  });

  it("改接手人：发起人能改；新接手人确认才转，原接手人确认不了；改成离职的人、只读的不行", async () => {
    const d = await 摆数据();
    const id = 发起了(await 交接客户(离职, d.c.id, 接手));
    当(别的销售);
    expect(await 改接手人(id, 别的销售)).toMatchObject({ ok: false, error: "只有发起人或总管理能改接手人" });
    当(上级);
    expect((await 改接手人(id, 离职)).ok).toBe(false);
    expect(await 改接手人(id, 别的销售)).toMatchObject({ ok: true });
    当(接手);
    expect((await 确认交接(id)).ok).toBe(false);
    当(别的销售);
    expect((await 确认交接(id)).ok).toBe(true);
    expect(await 归谁(d.c.id)).toBe(别的销售);
    await 等通知推完();
    const 改给别人 = (await 交接通知们(接手)).map((n) => n.title).find((t) => t.includes("把离职交接改给了别人"));
    expect(改给别人).toContain((await prisma.customer.findUniqueOrThrow({ where: { id: d.c.id } })).name);
  });
});

describe("不作废、挂起天数、恢复启用、三态", () => {
  it("离职交接挂满 8 天也不作废（申请移交才作废）；看板上挂起天数照实算", async () => {
    const d = await 摆数据();
    const id = 发起了(await 交接客户(离职, d.c.id, 接手));
    await prisma.entHandover.update({ where: { id }, data: { createdAt: new Date(Date.now() - 8 * 86_400_000) } });
    expect(await 挂起移交作废(new Date())).toBe(0);
    expect(await 挂起移交作废(new Date(Date.now() + 2 * 86_400_000))).toBe(0);
    expect(await 状态(id)).toBe("待确认");
    const [p] = await 读离职交接({ id: 上级, role: "SALES" });
    expect(p.客户[0].交接中?.挂起天数).toBe(8);
  });

  it("恢复启用：他所有没确认的离职交接都撤回，名下原样", async () => {
    const d = await 摆数据();
    const 一 = 发起了(await 交接客户(离职, d.c.id, 接手));
    const 二 = 发起了(await 交接项目(离职, d.p单独.id, 接手));
    当(系统, "ADMIN");
    expect(await reactivateUser(离职)).toEqual({ ok: true });
    expect([await 状态(一), await 状态(二)]).toEqual(["已撤回", "已撤回"]);
    expect(await 归谁(d.c.id)).toBe(离职);
  });

  it("三态挂起：单条交客户只算那一位，单条交项目不算他名下的客户；全部交给算他名下的都在等", async () => {
    const d = await 摆数据();
    const c2 = await 建客户(离职);
    const 一 = 发起了(await 交接客户(离职, d.c.id, 接手));
    发起了(await 交接项目(离职, d.p单独.id, 接手));
    expect([...(await 离职交接中的(prisma, [d.c.id, c2.id]))]).toEqual([d.c.id]);
    for (const h of await prisma.entHandover.findMany({ where: { status: "待确认" } })) await 撤回交接(h.id);
    void 一;
    发起了(await 交接全部(离职, 接手));
    expect(new Set(await 离职交接中的(prisma, [d.c.id, c2.id]))).toEqual(new Set([d.c.id, c2.id]));
  });

  it("没开项目模式：交项目发起不了；交客户确认后不动项目", async () => {
    mocks.项目模式 = false;
    const d = await 摆数据();
    expect((await 交接项目(离职, d.p单独.id, 接手)).ok).toBe(false);
    const id = 发起了(await 交接客户(离职, d.c.id, 接手));
    当(接手);
    expect((await 确认交接(id)).ok).toBe(true);
    expect(await 归谁(d.c.id)).toBe(接手);
    expect(await 项目归谁(d.p跟客户.id)).toBe(离职);
  });

  it("设置里不加开关：规则表里没有交接确认的开关", async () => {
    const { readFile } = await import("node:fs/promises");
    const rules = await readFile("src/lib/enterprise/rules.ts", "utf8");
    expect(rules).not.toContain("handover_confirm");
  });
});

/** 以某人身份跑一路（并发时两路各认各的） */
const 以 = <T,>(id: string, fn: () => Promise<T>, role = "SALES"): Promise<T> =>
  (globalThis as unknown as { __谁: import("node:async_hooks").AsyncLocalStorage<typeof mocks.user> }).__谁.run({ ...mocks.user, id, role, name: 名[id] ?? id }, fn);

describe("审查补丁：确认前再核接手人、发起人还管不管、列表不截断", () => {
  it("发起后接手人被摘了业务角色 / 改成只读：确认被挡，交接仍待确认、数据不动；恢复后能确认", async () => {
    const d = await 摆数据();
    const id = 发起了(await 交接客户(离职, d.c.id, 接手));
    for (const bizRole of ["", "admin"]) {
      await prisma.entMember.update({ where: { userId: 接手 }, data: { bizRole } });
      当(接手);
      const r = await 确认交接(id);
      expect(r).toMatchObject({ ok: false, error: expect.stringContaining("你现在接不了这笔离职交接") });
      expect(await 状态(id)).toBe("待确认");
      expect(await 归谁(d.c.id)).toBe(离职);
    }
    await prisma.entMember.update({ where: { userId: 接手 }, data: { bizRole: "sales" } });
    expect((await 确认交接(id)).ok).toBe(true);
  });

  it("发起人后来不再是离职成员的直属上级：撤回、改接手人都被挡，列表上也不给按钮；总管理照样能撤", async () => {
    const d = await 摆数据();
    const id = 发起了(await 交接客户(离职, d.c.id, 接手));
    const 新上级 = await 建人("mgr2", "sales_mgr");
    await prisma.entMember.update({ where: { userId: 离职 }, data: { managerId: 新上级 } });
    当(上级);
    expect(await 撤回交接(id)).toMatchObject({ ok: false, error: expect.stringContaining("不管这位离职成员") });
    expect(await 改接手人(id, 别的销售)).toMatchObject({ ok: false, error: expect.stringContaining("不能改接手人") });
    expect((await 待确认的交接()).我发起的[0]).toMatchObject({ id, 我能撤回: false, 我能改接手人: false });
    expect(await 状态(id)).toBe("待确认");
    当(系统, "ADMIN");
    expect((await 待确认的交接()).我发起的.find((h) => h.id === id)).toMatchObject({ 我能撤回: true, 我能改接手人: true });
    expect(await 改接手人(id, 别的销售)).toMatchObject({ ok: true });
    expect(await 撤回交接(id)).toMatchObject({ ok: true });
  });

  it("「等我确认」不被全库前 50 条截掉：全库有 60 条更新的待确认，接手人自己那笔仍列得出、能确认；一位接手人 60 笔全列出", async () => {
    const d = await 摆数据();
    const id = 发起了(await 交接客户(离职, d.c.id, 接手));
    await prisma.entHandover.update({ where: { id }, data: { createdAt: new Date(Date.now() - 86_400_000) } });
    await prisma.entHandover.createMany({ data: Array.from({ length: 60 }, () => ({ kind: "转让", fromUserId: 别的销售, toUserId: 上级, byUserId: 别的销售, customerIds: "[]" })) });
    当(接手);
    expect((await 待确认的交接()).等我确认.map((h) => h.id)).toEqual([id]);
    当(系统, "ADMIN");
    expect((await 待确认的交接()).我发起的.length).toBeLessThanOrEqual(50);
    当(接手);
    expect((await 确认交接(id)).ok).toBe(true);
    await prisma.entHandover.createMany({ data: Array.from({ length: 60 }, () => ({ kind: "转让", fromUserId: 别的销售, toUserId: 接手, byUserId: 别的销售, customerIds: "[]" })) });
    expect((await 待确认的交接()).等我确认).toHaveLength(60);
  });

  it("恢复启用：每位接手人只收一条「X 已恢复启用，交给你的 N 笔交接已撤回」，那几条「等你确认」标已读", async () => {
    const d = await 摆数据();
    const c2 = await 建客户(离职);
    const 一 = 发起了(await 交接客户(离职, d.c.id, 接手));
    发起了(await 交接项目(离职, d.p单独.id, 接手));
    发起了(await 交接客户(离职, c2.id, 别的销售));
    当(系统, "ADMIN");
    expect(await reactivateUser(离职)).toEqual({ ok: true });
    await 等通知推完();
    const 收 = (await 交接通知们(接手)).filter((n) => n.title.includes("已恢复启用"));
    expect(收.map((n) => n.title)).toEqual(["leaver 已恢复启用，交给你的 2 笔交接已撤回"]);
    expect((await 交接通知们(别的销售)).filter((n) => n.title.includes("已恢复启用")).map((n) => n.title)).toEqual(["leaver 已恢复启用，交给你的 1 笔交接已撤回"]);
    expect((await prisma.entNotice.findFirstOrThrow({ where: { userId: 接手, dedupeKey: `handover:${一}:发起` } })).readAt).not.toBeNull();
  });
});

describe("审查补丁：15 个工作日兜底按离职成员合成一条", () => {
  const 兜底 = () => prisma.entNotice.findMany({ where: { userId: 系统, dedupeKey: { startsWith: "tri-handover-stuck:" } }, orderBy: { createdAt: "asc" } });
  const 早 = (天: number) => new Date(Date.now() - 天 * 86_400_000);

  it("同一位的几笔合成一条；同一天重跑不再发；又有一笔超期只带新的那笔；老 key 推过的不再推；已在等确认的客户不再按 T12 催", async () => {
    const d = await 摆数据();
    const c2 = await 建客户(离职);
    const c3 = await 建客户(离职);
    const 一 = 发起了(await 交接客户(离职, d.c.id, 接手));
    const 二 = 发起了(await 交接客户(离职, c2.id, 别的销售));
    await prisma.entHandover.updateMany({ where: { id: { in: [一, 二] } }, data: { createdAt: 早(40) } });
    // 三个客户都被 T12 标过待交接；c1、c2 已在离职交接里等，T12 只该催 c3
    await prisma.entCustomerStateLog.createMany({ data: [d.c.id, c2.id, c3.id].map((customerId) => ({ customerId, toState: "待交接", reason: 待交接理由, fromOwnerId: 离职, at: 早(40) })) });
    const 今天 = beijingDay(new Date());
    await 交接挂起兜底(await 读组织(), 今天);
    let 推了 = await 兜底();
    expect(推了).toHaveLength(1);
    expect(推了[0].body).toContain("leaver 的 2 笔离职交接（2 位客户）");
    expect(推了[0].body).toContain("taker、other");
    const T12 = await prisma.entNotice.findMany({ where: { userId: 系统, dedupeKey: { startsWith: "tri-offboard-stuck:" } } });
    expect(T12.map((n) => n.title)).toEqual(["停用账号名下 1 位客户待交接超过 15 个工作日（或 30 天）"]);
    await 交接挂起兜底(await 读组织(), 今天);
    expect(await 兜底()).toHaveLength(1);
    // 又一笔超期 + 一笔老 key 推过的
    const 三 = 发起了(await 交接项目(离职, d.p单独.id, 接手));
    await prisma.entHandover.update({ where: { id: 三 }, data: { createdAt: 早(35) } });
    await 交接挂起兜底(await 读组织(), 今天);
    推了 = await 兜底();
    expect(推了).toHaveLength(2);
    expect(推了[1].body).toContain("leaver 的离职交接（1 个项目）");
    expect(推了[1].dedupeKey).toBe(`tri-handover-stuck:${离职}:${三}`);
  });

  it("老 key（tri-handover-stuck:<交接 id>）推过的笔不再推", async () => {
    const d = await 摆数据();
    const 一 = 发起了(await 交接客户(离职, d.c.id, 接手));
    await prisma.entHandover.update({ where: { id: 一 }, data: { createdAt: 早(40) } });
    await prisma.entNotice.create({ data: { userId: 系统, kind: "三态", title: "老的", dedupeKey: `tri-handover-stuck:${一}` } });
    await 交接挂起兜底(await 读组织(), beijingDay(new Date()));
    expect(await 兜底()).toHaveLength(1);
  });
});

describe("审查补丁：并发、回滚、老行备注", () => {
  it("确认和撤回同时点：只成一个，没有半截状态（跑 5 轮）", async () => {
    for (let 轮 = 0; 轮 < 5; 轮++) {
      const c = await 建客户(离职);
      if (轮 === 0) { 当(系统, "ADMIN"); await deactivateUser(离职, ""); }
      当(上级);
      const id = 发起了(await 交接客户(离职, c.id, 接手));
      const [a, b] = await Promise.all([以(接手, () => 确认交接(id)), 以(上级, () => 撤回交接(id))]);
      expect([a, b].filter((r) => r.ok)).toHaveLength(1);
      const h = await prisma.entHandover.findUniqueOrThrow({ where: { id } });
      if (a.ok) { expect(h.status).toBe("已确认"); expect(await 归谁(c.id)).toBe(接手); expect(await 备注(c.id)).toContain("离职交接"); }
      else { expect(h.status).toBe("已撤回"); expect(await 归谁(c.id)).toBe(离职); expect(await 备注(c.id)).toBe(""); expect(await prisma.customerOwnerLog.count({ where: { customerId: c.id } })).toBe(0); }
    }
  });

  it("确认和改接手人同时点：只成一个；改成了的原接手人什么都没拿到（跑 5 轮）", async () => {
    for (let 轮 = 0; 轮 < 5; 轮++) {
      const c = await 建客户(离职);
      if (轮 === 0) { 当(系统, "ADMIN"); await deactivateUser(离职, ""); }
      当(上级);
      const id = 发起了(await 交接客户(离职, c.id, 接手));
      const [a, b] = await Promise.all([以(接手, () => 确认交接(id)), 以(上级, () => 改接手人(id, 别的销售))]);
      expect([a, b].filter((r) => r.ok)).toHaveLength(1);
      const h = await prisma.entHandover.findUniqueOrThrow({ where: { id } });
      if (a.ok) expect([h.status, h.toUserId, await 归谁(c.id)]).toEqual(["已确认", 接手, 接手]);
      else expect([h.status, h.toUserId, await 归谁(c.id)]).toEqual(["待确认", 别的销售, 离职]);
    }
  });

  it("确认事务里后一步抛错：整笔回滚，负责人、备注不动，交接仍待确认；修好后能确认", async () => {
    const d = await 摆数据();
    const id = 发起了(await 交接客户(离职, d.c.id, 接手));
    mocks.炸 = true;
    当(接手);
    await expect(确认交接(id)).rejects.toThrow("带走一位炸了");
    expect(await 状态(id)).toBe("待确认");
    expect(await 归谁(d.c.id)).toBe(离职);
    expect(await 备注(d.c.id)).toBe("老备注");
    expect(await prisma.customerOwnerLog.count()).toBe(0);
    mocks.炸 = false;
    expect((await 确认交接(id)).ok).toBe(true);
    expect(await 归谁(d.c.id)).toBe(接手);
  });

  it("老行（办离职时发起的 way=转交 / 公海）确认后也在客户备注留一行", async () => {
    for (const way of ["转交", "公海"]) {
      const c = await 建客户(离职, "原来的");
      // 公海方式下已签约的留给接手人（不掉公海的状态），这样两种方式都有一位转给接手人
      if (way === "公海") await prisma.customer.update({ where: { id: c.id }, data: { followStatus: "已签约" } });
      await prisma.user.update({ where: { id: 离职 }, data: { active: false } });
      const h = await prisma.entHandover.create({ data: { kind: "离职", way, fromUserId: 离职, toUserId: 接手, byUserId: 系统, customerIds: JSON.stringify([c.id]), counts: JSON.stringify({ 客户: 1 }) } });
      当(接手);
      expect((await 确认交接(h.id)).ok).toBe(true);
      expect(await 归谁(c.id)).toBe(接手);
      expect(await 备注(c.id)).toBe(`原来的\n${交接备注行(beijingDay(new Date()), "leaver", "taker", "sys")}`);
    }
  });
});

describe("确认成功后的落点名单与通知（F-078b：事务已提交，后面出错不能让前端以为没办成）", () => {
  it("全部交给：名单总数 = 实际转成数，发起后放进公海的不在名单里", async () => {
    const d = await 摆数据();
    const c2 = await 建客户(离职);
    const id = 发起了(await 交接全部(离职, 接手));
    await prisma.customerPool.create({ data: { customerId: d.c.id, reason: "手动" } });
    当(接手);
    const r = await 确认交接(id);
    expect(r).toMatchObject({ ok: true, 客户: 1, 接手: { 总数: 1 } });
    if (!r.ok) throw new Error("应成功");
    expect(r.接手?.客户.map((x) => x.id)).toEqual([c2.id]);
    expect(await 归谁(c2.id)).toBe(接手);
    expect(await 归谁(d.c.id)).toBe(离职);
  });

  it("老行（办离职时发起的 way=公海）：只列转给接手人的，进公海的不在名单里", async () => {
    const 签了 = await 建客户(离职);
    await prisma.customer.update({ where: { id: 签了.id }, data: { followStatus: "已签约" } });
    const 没签 = await 建客户(离职);
    await prisma.user.update({ where: { id: 离职 }, data: { active: false } });
    const h = await prisma.entHandover.create({ data: { kind: "离职", way: "公海", fromUserId: 离职, toUserId: 接手, byUserId: 系统, customerIds: JSON.stringify([签了.id, 没签.id]), counts: JSON.stringify({ 客户: 2 }) } });
    当(接手);
    const r = await 确认交接(h.id);
    expect(r).toMatchObject({ ok: true, 接手: { 总数: 1 } });
    if (!r.ok) throw new Error("应成功");
    expect(r.接手?.客户.map((x) => x.id)).toEqual([签了.id]);
    expect(await prisma.customerPool.findUnique({ where: { customerId: 没签.id } })).not.toBeNull();
  });

  it("取落点名单抛错：确认照样返回 ok:true，只是不带接手名单；客户已转成", async () => {
    const d = await 摆数据();
    const id = 发起了(await 交接客户(离职, d.c.id, 接手));
    当(接手);
    mocks.名单炸 = true;
    const r = await 确认交接(id);
    mocks.名单炸 = false;
    expect(r).toMatchObject({ ok: true, 客户: 1 });
    expect("接手" in r).toBe(false);
    expect(await 归谁(d.c.id)).toBe(接手);
    expect(await 状态(id)).toBe("已确认");
  });

  it("发通知抛错：确认照样返回 ok:true，名单照给", async () => {
    const d = await 摆数据();
    const id = 发起了(await 交接客户(离职, d.c.id, 接手));
    当(接手);
    mocks.通知炸 = true;
    const r = await 确认交接(id);
    mocks.通知炸 = false;
    expect(r).toMatchObject({ ok: true, 客户: 1, 接手: { 总数: 1 } });
    expect(await 归谁(d.c.id)).toBe(接手);
  });
});

describe("确认成功后任一后续步骤出错都仍报成功（T-0305）：只交客户 / 只交项目两条分支", () => {
  it("只交项目：名单查询抛错 → ok:true、不带接手名单，项目已转成", async () => {
    const d = await 摆数据();
    const id = 发起了(await 交接项目(离职, d.p单独.id, 接手));
    当(接手);
    mocks.名单炸 = true;
    const r = await 确认交接(id);
    mocks.名单炸 = false;
    expect(r).toMatchObject({ ok: true, 客户: 0 });
    expect("接手" in r).toBe(false);
    expect(await 项目归谁(d.p单独.id)).toBe(接手);
    expect(await 状态(id)).toBe("已确认");
  });

  it("只交项目：不抛错时名单带项目（id 与名字），横幅用它做项目链接", async () => {
    const d = await 摆数据();
    const id = 发起了(await 交接项目(离职, d.p单独.id, 接手));
    当(接手);
    const r = await 确认交接(id);
    expect(r).toMatchObject({ ok: true, 客户: 0, 接手: { 总数: 0, 项目总数: 1, 项目: [{ id: d.p单独.id, name: d.p单独.name }] } });
  });

  it("只交客户：名单查询抛错仍报成功（走依赖查询的 mock）", async () => {
    const d = await 摆数据();
    const id = 发起了(await 交接客户(离职, d.c.id, 接手));
    当(接手);
    mocks.名单炸 = true;
    const r = await 确认交接(id);
    mocks.名单炸 = false;
    expect(r).toMatchObject({ ok: true, 客户: 1 });
    expect("接手" in r).toBe(false);
    expect(await 归谁(d.c.id)).toBe(接手);
  });

  it("revalidatePath 抛错、查原负责人名抛错：两条分支都仍报成功，名单照给", async () => {
    const d = await 摆数据();
    const 客 = 发起了(await 交接客户(离职, d.c.id, 接手));
    const 项 = 发起了(await 交接项目(离职, d.p单独.id, 接手));
    当(接手);
    mocks.刷新炸 = true;
    mocks.人名炸 = true;
    const r1 = await 确认交接(客);
    const r2 = await 确认交接(项);
    mocks.刷新炸 = false;
    mocks.人名炸 = false;
    expect(r1).toMatchObject({ ok: true, 客户: 1, 接手: { 总数: 1 } });
    expect(r2).toMatchObject({ ok: true, 客户: 0, 接手: { 项目总数: 1 } });
    expect(await 归谁(d.c.id)).toBe(接手);
    expect(await 项目归谁(d.p单独.id)).toBe(接手);
  });
});

describe("确认提交之后写审计抛错仍报成功、主数据已转（T-0305 补）", () => {
  it("只交客户 / 只交项目 / 老行（way=公海）三条分支：审计炸了也 ok:true，数据已转、交接已确认", async () => {
    const d = await 摆数据();
    const 客 = 发起了(await 交接客户(离职, d.c.id, 接手));
    const 项 = 发起了(await 交接项目(离职, d.p单独.id, 接手));
    当(接手);
    mocks.审计炸 = true;
    const r1 = await 确认交接(客);
    const r2 = await 确认交接(项);
    mocks.审计炸 = false;
    expect(r1).toMatchObject({ ok: true, 客户: 1 });
    expect(r2).toMatchObject({ ok: true, 客户: 0 });
    expect(await 归谁(d.c.id)).toBe(接手);
    expect(await 项目归谁(d.p单独.id)).toBe(接手);
    expect(await 状态(客)).toBe("已确认");
    expect(await 状态(项)).toBe("已确认");

    const 签 = await 建客户(离职);
    await prisma.customer.update({ where: { id: 签.id }, data: { followStatus: "已签约" } });
    await prisma.user.update({ where: { id: 离职 }, data: { active: false } });
    const h = await prisma.entHandover.create({ data: { kind: "离职", way: "公海", fromUserId: 离职, toUserId: 接手, byUserId: 系统, customerIds: JSON.stringify([签.id]), counts: JSON.stringify({ 客户: 1 }) } });
    mocks.审计炸 = true;
    const r3 = await 确认交接(h.id);
    mocks.审计炸 = false;
    expect(r3).toMatchObject({ ok: true, 客户: 1 });
    expect(await 归谁(签.id)).toBe(接手);
    expect(await 状态(h.id)).toBe("已确认");
  });

  it("老行（way=公海）：名单带项目（随签约客户转走的项目），横幅出项目链接", async () => {
    const d = await 摆数据();
    await prisma.customer.update({ where: { id: d.c.id }, data: { followStatus: "已签约" } });
    await prisma.user.update({ where: { id: 离职 }, data: { active: false } });
    const h = await prisma.entHandover.create({ data: { kind: "离职", way: "公海", fromUserId: 离职, toUserId: 接手, byUserId: 系统, customerIds: JSON.stringify([d.c.id]), counts: JSON.stringify({ 客户: 1 }) } });
    当(接手);
    const r = await 确认交接(h.id);
    if (!r.ok) throw new Error("应成功");
    expect(await 项目归谁(d.p跟客户.id)).toBe(接手);
    expect(r.接手?.项目?.map((x) => x.id)).toContain(d.p跟客户.id);
    expect(r.接手?.项目总数).toBeGreaterThanOrEqual(1);
  });
});
