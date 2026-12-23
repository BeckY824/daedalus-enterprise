/** T-0869：设了备用模型时，粘贴整理几批合起来过了总截止就停在已整理好的那几批、可以接着做；没设备用照旧全做完。时钟注入，不真等。 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const 我 = vi.hoisted(() => ({ id: "", name: "甲", email: "jia", role: "ADMIN", title: "", avatar: null as string | null }));
const 调 = vi.hoisted(() => ({ 次: 0, 真: false }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 我 }));
vi.mock("@/lib/llm", async (原) => ({
  ...(await 原<object>()),
  chatJSON: async (提示: string, opts: object) => {
    if (调.真) return (await 原<typeof import("@/lib/llm")>()).chatJSON(提示, opts); // 走真 chatJSON，只替 fetch
    调.次++;
    vi.setSystemTime(Date.now() + 271_000);
    const 行 = [...提示.matchAll(/学员(\d+) (139\d{8})/g)].map((m) => [`学员${m[1]}`, m[2]]);
    return { 表头: ["姓名", "手机号"], 数据: 行 };
  },
}));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 分批粘贴 } from "@/lib/import/paste";
import { 粘成表格 } from "@/app/(app)/customers/ai";

const 名单 = Array.from({ length: 150 }, (_, i) => `学员${i} 13912${String(i).padStart(6, "0")} 某某公司第${i}分部`).join("\n");

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(20_000 * 86_400_000); // 固定时钟，不用真实今天
  await resetDb();
  调.次 = 0;
  调.真 = false;
  我.id = (await prisma.user.create({ data: { email: "jia", name: "甲", title: "", role: "ADMIN", password: "x" } })).id;
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("粘贴整理的总截止", () => {
  it("设了备用：第一批就过了截止 → 不再发第二批，已整理的那批留着可接着做", async () => {
    vi.stubEnv("LLM_FALLBACK_MODEL", "backup-model");
    const r = await 粘成表格(名单);
    expect(调.次).toBe(1);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toContain("已保留前 1 批");
    expect(r.续作?.已完成).toHaveLength(1);
  });
  it("没设备用：照旧各批都做完", async () => {
    vi.stubEnv("LLM_FALLBACK_MODEL", "");
    const r = await 粘成表格(名单);
    expect(调.次).toBe(分批粘贴(名单).length);
    expect(r.ok).toBe(true);
  });
});

describe("总截止是硬的：走真 chatJSON，只替 fetch（T-0869 审查 甲、乙）", () => {
  type 步 = { 回: "好" | "坏JSON" | "超时" | number; 用?: number }; // 不写 用 = 用满这一趟的时限
  let 趟: { 模型: string; 给: number; 到: number }[] = [];
  let 起 = 0;
  const 跑 = async (步们: 步[]) => {
    调.真 = true;
    趟 = [];
    起 = Date.now();
    vi.stubEnv("LLM_API_KEY", "test-key-123456");
    vi.stubEnv("LLM_BASE_URL", "https://relay.example.com/v1");
    vi.stubEnv("LLM_MODEL", "main");
    vi.stubEnv("LLM_FALLBACK_MODEL", "backup");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    let 给 = 0;
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms: number) => { 给 = ms; return new AbortController().signal; });
    vi.stubGlobal("fetch", async (_u: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      const s = 步们[Math.min(趟.length, 步们.length - 1)];
      vi.setSystemTime(Date.now() + Math.min(s.用 ?? Infinity, s.回 === "超时" ? 给 : 给 - 1));
      趟.push({ 模型: body.model, 给, 到: Date.now() - 起 });
      if (s.回 === "超时") throw Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
      if (typeof s.回 === "number") return new Response("{}", { status: s.回 });
      const 行 = [...JSON.stringify(body.messages).matchAll(/学员(\d+) (139\d{8})/g)].map((m) => [`学员${m[1]}`, m[2]]);
      return new Response(JSON.stringify({ choices: [{ message: { content: s.回 === "好" ? JSON.stringify({ 表头: ["姓名", "手机号"], 数据: 行 }) : "这不是json" }, finish_reason: "stop" }] }), { status: 200 });
    });
    const r = await 粘成表格(名单);
    return { r, 用了: Date.now() - 起 };
  };
  const 第一批留着 = ({ r, 用了 }: Awaited<ReturnType<typeof 跑>>) => {
    expect(用了, JSON.stringify(趟)).toBeLessThan(290_000);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.续作?.已完成).toHaveLength(1);
    expect(r.error).toBe("这段太长，一次没整理完。已保留前 1 批，再点整理会只继续剩余部分；修改原文则重新开始");
  };

  it("甲：第一批备用压线写完；第二批主超时、备用回坏 JSON、再修", async () => {
    第一批留着(await 跑([{ 回: "超时" }, { 回: "好" }, { 回: "超时" }, { 回: "坏JSON" }, { 回: "超时" }]));
  });
  it("乙：第一批修过一次 JSON、很晚才写完：剩不足 30 秒，不开第二批", async () => {
    第一批留着(await 跑([{ 回: "超时" }, { 回: "坏JSON", 用: 50_000 }, { 回: "好", 用: 99_000 }, { 回: 503 }, { 回: "超时" }]));
    expect(趟).toHaveLength(3);
  });
  it("第二批主模型 503 拖到很晚：重发只拿剩下的，过了截止不再换备用", async () => {
    第一批留着(await 跑([{ 回: "超时" }, { 回: "好", 用: 80_000 }, { 回: 503, 用: 70_000 }, { 回: "超时" }]));
    expect(趟.at(-1)).toEqual({ 模型: "main", 给: 15_000, 到: 285_000 });
  });
  it("到截止时网关说不认参数（400）、或回了坏 JSON：降级、修 JSON 都不再发", async () => {
    for (const 末 of [400, "坏JSON"] as const) {
      第一批留着(await 跑([{ 回: "超时" }, { 回: "好" }, { 回: 末 }]));
      expect(趟).toHaveLength(3);
      vi.setSystemTime(起 + 3_600_000); // 隔开，下一轮重新起算
    }
  });
  it("时间够：第二批照常做完", async () => {
    const { r } = await 跑([{ 回: "好", 用: 20_000 }]);
    expect(r.ok).toBe(true);
  });
});
