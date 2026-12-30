/**
 * 铃铛提醒减法（T-0667 / P-全局-22，Even E-1477 第 4 件选 A）：同一人同一天的「跟进到期」「跟进逾期」在站内铃铛合成 1 行。
 * 钉的是：1 行（唯一键 userId + due-merged:北京日）、「今天有 a 条跟进到期、b 条已逾期」+ 最早 5 个 + 「等 N 条」、
 * 直属上级收的下属逾期另起一段、项目下一步 08:30 先建 9:00 补进同一行、新增并入时重标未读、上线当天已发的旧行不重发不删不并、
 * 两次扫描并发仍 1 行、记号行不进列表 / 未读数 / 最新时间、标已读 / 全部已读照旧。「现在」都当参数传。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
// 这份用例数「一次渲染 / 一轮」的句数，或换了库连接串（指纹对不上）：关掉组织的跨请求缓存（11-28 F2，lib/request-memo.ts），照旧量渲染内的条数
process.env.CRM_CROSS_REQ_CACHE = "0";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-ent-due-merged-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir, 视图中: false };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});
vi.mock("@/lib/enterprise/view-as", async (原) => ({
  ...(await 原<typeof import("@/lib/enterprise/view-as")>()),
  视图中跳过: async () => 临时.视图中,
}));

import { prisma } from "@/lib/prisma";
import { invalidateSettingsCache } from "@/lib/settings";
import { resetDb } from "./reset";
import { 到期提醒扫一遍, 忘掉到期提醒节流, 只有下属的计划页 } from "@/lib/enterprise/due-notice";
import { 等通知推完, 我的通知, 未读通知数, 标通知已读, 全部通知已读, 铃铛最新时间 } from "@/lib/enterprise/notify";
import { 清飞书推送令牌 } from "@/packs/feishu/lib/feishu-push";
import { 停夜扫 } from "@/lib/project/nightly";
import { 北京日 } from "./helpers/beijing-date";
import { 撤培育计划们, 培育计划来源 } from "@/lib/project/nurture-plan";
import { 清扫描告警记录 } from "@/lib/upstream-alert";

/** 北京时间的一个瞬间 */
const 京 = (s: string) => new Date(`${s.replace(" ", "T")}:00+08:00`);
/**
 * 基准日：固定远期，其余日期按它前后推几天；
 * 距基准(n) = 基准日 + n 天的 YYYY-MM-DD，用例里的「昨天 / 前天 / 8 天前」都按偏移算。
 */
const 基准零点 = 4_102_444_800_000 - 8 * 3600e3; // 固定远期钟（不写真实今天）：一个远期的北京零点
const 距基准 = (n: number) => 北京日(new Date(基准零点 + n * 86400e3));
const 今早 = 京(`${距基准(0)} 10:00`);

let 甲: string, 乙: string, 客户: string, 序 = 0;
const 人 = async (email: string, feishuOpenId: string | null = null, active = true) =>
  (await prisma.user.create({ data: { email, name: email, title: "", role: "SALES", password: "x", feishuOpenId, active } })).id;
const 新客户 = async (补: { salesOwnerId?: string } = {}) =>
  (await prisma.customer.create({ data: { name: `客户${++序}`, phone: `1380000${String(序).padStart(4, "0")}`, salesOwnerId: 补.salesOwnerId ?? 甲 } })).id;
const 计划 = (补: { plannedAt?: Date; plannedOn?: string | null; ownerId?: string; customerId?: string; done?: boolean; subject?: string } = {}) =>
  prisma.followPlan.create({
    data: {
      subject: 补.subject ?? "回访", plannedAt: 补.plannedAt ?? 今早, plannedOn: 补.plannedOn === undefined ? 距基准(0) : 补.plannedOn,
      customerId: 补.customerId ?? 客户, ownerId: 补.ownerId ?? 甲, done: 补.done ?? false,
    },
  });
const 项目 = (补: Record<string, unknown> = {}) =>
  prisma.project.create({ data: { name: `项目${++序}`, customerId: 客户, ownerId: 甲, creatorId: 甲, ...补 } });

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  清飞书推送令牌();
  忘掉到期提醒节流();
  清扫描告警记录();
  临时.视图中 = false;
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  甲 = await 人("jia", "ou_jia");
  乙 = await 人("yi");
  客户 = await 新客户();
});
afterEach(async () => {
  停夜扫();
  vi.useRealTimers();
  await 等通知推完();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
afterAll(async () => {
  await (await import("@/lib/prisma")).defaultClient.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});


const 昨天计划 = (补: Record<string, unknown> = {}) => 计划({ plannedOn: 距基准(-1), plannedAt: 京(`${距基准(-1)} 10:00`), subject: "回访", ...补 });
const 上级是 = (managerId: string, 下属 = 甲) => prisma.entMember.upsert({ where: { userId: 下属 }, update: { managerId }, create: { userId: 下属, managerId } });
const 合并键 = (日: string) => `due-merged:${日}`;
const 合并行们 = (userId?: string) => prisma.entNotice.findMany({ where: { dedupeKey: { startsWith: "due-merged:" }, ...(userId ? { userId } : {}) }, orderBy: { userId: "asc" } });

describe("同一人同一天合成 1 行", () => {
  it("3 条到期 + 2 条昨天逾期：铃铛 1 行，标题「今天有 3 条跟进到期、2 条已逾期」，列最早到期的客户，点进计划页；未读 1", async () => {
    for (let i = 0; i < 3; i++) await 计划({ customerId: await 新客户(), subject: `到期${i}` });
    for (let i = 0; i < 2; i++) await 昨天计划({ customerId: await 新客户(), subject: `逾期${i}` });
    expect(await 到期提醒扫一遍(今早)).toBe(5); // 条数口径：每条各算一条记号，飞书汇总仍按它们合成
    const 行们 = await 我的通知(甲);
    expect(行们).toHaveLength(1);
    expect(行们[0]).toMatchObject({ title: "今天有 3 条跟进到期、2 条已逾期", link: "/follow-ups/plans", read: false });
    expect(行们[0].body).toContain("最早到期的 5 个：");
    expect(行们[0].body).toContain(`到期日 ${距基准(-1)}`);
    expect(await 未读通知数(甲)).toBe(1);
    expect(await 合并行们(甲)).toHaveLength(1);
  });

  it("只有到期 / 只有逾期：标题各按自己的写法", async () => {
    await 计划({ subject: "只到期" });
    await 到期提醒扫一遍(今早);
    expect((await 我的通知(甲))[0].title).toBe("今天有 1 条跟进到期");
    await 昨天计划({ ownerId: 乙, customerId: await 新客户({ salesOwnerId: 乙 }) });
    await 到期提醒扫一遍(今早);
    expect((await 我的通知(乙))[0].title).toBe("你有 1 条跟进已逾期、还没完成");
  });

  it("超过 5 个客户：只列最早到期的 5 个，写「等 N 条」，同一客户只列一次", async () => {
    for (let i = 0; i < 7; i++) await 计划({ customerId: await 新客户(), subject: `多${i}` });
    await 到期提醒扫一遍(今早);
    const 行 = (await 我的通知(甲))[0];
    expect(行.title).toBe("今天有 7 条跟进到期");
    expect(行.body).toContain("5. ");
    expect(行.body).not.toContain("6. ");
    expect(行.body).toContain("等 7 条");
  });

  it("只有下属逾期、下属已停用：合并行也写明先交接，点开到「全部成员」的逾期；在职的不写（T-1604）", async () => {
    await 上级是(乙);
    await 昨天计划({ subject: "下属逾期" });
    await 到期提醒扫一遍(今早);
    expect((await 我的通知(乙))[0]).toMatchObject({ title: "你的下属有 1 条跟进已逾期", link: 只有下属的计划页 });
    expect((await 我的通知(乙))[0].body).not.toContain("已停用");
    expect((await 我的通知(甲))[0].link).toBe("/follow-ups/plans");
    await prisma.user.update({ where: { id: 甲 }, data: { active: false } });
    await prisma.entNotice.deleteMany({});
    await 到期提醒扫一遍(今早);
    const 行 = (await 我的通知(乙))[0];
    expect(行.body).toMatch(/，已停用，到期日 /);
    expect(行.body).toContain("先到「离职交接」交给接手人");
  });

  it("直属上级：自己的一段 + 下属逾期另起一段，不混；下属本人只有自己的", async () => {
    await 上级是(乙);
    await 昨天计划({ subject: "下属逾期" }); // 甲的逾期 → 甲 + 上级乙
    await 计划({ ownerId: 乙, customerId: await 新客户({ salesOwnerId: 乙 }), subject: "上级自己到期" });
    await 到期提醒扫一遍(今早);
    const 乙行们 = await 我的通知(乙);
    expect(乙行们).toHaveLength(1);
    expect(乙行们[0].title).toBe("今天有 1 条跟进到期；下属 1 条已逾期");
    const 段们 = 乙行们[0].body.split("\n\n");
    expect(段们).toHaveLength(2);
    expect(段们[1]).toContain("你的下属有 1 条跟进已逾期");
    expect(段们[0]).not.toContain("下属");
    const 甲行们 = await 我的通知(甲);
    expect(甲行们).toHaveLength(1);
    expect(甲行们[0].title).toBe("你有 1 条跟进已逾期、还没完成");
  });

  it("项目下一步并进同一行：08:30 先到先建行，09:00 扫描补进；补进后重标未读、顶到最新", async () => {
    const 今 = await 项目({ nextStepAt: 京(`${距基准(0)} 08:30`) });
    await 计划({ subject: "九点计划" });
    expect(await 到期提醒扫一遍(京(`${距基准(0)} 08:45`))).toBe(1);
    let 行们 = await 我的通知(甲);
    expect(行们).toHaveLength(1);
    expect(行们[0].title).toBe("今天有 1 条跟进到期");
    const 行id = 行们[0].id;
    await 标通知已读(甲, 行id);
    expect(await 未读通知数(甲)).toBe(0);
    expect(await 到期提醒扫一遍(京(`${距基准(0)} 09:00`))).toBe(1);
    行们 = await 我的通知(甲);
    expect(行们).toHaveLength(1);
    expect(行们[0]).toMatchObject({ id: 行id, title: "今天有 2 条跟进到期", read: false });
    expect(await 未读通知数(甲)).toBe(1);
    expect(今.id).toBeTruthy();
  });

  it("再扫、进程重启（节流没了）都不重发、不改行、已读的不再变未读", async () => {
    await 计划();
    await 到期提醒扫一遍(今早);
    const id = (await 我的通知(甲))[0].id;
    await 标通知已读(甲, id);
    忘掉到期提醒节流();
    expect(await 到期提醒扫一遍(今早)).toBe(0);
    expect(await 我的通知(甲)).toMatchObject([{ id, read: true }]);
    expect(await 合并行们()).toHaveLength(1);
  });

  it("两次扫描同时跑：同一人同一天仍只有 1 行（唯一键 upsert），内容含全部条", async () => {
    for (let i = 0; i < 4; i++) await 计划({ customerId: await 新客户(), subject: `并发${i}` });
    await Promise.all([到期提醒扫一遍(今早), 到期提醒扫一遍(今早)]);
    expect(await 合并行们(甲)).toHaveLength(1);
    expect((await 我的通知(甲)).map((r) => r.title)).toEqual(["今天有 4 条跟进到期"]);
    await 到期提醒扫一遍(今早); // 下一遍自愈
    expect((await 我的通知(甲)).map((r) => r.title)).toEqual(["今天有 4 条跟进到期"]);
  });

  it("上线当天已发的旧行：不重发、不删、不并入；之后新增的并入新行", async () => {
    const 旧 = await 计划({ subject: "旧" });
    await prisma.entNotice.create({ data: { userId: 甲, kind: "跟进到期", title: "跟进计划今天到期：旧", body: "旧行", link: "/follow-ups/plans", dedupeKey: `due:plan:${旧.id}:${距基准(0)}` } });
    expect(await 到期提醒扫一遍(今早)).toBe(0);
    expect(await 合并行们()).toHaveLength(0);
    await 计划({ subject: "新", customerId: await 新客户() });
    expect(await 到期提醒扫一遍(今早)).toBe(1);
    const 行们 = await 我的通知(甲);
    expect(行们.map((r) => r.title).sort()).toEqual(["今天有 1 条跟进到期", "跟进计划今天到期：旧"].sort());
  });

  it("第二天另起一行（键带北京日），前一天的行不动", async () => {
    await 计划();
    await 到期提醒扫一遍(今早);
    await 计划({ plannedOn: 距基准(1), plannedAt: 京(`${距基准(1)} 10:00`), subject: "明天" });
    await 到期提醒扫一遍(京(`${距基准(1)} 10:00`));
    expect((await 合并行们(甲)).map((r) => r.dedupeKey)).toEqual([合并键(距基准(0)), 合并键(距基准(1))].sort());
  });

  it("记号行不进铃铛列表、未读数、最新时间；全部已读照旧；合并行不推飞书", async () => {
    await 计划();
    await 到期提醒扫一遍(今早);
    expect(await 我的通知(甲)).toHaveLength(1);
    expect(await prisma.entNotice.count({ where: { userId: 甲 } })).toBe(2); // 1 记号 + 1 合并行
    const 最新 = await 铃铛最新时间(甲);
    expect(最新).toBe((await 合并行们(甲))[0].createdAt.getTime());
    expect((await 合并行们(甲))[0].feishuStatus).toBe("没推");
    await 全部通知已读(甲);
    expect(await 未读通知数(甲)).toBe(0);
    expect(await 我的通知(甲)).toMatchObject([{ read: true }]);
  });
});

describe("审修 1（T-0667）：下属段写负责人、没有剩余条目的合并行标已读、合并步出错告警", () => {
  it("c：上级那行的下属段每行带负责人名；自己那段不带", async () => {
    await 上级是(乙);
    await 昨天计划({ subject: "下属逾期" });
    await 计划({ ownerId: 乙, customerId: await 新客户({ salesOwnerId: 乙 }), subject: "上级自己到期" });
    await 到期提醒扫一遍(今早);
    const 段们 = (await 我的通知(乙))[0].body.split("\n\n");
    expect(段们[1]).toMatch(/^1\. 客户\d+（jia，到期日 /m);
    expect(段们[0]).toMatch(/^1\. 客户\d+（到期日 /m);
  });

  it("a：当天的条目都没了（计划被删）：合并行标已读、未读数归零；还有剩余条目的人不受影响", async () => {
    const 删的 = await 计划({ subject: "会被删" });
    await 计划({ ownerId: 乙, customerId: await 新客户({ salesOwnerId: 乙 }), subject: "乙还在" });
    await 到期提醒扫一遍(今早);
    expect(await 未读通知数(甲)).toBe(1);
    await prisma.followPlan.delete({ where: { id: 删的.id } });
    忘掉到期提醒节流();
    await 到期提醒扫一遍(今早);
    expect(await 未读通知数(甲)).toBe(0);
    expect(await 未读通知数(乙)).toBe(1);
  });

  it("a：撤培育计划标已读的前缀认 dueitem:（合成后的记号键）", async () => {
    const 项 = await 项目();
    const 计 = await prisma.followPlan.create({ data: { subject: "培育", plannedAt: 今早, plannedOn: 距基准(0), customerId: 客户, ownerId: 甲, projectId: 项.id, autoBy: 培育计划来源 } });
    await prisma.entNotice.create({ data: { userId: 甲, kind: "跟进到期", title: "t", dedupeKey: `dueitem:due:plan:${计.id}:${距基准(0)}` } });
    await 撤培育计划们(prisma, { id: 甲 }, [项.id]);
    expect((await prisma.entNotice.findFirst({ where: { dedupeKey: { startsWith: "dueitem:" } } }))?.readAt).not.toBeNull();
  });

  it("e：合并步查库抛错：这一遍不抛、不挪水位，并打一条 [告警][扫描没扫成]；同一原因连败只告警一次", async () => {
    const 日志 = vi.spyOn(console, "error").mockImplementation(() => {});
    await 计划();
    const 原 = prisma.entNotice.findMany.bind(prisma.entNotice) as (a: unknown) => unknown;
    const 错 = Object.assign(new Error("Query parameter limit exceeded"), { code: "P2029" });
    vi.spyOn(prisma.entNotice, "findMany").mockImplementation(((a: { where?: { dedupeKey?: { startsWith?: string } } }) =>
      a?.where?.dedupeKey?.startsWith === "dueitem:" ? Promise.reject(错) : 原(a)) as never);
    await expect(到期提醒扫一遍(今早)).resolves.toBeTypeOf("number");
    const 告警 = () => 日志.mock.calls.filter((c) => String(c[0]).includes("[告警][扫描没扫成]"));
    expect(告警()).toHaveLength(1);
    expect(String(告警()[0][0])).toContain("到期提醒");
    expect(await prisma.setting.findUnique({ where: { key: "entDueNoticeScannedDay" } })).toBeNull();
    忘掉到期提醒节流();
    await 到期提醒扫一遍(今早);
    expect(告警()).toHaveLength(1);
  });
});

describe("T-1149：计划改期后不再报逾期", () => {
  const 一轮 = async () => { 忘掉到期提醒节流(); await 到期提醒扫一遍(今早); };
  const 改到 = (id: string, n: number) => prisma.followPlan.update({ where: { id }, data: { plannedOn: 距基准(n), plannedAt: 京(`${距基准(n)} 10:00`) } });

  it.each([["明天", 1], ["今天", 0]])("昨天到期、已发逾期 → 改到%s → 跑一轮：逾期铃铛收掉", async (_名, n) => {
    const p = await 昨天计划();
    await 一轮();
    expect((await 合并行们(甲))[0].title).toBe("你有 1 条跟进已逾期、还没完成");
    await 改到(p.id, n);
    await 一轮();
    const 行们 = await 合并行们(甲);
    expect(行们.filter((r) => !r.readAt && r.title.includes("逾期"))).toEqual([]);
  });

  it("两条逾期改期一条：只算剩下那条；改到更早的过去日子照报逾期", async () => {
    const 走 = await 昨天计划();
    const 留 = await 昨天计划({ customerId: await 新客户() });
    await 一轮();
    await 改到(走.id, 1);
    await 改到(留.id, -3);
    await 一轮();
    expect((await 合并行们(甲))[0]).toMatchObject({ title: "你有 1 条跟进已逾期、还没完成", readAt: null });
  });
});

describe("T-0859：合并行重算时去掉已完成的", () => {
  const 五分后 = (n = 1) => new Date(今早.getTime() + n * 5 * 60_000);
  const 做完 = (id: string, done = true) => prisma.followPlan.update({ where: { id }, data: { done, doneAt: done ? 今早 : null } });

  it("做完一条：标题、条数、列出的客户都只剩没做完的；不新增行、已读的不变未读、位置不动", async () => {
    const 完客户 = await prisma.customer.create({ data: { name: "做完的那家", phone: "13800009991", salesOwnerId: 甲 } });
    const 剩客户 = await prisma.customer.create({ data: { name: "还没做的那家", phone: "13800009992", salesOwnerId: 甲 } });
    const 完 = await 昨天计划({ customerId: 完客户.id });
    await 昨天计划({ customerId: 剩客户.id });
    await 到期提醒扫一遍(今早);
    const 前 = (await 合并行们(甲))[0];
    expect(前.title).toBe("你有 2 条跟进已逾期、还没完成");
    await prisma.entNotice.update({ where: { id: 前.id }, data: { readAt: 今早 } });
    const 总数 = await prisma.entNotice.count();
    await 做完(完.id);
    expect(await 到期提醒扫一遍(五分后())).toBe(0);
    const 后 = (await 合并行们(甲))[0];
    expect(后.title).toBe("你有 1 条跟进已逾期、还没完成");
    expect(后.body).toContain("还没做的那家");
    expect(后.body).not.toContain("做完的那家");
    expect([后.id, 后.readAt?.getTime(), 后.createdAt.getTime()]).toEqual([前.id, 今早.getTime(), 前.createdAt.getTime()]);
    expect(await prisma.entNotice.count()).toBe(总数);
  });

  it("到期和逾期各一条，逾期那条做完：标题只剩到期，种类跟着变", async () => {
    await 计划({ customerId: await 新客户() });
    const 逾 = await 昨天计划({ customerId: await 新客户() });
    await 到期提醒扫一遍(今早);
    await 做完(逾.id);
    await 到期提醒扫一遍(五分后());
    expect((await 合并行们(甲))[0]).toMatchObject({ title: "今天有 1 条跟进到期", kind: "跟进到期", readAt: null });
  });

  it("全做完：这一行标已读、未读数归零，不新增；撤销完成后条数回来、重标未读、不重发；之后人点了已读再扫不翻回", async () => {
    const a = await 昨天计划();
    await 到期提醒扫一遍(今早);
    expect(await 未读通知数(甲)).toBe(1);
    const 总数 = await prisma.entNotice.count();
    await 做完(a.id);
    expect(await 到期提醒扫一遍(五分后())).toBe(0);
    expect(await 未读通知数(甲)).toBe(0);
    await 做完(a.id, false);
    expect(await 到期提醒扫一遍(五分后(2))).toBe(0);
    expect((await 合并行们(甲))[0].title).toBe("你有 1 条跟进已逾期、还没完成");
    expect(await 未读通知数(甲)).toBe(1);
    expect(await prisma.entNotice.count()).toBe(总数);
    await prisma.entNotice.updateMany({ where: { userId: 甲, readAt: null }, data: { readAt: 五分后(2) } });
    await 到期提醒扫一遍(五分后(3));
    expect(await 未读通知数(甲)).toBe(0);
  });

  it("全做完标了已读之后又有新到期的：照常重标未读，只写新的那条（没少发）", async () => {
    const a = await 昨天计划();
    await 到期提醒扫一遍(今早);
    await 做完(a.id);
    await 到期提醒扫一遍(五分后());
    await 计划({ customerId: await 新客户() });
    expect(await 到期提醒扫一遍(五分后(2))).toBe(1);
    expect(await 未读通知数(甲)).toBe(1);
    expect((await 合并行们(甲))[0].title).toBe("今天有 1 条跟进到期");
  });

  it("判成全做完、还没标已读时，另一个进程刚写进一条新到期（顶到最新）：不盖成已读", async () => {
    const a = await 昨天计划();
    await 到期提醒扫一遍(今早);
    await 做完(a.id);
    const 原 = prisma.entNotice.findMany.bind(prisma.entNotice) as (x: unknown) => Promise<unknown>;
    let 插过 = false;
    const 卡 = vi.spyOn(prisma.entNotice, "findMany").mockImplementation((async (x: { where?: { dedupeKey?: unknown } }) => {
      const r = await 原(x);
      if (!插过 && x?.where?.dedupeKey === 合并键(距基准(0))) {
        插过 = true;
        await prisma.entNotice.updateMany({ where: { dedupeKey: 合并键(距基准(0)), userId: 甲 }, data: { title: "今天有 1 条跟进到期", readAt: null, createdAt: 五分后() } });
      }
      return r;
    }) as never);
    await 到期提醒扫一遍(五分后());
    卡.mockRestore();
    expect(插过).toBe(true);
    expect((await 合并行们(甲))[0]).toMatchObject({ title: "今天有 1 条跟进到期", readAt: null });
  });

  it("直属上级那行：下属做完的也去掉，人数跟着变；下属全做完就标已读", async () => {
    await 上级是(乙);
    const a = await 昨天计划({ customerId: await 新客户() });
    const b = await 昨天计划({ customerId: await 新客户() });
    await 到期提醒扫一遍(今早);
    expect((await 合并行们(乙))[0].title).toBe("你的下属有 2 条跟进已逾期");
    await 做完(a.id);
    await 到期提醒扫一遍(五分后());
    expect((await 合并行们(乙))[0]).toMatchObject({ title: "你的下属有 1 条跟进已逾期", readAt: null });
    await 做完(b.id);
    await 到期提醒扫一遍(五分后(2));
    expect(await 未读通知数(乙)).toBe(0);
  });

  it("项目下一步没有「完成」勾：项目有了结局、下一步换到别的日子或清掉，都算这条处理过了", async () => {
    const 昨 = 京(`${距基准(-1)} 00:00`);
    const 结 = await 项目({ nextStepAt: 昨, nextStepText: "报价" });
    const 换 = await 项目({ nextStepAt: 昨, nextStepText: "报价" });
    const 清 = await 项目({ nextStepAt: 昨, nextStepText: "报价" });
    const 留 = await 项目({ nextStepAt: 昨, nextStepText: "报价" });
    await 到期提醒扫一遍(今早);
    expect((await 合并行们(甲))[0].title).toBe("你有 4 条跟进已逾期、还没完成");
    await prisma.project.update({ where: { id: 结.id }, data: { result: "线索流失" } });
    await prisma.project.update({ where: { id: 换.id }, data: { nextStepAt: 京(`${距基准(3)} 00:00`) } });
    await prisma.project.update({ where: { id: 清.id }, data: { nextStepAt: null } });
    await 到期提醒扫一遍(五分后());
    const 行 = (await 合并行们(甲))[0];
    expect(行.title).toBe("你有 1 条跟进已逾期、还没完成");
    expect(行.body).toContain(留.name);
  });
});
