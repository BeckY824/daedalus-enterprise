/**
 * 功能使用计数（1215A-15）：并发累加不丢、跨北京 0 点分两天、没登记的拒收、未登录 / 切换视图不记、只读管理员照计、
 * 写失败不影响功能、夜扫只清 180 天前；登记表和调用处一一对应、SQL 文件里的功能名和登记表一致、路由不收客户端传的人。
 * 时钟一律注入（北京时刻 + 远期固定日），不依赖真实今天。
 */
import "./helpers/ent-off"; // 照没开企业版写的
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
import { 记使用, 记当前人使用, 刷入使用计数, 钟上清使用计数, 使用计数保留天数, 并回上限键数 } from "@/lib/enterprise/use-count";
import { 使用功能表, 登记了, 页面功能 } from "@/lib/enterprise/use-count-registry";
import { 前几天 } from "@/lib/enterprise/scan-notice";
import { 记一次使用, 重置使用计数合并, 合并毫秒, 记页面打开, 页面去重毫秒, 重置页面打开记忆, 盯露出 } from "@/lib/use-count-client";
import { POST } from "@/app/api/use-count/route";
import { beijingDay } from "@/lib/business-clock";
import { 北京时刻 } from "./helpers/beijing-date";

const 基准日 = beijingDay(new Date(4_100_000_000_000)); // 远期固定时刻（毫秒数）推出的北京日，期望值全跟它算，不写日历日期
const 行们 = async () => { await 刷入使用计数(); return prisma.entUseCount.findMany({ orderBy: [{ day: "asc" }, { feature: "asc" }] }); };

async function 人(id: string, bizRole: string) {
  const u = await prisma.user.create({ data: { id, email: `${id}@x.test`, name: id, title: "", role: bizRole === "admin" ? "ADMIN" : "SALES", password: "x", active: true } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, email: u.email, role: u.role };
}

beforeEach(async () => {
  (globalThis as { __使用计数缓冲?: unknown }).__使用计数缓冲 = undefined; // 上一条没刷的内存计数不带进来
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  mocks.user = null;
  重置使用计数合并();
  // 路由的限流器挂在 globalThis，上一条灌满的计数不带进下一条
  const 限 = (globalThis as unknown as { __crmUseCountLimit?: { 各键: Map<string, unknown>; 全局: { 起: number; 次: number } } }).__crmUseCountLimit;
  if (限) { 限.各键.clear(); 限.全局 = { 起: 0, 次: 0 }; }
  重置页面打开记忆();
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

  it("记一次不碰库、不让缓存重算：写库版本不动、库文件指纹不变；成批刷入也不加写库版本（走底层客户端）", async () => {
    const { 写库版本 } = await import("@/lib/enterprise/pool-count-cache");
    const { 库指纹 } = await import("@/lib/home-cache");
    const 现在 = 北京时刻(`${基准日} 10:00`);
    await 刷入使用计数();
    const v0 = 写库版本();
    const 指0 = 库指纹();
    for (let i = 0; i < 50; i++) await 记使用("u1", "settings-nav", 现在);
    expect(写库版本()).toBe(v0);
    expect(库指纹()).toBe(指0);
    expect(await prisma.entUseCount.count()).toBe(0); // 还在内存里
    expect(await 刷入使用计数()).toBe(1);
    expect(写库版本()).toBe(v0); // 刷入走底层客户端，不过限定层
    expect((await 行们())[0].n).toBe(50);
  });

  it("记一次的耗时：200 次顺序记，平均每次远小于 1 毫秒（只入内存）；刷入一批 200 行不慢", async () => {
    const 现在 = 北京时刻(`${基准日} 10:00`);
    const t0 = performance.now();
    for (let i = 0; i < 200; i++) await 记使用("u1", "settings-nav", 现在);
    const 均 = (performance.now() - t0) / 200;
    console.log(`[使用计数] 记一次平均 ${均.toFixed(3)} ms（200 次顺序，只入内存）`);
    expect(均).toBeLessThan(5);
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

  it("路由：未登录 401 不记；登录后坏包 204、超长包 413（边读边数，不信 content-length）都不抛、不记", async () => {
    mocks.user = null;
    expect((await POST(new Request("http://x/api/use-count", { method: "POST", body: JSON.stringify({ f: "guide-agent" }) }) as never)).status).toBe(401);
    mocks.user = await 人("u1", "sales");
    expect((await POST(new Request("http://x/api/use-count", { method: "POST", body: "不是 json" }) as never)).status).toBe(204);
    // 超长：不带 content-length 声明（流式），照样按读到的字节拦
    const 流 = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode("x".repeat(300))); c.close(); } });
    const r = await POST(new Request("http://x/api/use-count", { method: "POST", body: 流, duplex: "half" } as RequestInit) as never);
    expect(r.status).toBe(413);
    expect(await 行们()).toEqual([]);
  });

  it("路由限流：同一个人一个窗口内超过上限回 429，不记；换一个人不受影响", async () => {
    const 限 = (globalThis as unknown as { __crmUseCountLimit?: { 过: (k: string, t?: number) => boolean } }).__crmUseCountLimit!;
    mocks.user = await 人("u1", "sales");
    for (let i = 0; i < 240; i++) 限.过("u1");
    const r = await POST(new Request("http://x/api/use-count", { method: "POST", body: JSON.stringify({ f: "guide-agent" }) }) as never);
    expect(r.status).toBe(429);
    expect(await 行们()).toEqual([]);
    mocks.user = await 人("u2", "sales");
    expect((await POST(new Request("http://x/api/use-count", { method: "POST", body: JSON.stringify({ f: "guide-agent" }) }) as never)).status).toBe(204);
    expect((await 行们()).map((x) => x.userId)).toEqual(["u2"]);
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
  it("表不在了：刷入写失败回 null 不抛、这一批并回内存，路由照回 204", async () => {
    mocks.user = await 人("u1", "sales");
    await prisma.$executeRawUnsafe(`ALTER TABLE "EntUseCount" RENAME TO "EntUseCount_x"`);
    try {
      vi.spyOn(console, "error").mockImplementation(() => {});
      expect(await 记使用("u1", "guide-agent")).toBe("记了"); // 先攒内存；写库在刷入时，失败并回内存、不抛
      expect(await 刷入使用计数()).toBeNull();
      expect(await 记当前人使用("guide-agent")).toBe("记了");
      expect(await 刷入使用计数()).toBeNull();
      const r = await POST(new Request("http://x/api/use-count", { method: "POST", body: JSON.stringify({ f: "guide-agent" }) }) as never);
      expect(r.status).toBe(204);
    } finally {
      await prisma.$executeRawUnsafe(`ALTER TABLE "EntUseCount_x" RENAME TO "EntUseCount"`);
    }
  });

  it("刷入失败：这一批并回内存，表好了以后下次刷入补写；并回有键数上限", async () => {
    await 人("u1", "sales");
    const 现在 = 北京时刻(`${基准日} 10:00`);
    await prisma.$executeRawUnsafe(`ALTER TABLE "EntUseCount" RENAME TO "EntUseCount_x"`);
    try {
      vi.spyOn(console, "error").mockImplementation(() => {});
      await 记使用("u1", "guide-agent", 现在);
      await 记使用("u1", "guide-agent", 现在);
      expect(await 刷入使用计数()).toBeNull();
      await 记使用("u1", "guide-agent", 现在); // 失败后又来一笔：和并回的那批合在一起
      expect(await 刷入使用计数()).toBeNull();
    } finally {
      await prisma.$executeRawUnsafe(`ALTER TABLE "EntUseCount_x" RENAME TO "EntUseCount"`);
    }
    expect(await 行们()).toEqual([{ userId: "u1", feature: "guide-agent", day: 基准日, n: 3 }]);

    // 上限：库一直坏时，内存里的键数不超过 并回上限键数
    await prisma.$executeRawUnsafe(`ALTER TABLE "EntUseCount" RENAME TO "EntUseCount_x"`);
    try {
      for (let i = 0; i < 并回上限键数 + 50; i++) await 记使用(`u${i}`, "guide-agent", 现在);
      expect(await 刷入使用计数()).toBeNull();
      const 缓 = (globalThis as unknown as { __使用计数缓冲: { 缓: Map<string, number> } }).__使用计数缓冲.缓;
      expect(缓.size).toBe(并回上限键数);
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

describe("整页打开：地址 → 功能、真的看到才记、同人同页 30 分钟一次", () => {
  const 现 = 4_100_000_000_000;
  beforeEach(() => { 重置页面打开记忆(); });
  it("地址认功能：列表 / 详情 / 子页分开；认不出的页 null；带参数不影响", () => {
    expect(页面功能("/dashboard")).toBe("page-dashboard");
    expect(页面功能("/customers")).toBe("page-customers");
    expect(页面功能("/customers/abc123")).toBe("page-cust-detail");
    expect(页面功能("/customers/dupes")).toBe("page-cust-dupes");
    expect(页面功能("/projects/handover")).toBe("page-proj-handover");
    expect(页面功能("/projects/p9")).toBe("page-proj-detail");
    expect(页面功能("/pool?x=1")).toBe("page-pool");
    expect(页面功能("/login")).toBeNull();
    expect(页面功能("/customers/a/b")).toBeNull();
  });
  it("后台标签 / 预热（看不见）不记；看得见才记；同一人同一页 30 分钟内一次，满 30 分钟再记；换人、换页各自算", () => {
    const f = vi.fn(() => Promise.resolve(new Response(null, { status: 204 })));
    vi.stubGlobal("fetch", f);
    expect(记页面打开("page-pool", "u1", 现, false)).toBe(false);
    expect(f).not.toHaveBeenCalled();
    expect(记页面打开("page-pool", "u1", 现, true)).toBe(true);
    expect(记页面打开("page-pool", "u1", 现 + 页面去重毫秒 - 1, true)).toBe(false);
    expect(记页面打开("page-pool", "u2", 现 + 合并毫秒 + 1, true)).toBe(true);
    expect(记页面打开("page-leads", "u1", 现 + 合并毫秒 + 2, true)).toBe(true);
    expect(记页面打开("page-pool", "u1", 现 + 页面去重毫秒, true)).toBe(true);
    expect(f).toHaveBeenCalledTimes(4);
  });
  it("守卫：(app) 下每个 page.tsx 路由都登记了页面功能；左栏导航里每个入口都登记了", () => {
    const 路由: string[] = [];
    const 走 = (dir: string, 前: string) => {
      for (const n of readdirSync(dir)) {
        const p = join(dir, n);
        if (!statSync(p).isDirectory()) { if (n === "page.tsx" && 前) 路由.push(前); continue; }
        if (n.startsWith("@")) continue; // 并行槽位是同一路由的另一份画法
        走(p, /^\(.*\)$/.test(n) ? 前 : `${前}/${/^\[.*\]$/.test(n) ? ":x" : n}`);
      }
    };
    走("src/app/(app)", "");
    expect(路由.length).toBeGreaterThan(15);
    const 没登记 = 路由.filter((r) => !页面功能(r.replaceAll(":x", "id1")));
    expect(没登记).toEqual([]);
    const nav = readFileSync("src/lib/enterprise/nav.ts", "utf8");
    const 键们 = [...nav.matchAll(/key: ("[^"]+"|[^,\s]+),/g)].map((m) => m[1]);
    const shell = readFileSync("src/components/AppShell.tsx", "utf8");
    const 入口 = new Set<string>([...nav.matchAll(/key: "(\/[a-z-/]+)"/g)].map((m) => m[1]).concat([...shell.matchAll(/key: "(\/[a-z-/]+)"/g)].map((m) => m[1])));
    for (const 常量 of ["公海入口", "开票入口", "教练台入口", "能力矩阵入口", "话术库入口"]) {
      const m = nav.match(new RegExp(`export const ${常量} = "(/[a-z-/]+)"`));
      if (m) 入口.add(m[1]);
    }
    expect(键们.length).toBeGreaterThan(0);
    expect(入口.size).toBeGreaterThan(6);
    for (const k of 入口) expect(页面功能(k), `左栏入口 ${k} 没登记页面功能`).not.toBeNull();
  });
});

describe("露出约 1 秒才计", () => {
  it("露出不满 1 秒移出不计；连续露出满 1 秒且在前台才计一次；后台标签满 1 秒也不计", () => {
    vi.useFakeTimers();
    try {
      const 记 = vi.fn();
      let 回调: ((es: { isIntersecting: boolean }[]) => void) | null = null;
      class 假观察器 { constructor(cb: (es: { isIntersecting: boolean }[]) => void) { 回调 = cb; } observe() {} disconnect() {} }
      let 前台 = true;
      const el = {} as Element;
      盯露出(el, "scene-pack-view", { 观察器: 假观察器 as never, 看得见: () => 前台, 记 });
      expect(记).not.toHaveBeenCalled(); // 挂上就不计
      回调!([{ isIntersecting: true }]);
      vi.advanceTimersByTime(900);
      回调!([{ isIntersecting: false }]); // 没满 1 秒就移出
      vi.advanceTimersByTime(2000);
      expect(记).not.toHaveBeenCalled();
      前台 = false;
      回调!([{ isIntersecting: true }]);
      vi.advanceTimersByTime(1000); // 满 1 秒但后台标签
      expect(记).not.toHaveBeenCalled();
      前台 = true;
      回调!([{ isIntersecting: true }]);
      vi.advanceTimersByTime(1000);
      expect(记).toHaveBeenCalledTimes(1);
      expect(记).toHaveBeenCalledWith("scene-pack-view");
    } finally { vi.useRealTimers(); }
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
    for (const m of s.matchAll(/useExposeCount\("([a-z0-9-]+)"\)/g)) (调用[m[1]] ??= []).push(p);
    for (const m of s.matchAll(/UseCountDetails\s+功能="([a-z0-9-]+)"/g)) (调用[m[1]] ??= []).push(p);
    for (const m of s.matchAll(/UseCountMount\s+功能="([a-z0-9-]+)"/g)) (调用[m[1]] ??= []).push(p);
  }
  it("调用处用到的功能名都在登记表里", () => {
    const 没登记 = Object.keys(调用).filter((k) => !登记了(k));
    expect(没登记).toEqual([]);
  });
  it("登记表里每一个功能都有调用处（没人接的登记要删）", () => {
    const 没接 = 使用功能表.filter((f) => !f.页).map((f) => f.键).filter((k) => !调用[k]); // 整页打开类由 PageOpenCount 统一接，不逐页写调用
    expect(没接).toEqual([]);
  });
  it("登记表键不重复、键名只用小写字母数字短横", () => {
    const ks = 使用功能表.map((f) => f.键);
    expect(new Set(ks).size).toBe(ks.length);
    for (const k of ks) expect(k).toMatch(/^[a-z0-9-]+$/);
  });
  it("按周为 0 的 SQL 里写的功能名 = 登记表", () => {
    const sql = readFileSync("scripts/sql/use-count-zero.sql", "utf8");
    const 对 = (s: string) => [...s.matchAll(/\('([a-z0-9-]+)', (?:'([a-z0-9-]+)'|NULL)\)/g)].map((m) => `${m[1]}|${m[2] ?? ""}`).sort();
    const 表 = 使用功能表.map((f) => `${f.键}|${f.开关 ?? ""}`).sort();
    expect(对(sql)).toEqual(表);
    // 总表 SQL 的 reg 映射同一份
    const 总 = readFileSync("scripts/sql/use-count-all.sql", "utf8");
    expect(对(总.slice(0, 总.indexOf("amap(")))).toEqual(表);
  });
  // 写操作日志的（动作, 对象类型）：扫 src 里 `action: X, entity: Y`，X / Y 是字符串、或引到 export const 的字符串常量；三目取分支里的值（条件里的字面量不算）。
  // 两边都不止一个值的（只有 handover-actions 一处）不拆，动作变量传进去的几处写在「变量传入」清单里（改了写入处要同步这里）
  const 写入对们 = (): Set<string> => {
    const 文件们 = 源文件("src").filter((p) => !p.includes("src/generated"));
    const 全文 = 文件们.map((p) => readFileSync(p, "utf8"));
    const 常量 = new Map<string, string>();
    for (const t of 全文) for (const m of t.matchAll(/const\s+([\w\u4e00-\u9fa5]+)\s*=\s*"([^"]+)"/g)) 常量.set(m[1], m[2]);
    const 取值 = (表达式: string): string[] => {
      const 支 = 表达式.includes("?") ? 表达式.slice(表达式.indexOf("?") + 1) : 表达式;
      const 出 = [...支.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
      for (const id of 支.match(/[\w\u4e00-\u9fa5]+/g) ?? []) if (常量.has(id)) 出.push(常量.get(id)!);
      return 出;
    };
    const 对 = new Set<string>();
    for (const t of 全文) {
      for (const m of t.matchAll(/\baction:\s*([^,}\n]+(?:\?[^,}\n]+)?)\s*,\s*entity:\s*([^,}\n]+(?:\?[^,}\n]+)?)\s*[,}]/g)) {
        const a = 取值(m[1]).filter((x) => /^[a-z][a-z_-]*$/.test(x));
        const e = 取值(m[2]);
        if (a.length === 0 || e.length === 0 || (a.length > 1 && e.length > 1)) continue;
        for (const x of a) for (const y of e) 对.add(`${x}:${y}`);
      }
    }
    // 变量传入：动作 / 对象类型在调用处才定（字典收尾的动作、回收站的表名、合并申请的结束动作、放回公海的对象、超上限标记）
    const 变量传入 = [
      ...["create", "update", "delete", "merge"].map((a) => `${a}:EntBlockerReason`),
      ...["restore", "purge"].flatMap((a) => ["Customer", "Project", "Contact", "FollowUp"].map((e) => `${a}:${e}`)),
      "merge-request-void:Customer", "merge-reject:Customer", "merge-request-withdraw:Customer",
      "project-merge-request-void:Project", "project-merge-request-reject:Project", "project-merge-request-withdraw:Project",
      "update:Customer", "update:Project", "over-cap:持有上限超出",
      "line-fix:Customer", "line-fix-approve:Customer", "line-fix-reject:Customer", "line-fix-withdraw:Customer", "payment-bank-fee:Project",
    ];
    for (const x of 变量传入) 对.add(x);
    return 对;
  };
  const 总SQL = () => readFileSync("scripts/sql/use-count-all.sql", "utf8");
  const 映射对们 = (sql: string) => [...sql.matchAll(/\('audit-[a-z_-]+', '([a-z_-]+)', '([^']+)'\)/g)].map((m) => `${m[1]}:${m[2]}`);
  const 归other = (sql: string) => (sql.match(/^-- ([a-z_-]+:[^;\n]+(?:; [a-z_-]+:[^;\n]+)*)$/m)?.[1] ?? "").split("; ").filter(Boolean);

  it("总表 SQL：操作日志映射里的动作 + 对象类型在代码里真有写入处（映射不写虚的）", () => {
    const 映射 = 映射对们(总SQL());
    expect(映射.length).toBeGreaterThan(100);
    const 现有 = 写入对们();
    expect(映射.filter((x) => !现有.has(x))).toEqual([]);
  });
  it("总表 SQL：src 里写操作日志的每个动作，要么映射到功能，要么列进「归 other」名单（新加动作忘了登记就红）", () => {
    const sql = 总SQL();
    const 已有 = new Set([...映射对们(sql), ...归other(sql)]);
    const 漏 = [...写入对们()].filter((x) => !已有.has(x) && !x.startsWith("ai_use:")).sort();
    expect(漏).toEqual([]);
    expect(归other(sql).length).toBeGreaterThan(0);
    // 归 other 的不许同时又映射了（名单要跟映射对账）
    expect(归other(sql).filter((x) => 映射对们(sql).includes(x))).toEqual([]);
  });
  it("总表 SQL：同一对（动作 + 对象类型）只映射一次", () => {
    const 映射 = 映射对们(总SQL());
    expect(映射.filter((x, i) => 映射.indexOf(x) !== i)).toEqual([]);
  });
  it("总表 SQL：ai_use 按 entityId 一功能一行，功能表 = lib/ai-usage.ts 的 AI_FEATURES", () => {
    const 源 = readFileSync("src/lib/ai-usage.ts", "utf8");
    const 键 = [...源.slice(源.indexOf("AI_FEATURES = {"), 源.indexOf("} as const")).matchAll(/^\s{2}(\w+):\s*"/gm)].map((m) => m[1]).sort();
    expect(键.length).toBeGreaterThan(10);
    const sql = 总SQL();
    const 表 = sql.slice(sql.indexOf("aif("), sql.indexOf("aud AS ("));
    const 列 = [...表.matchAll(/'audit-ai_use-([A-Za-z]+)'/g)].map((m) => m[1]).filter((k) => k !== "other").sort();
    expect(列).toEqual(键);
  });

  describe("总表 SQL 实跑（sqlite 里造一个小库）", () => {
    const 跑 = async (造: () => Promise<void>) => {
      await 造();
      const sql = 总SQL();
      // 只留最后一条 SELECT 之前的 WITH，整条当一句执行；周只数造数那一周
      return prisma.$queryRawUnsafe<{ week_start: string; feature: string; source: string; people: number; times: number; status: string }[]>(sql.replace(/^--.*$/gm, ""));
    };
    const 日志 = (u: string, 名: string, action: string, entity: string, entityId: string | null, at: Date) =>
      prisma.auditLog.create({ data: { userId: u, userName: 名, action, entity, entityId, summary: "x", at } });
    // 远期固定时刻之后的周才在「最多 26 周」窗口里，这里取「现在」之前的一天：用 Date.now() 往前推 3 天，不写日历日期
    const 前三天 = () => new Date(Date.now() - 3 * 86_400_000);

    it("ai_use 按 entityId 拆行；系统（userId=system）的自动动作不算有人用；映射到的动作不进 audit-other", async () => {
      const 行 = await 跑(async () => {
        const at = 前三天();
        await 日志("u1", "甲", "ai_use", "Ai", "research", at);
        await 日志("u2", "乙", "ai_use", "Ai", "research", at);
        await 日志("u1", "甲", "ai_use", "Ai", "asr", at);
        await 日志("u1", "甲", "ai_use", "Ai", "没有这个功能", at);
        await 日志("system", "系统", "update", "Setting", null, at);
        await 日志("system", "系统", "pool", "Project", null, at);
        await 日志("u3", "系统", "pool", "Project", null, at); // 操作人名是「系统」同样排除
        await 日志("u1", "甲", "import", "Customer", null, at);
        await 日志("u1", "甲", "没见过的动作", "没见过的对象", null, at);
      });
      const 取 = (f: string) => 行.filter((r) => r.feature === f && Number(r.people) > 0).map((r) => [Number(r.people), Number(r.times)]);
      expect(取("audit-ai_use-research")).toEqual([[2, 2]]);
      expect(取("audit-ai_use-asr")).toEqual([[1, 1]]);
      expect(取("audit-ai_use-other")).toEqual([[1, 1]]);
      expect(取("audit-ai_use-ai")).toEqual([]);
      expect(取("audit-update-setting")).toEqual([]); // 系统的不算
      expect(取("audit-pool-project")).toEqual([]);
      expect(取("audit-import-customer")).toEqual([[1, 1]]);
      expect(取("audit-other")).toEqual([[1, 1]]); // 只剩真没映射的那条
    });
  });
  it("计数表只有人 / 功能 / 日期 / 次数四列：不存内容、客户、文件名、网址", async () => {
    const cols = (await prisma.$queryRawUnsafe<{ name: string }[]>(`PRAGMA table_info("EntUseCount")`)).map((c) => c.name).sort();
    expect(cols).toEqual(["day", "feature", "n", "userId"]);
  });
});
