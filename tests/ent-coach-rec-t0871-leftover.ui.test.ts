/**
 * T-0871 第 2 轮必改：没有教练主题的项目，录着时进了公海 —— 关掉面板、重开项目，「另存 / 丢掉」那一行要出得来。
 * 数据走真的 读项目详情（projects/[id]/load.ts，临时库），画的是真的 ProjectDetail（真 Chromium + 真 IndexedDB），中间不手写数据。
 * 另钉：别的角色打开同一项目看不到多出来的主题内容、数量、「发起点评」；本机没有留着的录音时，沟通卡身和不给这块数据时一字不差。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { build } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-ent-coach-rec-left-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
const 登录 = vi.hoisted(() => ({ user: null as Record<string, unknown> | null, 视图: false }));
const 假头 = vi.hoisted(() => () => ({
  cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }),
  headers: async () => new Headers(),
}));
vi.mock("next/headers", 假头);
vi.mock("next/headers.js", 假头);
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 登录.user, getCurrentUser: async () => 登录.user }));
vi.mock("@/lib/enterprise/view-as", async (原) => ({ ...(await 原<object>()), 正在切换视图: async () => 登录.视图 }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});
vi.mock("@/packs/feishu/lib/feishu-push", () => ({ 推通知们: async () => {} }));

import { defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { invalidateSettingsCache } from "@/lib/settings";
import { 录音点评开关键 } from "@/lib/enterprise/recording/rec-db";
import { 可选原因们 } from "@/lib/project/blocker";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { 读全局样式 } from "./css-read";

const 人 = { 老板: "lf_boss", 线总: "lf_line", 组长: "lf_mgr", 虚管: "lf_dot", 甲: "lf_a", 乙: "lf_b", 市场: "lf_mkt", 管理员: "lf_adm", 教练: "lf_coach", 组员: "lf_ops", 没角色: "lf_none" } as const;
type 谁 = keyof typeof 人;
const 谁们 = Object.keys(人) as 谁[];
/** 能对甲的项目发主题的（同 tests/ent-coach-topic.test.ts「谁能发」那张表）；进了公海谁都不能发 */
const 能发的: readonly 谁[] = ["老板", "线总", "组长", "虚管", "教练"];
const 账号 = (r: 谁) => (r === "教练" || r === "没角色" ? "ADMIN" : "SALES");
let 项目 = "";
/** 进公海的时刻：任意一个过去的整天，不跟真实今天走 */
const 定钟 = new Date(20_000 * 24 * 60 * 60 * 1000);

/** 引用了 User / Customer 的表（按库里的外键现查）先清掉，同 ent-coach-rec-housekeep.test.ts */
async function 清库() {
  await raw.$executeRawUnsafe("PRAGMA foreign_keys = OFF");
  try {
    const 表们 = (await raw.$queryRawUnsafe<{ name: string }[]>(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_prisma%' AND sql NOT LIKE 'CREATE VIRTUAL%'`)).map((x) => x.name);
    const 挂着的 = new Set<string>();
    for (const t of 表们) {
      const 键们 = await raw.$queryRawUnsafe<{ table: string }[]>(`SELECT "table" FROM pragma_foreign_key_list('${t.replace(/'/g, "''")}')`);
      if (键们.some((k) => k.table === "User" || k.table === "Customer" || k.table === "Project")) 挂着的.add(t);
    }
    for (const t of ["EntCoachReply", "EntCoachTopic", "Setting", "EntMember", ...挂着的, "Project", "Customer", "User"]) if (表们.includes(t)) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  } finally {
    await raw.$executeRawUnsafe("PRAGMA foreign_keys = ON");
  }
}
/** 改库前先退出登录：准备数据不挂在哪个角色名下 */
const 退出 = () => { 登录.user = null; 忘掉企业版范围(); };
const 进公海 = () => (退出(), raw.project.update({ where: { id: 项目 }, data: { pooledAt: 定钟, ownerId: "" } }));
const 加主题 = () => (退出(), raw.entCoachTopic.create({ data: { projectId: 项目, authorId: 人.教练, title: "只给该看的人", body: "点评内容", node: "线索验证", status: "待回复" } }));
/** 这个人打开项目详情页拿到的（不是「有」= 页面打不开 / 转走） */
const 打开 = async (r: 谁) => {
  登录.user = { id: 人[r], name: r, email: `${人[r]}@x.com`, role: 账号(r), title: "", avatar: null };
  忘掉企业版范围();
  const x = await 以谁的身份(人[r], () => 读项目详情(登录.user as never, 项目));
  return x.种 === "有" ? x.props : null;
};

let browser: Browser, bundle = "";
beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  process.env.CRM_DATA_DIR = 临时.dir;
  delete process.env.DESKTOP_LOCAL;
  // 动作文件（"use server"）由 tests/setup-ui-server-actions.ts 自动换成空跑桩
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';
    import ProjectDetail from '@/app/(app)/projects/[id]/ProjectDetail';import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import {建浏览器片存储} from '@/components/CoachRecorder/chunk-store';
    window.__库=建浏览器片存储();
    const root=createRoot(document.getElementById('root'));let n=0;
    window.__画=(props)=>root.render(<ConfigProvider><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><ProjectDetail key={++n} {...props}/></BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent",
  plugins: [{ name: "next-stubs", setup(b) {
    b.onResolve({ filter: /^next\/(navigation|link)$/ }, (a) => ({ path: a.path, namespace: "fixture" }));
    b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ loader: "jsx", resolveDir: process.cwd(), contents: a.path === "next/link"
      ? "export default function L({prefetch,...p}){return <a {...p}/>}"
      : "const r={refresh(){},push(){},replace(){},prefetch(){}};export const useRouter=()=>r;export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();" }));
  } }] })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
beforeEach(async () => {
  退出();
  await 清库();
  登录.视图 = false;
  for (const r of 谁们) await raw.user.create({ data: { id: 人[r], email: `${人[r]}@x.com`, name: r, password: "x", role: 账号(r), active: true } });
  await raw.entMember.createMany({ data: [
    { userId: 人.老板, bizRole: "director" }, { userId: 人.线总, bizRole: "director", line: "外贸" }, { userId: 人.组长, bizRole: "sales_mgr" }, { userId: 人.虚管, bizRole: "sales_mgr" },
    { userId: 人.甲, bizRole: "sales", line: "外贸", managerId: 人.组长, dottedManagerId: 人.虚管 }, { userId: 人.乙, bizRole: "sales", line: "外贸" },
    { userId: 人.市场, bizRole: "marketing_mgr" }, { userId: 人.管理员, bizRole: "admin" }, { userId: 人.教练, bizRole: "coach" }, { userId: 人.组员, bizRole: "project_ops" },
  ] });
  const 客户 = (await raw.customer.create({ data: { name: "甲的客户", phone: "", salesOwnerId: 人.甲, bizLine: "外贸" } })).id;
  项目 = (await raw.project.create({ data: { name: "甲的项目", customerId: 客户, ownerId: 人.甲, creatorId: 人.甲, bizLine: "外贸", phase: "线索", node: "线索验证" } })).id;
  await raw.projectMember.create({ data: { projectId: 项目, userId: 人.组员, inviteStatus: "JOINED" } });
  await raw.setting.createMany({ data: [{ key: 规则.按组织看客户.key, value: "true" }, { key: 录音点评开关键, value: "true" }] });
  invalidateSettingsCache();
  await 可选原因们(); // 阻碍原因字典第一次读会落库：先备好，免得第一个打开的是只读的教练
});
afterAll(async () => {
  await browser?.close();
  delete process.env.CRM_ENTERPRISE;
  delete process.env.CRM_DATA_DIR;
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

async function 开页(): Promise<{ page: Page; 错们: string[] }> {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(8000);
  const 错们: string[] = [];
  page.on("pageerror", (e) => 错们.push(e.message));
  await page.route("http://left.test/**", (r) => (new URL(r.request().url()).pathname.startsWith("/api/")
    ? r.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ error: "找不到这条录音" }) })
    : r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" })));
  await page.goto("http://left.test");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: bundle });
  return { page, 错们 };
}
const 画 = async (page: Page, props: unknown) => {
  await page.evaluate((p) => (window as unknown as { __画: (x: unknown) => void }).__画(p), props);
  await page.locator("#project-follow-body").waitFor();
  await page.waitForTimeout(200); // 本机那一段是挂上以后异步读的
};
const 留一段 = (page: Page) => page.evaluate(async ([账号, 项目]) => {
  const 库 = (window as unknown as { __库: { 存: (k: object, d: Blob) => Promise<void> } }).__库;
  for (const 片 of [0, 1]) await 库.存({ 账号, 录音: "crec1", 段: 1, 片, 项目, 存入于: 1, 待另存: true }, new Blob([new Uint8Array(40)]));
}, [人.教练, 项目]);

describe("读项目详情 交给页面的教练主题", () => {
  it("进公海、没有主题：仍带登录人编号，不能发、没有主题", async () => {
    await 进公海();
    const p = await 打开("教练");
    expect(p).not.toBeNull();
    expect(p!.教练主题).toMatchObject({ 我: 人.教练, 们: [], 能发: false, 待回复数: 0 });
    expect(p!.教练主题?.录音).toBeUndefined();
  });

  it("切换视图时不带编号，没有主题就照旧整块不给", async () => {
    await 进公海();
    登录.视图 = true;
    expect((await 打开("教练"))!.教练主题).toBeNull();
  });

  for (const 公海 of [false, true]) it(`各角色${公海 ? "（进了公海）" : "（在甲手上）"}：能不能发、看不看得到主题和原来一样，编号只给本人自己的`, async () => {
    if (公海) await 进公海();
    const 开得了: 谁[] = [];
    for (const r of 谁们) {
      const t = (await 打开(r))?.教练主题;
      if (t === undefined) continue;
      开得了.push(r);
      expect(t, r).toMatchObject({ 我: 人[r], 们: [], 待回复数: 0, 能发: !公海 && 能发的.includes(r) });
    }
    expect(开得了).toEqual(公海 ? 谁们 : 谁们.filter((r) => !["乙", "市场", "没角色"].includes(r)));
    await 加主题();
    const 看到: 谁[] = [];
    for (const r of 开得了) {
      const t = (await 打开(r))!.教练主题!;
      if (t.们.length) { 看到.push(r); continue; }
      expect(JSON.stringify(t), r).not.toContain("只给该看的人");
      expect(t, r).toMatchObject({ 待回复数: 0, 能发: false, 填写人: null, 负责人: null });
    }
    expect(看到).toEqual(公海 ? ["老板", "管理员", "教练"] : ["老板", "线总", "组长", "虚管", "甲", "管理员", "教练"]);
  });
});

it("页面：没有主题、进了公海，本机留着一段 → 那一行出来、「另存」存下整段、「丢掉」确认后没了；换个人打开没有", async () => {
  await 进公海();
  const [教练看, 乙看] = [await 打开("教练"), await 打开("乙")];
  const { page, 错们 } = await 开页();
  try {
    await 留一段(page);
    await 画(page, 乙看);
    expect(await page.getByTestId("crec-leftover").count()).toBe(0);
    await 画(page, 教练看);
    await page.getByTestId("crec-leftover").waitFor();
    expect(await page.getByTestId("coach-topic-new").count()).toBe(0);
    expect(await page.getByTestId("coach-topics").count()).toBe(0);
    const [下] = await Promise.all([page.waitForEvent("download"), page.getByTestId("crec-leftover-save").click()]);
    expect(fs.statSync(await 下.path()).size).toBe(80);
    await page.getByTestId("crec-leftover-drop").click();
    await page.getByTestId("crec-leftover-drop-ok").click();
    await expect.poll(() => page.getByTestId("crec-leftover").count()).toBe(0);
    expect(错们).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("页面：本机没有留着的录音，各角色的沟通卡身和不给这块数据时一字不差，不多空卡、不多按钮", async () => {
  const { page, 错们 } = await 开页();
  try {
    for (const 公海 of [false, true]) {
      if (公海) await 进公海();
      for (const r of 谁们) {
        const p = await 打开(r);
        if (!p) continue;
        const 身 = () => page.locator("#project-follow-body").innerHTML();
        await 画(page, p);
        const 现 = await 身();
        expect(await page.getByTestId("coach-topic-new").count(), r).toBe(!公海 && 能发的.includes(r) ? 1 : 0);
        await 画(page, { ...p, 教练主题: null });
        expect(现, r).toBe(await 身());
      }
    }
    expect(错们).toEqual([]);
  } finally { await page.close(); }
}, 90_000);
