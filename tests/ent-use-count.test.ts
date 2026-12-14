/**
 * 功能使用计数（1215A-15）：并发累加不丢、跨北京 0 点分两天、没登记的拒收、未登录 / 切换视图不记、只读管理员照计、
 * 写失败不影响功能、夜扫只清 180 天前；登记表和调用处一一对应、SQL 文件里的功能名和登记表一致、路由不收客户端传的人。
 * 时钟一律注入（北京时刻 + 远期固定日），不依赖真实今天。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; role: string; email: string; 视图由?: { id: string; name: string } } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, currentUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { resetDb } from "./reset";
import { prisma } from "@/lib/prisma";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 记使用, 记当前人使用, 钟上清使用计数, 使用计数保留天数 } from "@/lib/enterprise/use-count";
import { 使用功能表, 登记了 } from "@/lib/enterprise/use-count-registry";
import { 前几天 } from "@/lib/enterprise/scan-notice";
import { 记一次使用, 重置使用计数合并, 合并毫秒 } from "@/lib/use-count-client";
import { POST } from "@/app/api/use-count/route";
import { beijingDay } from "@/lib/business-clock";
import { 北京时刻 } from "./helpers/beijing-date";

const 基准日 = beijingDay(new Date(4_100_000_000_000)); // 远期固定时刻（毫秒数）推出的北京日，期望值全跟它算，不写日历日期
const 行们 = () => prisma.entUseCount.findMany({ orderBy: [{ day: "asc" }, { feature: "asc" }] });

async function 人(id: string, bizRole: string) {
  const u = await prisma.user.create({ data: { id, email: `${id}@x.test`, name: id, title: "", role: bizRole === "admin" ? "ADMIN" : "SALES", password: "x", active: true } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, email: u.email, role: u.role };
}

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  mocks.user = null;
  重置使用计数合并();
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("记使用：累加、两天、登记", () => {
  it("并发累加不丢：同一人同一功能同一天 30 笔并发 = 一行 n=30", async () => {
    await 人("u1", "sales");
    const 现在 = 北京时刻(`${基准日} 10:00`);
    const r = await Promise.all(Array.from({ length: 30 }, () => 记使用("u1", "settings-nav", 现在)));
    expect(new Set(r)).toEqual(new Set(["记了"]));
    expect(await 行们()).toEqual([{ userId: "u1", feature: "settings-nav", day: 基准日, n: 30 }]);
  });

  it("写一次的耗时：200 次顺序累加，平均每次远小于 100 毫秒（实测值打在日志里）", async () => {
    const 现在 = 北京时刻(`${基准日} 10:00`);
    const t0 = performance.now();
    for (let i = 0; i < 200; i++) await 记使用("u1", "settings-nav", 现在);
    const 均 = (performance.now() - t0) / 200;
    console.log(`[使用计数] 写一次平均 ${均.toFixed(2)} ms（200 次顺序，本机测试库）`);
    expect(均).toBeLessThan(100);
    expect((await 行们())[0].n).toBe(200);
  });

  it("不同人、不同功能各一行，互不串", async () => {
    const 现在 = 北京时刻(`${基准日} 10:00`);
    await 记使用("u1", "settings-nav", 现在);
    await 记使用("u2", "settings-nav", 现在);
    await 记使用("u1", "guide-agent", 现在);
    expect((await 行们()).map((r) => `${r.userId}|${r.feature}|${r.n}`).sort()).toEqual(["u1|guide-agent|1", "u1|settings-nav|1", "u2|settings-nav|1"]);
  });

  it("跨北京 0 点分两天：23:59 记在前一天，00:00 记在后一天（UTC 日期不同于北京日期也按北京算）", async () => {
    const 前 = 北京时刻(`${基准日} 23:59`);
    const 后 = 北京时刻(`${基准日} 23:59`).getTime() + 60_000;
    await 记使用("u1", "proj-stage-tab", 前);
    await 记使用("u1", "proj-stage-tab", new Date(后));
    const 次日 = 前几天(基准日, -1);
    expect((await 行们()).map((r) => `${r.day}|${r.n}`)).toEqual([`${基准日}|1`, `${次日}|1`]);
  });

  it("没登记的功能拒收：服务端函数、登记判断、路由都不落行", async () => {
    expect(await 记使用("u1", "没登记的功能")).toBe("没登记");
    expect(登记了("没登记的功能")).toBe(false);
    expect(登记了(undefined)).toBe(false);
    mocks.user = await 人("u1", "sales");
    const r = await POST(new Request("http://x/api/use-count", { method: "POST", body: JSON.stringify({ f: "没登记的功能" }) }) as never);
    expect(r.status).toBe(204);
    expect(await 行们()).toEqual([]);
  });
});

describe("记当前人使用：只认登录人", () => {
  it("未登录不记", async () => {
    mocks.user = null;
    expect(await 记当前人使用("guide-agent")).toBe("不记");
    expect(await 行们()).toEqual([]);
  });

  it("切换视图（view-as）期间不记：真身和被看的人都不记", async () => {
    const 被看 = await 人("viewee", "sales");
    await 人("realadm", "director");
    mocks.user = { ...被看, 视图由: { id: "realadm", name: "realadm" } };
    expect(await 记当前人使用("guide-agent")).toBe("不记");
    expect(await 行们()).toEqual([]);
  });

  it("路由只认服务端登录人：包里夹带 userId 也不理；记在登录人名下", async () => {
    mocks.user = await 人("u1", "sales");
    await 人("u2", "sales");
    const r = await POST(new Request("http://x/api/use-count", { method: "POST", body: JSON.stringify({ f: "guide-agent", userId: "u2" }) }) as never);
    expect(r.status).toBe(204);
    expect((await 行们()).map((x) => x.userId)).toEqual(["u1"]);
  });

  it("路由：未登录 401 不记；登录后坏包、超长包 204 不抛、不记", async () => {
    mocks.user = null;
    expect((await POST(new Request("http://x/api/use-count", { method: "POST", body: JSON.stringify({ f: "guide-agent" }) }) as never)).status).toBe(401);
    mocks.user = await 人("u1", "sales");
    for (const body of ["不是 json", "x".repeat(300)]) {
      expect((await POST(new Request("http://x/api/use-count", { method: "POST", body }) as never)).status).toBe(204);
    }
    expect(await 行们()).toEqual([]);
  });

  it("只读管理员照计：同一个人，写客户被拒，计数照记", async () => {
    await setSetting(规则.按组织看客户.key, true);
    const adm = await 人("adm", "admin");
    const 客户 = await prisma.customer.create({ data: { name: "编的客户", phone: "", salesOwnerId: "adm" } });
    mocks.user = adm;
    忘掉企业版范围();
    await 以谁的身份(adm.id, async () => {
      await expect(prisma.customer.update({ where: { id: 客户.id }, data: { name: "改" } })).rejects.toThrow();
      expect(await 记当前人使用("guide-agent", 北京时刻(`${基准日} 09:00`))).toBe("记了");
    });
    expect(await 行们()).toMatchObject([{ userId: "adm", feature: "guide-agent", n: 1 }]);
  });
});

describe("写失败不影响功能", () => {
  it("表不在了：记使用 / 记当前人使用 回「失败」不抛，路由照回 204", async () => {
    mocks.user = await 人("u1", "sales");
    await prisma.$executeRawUnsafe(`ALTER TABLE "EntUseCount" RENAME TO "EntUseCount_x"`);
    try {
      vi.spyOn(console, "error").mockImplementation(() => {});
      expect(await 记使用("u1", "guide-agent")).toBe("失败");
      expect(await 记当前人使用("guide-agent")).toBe("失败");
      const r = await POST(new Request("http://x/api/use-count", { method: "POST", body: JSON.stringify({ f: "guide-agent" }) }) as never);
      expect(r.status).toBe(204);
    } finally {
      await prisma.$executeRawUnsafe(`ALTER TABLE "EntUseCount_x" RENAME TO "EntUseCount"`);
    }
  });

  it("浏览器端：fetch 拒绝 / 抛错都静默，不抛", () => {
    vi.stubGlobal("fetch", () => Promise.reject(new Error("断网")));
    expect(() => 记一次使用("guide-agent", 1000)).not.toThrow();
    vi.stubGlobal("fetch", () => { throw new Error("同步抛"); });
    expect(() => 记一次使用("proj-stage-tab", 1000)).not.toThrow();
  });
});

describe("浏览器端：短时间连点合并发送", () => {
  it("合并窗口内同一功能只发一次，过了窗口再发；不同功能各发；只发功能名", () => {
    const f = vi.fn(() => Promise.resolve(new Response(null, { status: 204 })));
    vi.stubGlobal("fetch", f);
    记一次使用("guide-agent", 10_000);
    记一次使用("guide-agent", 10_000 + 合并毫秒 - 1);
    记一次使用("guide-agent", 10_000 + 合并毫秒 - 1);
    expect(f).toHaveBeenCalledTimes(1);
    记一次使用("settings-nav", 10_000 + 1);
    expect(f).toHaveBeenCalledTimes(2);
    记一次使用("guide-agent", 10_000 + 合并毫秒);
    expect(f).toHaveBeenCalledTimes(3);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/use-count");
    expect(JSON.parse(String(init.body))).toEqual({ f: "guide-agent" });
    expect(init.keepalive).toBe(true);
  });
});

describe("夜扫清理：只清 180 天前", () => {
  it("正好 180 天前那天留，181 天前删；同一天第二遍不再删（水位）；备份窗口里不清", async () => {
    const 今天 = 基准日;
    const 线 = 前几天(今天, 使用计数保留天数);
    const 老 = 前几天(今天, 使用计数保留天数 + 1);
    for (const day of [老, 线, 今天]) await prisma.entUseCount.create({ data: { userId: "u1", feature: "settings-nav", day, n: 1 } });
    // 备份窗口 00:30 不清
    expect(await 钟上清使用计数(北京时刻(`${今天} 00:30`))).toBeNull();
    expect(await 行们()).toHaveLength(3);
    // 00:00 还没到 00:05 不清
    expect(await 钟上清使用计数(北京时刻(`${今天} 00:01`))).toBeNull();
    expect(await 钟上清使用计数(北京时刻(`${今天} 01:00`))).toBe(1);
    expect((await 行们()).map((r) => r.day)).toEqual([线, 今天]);
    // 当天第二遍：水位已记，不动（造一条更老的，应该还在）
    await prisma.entUseCount.create({ data: { userId: "u2", feature: "settings-nav", day: 老, n: 1 } });
    expect(await 钟上清使用计数(北京时刻(`${今天} 02:00`))).toBeNull();
    expect(await 行们()).toHaveLength(3);
    // 次日再清，停机漏的一起删
    expect(await 钟上清使用计数(北京时刻(`${前几天(今天, -1)} 01:00`))).toBeGreaterThanOrEqual(1);
  });

  it("不是企业版：不清", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "");
    await prisma.entUseCount.create({ data: { userId: "u1", feature: "settings-nav", day: 前几天(基准日, 400), n: 1 } });
    expect(await 钟上清使用计数(北京时刻(`${基准日} 01:00`))).toBeNull();
    expect(await 行们()).toHaveLength(1);
  });
});

/** 列出 src 下含某串的文件（不含登记表自己和客户端工具本身） */
function 源文件(dir: string, 出: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) 源文件(p, 出);
    else if (/\.(ts|tsx)$/.test(n)) 出.push(p);
  }
  return 出;
}

describe("守卫：登记表和调用处一一对应", () => {
  const 文件们 = 源文件("src").filter((p) => !/use-count-registry\.ts$|use-count-client\.ts$|use-count\.ts$|UseCount\.tsx$/.test(p) && !p.includes("src/generated"));
  const 调用: Record<string, string[]> = {};
  for (const p of 文件们) {
    const s = readFileSync(p, "utf8");
    for (const m of s.matchAll(/(?:记一次使用|记当前人使用)\(([^)]*)\)/g)) for (const k of m[1].matchAll(/"([a-z0-9-]+)"/g)) (调用[k[1]] ??= []).push(p);
    for (const m of s.matchAll(/UseCountDetails\s+功能="([a-z0-9-]+)"/g)) (调用[m[1]] ??= []).push(p);
    for (const m of s.matchAll(/UseCountMount\s+功能="([a-z0-9-]+)"/g)) (调用[m[1]] ??= []).push(p);
  }
  it("调用处用到的功能名都在登记表里", () => {
    const 没登记 = Object.keys(调用).filter((k) => !登记了(k));
    expect(没登记).toEqual([]);
  });
  it("登记表里每一个功能都有调用处（没人接的登记要删）", () => {
    const 没接 = 使用功能表.map((f) => f.键).filter((k) => !调用[k]);
    expect(没接).toEqual([]);
  });
  it("登记表键不重复、键名只用小写字母数字短横", () => {
    const ks = 使用功能表.map((f) => f.键);
    expect(new Set(ks).size).toBe(ks.length);
    for (const k of ks) expect(k).toMatch(/^[a-z0-9-]+$/);
  });
  it("按周为 0 的 SQL 里写的功能名 = 登记表", () => {
    const sql = readFileSync("scripts/sql/use-count-zero.sql", "utf8");
    const 名们 = [...sql.matchAll(/\('([a-z0-9-]+)'\)/g)].map((m) => m[1]).sort();
    expect(名们).toEqual(使用功能表.map((f) => f.键).sort());
  });
  it("计数表只有人 / 功能 / 日期 / 次数四列：不存内容、客户、文件名、网址", async () => {
    const cols = (await prisma.$queryRawUnsafe<{ name: string }[]>(`PRAGMA table_info("EntUseCount")`)).map((c) => c.name).sort();
    expect(cols).toEqual(["day", "feature", "n", "userId"]);
  });
});
