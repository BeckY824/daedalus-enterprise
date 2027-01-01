/**
 * T-0923：X³ 回答中途断网不是「已停下」。真 ai-stream + 真 ai-jobs 打包进浏览器，fetch 换成写一半就断的流。
 * 只有人点了停才是「已取消」（界面写「已停下」）；断网写网络断了、已写出的留着、可以重试。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, page: Page;
beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import {runStream,cancelStream} from '@/lib/agent/ai-stream';import {getJob,任务快照} from '@/lib/ai-jobs';
    Object.assign(window,{__run:runStream,__stop:cancelStream,__job:getJob,__快照:任务快照});
  `, loader: "ts", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent" });
  browser = await chromium.launch();
  page = await browser.newPage();
  await page.route("http://cut.test/**", (x) => x.fulfill({ contentType: "text/html", body: "<!doctype html><body></body>" }));
  await page.goto("http://cut.test/");
  await page.addScriptTag({ content: r.outputFiles[0].text });
}, 120_000);
afterAll(async () => { await browser?.close(); });

type 任务 = { status: string; error?: string; value?: { text?: string; answer?: unknown } };
type W = { __run: (k: string, b: unknown, m?: string, 标?: unknown) => void; __stop: (k: string) => void; __job: (k: string) => 任务 | undefined; __快照: () => { key: string; 停下?: boolean }[] };
/** 先发 几段，再按 怎么断：cut = 连接被掐（read 抛错），end = 没有结果就收尾，stop = 人点停 */
async function 跑(key: string, body: unknown, 段: string[], 怎么断: "cut" | "end" | "stop") {
  await page.evaluate(([k, b, 段们, 断]) => {
    const w = window as unknown as W;
    window.fetch = (async (_u: string, init: { signal: AbortSignal }) => new Response(new ReadableStream({
      start(c) {
        for (const s of 段们 as string[]) c.enqueue(new TextEncoder().encode(`data: ${s}\n\n`));
        init.signal.addEventListener("abort", () => c.error(new DOMException("aborted", "AbortError")));
        // 先让读到的那几段进任务，再断
        setTimeout(() => (断 === "cut" ? c.error(new TypeError("network error")) : 断 === "end" ? c.close() : w.__stop(k as string)), 50);
      },
    }), { status: 200 })) as typeof fetch;
    w.__run(k as string, b, undefined, { 名: "问一句", 去: "/" });
  }, [key, body, 段, 怎么断] as const);
  await page.waitForFunction((k) => { const j = (window as unknown as W).__job(k as string); return j && j.status !== "loading"; }, key);
  return page.evaluate((k) => {
    const w = window as unknown as W;
    const j = w.__job(k as string)!;
    return { status: j.status, error: j.error, text: j.value?.text, answer: j.value?.answer, 停下: w.__快照().find((x) => x.key === k)?.停下 };
  }, key);
}
const 问 = { mode: "agent", question: "写一段介绍" };
const 半 = '{"type":"token","text":"写到一半"}';

it("写到一半断网：说网络断了、已写出的保留、可以重试；字留着，不算人停的", async () => {
  expect(await 跑("c:1", 问, [半], "cut")).toMatchObject({ status: "error", error: "网络断了，已写出的保留，可以重试", text: "写到一半", 停下: false });
});
it("没有结果就收尾（中间一层把连接关了）：同样说", async () => {
  expect(await 跑("c:2", 问, [半], "end")).toMatchObject({ error: "网络断了，已写出的保留，可以重试", text: "写到一半", 停下: false });
});
it("一个字没写出来就断：不说「已写出的」；简报没有正文也不说", async () => {
  expect((await 跑("c:3", 问, [], "cut")).error).toBe("网络断了，可以重试");
  expect((await 跑("c:4", { mode: "brief", customerId: "c" }, [], "cut")).error).toBe("网络断了，可以重试");
});
it("人点了停：照旧「已取消」，左栏写已停下，字留着", async () => {
  expect(await 跑("c:5", 问, [半], "stop")).toMatchObject({ status: "error", error: "已取消", text: "写到一半", 停下: true });
});
it("结果已经收到、随后才断：算答完，不报断网", async () => {
  expect(await 跑("c:6", 问, [半, '{"type":"result","ok":true,"answer":{"text":"写到一半"}}'], "cut")).toMatchObject({ status: "done", answer: { text: "写到一半" } });
});
it("结果已经收到、收尾前一瞬点了停：答案留着，不写已停下", async () => {
  expect(await 跑("c:7", 问, [半, '{"type":"result","ok":true,"answer":{"text":"写到一半"}}'], "stop")).toMatchObject({ status: "done", answer: { text: "写到一半" } });
});
