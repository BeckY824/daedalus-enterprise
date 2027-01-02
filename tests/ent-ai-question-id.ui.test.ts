/**
 * P2-L1i：浏览器发 /api/ai/stream 的 agent 问答带 questionId（服务端计量防重复用）。
 * 真 ai-stream + 真 ai-jobs 打包进浏览器，fetch 换成记请求体的桩。
 * - 每个新问题一个新号，格式过服务端 route.ts 的 /^[\w-]{8,64}$/
 * - 第一问进行中再触发不重复发（号不变）；第一问结束（成功 / 报错 / 断网）后重试一律新号
 * - brief / research 不带（服务端只在 agent 那一支认）
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build } from "esbuild";
import path from "node:path";
import { 视图外部话 } from "@/lib/biz-core/view-as-words";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string, page: Page;
beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import {runStream} from '@/lib/agent/ai-stream';import {getJob} from '@/lib/ai-jobs';
    window.__runStream = runStream; window.__getJob = getJob;
  `, loader: "ts", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent" });
  bundle = r.outputFiles[0].text;
  browser = await chromium.launch();
  page = await (await browser.newContext()).newPage();
  await page.route("http://qid.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><body></body>" }));
  await page.goto("http://qid.test/");
  await page.addScriptTag({ content: bundle });
}, 120_000);
afterAll(async () => { await browser?.close(); });

type W = { __runStream: (k: string, b: unknown) => void; __getJob: (k: string) => { status: string } | undefined; __bodies: Record<string, unknown>[]; __mode: string };
/** 发一次并等任务停下；mode: fail=fetch 抛错，cut=连接中断（没有 result 事件），ok=正常给结果 */
async function 发(key: string, body: unknown, mode: "fail" | "cut" | "ok") {
  await page.evaluate(([k, b, m]) => {
    const w = window as unknown as W;
    w.__bodies = w.__bodies ?? [];
    window.fetch = (async (_u: string, init: { body: string }) => {
      w.__bodies.push(JSON.parse(init.body));
      if (m === "fail") throw new TypeError("Failed to fetch");
      const sse = m === "ok" ? 'data: {"type":"result","ok":true,"answer":{"text":"好"}}\n\n' : 'data: {"type":"token","text":"半"}\n\n';
      return new Response(sse, { status: 200 });
    }) as typeof fetch;
    w.__runStream(k as string, b);
  }, [key, body, mode] as const);
  await page.waitForFunction((k) => { const j = (window as unknown as W).__getJob(k as string); return j && j.status !== "loading"; }, key);
}
const 号们 = () => page.evaluate(() => (window as unknown as W).__bodies.map((b) => b.questionId as string | undefined));

it("agent 问答请求体带 questionId，格式过服务端校验；两个新问题两个不同的号", async () => {
  await 发("a:1", { mode: "agent", question: "今天该跟谁" }, "ok");
  await 发("a:2", { mode: "agent", question: "再问一个" }, "ok");
  const ids = await 号们();
  expect(ids).toHaveLength(2);
  for (const id of ids) expect(id).toMatch(/^[\w-]{8,64}$/);
  expect(ids[0]).not.toBe(ids[1]);
});

it("失败（fetch 抛错 / 连接中断）之后点重试：每次都是新号，不复用已收口的号", async () => {
  await page.evaluate(() => { (window as unknown as W).__bodies = []; });
  await 发("r:1", { mode: "agent", question: "重试这问" }, "fail");
  await 发("r:1", { mode: "agent", question: "重试这问" }, "cut");
  await 发("r:1", { mode: "agent", question: "重试这问" }, "ok");
  const ids = await 号们();
  expect(ids).toHaveLength(3);
  for (const id of ids) expect(id).toMatch(/^[\w-]{8,64}$/);
  expect(new Set(ids).size).toBe(3);
});

it("第一问还在进行中又被触发（连点两下）：只发一次请求，号不变", async () => {
  await page.evaluate(() => {
    const w = window as unknown as W;
    w.__bodies = [];
    window.fetch = ((_u: string, init: { body: string }) => { w.__bodies.push(JSON.parse(init.body)); return new Promise(() => {}); }) as typeof fetch;
    w.__runStream("d:1", { mode: "agent", question: "连点" });
    w.__runStream("d:1", { mode: "agent", question: "连点" });
  });
  await page.waitForFunction(() => (window as unknown as W).__bodies.length >= 1);
  await page.waitForTimeout(100);
  const ids = await 号们();
  expect(ids).toHaveLength(1);
  expect(ids[0]).toMatch(/^[\w-]{8,64}$/);
});

it("服务端给了结果之后同 key 再发是新问题，换新号", async () => {
  await page.evaluate(() => { (window as unknown as W).__bodies = []; });
  await 发("n:1", { mode: "agent", question: "甲" }, "ok");
  await 发("n:1", { mode: "agent", question: "甲" }, "ok");
  const ids = await 号们();
  expect(ids[0]).not.toBe(ids[1]);
});

it("brief 不带 questionId", async () => {
  await page.evaluate(() => { (window as unknown as W).__bodies = []; });
  await 发("b:1", { mode: "brief", customerId: "c1" }, "ok");
  expect((await 号们())[0]).toBeUndefined();
});

it("切换视图被 proxy 挡成 403：回复写它给的那句（视图里不能调 AI），不写「请求失败（403）」；别的非 200 照旧（T-0821）", async () => {
  const 错 = async (key: string, status: number, body: string) => {
    await page.evaluate(([k, s, b]) => {
      window.fetch = (async () => new Response(b as string, { status: s as number })) as typeof fetch;
      (window as unknown as W).__runStream(k as string, { mode: "agent", question: "给项目记一条沟通" });
    }, [key, status, body] as const);
    await page.waitForFunction((k) => { const j = (window as unknown as W).__getJob(k as string); return j && j.status !== "loading"; }, key);
    return page.evaluate((k) => ((window as unknown as W).__getJob(k as string) as { error?: string }).error, key);
  };
  expect(await 错("v:1", 403, JSON.stringify({ error: 视图外部话 }))).toBe(视图外部话);
  expect(await 错("v:2", 403, "<html>")).toBe("请求失败（403）");
  expect(await 错("v:3", 500, JSON.stringify({ error: "内部细节" }))).toBe("请求失败（500）");
});
