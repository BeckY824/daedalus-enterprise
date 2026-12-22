/**
 * 设置 → 功能使用情况（T-0741，lib/enterprise/use-count-report.ts）：只有系统管理员看得到、调得了；
 * 数字和 scripts/sql/use-count-all.sql 逐行对得上（页面运行时读的就是那个文件）；周一起算、北京日；没人用排前面；
 * 每个功能都有中文名，回给浏览器的东西里没有英文键名、没有人；读失败回一句话。时钟一律注入（远期固定时刻推出来的周），数据全是编的。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; role: string } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => { if (!mocks.user) throw new Error("未登录"); return mocks.user; }, getCurrentUser: async () => mocks.user }));

import { resetDb } from "./reset";
import { prisma, defaultClient as raw } from "@/lib/prisma";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 能看功能使用, 读功能使用, 只有系统管理员能看功能使用, 功能使用读不到, 页面SQL, 参数行, SQL文件, 忘掉功能使用缓存 } from "@/lib/enterprise/use-count-report";
import { 功能中文名 } from "@/lib/enterprise/use-count-names";
import { 周数选项, 默认周数 } from "@/lib/enterprise/use-count-weeks";
import { 查功能使用 } from "@/app/(app)/settings/feature-usage-actions";
import { beijingDay } from "@/lib/business-clock";
import { 只读跑固定SQL, 只读SQL, type 固定SQL } from "@/lib/read-pool";

const 天 = 86_400_000;
/** 远期固定时刻推出的「那一周的周一北京 0 点」：4_100_000_000_000 往回找到周一 */
const 周一零点 = (() => {
  const 日零点 = Math.floor((4_100_000_000_000 + 8 * 3_600_000) / 天) * 天 - 8 * 3_600_000;
  const 周几 = new Date(日零点 + 8 * 3_600_000).getUTCDay();
  return 日零点 - ((周几 + 6) % 7) * 天;
})();
const 现在 = new Date(周一零点 + 2 * 天 + 10 * 3_600_000); // 周三北京 10 点
const 日 = (毫秒: number) => beijingDay(new Date(毫秒));

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  忘掉功能使用缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  mocks.user = null;
});
afterEach(async () => {
  vi.restoreAllMocks();
  await raw.setting.deleteMany({ where: { key: { startsWith: "enterprise.cap." } } });
  vi.unstubAllEnvs();
  忘掉企业版范围();
});

async function 人(id: string, bizRole: string, 更多: Record<string, unknown> = {}) {
  await raw.user.create({ data: { id, email: `${id}@x.test`, name: `编造${id}`, title: "", role: bizRole === "director" ? "ADMIN" : "SALES", password: "x" } });
  await raw.entMember.create({ data: { userId: id, bizRole, ...更多 } });
  忘掉企业版范围();
  return { id, name: `编造${id}`, role: bizRole === "director" ? "ADMIN" : "SALES" };
}
const 日志 = (userId: string, action: string, entity: string, 毫秒: number, entityId: string | null = null, userName = userId) =>
  raw.auditLog.create({ data: { userId, userName, action, entity, entityId, summary: "x", at: new Date(毫秒) } });
const 计数 = (userId: string, feature: string, 毫秒: number, n: number) => raw.entUseCount.create({ data: { userId, feature, day: 日(毫秒), n } });

async function 造数() {
  // 本周、上周、三周前、五周前（四周窗口外）都有；边界两笔卡在周一北京 0 点两侧
  await 日志("u1", "create", "Customer", 周一零点);
  await 日志("u2", "create", "Customer", 周一零点 - 1);
  await 日志("u2", "create", "Customer", 周一零点 - 3 * 天);
  await 日志("u1", "ai_use", "Ai", 周一零点 + 天, "research");
  await 日志("u2", "ai_use", "Ai", 周一零点 + 天, "没有这个功能");
  await 日志("u1", "没见过的动作", "没见过的对象", 周一零点 - 20 * 天);
  await 日志("u1", "create", "Contact", 周一零点 - 34 * 天);
  await 日志("system", "update", "Setting", 周一零点 + 天, null, "系统");
  // 文字存法的时间（建表默认值写进来的）：同样按北京日算
  await raw.$executeRaw`INSERT INTO "AuditLog" ("id","at","userId","userName","action","entity","summary") VALUES ('txt1', ${new Date(周一零点 - 1000).toISOString().slice(0, 19).replace("T", " ")}, 'u3', 'u3', 'create', 'Task', 'x')`;
  await 计数("u1", "bell-open", 周一零点, 3);
  await 计数("u2", "bell-open", 周一零点 + 天, 4);
  await 计数("u1", "bell-open", 周一零点 - 天, 5);
  await 计数("u1", "global-search", 周一零点 - 40 * 天, 9);
}

describe("谁能看", () => {
  it("系统管理员能看；销售、销售管理、只读管理员、条线总管理、勾了「不管设置」的都不能，动作和数据层都拒", async () => {
    const 可 = await 人("boss", "director");
    const 不可 = [await 人("s1", "sales"), await 人("m1", "manager"), await 人("a1", "admin"), await 人("d2", "director", { line: "内贸" }), await 人("d3", "director", { noSettings: true })];
    expect(await 能看功能使用(可)).toBe(true);
    mocks.user = 可;
    expect((await 查功能使用(4)).ok).toBe(true);
    for (const x of 不可) {
      expect(await 能看功能使用(x), x.id).toBe(false);
      mocks.user = x;
      expect(await 查功能使用(4), x.id).toEqual({ ok: false, error: 只有系统管理员能看功能使用 });
    }
  });
  it("没登录调动作 = 拒；不是企业版 = 拒", async () => {
    await expect(查功能使用(4)).rejects.toThrow("未登录");
    const 可 = await 人("boss", "director");
    vi.stubEnv("CRM_ENTERPRISE", "");
    忘掉企业版范围();
    expect(await 能看功能使用(可)).toBe(false);
    expect((await 读功能使用(prisma, 可, 4, 现在)).ok).toBe(false);
  });
  it("设置页入口按 能看功能使用 给，不是谁都给", () => {
    const 源 = readFileSync("src/app/(app)/settings/SettingsBody.tsx", "utf8");
    expect(源).toMatch(/功能使用=\{\(await 能看功能使用\(me, 权限org\)\) \? \{ 查: 查功能使用 \} : null\}/);
  });
});

describe("数字和 use-count-all.sql 同一份", () => {
  type 原行 = { week_start: string; feature: string; people: number | bigint; times: number | bigint; status: string };
  /** 不经页面代码：文件原文里手工把参数行换成字面量再跑 */
  const 直跑 = (周数: number) => {
    const sql = readFileSync("scripts/sql/use-count-all.sql", "utf8");
    expect(sql.split("SELECT 26, 'now'").length).toBe(2);
    return raw.$queryRawUnsafe<原行[]>(sql.replace("SELECT 26, 'now'", `SELECT ${周数}, '${现在.toISOString().slice(0, 19).replace("T", " ")}'`).replace(/^--.*$/gm, ""));
  };
  for (const 周数 of 周数选项) {
    it(`${周数} 周：每个功能 × 每周的人数、次数、状态逐行相等`, async () => {
      const me = await 人("boss", "director");
      await 造数();
      const r = await 读功能使用(prisma, me, 周数, 现在);
      if (!r.ok) throw new Error(r.error);
      const 原 = await 直跑(周数);
      const 页 = r.数据.行们.flatMap((x) => x.周.map((w, i) => `${r.数据.周们[i]}|${x.名}|${w.人}|${w.次}`)).sort();
      expect(页).toEqual(原.map((x) => `${x.week_start}|${功能中文名(x.feature)}|${Number(x.people)}|${Number(x.times)}`).sort());
      expect(页.length).toBeGreaterThan(100);
      const 按功能 = new Map<string, string[]>();
      for (const x of 原) 按功能.set(功能中文名(x.feature), [...(按功能.get(功能中文名(x.feature)) ?? []), x.status]);
      for (const x of r.数据.行们) expect(x.状态, x.名).toBe(按功能.get(x.名)!.includes("有人用") ? "在用" : 按功能.get(x.名)!.includes("没打开") ? "没打开" : "没人用");
    });
  }
  it("周一北京 0 点分周；最近一周排最前；窗口外的不算；系统自动的不算", async () => {
    const me = await 人("boss", "director");
    await 造数();
    const r = await 读功能使用(prisma, me, 4, 现在);
    if (!r.ok) throw new Error(r.error);
    expect(r.数据.周们).toEqual([0, 7, 14, 21].map((d) => 日(周一零点 - d * 天)));
    const 取 = (键: string) => r.数据.行们.find((x) => x.名 === 功能中文名(键))!;
    expect(取("audit-create-customer").周.slice(0, 2)).toEqual([{ 人: 1, 次: 1 }, { 人: 1, 次: 2 }]);
    expect(取("audit-create-task").周[1]).toEqual({ 人: 1, 次: 1 });
    expect(取("bell-open").周.slice(0, 2)).toEqual([{ 人: 2, 次: 7 }, { 人: 1, 次: 5 }]);
    expect(取("audit-create-contact").状态).toBe("没人用");
    expect(取("audit-update-setting").状态).toBe("没人用");
    expect(取("review-open").状态).toBe("没打开");
  });
  it("没人用排最前，再没打开，在用的按次数从多到少", async () => {
    const me = await 人("boss", "director");
    await 造数();
    const r = await 读功能使用(prisma, me, 4, 现在);
    if (!r.ok) throw new Error(r.error);
    const 序 = r.数据.行们.map((x) => ["没人用", "没打开", "在用"].indexOf(x.状态));
    expect(序).toEqual([...序].sort());
    expect(new Set(序).size).toBe(3);
    const 次 = r.数据.行们.filter((x) => x.状态 === "在用").map((x) => x.周.reduce((a, w) => a + w.次, 0));
    expect(次).toEqual([...次].sort((a, b) => b - a));
  });
  it("一条数据都没有：回空表，不报错", async () => {
    expect(await 读功能使用(prisma, await 人("boss", "director"), 4, 现在)).toEqual({ ok: true, 数据: { 周们: [], 行们: [] } });
  });
  it("参数行在文件里正好一处；换过以后只剩两个问号，其余一字不差", () => {
    const sql = readFileSync(SQL文件, "utf8");
    expect(sql.split(参数行).length).toBe(2);
    expect(页面SQL().replace("SELECT ?, ?", "SELECT 26, 'now'")).toBe(sql.replace(/^--.*$/gm, "").trim().replace(/;$/, ""));
    expect(页面SQL()).not.toContain(";");
  });
  it("前端乱传周数：按默认几周算，不进 SQL", async () => {
    const me = await 人("boss", "director");
    await 造数();
    const r = await 读功能使用(prisma, me, "9999; DROP" as unknown as number, 现在);
    expect(r.ok && r.数据.周们.length).toBe(默认周数);
  });
});

describe("走只读连接，不占唯一的写连接", () => {
  const 跑 = <T,>(sql: string, ...参: (string | number)[]) => 只读跑固定SQL<T>(sql as 固定SQL, ...参);
  it("写连接被一个没提交的事务占着，统计照样查得出", async () => {
    const me = await 人("boss", "director");
    await 造数();
    expect((await 读功能使用(prisma, me, 4, 现在)).ok).toBe(true); // 组织架构先读进缓存，下面只剩统计这一句
    忘掉功能使用缓存();
    const 结 = await raw.$transaction(async (tx) => {
      await tx.user.update({ where: { id: "boss" }, data: { title: "占着" } });
      let 钟: ReturnType<typeof setTimeout> | undefined;
      const 堵 = new Promise<string>((r) => { 钟 = setTimeout(() => r("被写连接堵住"), 4000); });
      try { return await Promise.race([读功能使用(prisma, me, 4, 现在), 堵]); } finally { clearTimeout(钟); }
    }, { timeout: 15_000 });
    expect(结).toMatchObject({ ok: true });
    expect(typeof 结 === "object" && 结.ok && 结.数据.行们.length).toBeGreaterThan(100);
  });
  it("出口的连接本身是只读的：写语句由数据库拒绝，一行都没变；用完不影响主连接写", async () => {
    await 人("boss", "director");
    expect((await 跑<{ q: number | bigint }[]>('SELECT query_only AS q FROM pragma_query_only'))!.map((x) => Number(x.q))).toEqual([1]);
    for (const sql of [
      `UPDATE "User" SET "title" = '改了'`,
      `DELETE FROM "User"`,
      `WITH x AS (SELECT 1) UPDATE "User" SET "title" = '改了' RETURNING "id"`,
      `INSERT INTO "Setting" ("key","value") SELECT 'x', 'x'`,
      `CREATE TABLE "不该有" ("a" INTEGER)`,
    ]) await expect(跑(sql), sql).rejects.toThrow(/readonly database/);
    expect((await raw.user.findMany({ select: { id: true, title: true } }))).toEqual([{ id: "boss", title: "" }]);
    await raw.user.update({ where: { id: "boss" }, data: { title: "能写" } });
  });
  it("只读通道关着：出口回 null，统计回主连接照样出数", async () => {
    const me = await 人("boss", "director");
    await 造数();
    vi.stubEnv("CRM_READ_POOL", "0");
    expect(await 跑("SELECT 1")).toBeNull();
    expect((await 读功能使用(prisma, me, 4, 现在)).ok).toBe(true);
  });
  it("全局的「只读SQL」没放宽；这个出口只有功能使用统计在用", () => {
    expect(只读SQL(页面SQL())).toBe(false);
    const 用的 = execFileSync("git", ["-c", "core.quotepath=false", "grep", "-l", "只读跑固定SQL", "--", "src"], { encoding: "utf8" }).trim().split("\n").sort();
    expect(用的).toEqual(["src/lib/enterprise/use-count-report.ts", "src/lib/read-pool.ts"]);
  });
});

describe("名字、隐私、失败", () => {
  const 全部键 = () => {
    const sql = readFileSync("scripts/sql/use-count-all.sql", "utf8");
    return [...new Set([...sql.matchAll(/^\s+\('([A-Za-z0-9_-]+)'/gm)].map((m) => m[1])), "audit-other"];
  };
  it("SQL 里每个功能都有中文名，不重名、不含英文键名", () => {
    const 键们 = [...new Set(全部键())];
    expect(键们.length).toBeGreaterThan(140);
    const 名们 = 键们.map(功能中文名);
    expect(键们.filter((k) => 功能中文名(k).startsWith("没起名的功能"))).toEqual([]);
    expect(名们.filter((n, i) => 名们.indexOf(n) !== i)).toEqual([]);
    expect(名们.filter((n) => /[a-z]{2,}[-_]|audit|^[a-z]/.test(n) || !/[\u4e00-\u9fa5]/.test(n))).toEqual([]);
  });
  it("没登记名字的键：不把英文键名露出去", () => {
    expect(功能中文名("audit-some-new")).toBe("没起名的功能");
    expect(功能中文名("audit-ai_use-someNew")).not.toMatch(/someNew/);
  });
  it("回给浏览器的只有功能、周、人数、次数、状态：没有是谁、没有键名", async () => {
    const me = await 人("boss", "director");
    await 造数();
    const 串 = JSON.stringify(await 读功能使用(prisma, me, 4, 现在));
    expect(串).not.toMatch(/"u1"|"u2"|编造|audit-|bell-open|userId/);
  });
  it("读库失败：回一句话，不抛", async () => {
    const me = await 人("boss", "director");
    vi.spyOn(console, "error").mockImplementation(() => {});
    const 坏 = { $queryRawUnsafe: async () => { throw new Error("库坏了"); } } as unknown as typeof prisma;
    expect(await 读功能使用(坏, me, 4, 现在)).toEqual({ ok: false, error: 功能使用读不到 });
    expect((await 读功能使用(prisma, me, 4, 现在)).ok).toBe(true); // 失败不进缓存
  });
  it("五分钟内同一个周数只查一次库；过了重查；换人照样先判权限", async () => {
    const me = await 人("boss", "director");
    const 销 = await 人("s1", "sales");
    let 次 = 0;
    const 数着 = { $queryRawUnsafe: async () => { 次++; return []; } } as unknown as typeof prisma;
    await Promise.all([读功能使用(数着, me, 4, 现在), 读功能使用(数着, me, 4, 现在)]);
    await 读功能使用(数着, me, 4, new Date(现在.getTime() + 4 * 60_000));
    expect(次).toBe(1);
    expect((await 读功能使用(数着, 销, 4, 现在)).ok).toBe(false);
    await 读功能使用(数着, me, 8, 现在);
    await 读功能使用(数着, me, 4, new Date(现在.getTime() + 6 * 60_000));
    expect(次).toBe(3);
  });
  it("镜像里带着这份 SQL：构建产物追踪和 Dockerfile 都写了", () => {
    expect(existsSync(SQL文件)).toBe(true);
    expect(readFileSync("next.config.ts", "utf8")).toContain('outputFileTracingIncludes: { "/settings": ["scripts/sql/use-count-all.sql"] }');
    expect(readFileSync("Dockerfile", "utf8")).toContain("COPY --from=builder /app/scripts/sql/use-count-all.sql ./scripts/sql/use-count-all.sql");
  });
});
