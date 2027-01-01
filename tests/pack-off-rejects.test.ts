/**
 * 装机清单（T-1704 丙）：五个包全没装时，包里每个服务端动作和接口以系统管理员身份真调一遍——
 * 不写库，回拒绝 / 空（接口回 404）。名单按 tests/pack-map.json 自动找，不手写。
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import 归属表 from "./pack-map.json";

const h = vi.hoisted(() => ({ 饼: new Map<string, string>(), 句: [] as string[], 外连: [] as string[] }));
vi.mock("@/generated/prisma", async (原) => {
  const m = await 原<typeof import("@/generated/prisma")>();
  class 记句 extends m.PrismaClient {
    constructor(o: Record<string, unknown> = {}) {
      super({ ...o, log: [{ emit: "event", level: "query" }] } as never);
      (this as unknown as { $on(e: string, f: (x: { query: string }) => void): void }).$on("query", (e) => h.句.push(e.query));
    }
  }
  return { ...m, PrismaClient: 记句 };
});
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (k: string) => (h.饼.has(k) ? { name: k, value: h.饼.get(k)! } : undefined),
    set: (k: string, v: string) => void h.饼.set(k, v),
    delete: (k: string) => void h.饼.delete(k),
  }),
  headers: async () => new Headers(),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: <T>(f: T) => f }));

import { createSession, getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { 等日志齐 } from "./query-log";

const 根 = path.resolve(__dirname, "../src");
const 五包 = ["财务", "教练", "飞书", "渠道", "看板"] as const;
const 表 = 归属表.包 as Record<string, { 匹配: string[]; 除外: string[] }>;
const 在包 = (q: string, 包: string) => 表[包].匹配.some((x) => q.startsWith(x)) && !表[包].除外.some((x) => q.startsWith(x));
const 全部文件 = (readdirSync(根, { recursive: true }) as string[]).map((p) => p.replaceAll("\\", "/")).filter((p) => /\.tsx?$/.test(p) && !p.startsWith("generated/"));
const 是接口 = (q: string) => q.startsWith("app/api/") && q.endsWith("/route.ts");
const 是动作 = (q: string) => /^\s*(?:(?:\/\*[\s\S]*?\*\/|\/\/[^\n]*\n)\s*)*["']use server["']/.test(readFileSync(path.join(根, q), "utf8"));
const 方法 = ["GET", "POST", "PUT", "PATCH", "DELETE"];
const 假 = "no-such-id";
/** 几种假参数：假 id、空对象、空数组 */
const 参数们: unknown[][] = [[假, 假, 假, 假, 假], [{}, {}, {}], [[], [], []]];

const 是空 = (v: unknown): boolean =>
  v === null || v === undefined || v === false || v === 0 || v === "" ||
  (Array.isArray(v) && v.length === 0) ||
  (v instanceof Map || v instanceof Set ? v.size === 0 : typeof v === "object" && v !== null && Object.values(v).every(是空));
const 是拒 = (v: unknown) => typeof v === "object" && v !== null && ((v as { ok?: unknown }).ok === false || typeof (v as { error?: unknown }).error === "string");
const 是跳转 = (e: unknown) => /NEXT_(REDIRECT|NOT_FOUND|HTTP_ERROR)|FORBIDDEN/.test(`${(e as { digest?: string })?.digest ?? ""} ${(e as Error)?.message ?? ""}`);

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  vi.stubEnv("CRM_PACKS_OFF", 五包.join(","));
  vi.stubGlobal("fetch", async (u: unknown) => {
    h.外连.push(String(u));
    throw new Error("测试里不连外网");
  });
  const 人 = await prisma.user.create({ data: { name: "装机管理员", email: "pack-off@example.test", password: "x", role: "ADMIN" } });
  await createSession(人.id);
  expect((await getCurrentUser())?.id).toBe(人.id);
});
afterAll(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

/** 调一次：回 null = 拒了且没写库，否则回毛病 */
async function 调(跑: () => Promise<unknown>, 接口: boolean): Promise<string | null> {
  await 等日志齐(prisma, h.句);
  h.句.length = 0;
  let 毛病: string | null = null;
  try {
    const v = await 跑();
    if (接口) {
      const s = (v as Response).status;
      if (s !== 404) 毛病 = `回了 ${s}`;
    } else if (!是拒(v) && !(Array.isArray(v) && v.every(是拒)) && !是空(v)) 毛病 = `回了 ${JSON.stringify(v)?.slice(0, 80)}`;
  } catch (e) {
    if (接口 || !是跳转(e)) 毛病 = `抛了 ${String((e as Error)?.message).slice(0, 80)}`;
  }
  await 等日志齐(prisma, h.句);
  const 写 = h.句.filter((q) => /^\s*(INSERT|UPDATE|DELETE|REPLACE)\b/i.test(q) && !/`(Session|AuditLog|LoginAttempt)`/.test(q));
  if (写.length) 毛病 = `${毛病 ?? ""} 写库 ${写[0].slice(0, 80)}`;
  return 毛病;
}

describe("五个包全没装：包里的动作和接口全拒", () => {
  it.each(五包)("「%s」", async (包) => {
    const 漏: string[] = [];
    let 数 = 0;
    for (const q of 全部文件.filter((p) => 在包(p, 包))) {
      const 接口 = 是接口(q);
      if (!接口 && !是动作(q)) continue;
      const 模 = (await import(/* @vite-ignore */ path.join(根, q))) as Record<string, unknown>;
      for (const [名, f] of Object.entries(模)) {
        if (typeof f !== "function" || (接口 && !方法.includes(名))) continue;
        数++;
        const 路参 = { params: Promise.resolve({ id: 假, seg: "0", seq: "0" }) };
        const 们: (() => Promise<unknown>)[] = 接口
          ? [() => f(new NextRequest(`http://localhost/${q.slice(4, -9)}?url=x&id=${假}`, 名 === "GET" ? { method: 名 } : { method: 名, body: "{}", headers: { "content-type": "application/json" } }), 路参)]
          : 参数们.map((参) => () => f(...参));
        for (const 跑 of 们) {
          const 毛病 = await 调(跑, 接口);
          if (毛病) {
            漏.push(`${q} ${名}：${毛病}`);
            break;
          }
        }
      }
    }
    expect(漏).toEqual([]);
    // 看板这一包眼下只有页面和读数的库文件，没有动作和接口
    if (包 !== "看板") expect(数, "一个函数都没找到，归属表或找法坏了").toBeGreaterThan(0);
    expect(h.外连).toEqual([]);
  }, 120_000);
});

// 上面那遍用的是假编号，开头不判包也会回 404；这里给一条自己的录音草稿，没判包的会读到它、放弃掉它
describe("没装教练：库里有自己的录音草稿，录音接口也进门就回 404", () => {
  it("进度、放弃、给转写取文件都不读不写", async () => {
    const 我 = (await getCurrentUser())!.id;
    const 稿 = await prisma.entCoachRecording.create({ data: { projectId: 假, authorId: 我, status: "待提交", sourceKind: "网页录" } });
    const 路参 = { params: Promise.resolve({ id: 稿.id }) };
    const 址 = `http://localhost/api/coach-rec/${稿.id}`;
    const { GET: 进度 } = await import("@/app/api/coach-rec/[id]/status/route");
    const { POST: 放弃 } = await import("@/app/api/coach-rec/[id]/abandon/route");
    expect(await 调(() => 进度(new Request(`${址}/status`), 路参), true)).toBeNull();
    expect(await 调(() => 放弃(new Request(`${址}/abandon`, { method: "POST" }), 路参), true)).toBeNull();
    expect((await prisma.entCoachRecording.findUniqueOrThrow({ where: { id: 稿.id } })).status).toBe("待提交");

    const { 签取文件地址 } = await import("@/lib/enterprise/recording/rec-sign");
    const { GET: 取文件 } = await import("@/app/api/coach-rec/fetch/[id]/route");
    expect(await 调(() => 取文件(new Request(`http://localhost${签取文件地址(稿.id)}`), 路参), true)).toBeNull();
  });

  it("没登录照旧先拦没登录", async () => {
    const 饼 = new Map(h.饼);
    h.饼.clear();
    try {
      const { GET } = await import("@/app/api/coach-rec/[id]/status/route");
      expect((await GET(new Request("http://localhost/api/coach-rec/x/status"), { params: Promise.resolve({ id: 假 }) })).status).toBe(401);
    } finally {
      for (const [k, v] of 饼) h.饼.set(k, v);
    }
  });
});
