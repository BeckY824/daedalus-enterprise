/**
 * 公海按业务线：客户页「公海」页签（pool=1）的三处出口一起收住（1212A-64b 审后修 3）：
 * 列表条件（客户筛选条件）、看板条件（客户页看板条件）、导出取数（导出客户 / 完整导出）里，别线公海客户整行不出；
 * 关键词快路（关键词分页）在这种情况下退回老路，免得快路绕过条件。
 * 只在 enterprise.pool_by_line 开着且本人限线时生效；关着、不限线的人（系统管理员、没设线）逐字不变；自己负责 / 自己是组员的照在。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 无负责人占位Id } from "@/lib/no-owner-db";
import { 公海按线开关key } from "@/lib/enterprise/pool-by-line-switch";
import { 客户筛选条件, 关键词分页 } from "@/app/(app)/customers/query";
import { 客户页看板条件 } from "@/app/(app)/customers/board-query";
import { 导出客户, 开始完整导出, 读取完整导出批次 } from "@/app/(app)/customers/export-action";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 系统管理员: 人, 内贸销管: 人, 条线总管理: 人, 内贸销售: 人, 没线销售: 人;
const 造人 = async (key: string, role: string, bizRole: string, line: string | null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line } });
  return { id: u.id, name: key, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 设开关 = async (on: boolean) => { await setSetting(公海按线开关key, on); invalidateSettingsCache(); };

const 名 = { 本线: "公海本线客户", 别线: "公海别线客户", 暂不: "公海暂不客户", 自己负责: "公海自己负责", 自己组员: "公海自己组员" };
const 造 = async () => {
  const 占位 = await 无负责人占位Id(prisma);
  const 公海 = async (name: string, bizLine: string | null, owner = 占位) => {
    const c = await prisma.customer.create({ data: { name, phone: `13${String(Math.abs(name.length * 7919 + name.charCodeAt(2))).padStart(9, "0")}`, salesOwnerId: owner, bizLine } });
    await prisma.customerPool.create({ data: { customerId: c.id, reason: "手动" } });
    return c;
  };
  await 公海(名.本线, "内贸");
  const 别 = await 公海(名.别线, "外贸");
  await 公海(名.暂不, "暂不分配");
  await 公海(名.自己负责, "外贸", 内贸销售.id);
  const 组 = await 公海(名.自己组员, "外贸");
  const 项 = await prisma.project.create({ data: { name: "组员项目", customerId: 组.id, ownerId: "", creatorId: 占位 } });
  await prisma.projectMember.create({ data: { projectId: 项.id, userId: 内贸销售.id, inviteStatus: "JOINED" } });
  // 别线客户名下有项目：看板出口按项目出，不能让别线客户靠项目露面
  await prisma.project.create({ data: { name: "别线项目", customerId: 别.id, ownerId: "", creatorId: 占位 } });
};

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  系统管理员 = await 造人("dir", "ADMIN", "director", null);
  内贸销管 = await 造人("nm", "SALES", "sales_mgr", "内贸");
  条线总管理 = await 造人("wd", "SALES", "director", "外贸");
  内贸销售 = await 造人("ns", "SALES", "sales", "内贸");
  没线销售 = await 造人("xs", "SALES", "sales", null);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  invalidateSettingsCache();
  忘掉企业版范围();
  await 造();
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); });

/** 用客户筛选条件取 pool=1 的客户名（不带范围层的底层客户端，只看条件本身收了谁） */
const 列表名们 = async (u: 人, sp: Record<string, string> = { pool: "1" }) =>
  (await 以(u, async () => (await prisma.customer.findMany({ where: await 客户筛选条件(sp), select: { name: true } })).map((c) => c.name))).sort();
const 全部公海 = Object.values(名).sort();

describe("列表条件（客户筛选条件）", () => {
  it("开关开着：内贸销管、条线总管理的公海页签不含别线 / 暂不分配；系统管理员、没设线的照旧全部", async () => {
    await 设开关(true);
    // 内贸销管（内贸线）：只剩本线；别线（外贸标签，含别人负责 / 别人当组员的）和暂不分配都不出
    expect(await 列表名们(内贸销管)).toEqual([名.本线]);
    // 条线总管理（外贸线）：外贸标签的三位在；内贸标签的本线客户、暂不分配是别线
    expect(await 列表名们(条线总管理)).toEqual([名.别线, 名.自己负责, 名.自己组员].sort());
    expect(await 列表名们(系统管理员)).toEqual(全部公海);
    expect(await 列表名们(没线销售)).toEqual(全部公海);
  });
  it("自己负责 / 自己是组员的别线客户照在", async () => {
    await 设开关(true);
    const 他 = await 列表名们(内贸销售);
    expect(他).toContain(名.自己负责);
    expect(他).toContain(名.自己组员);
    expect(他).toContain(名.本线);
    expect(他).not.toContain(名.别线);
    expect(他).not.toContain(名.暂不);
  });
  it("开关关着：条件逐字不变（和不带开关时一样，没有多出来的 AND）", async () => {
    await 设开关(false);
    expect(await 列表名们(内贸销管)).toEqual(全部公海);
    // 开着时系统管理员（不限线）的条件 = 关着时内贸销管的条件，一个字不差
    const 关 = JSON.stringify(await 以(内贸销管, () => 客户筛选条件({ pool: "1" })));
    await 设开关(true);
    expect(JSON.stringify(await 以(系统管理员, () => 客户筛选条件({ pool: "1" })))).toBe(关);
    expect(JSON.stringify(await 以(内贸销管, () => 客户筛选条件({ pool: "1" })))).not.toBe(关);
  });
  it("没带 pool=1（客户页签）不受影响", async () => {
    await 设开关(true);
    const 关 = JSON.stringify(await 以(内贸销管, () => 客户筛选条件({})));
    await 设开关(false);
    expect(JSON.stringify(await 以(内贸销管, () => 客户筛选条件({})))).toBe(关);
  });
  it("关键词快路：开着且限线时退回老路（null），关着、不限线的照旧走快路", async () => {
    await 设开关(true);
    expect(await 以(内贸销管, () => 关键词分页({ pool: "1", keyword: "公海" }, 1, 20))).toBeNull();
    expect(await 以(条线总管理, () => 关键词分页({ pool: "1", keyword: "公海" }, 1, 20))).toBeNull();
    expect(await 以(系统管理员, () => 关键词分页({ pool: "1", keyword: "公海" }, 1, 20))).not.toBeNull();
    await 设开关(false);
    expect(await 以(内贸销管, () => 关键词分页({ pool: "1", keyword: "公海" }, 1, 20))).not.toBeNull();
  });
});

describe("看板（客户页看板条件）", () => {
  it("内贸销管、条线总管理带 pool=1：看板收窄条件里各自的别线客户 0 行；系统管理员不收窄", async () => {
    await 设开关(true);
    for (const [u, 排掉] of [[内贸销管, [名.别线, 名.暂不]], [条线总管理, [名.本线, 名.暂不]]] as const) {
      const { 客户 } = await 以(u, () => 客户页看板条件({ pool: "1" }));
      expect(客户, u.name).not.toBeNull();
      const 行 = await 以(u, () => prisma.customer.findMany({ where: 客户!, select: { name: true } }));
      for (const n of 排掉) expect(行.map((c) => c.name), u.name).not.toContain(n);
    }
    expect((await 以(系统管理员, () => 客户页看板条件({ pool: "1" }))).客户).toBeNull();
  });
});

describe("导出取数（导出客户 / 完整导出）", () => {
  it("限线的人（销售管理、条线总管理）导出入口本来就拒（只给系统管理员），且它们取数用的条件里别线 0 行；系统管理员照旧全部", async () => {
    await 设开关(true);
    for (const u of [内贸销管, 条线总管理]) {
      const r = await 以(u, () => 导出客户({ pool: "1" }));
      expect(r.ok, u.name).toBe(false);
      await expect(以(u, () => 开始完整导出({ pool: "1" }))).rejects.toThrow();
    }
    // 导出取数 = 客户筛选条件 的同一份条件：限线人的条件收住别线（防以后放开导出权限时漏）
    expect(await 列表名们(内贸销管)).toEqual([名.本线]);
    const 管 = await 以(系统管理员, () => 导出客户({ pool: "1" }));
    expect(管.ok && 管.rows.map((x) => x.name).sort()).toEqual(全部公海);
    const 起 = await 以(系统管理员, () => 开始完整导出({ pool: "1" }));
    expect(起.客户数).toBe(全部公海.length);
    const 取 = await 以(系统管理员, () => 读取完整导出批次({ pool: "1" }, 起.截止, "客户"));
    expect((取.rows as { name: string }[]).map((x) => x.name).sort()).toEqual(全部公海);
  });
});
