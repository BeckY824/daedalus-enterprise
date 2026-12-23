/** T-0869：粘贴整理几批合起来过了总截止就停在已整理好的那几批、可以接着做；设没设备用模型都一样（T-0894）。时钟注入，不真等。 */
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
import { consumeUserAiQuota, resetAiQuota } from "@/lib/ai-quota";
import { 分批粘贴 } from "@/lib/import/paste";
import { 粘成表格 } from "@/app/(app)/customers/ai";

const 名单 = Array.from({ length: 150 }, (_, i) => `学员${i} 13912${String(i).padStart(6, "0")} 某某公司第${i}分部`).join("\n");
const 首批 = 分批粘贴(名单)[0].split("\n").length;
const 没做完话 = `这段太长，一次没整理完。原文前 ${首批} 行已整理好，还有 ${150 - 首批} 行没整理；点「整理成表格」只继续剩余部分，修改原文则重新开始`;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(20_000 * 86_400_000); // 固定时钟，不用真实今天
  await resetDb();
  resetAiQuota();
  调.次 = 0;
  调.真 = false;
  我.id = (await prisma.user.create({ data: { email: "jia", name: "甲", title: "", role: "ADMIN", password: "x" } })).id;
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("粘贴整理的总截止", () => {
  it.each([["设了备用", "backup-model"], ["没设备用", ""]])("%s：第一批就过了截止 → 不再发第二批，已整理的那批留着；接着点只做剩下的", async (_名, 备) => {
    vi.stubEnv("LLM_FALLBACK_MODEL", 备);
    const r = await 粘成表格(名单);
    expect(调.次).toBe(1);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toBe(没做完话);
    expect(r.续作?.已完成).toHaveLength(1);
    let 续: Awaited<ReturnType<typeof 粘成表格>> = r;
    for (let i = 2; i <= 分批粘贴(名单).length; i++) 续 = await 粘成表格(名单, 续.ok ? undefined : 续.续作);
    expect(调.次).toBe(分批粘贴(名单).length); // 做好的那批没再发
    expect(续.ok && 续.数据).toHaveLength(150);
  });
  it("接着做时被「太频繁」挡下：做好的一行不丢，说清等多久；到时再点只做剩下的", async () => {
    vi.stubEnv("LLM_FALLBACK_MODEL", "");
    const 头 = await 粘成表格(名单);
    if (头.ok) throw new Error("第一趟该停在半路");
    while (consumeUserAiQuota(我) === null) { /* 把窗口内的次数用满 */ }
    const 挡 = await 粘成表格(名单, 头.续作);
    if (挡.ok) throw new Error("该被挡下");
    expect(调.次).toBe(1);
    expect(挡.续作).toEqual(头.续作);
    const 秒 = Number(/请 (\d+) 秒后/.exec(挡.error)?.[1]);
    expect(挡.error).toBe(`AI 调用太频繁，请 ${秒} 秒后再点「整理成表格」。原文前 ${首批} 行已整理好、都留着，再点只继续剩下的 ${150 - 首批} 行`);
    vi.setSystemTime(Date.now() + 秒 * 1000);
    let 续: Awaited<ReturnType<typeof 粘成表格>> = 挡;
    for (let i = 2; i <= 分批粘贴(名单).length; i++) 续 = await 粘成表格(名单, 续.ok ? undefined : 续.续作);
    expect(调.次).toBe(分批粘贴(名单).length);
    expect(续.ok && 续.数据).toHaveLength(150);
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
    expect(r.error).toBe(没做完话);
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
  it("修 JSON 那次超时（总截止还没到）：说的是超时，不摆接口库的英文原话", async () => {
    const { r } = await 跑([{ 回: "坏JSON", 用: 5_000 }, { 回: "超时" }]);
    expect(r).toEqual({ ok: false, error: "AI 响应超时，请稍后重试" });
  });
  it("时间够：第二批照常做完", async () => {
    const { r } = await 跑([{ 回: "好", 用: 20_000 }]);
    expect(r.ok).toBe(true);
  });
});
