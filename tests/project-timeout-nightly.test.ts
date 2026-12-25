/**
 * 企业版超时回收 · 夜里定时扫（Q-13，lib/project/nightly.ts）。
 *   - 钟拨到 00:05，没人打开页面，超时的项目照样回公海；00:04 还不收
 *   - 同一天跑两遍（或夜里扫过白天再打开页面），第二遍一条都不收；第二天 00:05 接着收
 *   - 服务停着错过 00:05，开机补收；当天重启不多收
 *   - 停机漏了「回收前一天」提醒的：先补发提醒、宽限一天，次日再收（11-10），只宽限一次
 *   - 不是企业版：不起钟、扫也不收；没有账号老板照扫（11-02 操作人用 系统）
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
const mocks = vi.hoisted(() => ({ user: { id: "", name: "乙", email: "yi", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 公海超时收回, 收回提醒尾, 记项目沟通, 补提醒说明 } from "@/lib/project/db";
import { 夜里扫超时, 启动夜扫, 停夜扫, 夜扫在跑, 过了夜扫时刻 } from "@/lib/project/nightly";
import { 默认组织规则, type 组织规则 } from "@/lib/project/org-rules";
import { 超时理由, 将回收提醒, 即将回收 } from "@/lib/project/timeout";
import { 读项目列表 } from "@/lib/project/list";
import { 进公海关待办尾 } from "@/lib/enterprise/pool-rules";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { saveFollowUp } from "@/app/(app)/customers/[id]/actions";

const 开着 = (节点天数: Record<string, number>): 组织规则 => ({ ...默认组织规则, 超时回收: { 开: true, 起算日: null, 节点天数 } });
/** 服务器本地时间 */
const 时 = (s: string) => new Date(`${s.replace(" ", "T")}:00`);

let 老板: { id: string; name: string };
let 乙: string;
let 客户: string;

async function 项目(createdAt: string, 补: Record<string, unknown> = {}) {
  return prisma.project.create({ data: { name: "一号项目", customerId: 客户, ownerId: 乙, creatorId: 乙, createdAt: 时(createdAt), ...补 } });
}
const 在公海 = async (id: string) => (await prisma.project.findUniqueOrThrow({ where: { id } })).pooledAt !== null;

/** 钟往前走一分钟，等这一分钟里起的那遍扫完 */
async function 走一分钟() {
  await vi.advanceTimersByTimeAsync(60_000);
  await 夜扫在跑();
}

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  const u = await prisma.user.create({ data: { email: "boss", name: "老板", title: "", role: "ADMIN", password: "x" } });
  老板 = { id: u.id, name: u.name };
  乙 = (await prisma.user.create({ data: { email: "yi", name: "乙", title: "", role: "SALES", password: "x" } })).id;
  // 11-01 权限只认业务角色：老板 = 总管理，乙 = 销售
  await prisma.entMember.createMany({ data: [{ userId: 老板.id, bizRole: "director" }, { userId: 乙 }] });
  客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "13800000001", salesOwnerId: 乙 } })).id;
  await prisma.contact.create({ data: { name: "联系人甲", customerId: 客户 } });
  await setSetting("business", { projectMode: true });
  await setSetting("orgRules", 开着({ 潜客培育: 3 }));
});
afterEach(() => {
  停夜扫();
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("过了夜扫时刻", () => {
  it("当天 00:05 起算", () => {
    expect(过了夜扫时刻(时("2026-10-25 00:04"))).toBe(false);
    expect(过了夜扫时刻(时("2026-10-25 00:05"))).toBe(true);
    expect(过了夜扫时刻(时("2026-10-25 23:59"))).toBe(true);
  });
});

describe("夜里定时扫", () => {
  it("钟拨到 00:05、没人打开页面：超时的项目回公海，留痕和待办与打开页面时一样；00:04 还不收", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    vi.setSystemTime(时("2026-10-24 23:58"));
    // 10-22 建的，节点 3 天 → 10-25 那天回收
    const p = await 项目("2026-10-22 10:00");
    启动夜扫();

    await 走一分钟(); // 23:59：今天（10-24）扫过一遍，还没到回收日
    expect(await 在公海(p.id)).toBe(false);
    for (let i = 0; i < 5; i++) await 走一分钟(); // 00:04
    expect(new Date().getHours() * 60 + new Date().getMinutes()).toBe(4);
    expect(await 在公海(p.id)).toBe(false);

    await 走一分钟(); // 00:05
    expect(await 在公海(p.id)).toBe(true);
    const log = await prisma.projectNodeLog.findFirstOrThrow({ where: { projectId: p.id } });
    expect(log).toMatchObject({ kind: "pool-release", fromOwnerId: 乙, toOwnerId: null, reason: 超时理由, userId: "system" }); // QA #16：记「系统」，不记打开页面 / 跑定时的那位
    // 23:59 那遍是回收前一天：先给负责人一条「明天会收」的提醒（10-27）；00:05 收回再一条。
    // 收回时原负责人在这个项目上没做完的待办跟着关（11-01 C-01），所以「明天会收」那条已关、标题接一句说明
    expect((await prisma.task.findMany({ where: { ownerId: 乙 }, orderBy: { createdAt: "asc" } })).map((t) => [t.title, t.done])).toEqual([
      [`${将回收提醒("一号项目", "潜客培育", "2026-10-25")}${进公海关待办尾}`, true],
      [`项目「一号项目」在「潜客培育」超过处理时长没跟进，${收回提醒尾}`, false],
    ]);
    expect(await prisma.auditLog.count({ where: { action: "pool", entity: "Project" } })).toBe(1);
  });

  it("同一天跑两遍：第二遍一条都不收；白天再打开页面也不收；第二天 00:05 接着收", async () => {
    const 早 = await 项目("2026-10-01 10:00");
    expect(await 夜里扫超时(时("2026-10-25 00:05"))).toBe(1);
    expect(await 在公海(早.id)).toBe(true);

    // 换一位客户：客户名下只有「早」一个项目，早回公海时客户也跟着进了客户公海（企业版单项目客户，pool-link.ts），
    // 公海里的客户名下的项目不再扫
    const 另一位 = (await prisma.customer.create({ data: { name: "客户乙", phone: "13800000002", salesOwnerId: 乙 } })).id;
    await prisma.contact.create({ data: { name: "联系人乙", customerId: 另一位 } });
    const 晚 = await 项目("2026-10-01 10:00", { customerId: 另一位 });
    const 之前 = { 留痕: await prisma.projectNodeLog.count(), 待办: await prisma.task.count(), 日志: await prisma.auditLog.count() };
    expect(await 夜里扫超时(时("2026-10-25 03:00"))).toBe(0);
    expect(await 公海超时收回(老板, 时("2026-10-25 09:00"))).toBe(0);
    expect(await 在公海(晚.id)).toBe(false);
    expect({ 留痕: await prisma.projectNodeLog.count(), 待办: await prisma.task.count(), 日志: await prisma.auditLog.count() }).toEqual(之前);

    expect(await 夜里扫超时(时("2026-10-26 00:05"))).toBe(1);
    expect(await 在公海(晚.id)).toBe(true);
  });

  it("服务停着错过 00:05：开机一分钟内补收；当天再重启一次，一条都不多收", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    vi.setSystemTime(时("2026-10-25 08:00"));
    const 早 = await 项目("2026-10-01 10:00");
    启动夜扫();
    await 走一分钟();
    expect(await 在公海(早.id)).toBe(true);

    const 晚 = await 项目("2026-10-01 10:00");
    停夜扫();
    启动夜扫();
    for (let i = 0; i < 3; i++) await 走一分钟();
    expect(await 在公海(晚.id)).toBe(false);
    expect(await prisma.projectNodeLog.count()).toBe(1);
  });

  it("不是企业版：不起钟，扫也不收（Setting 里开着、项目早超时了也一样）", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "");
    const p = await 项目("2026-10-01 10:00");
    expect(await 夜里扫超时(时("2026-10-25 00:05"))).toBe(0);

    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    vi.setSystemTime(时("2026-10-25 00:04"));
    启动夜扫();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(夜扫在跑()).toBeUndefined();
    expect(await 在公海(p.id)).toBe(false);
    expect(await prisma.projectNodeLog.count()).toBe(0);
    expect(await prisma.setting.findUnique({ where: { key: "projectTimeoutSweptOn" } })).toBeNull();
  });

  it("企业版项目模式锁着开：存着关也照扫", async () => {
    const p = await 项目("2026-10-01 10:00");
    await setSetting("business", { projectMode: false });
    expect(await 夜里扫超时(时("2026-10-25 00:05"))).toBe(1);
    expect(await 在公海(p.id)).toBe(true);
  });

  it("没有账号老板也照扫（11-02 权限只认业务角色，操作人用 系统），留痕记 system", async () => {
    const p = await 项目("2026-10-01 10:00");
    await prisma.user.update({ where: { id: 老板.id }, data: { active: false } });
    expect(await 夜里扫超时(时("2026-10-25 00:05"))).toBe(1);
    expect(await 在公海(p.id)).toBe(true);
    const 留痕 = await prisma.projectNodeLog.findFirstOrThrow({ where: { projectId: p.id }, orderBy: { at: "desc" } });
    expect(留痕.userId).toBe("system");
  });
});

describe("回收前一天提醒 + 即将回收（10-27）", () => {
  const 提醒们 = () => prisma.task.findMany({ where: { ownerId: 乙, title: { contains: "会自动回到线索公海" } } });

  it("即将回收：回收日是明天或今天才算，后天不算，不会收不算", () => {
    expect(即将回收("2026-10-26", 时("2026-10-25 23:00"))).toBe(true);
    expect(即将回收("2026-10-25", 时("2026-10-25 09:00"))).toBe(true);
    expect(即将回收("2026-10-27", 时("2026-10-25 23:00"))).toBe(false);
    expect(即将回收(null, 时("2026-10-25 09:00"))).toBe(false);
  });

  it("夜扫：明天要收的给负责人一条待办提醒；同一天再扫（老板改了时长）不重复；后天收的不提醒", async () => {
    const 明天收 = await 项目("2026-10-23 10:00"); // 3 天 → 10-26
    const 另一位 = (await prisma.customer.create({ data: { name: "客户乙", phone: "13800000002", salesOwnerId: 乙 } })).id;
    await prisma.contact.create({ data: { name: "联系人乙", customerId: 另一位 } });
    await 项目("2026-10-24 10:00", { customerId: 另一位, name: "二号项目" }); // → 10-27
    expect(await 夜里扫超时(时("2026-10-25 00:05"))).toBe(0);
    expect((await 提醒们()).map((t) => ({ title: t.title, dueOn: t.dueOn, customerId: t.customerId }))).toEqual([
      { title: 将回收提醒("一号项目", "潜客培育", "2026-10-26"), dueOn: "2026-10-25", customerId: 客户 },
    ]);
    // 当天改了别的节点的时长 → 记号变了、再扫一遍，不重复提醒
    await setSetting("orgRules", 开着({ 潜客培育: 3, 线索验证: 5 }));
    invalidateSettingsCache();
    await 公海超时收回(老板, 时("2026-10-25 10:00"));
    expect(await 提醒们()).toHaveLength(1);
    // 负责人当天记了跟进（客户最近跟进往后推）→ 第二天不收、也不再提醒一号
    await prisma.customer.update({ where: { id: 客户 }, data: { lastFollowAt: 时("2026-10-25 11:00") } });
    expect(await 夜里扫超时(时("2026-10-26 00:05"))).toBe(0);
    expect(await prisma.project.findUniqueOrThrow({ where: { id: 明天收.id } })).toMatchObject({ pooledAt: null });
    expect((await 提醒们()).map((t) => t.title)).toEqual([
      将回收提醒("一号项目", "潜客培育", "2026-10-26"),
      将回收提醒("二号项目", "潜客培育", "2026-10-27"),
    ]);
  });

  it("记了沟通：回收日推到明天以后 → 那条提醒勾掉；下一步填今天也一样勾（11-18 起下一步时间不收回）", async () => {
    const p = await 项目("2026-10-23 10:00"); // 3 天 → 10-26
    expect(await 夜里扫超时(时("2026-10-25 00:05"))).toBe(0);
    const 没勾的 = async () => (await 提醒们()).filter((t) => !t.done).length;
    expect(await 没勾的()).toBe(1);
    const 乙我 = { id: 乙, name: "乙", role: "SALES" } as never;
    const 现在 = 时("2026-10-25 10:00");
    const 沟通 = (下一步时间: string) => ({ type: "PHONE", content: "聊了", occurredAt: "2026-10-25 09:00", 下一步时间, 阶段: "线索", 明确回复: false });
    // 下一步填今天：下一步时间只提醒、不收回，起点推到 10-25 → 10-28，明天不收了，提醒勾掉
    expect(await 记项目沟通(乙我, p.id, 沟通("2026-10-25"), 现在)).toMatchObject({ ok: true });
    expect(await 提醒们()).toEqual([expect.objectContaining({ done: true, doneAt: 现在 })]);
  });

  it("客户上记跟进（不挂项目）也续了回收时钟 → 那条提醒同样勾掉（11-03 B3-1）", async () => {
    await 项目("2026-10-23 10:00"); // 3 天 → 10-26
    expect(await 夜里扫超时(时("2026-10-25 00:05"))).toBe(0);
    expect((await 提醒们()).map((t) => t.done)).toEqual([false]);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(时("2026-10-25 10:00"));
    mocks.user = { ...mocks.user, id: 乙 };
    expect(await saveFollowUp({ customerId: 客户, type: "PHONE", content: "电话聊了一次", status: "已完成", occurredAt: 时("2026-10-25 09:00").toISOString() } as never)).toMatchObject({ ok: true });
    // 起点推到 10-25 → 10-28 回收，不再是明天
    expect(await 提醒们()).toEqual([expect.objectContaining({ done: true })]);
  });

  it("不是企业版：记沟通不碰待办（同样标题的也不勾）", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "");
    const p = await 项目("2026-10-23 10:00");
    await prisma.task.create({ data: { title: 将回收提醒("一号项目", "潜客培育", "2026-10-26"), dueOn: "2026-10-25", customerId: 客户, ownerId: 乙 } });
    const r = await 记项目沟通({ id: 乙, name: "乙", role: "SALES" } as never, p.id, { type: "PHONE", content: "聊了", occurredAt: "2026-10-25 09:00", 下一步时间: "2026-10-28" }, 时("2026-10-25 10:00"));
    expect(r).toMatchObject({ ok: true });
    expect((await 提醒们()).map((t) => t.done)).toEqual([false]);
  });

  it("项目列表 / 看板：明天要收的行带回收日，其余不带；公海里的不标", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(时("2026-10-25 09:00"));
    const 明天收 = await 项目("2026-10-23 10:00");
    const 另一位 = (await prisma.customer.create({ data: { name: "客户乙", phone: "13800000002", salesOwnerId: 乙 } })).id;
    await prisma.contact.create({ data: { name: "联系人乙", customerId: 另一位 } });
    const 还早 = await 项目("2026-10-24 10:00", { customerId: 另一位, name: "二号项目" });
    const 丙客户 = (await prisma.customer.create({ data: { name: "客户丙", phone: "13800000003", salesOwnerId: 乙 } })).id;
    await prisma.contact.create({ data: { name: "联系人丙", customerId: 丙客户 } });
    const 公海里 = await 项目("2026-10-23 10:00", { customerId: 丙客户, name: "三号项目", pooledAt: 时("2026-10-24 10:00") });
    const 老板我 = { id: 老板.id, name: 老板.name, role: "ADMIN" } as never;
    const 列 = await 读项目列表(老板我, {});
    // 企业版默认列表不列公海项目（11-02），公海里的要带 pool=1 才看得到
    expect(Object.fromEntries(列.行.map((r) => [r.id, r.即将回收]))).toEqual({ [明天收.id]: "2026-10-26", [还早.id]: null });
    const 公海列 = await 读项目列表(老板我, { pool: "1" });
    expect(Object.fromEntries(公海列.行.map((r) => [r.id, r.即将回收]))).toEqual({ [公海里.id]: null });
  });

  it("不是企业版：不提醒，列表行不带这个字段", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "");
    await setSetting("orgRules", 开着({ 潜客培育: 3 }));
    const p = await 项目("2026-10-22 10:00");
    expect(await 夜里扫超时(时("2026-10-25 00:05"))).toBe(0);
    expect(await 提醒们()).toHaveLength(0);
    const 列 = await 读项目列表({ id: 老板.id, name: 老板.name, role: "ADMIN" } as never, {});
    expect(列.行.find((r) => r.id === p.id)).not.toHaveProperty("即将回收");
  });
});

describe("内贸、外贸分开算时长（C7）", () => {
  /** 内贸 / 外贸两套节点时长 */
  const 两套 = (内贸: Record<string, number>, 外贸: Record<string, number>): 组织规则 => ({
    ...默认组织规则, 超时回收: { 开: true, 起算日: null, 节点天数: 内贸, 外贸节点天数: 外贸 },
  });
  /** 每个项目各挂一位客户（企业版单项目客户会跟着项目进公海，互不影响） */
  let 序 = 0;
  async function 线项目(bizLine: string | null, 补: Record<string, unknown> = {}) {
    序 += 1;
    const c = await prisma.customer.create({ data: { name: `线客户${序}`, phone: `1390000${String(序).padStart(4, "0")}`, salesOwnerId: 乙 } });
    await prisma.contact.create({ data: { name: "联系人", customerId: c.id } });
    return 项目("2026-10-20 10:00", { customerId: c.id, name: `项目${序}`, bizLine, ...补 });
  }

  it("内贸 3 天、外贸 10 天：10-23 内贸到期收、外贸没到期留着；10-30 外贸才收", async () => {
    await setSetting("orgRules", 两套({ 潜客培育: 3 }, { 潜客培育: 10 }));
    const 内 = await 线项目("内贸");
    const 外 = await 线项目("外贸");
    expect(await 夜里扫超时(时("2026-10-23 00:05"))).toBe(1);
    expect(await 在公海(内.id)).toBe(true);
    expect(await 在公海(外.id)).toBe(false);
    expect(await 夜里扫超时(时("2026-10-29 00:05"))).toBe(0);
    expect(await 在公海(外.id)).toBe(false);
    expect(await 夜里扫超时(时("2026-10-30 00:05"))).toBe(1);
    expect(await 在公海(外.id)).toBe(true);
  });

  it("反过来：内贸 10 天、外贸 3 天：外贸先收、内贸留着", async () => {
    await setSetting("orgRules", 两套({ 潜客培育: 10 }, { 潜客培育: 3 }));
    const 内 = await 线项目("内贸");
    const 外 = await 线项目("外贸");
    expect(await 夜里扫超时(时("2026-10-23 00:05"))).toBe(1);
    expect(await 在公海(外.id)).toBe(true);
    expect(await 在公海(内.id)).toBe(false);
    expect(await 夜里扫超时(时("2026-10-29 00:05"))).toBe(0); // 前一天那遍发提醒（中间几天没扫 = 停过机，会宽限一天，这里补上那一遍）
    expect(await 夜里扫超时(时("2026-10-30 00:05"))).toBe(1);
    expect(await 在公海(内.id)).toBe(true);
  });

  it("「暂不分配」按内贸的时长；外贸那格空着的节点也按内贸", async () => {
    await setSetting("orgRules", 两套({ 潜客培育: 3 }, { 线索验证: 10 }));
    const 暂 = await 线项目("暂不分配");
    const 外 = await 线项目("外贸"); // 外贸只单设了别的节点，潜客培育跟内贸一样 3 天
    expect(await 夜里扫超时(时("2026-10-23 00:05"))).toBe(2);
    expect(await 在公海(暂.id)).toBe(true);
    expect(await 在公海(外.id)).toBe(true);
  });

  it("老项目没填业务线：负责人是外贸销售按外贸；负责人没设线（或不是成员）按内贸", async () => {
    await setSetting("orgRules", 两套({ 潜客培育: 3 }, { 潜客培育: 10 }));
    const 外贸销售 = (await prisma.user.create({ data: { email: "wai", name: "外贸销售", title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: 外贸销售, bizRole: "sales", line: "外贸" } });
    const 随外贸 = await 线项目(null, { ownerId: 外贸销售 });
    const 没线 = await 线项目(null); // 乙不是成员，没线
    expect(await 夜里扫超时(时("2026-10-23 00:05"))).toBe(1);
    expect(await 在公海(没线.id)).toBe(true);
    expect(await 在公海(随外贸.id)).toBe(false);
    expect(await 夜里扫超时(时("2026-10-29 00:05"))).toBe(0); // 前一天那遍发提醒
    expect(await 夜里扫超时(时("2026-10-30 00:05"))).toBe(1);
    expect(await 在公海(随外贸.id)).toBe(true);
  });

  it("没单设外贸时长（老设置只有一套）：外贸项目和内贸一样到期，行为不变", async () => {
    await setSetting("orgRules", 开着({ 潜客培育: 3 }));
    const 内 = await 线项目("内贸");
    const 外 = await 线项目("外贸");
    expect(await 夜里扫超时(时("2026-10-23 00:05"))).toBe(2);
    expect(await 在公海(内.id)).toBe(true);
    expect(await 在公海(外.id)).toBe(true);
  });

  it("项目列表的即将回收按项目的线算：10-22 内贸的标明天（10-23）收，外贸的不标", async () => {
    await setSetting("orgRules", 两套({ 潜客培育: 3 }, { 潜客培育: 10 }));
    const 内 = await 线项目("内贸");
    const 外 = await 线项目("外贸");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(时("2026-10-22 09:00"));
    const 列 = await 读项目列表({ id: 老板.id, name: 老板.name, role: "ADMIN" } as never, {});
    const 标 = Object.fromEntries(列.行.map((r) => [r.id, r.即将回收]));
    expect(标).toEqual({ [内.id]: "2026-10-23", [外.id]: null });
  });
});

describe("服务停过后启动：补跑（10c）", () => {
  let 序 = 0;
  /** 每个项目各挂一位客户（企业版单项目客户会跟着项目进公海，互不影响） */
  async function 单项目(createdAt: string, name: string, 补: Record<string, unknown> = {}) {
    序 += 1;
    const c = await prisma.customer.create({ data: { name: `补客户${序}`, phone: `1370000${String(序).padStart(4, "0")}`, salesOwnerId: 乙 } });
    await prisma.contact.create({ data: { name: "联系人", customerId: c.id } });
    return 项目(createdAt, { customerId: c.id, name, ...补 });
  }
  const 收回通知 = async (id: string) => prisma.entNotice.findMany({ where: { dedupeKey: { startsWith: `recall:${id}:` } } });
  const 补跑日志 = (log: { mock: { calls: unknown[][] } }) => log.mock.calls.map((c) => String(c[0])).filter((s) => s.startsWith("[定时补跑]"));

  const 再不跟进 = () => prisma.task.findMany({ where: { title: { contains: "会自动回到线索公海" } }, });
  const 将回收通知 = async (id: string) => prisma.entNotice.findMany({ where: { dedupeKey: { startsWith: `due-soon:${id}:` } } });

  it("停两天后启动：漏了前一天提醒的当天不收，先补发提醒（说明停过、明天收）；豁免照旧；写一条补跑日志；当天重启不重发", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    const 停机时到期 = await 单项目("2026-10-23 10:00", "停机时到期"); // 3 天 → 10-26 收，提醒本该 10-25 发
    const 验证中 = await 单项目("2026-10-01 10:00", "验证中的");
    await prisma.entLeadVerify.create({ data: { projectId: 验证中.id, verdict: "初验无效", pending: "市场复核" } });
    const 明天收 = await 单项目("2026-10-25 10:00", "明天收的"); // → 10-28
    // 10-24 正常扫过一遍
    expect(await 夜里扫超时(时("2026-10-24 00:05"))).toBe(0);
    expect(await prisma.task.count()).toBe(0);

    // 10-25、10-26 服务停着，10-27 08:00 启动
    vi.setSystemTime(时("2026-10-27 08:00"));
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    启动夜扫();
    await 夜扫在跑();

    expect(await 在公海(停机时到期.id)).toBe(false); // 宽限一天
    expect(await 在公海(验证中.id)).toBe(false); // 验证中不回收、也不补提醒
    expect(await 在公海(明天收.id)).toBe(false);
    expect(await 收回通知(停机时到期.id)).toHaveLength(0);
    // 补发的那条写明天（10-28）收、说明停过机；明天才收的照常提醒，写真实回收日
    expect((await 再不跟进()).map((t) => ({ title: t.title, dueOn: t.dueOn }))).toEqual(expect.arrayContaining([
      { title: `${将回收提醒("停机时到期", "潜客培育", "2026-10-28")}${补提醒说明}`, dueOn: "2026-10-27" },
      { title: 将回收提醒("明天收的", "潜客培育", "2026-10-28"), dueOn: "2026-10-27" },
    ]));
    expect(await 再不跟进()).toHaveLength(2);
    const [铃] = await 将回收通知(停机时到期.id);
    expect(铃.dedupeKey).toBe(`due-soon:${停机时到期.id}:2026-10-27`);
    expect(铃.title).toContain("服务停过");
    const 行 = 补跑日志(log);
    expect(行).toHaveLength(1);
    expect(行[0]).toContain("启动");
    expect(行[0]).toContain("2026-10-24");
    expect(行[0]).toMatch(/超时回收 0 个（另有 1 个停机漏了前一天提醒，已补发、宽限一天）/);
    expect(行[0]).toMatch(/将回收提醒 1 条/);

    // 当天再重启、跑几遍，再加老板当天改时长重扫：不收、不重发
    const 之前 = { 留痕: await prisma.projectNodeLog.count(), 待办: await prisma.task.count(), 通知: await prisma.entNotice.count() };
    停夜扫();
    启动夜扫();
    await 夜扫在跑();
    for (let i = 0; i < 2; i++) await 走一分钟();
    await setSetting("orgRules", 开着({ 潜客培育: 3, 线索验证: 5 }));
    invalidateSettingsCache();
    expect(await 公海超时收回(老板, 时("2026-10-27 15:00"))).toBe(0);
    expect({ 留痕: await prisma.projectNodeLog.count(), 待办: await prisma.task.count(), 通知: await prisma.entNotice.count() }).toEqual(之前);
    expect(await 在公海(停机时到期.id)).toBe(false);
  });

  it("补发提醒的次日：照常收回（只宽限一次，不再补发）；收回通知不带停机说明", async () => {
    const p = await 单项目("2026-10-23 10:00", "宽限后收"); // → 10-26
    await 夜里扫超时(时("2026-10-24 00:05"));
    expect(await 夜里扫超时(时("2026-10-27 00:05"))).toBe(0); // 停了 10-25、10-26
    expect(await 在公海(p.id)).toBe(false);
    expect(await 夜里扫超时(时("2026-10-28 00:05"))).toBe(1);
    expect(await 在公海(p.id)).toBe(true);
    const [通知] = await 收回通知(p.id);
    expect(通知.body).not.toContain("停");
    expect(await 将回收通知(p.id)).toHaveLength(1);
    expect((await 再不跟进()).filter((t) => t.title.includes(补提醒说明))).toHaveLength(1);
  });

  it("次日又停了一天（10-28 没扫，10-29 才起）：补发过的照收，不再补发第二次", async () => {
    const p = await 单项目("2026-10-23 10:00", "又停了"); // → 10-26
    await 夜里扫超时(时("2026-10-24 00:05"));
    expect(await 夜里扫超时(时("2026-10-27 00:05"))).toBe(0);
    expect(await 夜里扫超时(时("2026-10-29 08:00"))).toBe(1);
    expect(await 将回收通知(p.id)).toHaveLength(1);
  });

  it("宽限这天负责人记了跟进：回收日往后推，次日不收", async () => {
    const p = await 单项目("2026-10-23 10:00", "宽限中跟进");
    await 夜里扫超时(时("2026-10-24 00:05"));
    expect(await 夜里扫超时(时("2026-10-27 00:05"))).toBe(0);
    await prisma.customer.update({ where: { id: p.customerId }, data: { lastFollowAt: 时("2026-10-27 11:00") } });
    expect(await 夜里扫超时(时("2026-10-28 00:05"))).toBe(0);
    expect(await 在公海(p.id)).toBe(false);
  });

  it("没停过：前一天提醒过、当天收回，收回通知不带那句说明", async () => {
    const p = await 单项目("2026-10-23 10:00", "正常的"); // → 10-26
    await 夜里扫超时(时("2026-10-25 00:05"));
    expect(await prisma.task.count({ where: { title: 将回收提醒("正常的", "潜客培育", "2026-10-26") } })).toBe(1);
    expect(await 夜里扫超时(时("2026-10-26 00:05"))).toBe(1);
    const [通知] = await 收回通知(p.id);
    expect(通知.body).not.toContain("停");
  });

  it("停机前已经提醒过的（提醒在 10-25 发了，10-26 起停两天）：起来当天就收，不补发、不宽限", async () => {
    const p = await 单项目("2026-10-23 10:00", "提醒过的"); // → 10-26
    await 夜里扫超时(时("2026-10-25 00:05"));
    expect(await 夜里扫超时(时("2026-10-28 08:00"))).toBe(1);
    expect((await 再不跟进()).filter((t) => t.title.includes(补提醒说明))).toHaveLength(0);
    expect(await 将回收通知(p.id)).toHaveLength(1);
  });

  it("没停过、没发过前一天提醒（老板当天缩短了时长）：照旧当天收，不宽限", async () => {
    const p = await 单项目("2026-10-20 10:00", "缩短时长"); // 10 天 → 10-30
    await setSetting("orgRules", 开着({ 潜客培育: 10 }));
    invalidateSettingsCache();
    expect(await 夜里扫超时(时("2026-10-25 00:05"))).toBe(0);
    await setSetting("orgRules", 开着({ 潜客培育: 3 }));
    invalidateSettingsCache();
    expect(await 公海超时收回(老板, 时("2026-10-25 10:00"))).toBe(1);
    expect(await 在公海(p.id)).toBe(true);
  });

  it("启动时没停过（昨天扫过）：日志照写一条，各类都是 0 也写", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    await 夜里扫超时(时("2026-10-26 00:05"));
    vi.setSystemTime(时("2026-10-27 08:00"));
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    启动夜扫();
    await 夜扫在跑();
    expect(补跑日志(log)).toHaveLength(1);
    // 之后每分钟那遍没有补到东西，不再写
    for (let i = 0; i < 2; i++) await 走一分钟();
    expect(补跑日志(log)).toHaveLength(1);
  });
});
