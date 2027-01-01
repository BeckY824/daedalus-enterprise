/**
 * 跟进活跃点阵（T-1093）：最近 28 天每天一格 + 「本周 N 条，比上周同期多 / 少 M 条」。首页只算本人、复盘「沟通」页签跟着选的人。
 * 条数和复盘「沟通」页签同一份条件（review-tabs.ts 沟通条件拆）。钟是固定注入的。
 */
import path from "node:path";
import { build } from "esbuild";
import { chromium, type Browser } from "playwright";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const 现在是谁 = vi.hoisted(() => ({ id: "" }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<Record<string, unknown>>()), requireUser: async () => ({ id: 现在是谁.id, role: "SALES", name: 现在是谁.id }) }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { dayjs } from "@/lib/utils";
import { 算点阵, 周比话 } from "@/lib/project-core/follow-dots";
import { 复盘点阵of, 复盘沟通of } from "@/packs/board/lib/review-tabs-db";
import { 我的跟进点阵 } from "@/app/(app)/dashboard/dots-actions";
import { 读全局样式 } from "./css-read";

const 一天 = 86_400_000;
/** 固定的钟：某个周三北京时间 15:00（纪元第 21004 天是周一） */
const 钟 = dayjs(new Date(21006 * 一天 + 7 * 3_600_000));
const 前 = (n: number) => 钟.subtract(n, "day").toDate();
const 次 = (n: number, 天前: number) => Array.from({ length: n }, () => 前(天前));
const 叫 = (天前: number) => 钟.subtract(天前, "day").format("M 月 D 日");

describe("纯函数", () => {
  it("28 天每天一格，最后一格是今天；分 4 档；本周从周一起、上周只算到 7 天前的这一刻；更早的不算", () => {
    // 钟是周三：本周 = 0、1、2 天前；上周同期 = 7..9 天前（3 天前是上周日，不算；7 天前正好这一刻算，晚一秒不算）
    const d = 算点阵([...次(8, 0), ...次(1, 2), ...次(2, 3), ...次(4, 9), 钟.subtract(7, "day").toDate(), 钟.subtract(7, "day").add(1, "second").toDate(), ...次(6, 10), ...次(3, 27), ...次(5, 28)], 钟);
    expect(d.天).toHaveLength(28);
    expect(d.天[27]).toEqual({ 日: 叫(0), 条: 8, 档: 4 });
    expect(d.天[0]).toEqual({ 日: 叫(27), 条: 3, 档: 2 });
    expect([d.天[25].档, d.天[24].档, d.天[18].档, d.天[17].档, d.天[26].档]).toEqual([1, 1, 2, 3, 0]);
    expect([d.本周, d.上周同期]).toEqual([9, 5]);
  });

  it("条数少时 1 条就是最浅档，不因为当天最多就涂最深", () => {
    expect(算点阵(次(1, 0), 钟).天[27].档).toBe(1);
  });

  it("北京日界线：零点前一毫秒算昨天", () => {
    const 零点 = 钟.startOf("day").valueOf();
    const d = 算点阵([new Date(零点 - 1), new Date(零点)], 钟);
    expect([d.天[26].条, d.天[27].条]).toEqual([1, 1]);
  });

  it("一句话：多 / 少 / 一样", () => {
    expect(周比话(9, 6)).toBe("本周 9 条，比上周同期多 3 条");
    expect(周比话(1, 6)).toBe("本周 1 条，比上周同期少 5 条");
    expect(周比话(0, 0)).toBe("本周 0 条，和上周同期一样");
  });
});

describe("取数", () => {
  const 经理 = "fd_mgr", 小王 = "fd_wang", 外人 = "fd_out";
  const 项目: Record<string, string> = {}, 客户: Record<string, string> = {};
  async function 记(项目主: string, 记的人: string, 天前: number, 挂 = true, 更多: { deletedAt?: Date } = {}) {
    const f = await prisma.followUp.create({ data: { customerId: 客户[项目主], ownerId: 记的人, type: "CALL", title: "", content: "聊了", status: "已完成", occurredAt: 前(天前), ...更多 } });
    if (挂) await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: 项目[项目主], node: "潜客培育" } });
  }
  beforeEach(async () => {
    await resetDb();
    忘掉企业版范围();
    vi.stubEnv("CRM_ENTERPRISE", "1");
    let i = 0;
    for (const id of [经理, 小王, 外人]) {
      await prisma.user.create({ data: { id, name: id, role: "SALES", email: `${id}@t`, password: "x", title: "" } });
      客户[id] = (await prisma.customer.create({ data: { name: `${id}的客户`, phone: `1381200000${i++}`, salesOwnerId: id } })).id;
      项目[id] = (await prisma.project.create({ data: { name: `${id}的项目`, customerId: 客户[id], ownerId: id, creatorId: id } })).id;
    }
    await prisma.entMember.create({ data: { userId: 经理, bizRole: "sales_mgr" } });
    await prisma.entMember.create({ data: { userId: 小王, managerId: 经理, bizRole: "sales" } });
    await prisma.entMember.create({ data: { userId: 外人, bizRole: "sales" } });
    await 记(小王, 小王, 0);
    await 记(小王, 经理, 0); // 别人记在我项目上的：复盘那页算，这里也算
    await 记(小王, 小王, 5);
    await 记(小王, 小王, 0, false); // 没挂项目：复盘那页不算
    await 记(小王, 小王, 0, true, { deletedAt: 前(0) }); // 删了的不算
    await 记(经理, 经理, 1);
    await 记(外人, 外人, 0);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    忘掉企业版范围();
  });
  afterAll(() => prisma.$disconnect());

  it("和复盘「沟通」页签同一个数；按传进来的那一圈人", async () => {
    const d = await 以谁的身份(小王, () => 复盘点阵of([小王], 钟));
    expect([d.本周, d.上周同期, d.天[27].条, d.天[22].条]).toEqual([2, 0, 2, 1]);
    const 列 = await 以谁的身份(小王, () => 复盘沟通of([小王], { 段: "custom", 区间: { from: 钟.subtract(27, "day").format("YYYY-MM-DD"), to: 钟.format("YYYY-MM-DD") }, now: 钟 }));
    expect(d.天.reduce((s, x) => s + x.条, 0)).toBe(列.总数);
    expect((await 以谁的身份(经理, () => 复盘点阵of([经理, 小王], 钟))).本周).toBe(3);
    expect((await 复盘点阵of([], 钟)).本周).toBe(0);
  });

  it("首页那份只算本人：经理不带下属的", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: 钟.toDate() });
    try {
      现在是谁.id = 经理;
      expect((await 以谁的身份(经理, () => 我的跟进点阵()))?.本周).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("界面", () => {
  let browser: Browser; let js = "";
  beforeAll(async () => {
    const r = await build({ stdin: { contents: `
      import React from 'react';import {createRoot} from 'react-dom/client';
      import FollowDots, {LazyFollowDots} from '@/components/FollowDots';
      window.__画=(o)=>{
        const 取=()=>{window.__取=(window.__取||0)+1;return Promise.resolve(o.数)};
        createRoot(document.getElementById('root')).render(<main style={{padding:16}}>{o.懒?<><div style={{height:2000}}/><div style={{width:o.宽}}><LazyFollowDots 取={取}/></div></>:<div style={{width:o.宽}}><FollowDots 数={o.数}/></div>}</main>);
      };
    `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent" });
    js = r.outputFiles[0].text; browser = await chromium.launch();
  }, 120_000);
  afterAll(async () => { await browser?.close(); });

  const 数 = 算点阵([...次(3, 0), ...次(1, 3)], 钟);
  async function 开(o: object, width: number, 手机 = false) {
    const page = await browser.newPage({ viewport: { width, height: 800 }, hasTouch: 手机, isMobile: 手机 });
    page.setDefaultTimeout(5000);
    await page.setContent("<meta charset='utf-8'><meta name='viewport' content='width=device-width'><div id='root'></div>");
    await page.addStyleTag({ content: 读全局样式() });
    await page.addScriptTag({ content: js });
    await page.evaluate((x) => (window as unknown as { __画: (o: unknown) => void }).__画(x), o);
    return page;
  }
  const 量 = (page: Awaited<ReturnType<typeof 开>>) => page.evaluate(() => {
    const 格 = [...document.querySelectorAll(".fdots-cell")].map((e) => e.getBoundingClientRect());
    const 卡 = document.querySelector(".fdots")!.getBoundingClientRect();
    return { 格数: 格.length, 行数: new Set(格.map((r) => Math.round(r.top))).size, 格宽: Math.round(格[0].width), 格高: Math.round(格[0].height), 出: 格.some((r) => r.right > 卡.right + 0.5), 横滚: document.documentElement.scrollWidth > innerWidth, 色: [...new Set([...document.querySelectorAll(".fdots-cell > i")].map((e) => getComputedStyle(e).backgroundColor))].length };
  });

  it("1366 宽栏一行 28 格；悬停说「几月几日 · N 条」", async () => {
    const page = await 开({ 数, 宽: 1000 }, 1366);
    await page.locator(".fdots").waitFor();
    expect(await page.locator(".fdots").innerText()).toContain("本周 3 条，比上周同期多 3 条");
    const m = await 量(page);
    expect(m).toEqual({ 格数: 28, 行数: 1, 格宽: 16, 格高: 16, 出: false, 横滚: false, 色: 3 });
    await page.locator(".fdots-cell").last().hover();
    await page.getByRole("tooltip").filter({ hasText: `${叫(0)} · 3 条` }).waitFor();
    await page.close();
  });

  it("首页右栏那么窄：14 格一行、两行、不出框", async () => {
    const page = await 开({ 数, 宽: 210 }, 1366);
    await page.locator(".fdots").waitFor();
    const m = await 量(page);
    expect(m).toMatchObject({ 格数: 28, 行数: 2, 出: false, 横滚: false });
    expect(m.格宽).toBeGreaterThanOrEqual(10);
    expect(m.格宽).toBe(m.格高);
    await page.close();
  });

  it("390 手机：两行不横滚，点一下说当天几条", async () => {
    const page = await 开({ 数 }, 390, true);
    await page.locator(".fdots").waitFor();
    expect(await 量(page)).toMatchObject({ 行数: 2, 出: false, 横滚: false });
    await page.locator(".fdots-cell").nth(24).tap();
    await page.getByRole("tooltip").filter({ hasText: `${叫(3)} · 1 条` }).waitFor();
    await page.close();
  });

  it("首页进了视口才取", async () => {
    const page = await 开({ 数, 懒: true, 宽: 300 }, 1366);
    await page.locator(".fdots").waitFor({ state: "attached" });
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => (window as unknown as { __取?: number }).__取 ?? 0)).toBe(0);
    await page.locator(".fdots").scrollIntoViewIfNeeded();
    await page.locator(".fdots-cell").first().waitFor();
    expect(await page.evaluate(() => (window as unknown as { __取?: number }).__取)).toBe(1);
    await page.close();
  });
});
