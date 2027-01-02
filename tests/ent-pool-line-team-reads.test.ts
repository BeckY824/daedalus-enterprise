/**
 * 开关「公海按业务线」开着时，按下属 / 团队范围读的入口不带出别线公海客户的内容（P-公海-21，E-881「只给客户名」）：
 * 复盘待办（清单 / 看板）、项目列表的来源与渠道筛选、项目详情的来源、AI 盯盘 team、项目中栏最近一句、复盘沟通、有效沟通钻取。
 * 本线公海、自己名下的、项目组员、系统管理员（设了线也算）、没设线的、开关关着：一律照旧。真库（拷出来的一份），走真的组织架构范围。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-poolleak-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir, 开: false, 句: [] as string[] };
});
const 登录 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), getCurrentUser: async () => 登录.user, requireUser: async () => 登录.user }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1`, log: [{ emit: "event", level: "query" }] });
  (raw as unknown as { $on: (e: string, f: (x: { query: string }) => void) => void }).$on("query", (e) => { if (临时.开) 临时.句.push(e.query); });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 复盘待办of, 复盘看板of } from "@/packs/board/lib/board-todos-db";
import { 读项目列表, 读名单项目, 列表里的项目 } from "@/lib/project/list";
import { 公海超时收回 } from "@/lib/flows/timeout-reclaim";
import { 字典of } from "@/lib/project-core/stage-dict";
import { loadWatchlistPage } from "@/lib/biz-core/sentinel-data";
import { 复盘沟通of } from "@/packs/board/lib/review-tabs-db";
import { 有效沟通钻取of } from "@/packs/board/lib/eff-talk-db";
import { dayjs } from "@/lib/utils";
import { 清首页缓存 } from "@/lib/home-cache";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { TOOL_MAP } from "@/lib/agent/tools";
import { getBusiness } from "@/lib/business";

const 老板 = "pl_boss", 线老板 = "pl_boss_line", 内管 = "pl_in_mgr", 无线管 = "pl_mgr", 下属 = "pl_sub", 组员管 = "pl_member_mgr";
const 照旧的人 = [老板, 线老板, 无线管, 组员管];
const 角色of = (id: string) => (id === 老板 || id === 线老板 ? "ADMIN" : "SALES");
const 设开关 = async (on: boolean | null) => {
  const { setSetting, invalidateSettingsCache } = await import("@/lib/settings");
  if (on === null) await raw.setting.deleteMany({ where: { key: "enterprise.pool_by_line.on" } });
  else await setSetting("enterprise.pool_by_line.on", on);
  invalidateSettingsCache();
};
const 以 = async <T,>(id: string, fn: (me: { id: string; name: string; role: string }) => Promise<T>): Promise<T> => {
  登录.user = { ...登录.user, id, name: id, email: `${id}@x.com`, role: 角色of(id) };
  忘掉企业版范围();
  清首页缓存(); // 缓存指纹认的是共用测试库，认不出这份拷贝变了
  return 以谁的身份(id, () => fn({ id, name: id, role: 角色of(id) }));
};
const c = {} as Record<"别" | "本", string>;
const p = {} as Record<"别" | "本" | "别自填", string>;
let 渠道: string;
const 早 = new Date(0);
/** 固定时钟：从纪元起算的某一天（UTC 零点）再加几分钟；不写日历日期 */
const 第几天 = (偏: number, 分 = 0): Date => new Date((10_000 + 偏) * 86_400_000 + 分 * 60_000);

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  await raw.$executeRawUnsafe("PRAGMA foreign_keys = OFF");
  for (const t of ["FollowUpProject", "ProjectNodeLog", "ProjectMember", "Project", "Setting", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "ContractOwner", "Contract", "Opportunity", "ContactCustomer", "ContactMethod", "Contact", "Lead", "CustomerPool", "CustomerOwnerLog", "EntMember", "EntDept", "Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe("PRAGMA foreign_keys = ON");
  for (const id of [老板, 线老板, 内管, 无线管, 下属, 组员管]) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: 角色of(id) } });
  await raw.entMember.createMany({ data: [
    { userId: 老板, bizRole: "director" }, { userId: 线老板, bizRole: "director", line: "内贸" },
    { userId: 内管, bizRole: "sales_mgr", line: "内贸" }, { userId: 无线管, bizRole: "sales_mgr" }, { userId: 组员管, bizRole: "sales_mgr", line: "内贸" },
    { userId: 下属, bizRole: "sales", line: "内贸", managerId: 内管 },
  ] });
  const { setSetting } = await import("@/lib/settings");
  const { 系统管理员标记键 } = await import("@/lib/project-core/org-core");
  await setSetting(系统管理员标记键, [线老板]);
  渠道 = (await raw.channel.create({ data: { name: "渠道甲", channelOwnerId: 老板 } })).id;
  let 号 = 0;
  for (const [k, 线] of [["别", "外贸"], ["本", "内贸"]] as const) {
    c[k] = (await raw.customer.create({ data: { name: `${k}线公海客户`, phone: `1390000${String(++号).padStart(4, "0")}`, bizLine: 线, salesOwnerId: 老板, channelId: 渠道, createdAt: 早, lastFollowAt: 早 } })).id;
    await raw.customerPool.create({ data: { customerId: c[k] } });
    p[k] = (await raw.project.create({ data: { name: `${k}线项目`, customerId: c[k], ownerId: 下属, creatorId: 下属 } })).id;
    await raw.followPlan.create({ data: { customerId: c[k], ownerId: 下属, subject: `${k}线-下属计划`, method: "PHONE", plannedAt: 早 } });
    await raw.task.create({ data: { customerId: c[k], ownerId: 下属, title: `${k}线-下属待办`, dueAt: 早 } });
    await raw.followUp.create({ data: { customerId: c[k], ownerId: 下属, type: "CALL", title: `${k}线-标题`, content: `${k}线-沟通内容`, status: "已完成", occurredAt: 早, projectNode: { create: { projectId: p[k], node: "x" } } } });
  }
  p.别自填 = (await raw.project.create({ data: { name: "别线自填项目", customerId: c.别, ownerId: 下属, creatorId: 下属, channelId: 渠道 } })).id;
  await raw.projectMember.create({ data: { projectId: p.别, userId: 组员管, inviteStatus: "JOINED" } });
  忘掉企业版范围();
});
beforeEach(async () => { process.env.CRM_ENTERPRISE = "1"; await 设开关(true); 忘掉企业版范围(); });
afterAll(async () => { await 设开关(null); await raw.$disconnect(); fs.rmSync(临时.dir, { recursive: true, force: true }); });

const 看 = (id: string) => 以(id, async (me) => {
  const d = await 复盘待办of([下属, id], { 我: me }), 板 = await 复盘看板of([下属, id], { 我: me });
  return { d, 板 };
});

describe("复盘待办", () => {
  it("开：别线公海客户上下属的事项遮正文和项目名，行、客户名、条数不变；本线照给；看板同", async () => {
    await 设开关(false);
    const 前 = await 看(内管);
    await 设开关(true);
    const 后 = await 看(内管);
    expect(后.d.计数).toEqual(前.d.计数);
    expect(后.板.计数).toEqual(前.板.计数);
    expect(后.d.行.map((x) => x.key)).toEqual(前.d.行.map((x) => x.key));
    for (const 行 of [后.d.行, 后.板.列.overdue.行]) {
      const 别 = 行.filter((x) => x.customerId === c.别), 本 = 行.filter((x) => x.customerId === c.本);
      expect(别).toHaveLength(2);
      for (const x of 别) expect([x.customerName, x.内容, x.projectName, x.projectLevel]).toEqual(["别线公海客户", "别业务线的公海客户，内容不显示", null, null]);
      expect(本.map((x) => x.内容).sort()).toEqual(["本线-下属待办", "本线-下属计划"].sort());
      expect(本.every((x) => x.projectName === "本线项目")).toBe(true);
    }
  });
  it("自己名下的计划、照旧的人、开关关着：原样", async () => {
    const 我的 = await raw.followPlan.create({ data: { customerId: c.别, ownerId: 内管, subject: "我自己的计划", method: "PHONE", plannedAt: 早 } });
    try {
      const x = (await 看(内管)).d.行.find((r) => r.id === 我的.id)!;
      expect(x.内容).toBe("我自己的计划");
      expect(x.projectName).not.toBeNull();
    } finally { await raw.followPlan.delete({ where: { id: 我的.id } }); }
    const 有 = async (id: string) => (await 看(id)).d.行.filter((x) => x.customerId === c.别).map((x) => x.内容).sort();
    for (const id of 照旧的人) expect(await 有(id), id).toEqual(["别线-下属待办", "别线-下属计划"].sort());
    await 设开关(false);
    expect(await 有(内管)).toEqual(["别线-下属待办", "别线-下属计划"].sort());
  });
});

describe("项目列表 / 看板：来源与渠道筛选", () => {
  const 列 = (id: string, sp: object = {}) => 以(id, async (me) => (await 读项目列表(me, sp, 公海超时收回)).行);
  const 来源 = async (id: string) => Object.fromEntries((await 列(id)).map((r) => [r.id, r.项目来源]));
  it("开：别线公海客户的来源不退回客户渠道，按渠道也筛不出；项目自己选的来源、本线照给", async () => {
    expect(await 来源(内管)).toMatchObject({ [p.别]: null, [p.别自填]: "渠道甲", [p.本]: "渠道甲" });
    for (const sp of [{ channelId: 渠道 }, { channelIds: 渠道 }]) expect((await 列(内管, sp)).map((r) => r.id).sort()).toEqual([p.别自填, p.本].sort());
    // 渠道页名单和点进来的列表同一批
    expect([...(await 以(内管, (me) => 列表里的项目(me, { OR: [{ channelId: 渠道 }, { channelId: null, customer: { channelId: 渠道 } }] })))].sort()).toEqual([p.别自填, p.本].sort());
  });
  it("照旧的人、开关关着：来源和筛选原样", async () => {
    for (const id of 照旧的人) {
      const 行 = await 列(id, { channelId: 渠道 });
      expect(行.find((r) => r.id === p.别)?.项目来源, id).toBe("渠道甲");
    }
    await 设开关(false);
    expect((await 列(内管, { channelId: 渠道 })).map((r) => r.id).sort()).toEqual([p.别, p.别自填, p.本].sort());
  });
});

describe("项目详情：来源", () => {
  const 详情 = (id: string, 项目: string) => 以(id, async () => JSON.stringify(await 读项目详情(登录.user as never, 项目)));
  it("开：别线公海客户的来源只说随客户、不给渠道名；本线、系统管理员、开关关着照给", async () => {
    expect(await 详情(内管, p.别)).toContain('"项目来源":{"name":"","跟客户":true}');
    for (const [谁, 哪个] of [[内管, p.本], [线老板, p.别]] as const) expect(await 详情(谁, 哪个), 谁).toContain('"项目来源":{"name":"渠道甲","跟客户":true}');
    await 设开关(false);
    expect(await 详情(内管, p.别)).toContain('"项目来源":{"name":"渠道甲","跟客户":true}');
  });
});

describe("AI 盯盘 team", () => {
  const 盯 = (id: string) => 以(id, async () => JSON.stringify(await loadWatchlistPage(dayjs(), { 看的人: id }, 0, 50)));
  it("开：不带同事在别线公海客户上的计划主题，也不带那位客户的状态和天数；本线照给", async () => {
    const s = await 盯(内管);
    expect(s).not.toContain("别线-下属计划");
    expect(s).toContain("本线-下属计划");
    const 别 = (JSON.parse(s).items as { customerId: string; customerName: string; reason: string }[]).filter((x) => x.customerId === c.别);
    for (const x of 别) expect([x.customerName, x.reason]).toEqual(["别线公海客户", "别业务线的公海客户，只给客户名"]);
  });
  it("自己名下的计划、照旧的人、开关关着：原样", async () => {
    const 我的 = await raw.followPlan.create({ data: { customerId: c.别, ownerId: 内管, subject: "我自己的计划", method: "PHONE", plannedAt: 早 } });
    try { expect(await 盯(内管)).toContain("我自己的计划"); } finally { await raw.followPlan.delete({ where: { id: 我的.id } }); }
    // 组员管不是客户负责人，E-1218 本来就只给自己的计划，不在这里比
    for (const id of [老板, 线老板, 无线管]) expect(await 盯(id), id).toContain("别线-下属计划");
    await 设开关(false);
    expect(await 盯(内管)).toContain("别线-下属计划");
  });
});

describe("AI 盯盘 team：说明和总数", () => {
  const 问 = (id: string, scope: "team" | "mine") => 以(id, async () => (await TOOL_MAP.get("get_watchlist")!.run({ scope }, { userId: id, b: await getBusiness() } as never)).data as { 总数: number; 显示: number; 说明?: string; items: { reason: string }[] });
  const 话 = "同事在别业务线公海客户上的计划不在内";
  it("开：限线的人问 team，总数不含别线那条计划，说明写清；问自己的、照旧的人、开关关着不带这句", async () => {
    const 开着 = await 问(内管, "team");
    expect(开着.说明).toContain(话);
    expect(开着.说明).toContain("沉睡客户只给客户名");
    expect((await 问(内管, "mine")).说明).toBeUndefined();
    for (const id of [老板, 线老板, 无线管]) expect((await 问(id, "team")).说明, id).toBeUndefined();
    // 那位别线客户久没跟进：计划不在内，但作为沉睡客户仍占一行、只给客户名，总数含它
    expect([开着.总数, 开着.显示]).toEqual([2, 2]);
    expect(开着.items.map((x) => x.reason)).toContain("别业务线的公海客户，只给客户名");
    // 刚跟进过、不算沉睡时，只剩那条计划：开着总数不含它，关着含
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(第几天(0, 60));
    await raw.customer.update({ where: { id: c.别 }, data: { lastFollowAt: 第几天(0) } });
    try {
      const 开 = await 问(内管, "team");
      expect([开.总数, 开.显示]).toEqual([1, 1]);
      await 设开关(false);
      const 关 = await 问(内管, "team");
      expect([关.总数, 关.显示]).toEqual([2, 2]);
      expect(关.说明).toBeUndefined();
    } finally { vi.useRealTimers(); await raw.customer.update({ where: { id: c.别 }, data: { lastFollowAt: 早 } }); }
  });
});

describe("已知在公海的不再问一遍", () => {
  // 开关开着比关着多出来的公海表查询：判线那一句自带的 1 句；再多就是又问了一遍「在不在公海」
  const 公海句 = async (读: () => Promise<unknown>) => {
    await 读(); // 先热一遍组织、设置缓存
    临时.句.length = 0; 临时.开 = true;
    try { await 读(); } finally { 临时.开 = false; }
    return 临时.句.filter((q) => /FROM `?"?(main`?"?\.`?"?)?CustomerPool/.test(q)).length;
  };
  it.each([
    ["项目列表", () => 以(内管, (me) => 读项目列表(me, {}, 公海超时收回))],
    ["项目中栏", () => 以(内管, (me) => 读名单项目(me, 字典of(true)))],
  ] as const)("%s：开关开着只多判线自带的 1 句", async (_名, 读) => {
    const 开着 = await 公海句(读);
    await 设开关(false);
    expect(开着 - (await 公海句(读))).toBe(1);
  });
});

describe("顺手补：中栏最近一句、复盘沟通、有效沟通钻取", () => {
  const 中栏 = (id: string) => 以(id, async (me) => Object.fromEntries((await 读名单项目(me, 字典of(true))).rows.map((r) => [r.id, r.lastNote])));
  const 沟通 = (id: string) => 以(id, async (me) => (await 复盘沟通of([下属], { 段: "all", 我: me })).行.map((x) => `${x.客户}|${x.标题}|${x.内容}`).sort());
  const 钻取 = (id: string) => 以(id, async (me) => (await 有效沟通钻取of([下属], { 人: 下属, 周们: [{ 起: "x", 始: new Date(-1), 止: new Date(1) }] as never, 我: me })).行.map((x) => `${x.客户}|${x.内容}`).sort());
  it("开：别线公海客户的沟通内容不给，行还在；本线照给", async () => {
    expect(await 中栏(内管)).toMatchObject({ [p.别]: null, [p.本]: "本线-沟通内容" });
    expect(await 沟通(内管)).toEqual(["别线公海客户||别业务线的公海客户，内容不显示", "本线公海客户|本线-标题|本线-沟通内容"].sort());
    expect(await 钻取(内管)).toEqual(["别线公海客户|别业务线的公海客户，内容不显示", "本线公海客户|本线-标题：本线-沟通内容"].sort());
  });
  it("系统管理员（设了线）、没设线的、开关关着：原样", async () => {
    for (const id of [老板, 线老板]) {
      expect((await 中栏(id))[p.别], id).toBe("别线-沟通内容");
      expect((await 沟通(id)).join(), id).toContain("别线-沟通内容");
      expect((await 钻取(id)).join(), id).toContain("别线-沟通内容");
    }
    await 设开关(false);
    expect((await 中栏(内管))[p.别]).toBe("别线-沟通内容");
    expect((await 沟通(内管)).join()).toContain("别线-沟通内容");
    expect((await 钻取(内管)).join()).toContain("别线-沟通内容");
  });
});
