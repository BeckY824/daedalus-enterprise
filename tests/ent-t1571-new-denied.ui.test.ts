/** T-1571：办不了的人打开 /customers?new=1、?import=paste，不开框、顶上说一句（服务端原话）；参数抹掉，刷新不再出 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { build } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 读全局样式 } from "./css-read";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/headers", async (原) => ({ ...(await 原<object>()), cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); }, redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/app/(app)/customers/CustomersView", () => ({ default: () => null }));
vi.mock("@/app/(app)/customers/HandoverPending", () => ({ default: () => null }));
vi.mock("@/app/(app)/customers/HandoverPendingLazy", () => ({ default: () => null }));
vi.mock("@/app/(app)/projects/ProjectsView", () => ({ default: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 新建限角色开关key, 只看某人键 } from "@/lib/enterprise/org-core";
import { 没业务角色不能新建话, 角色不能新建话, 只看某人要改话, 只读角色话, 教练只读话 } from "@/lib/enterprise/permissions";
import { 不能导入导出 } from "@/lib/enterprise/import-perm";
import CustomersPage from "@/app/(app)/customers/page";

type 人 = typeof mocks.user;
const 造人 = async (key: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: key, email: `${key}@x`, role: "SALES", title: "", avatar: null };
};

/** 页面元素树里找交给 CustomersView 的那一份 props */
function 视图props(el: unknown): Record<string, unknown> | null {
  if (Array.isArray(el)) return el.map(视图props).find(Boolean) ?? null;
  const p = (el as { props?: Record<string, unknown> } | null)?.props;
  if (!p) return null;
  return "直接新建" in p ? p : 视图props(p.children);
}
async function 打开(谁: 人, sp: Record<string, string>) {
  mocks.user = { ...谁 };
  const el = await 以谁的身份(谁.id, () => (CustomersPage as (a: never) => Promise<unknown>)({ searchParams: Promise.resolve(sp) } as never));
  const p = 视图props(el)!;
  const 条 = (p.交接条 as { props: { children: { props: { 话: string | null } }[] } }).props.children[0];
  return { 直接新建: p.直接新建, 直接粘贴: p.直接粘贴, 话: 条.props.话 };
}

const 人们 = {} as Record<"销售" | "市场管理" | "只读管理员" | "纯教练" | "看某人" | "没角色", 人>;
beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await setSetting("enterprise.rule.org_scope", true);
  人们.销售 = await 造人("xs", "sales");
  人们.市场管理 = await 造人("scgl", "marketing_mgr");
  人们.只读管理员 = await 造人("gly", "admin");
  人们.纯教练 = await 造人("jl", "coach");
  人们.看某人 = await 造人("kmr", "sales");
  人们.没角色 = await 造人("mjs", "sales");
  await prisma.entMember.delete({ where: { userId: 人们.没角色.id } });
  await setSetting(只看某人键, { [人们.看某人.id]: 人们.销售.id });
  忘掉企业版范围();
});
afterAll(async () => { vi.unstubAllEnvs(); invalidateSettingsCache(); await prisma.$disconnect(); });

describe("?new=1 / ?import=paste 进来", () => {
  it.each([false, true])("限角色开关 %s：能录的照旧弹，不能录的有话", async (开) => {
    await setSetting(新建限角色开关key, 开);
    忘掉企业版范围();
    const 要 = { 销售: null, 市场管理: 开 ? 角色不能新建话 : null, 只读管理员: 只读角色话, 纯教练: 教练只读话, 看某人: 只看某人要改话, 没角色: 没业务角色不能新建话 };
    for (const [名, 话] of Object.entries(要)) {
      const r = await 打开(人们[名 as keyof typeof 人们], { new: "1" });
      expect({ 名, 话: r.话, 直接新建: r.直接新建 }).toEqual({ 名, 话, 直接新建: !话 });
    }
  });
  it("粘贴导入被拦也说一句；不带参数什么都不说", async () => {
    expect(await 打开(人们.销售, { import: "paste" })).toMatchObject({ 话: 不能导入导出, 直接粘贴: false });
    expect((await 打开(人们.看某人, { import: "paste" })).话).toBe(不能导入导出);
    expect((await 打开(人们.只读管理员, {})).话).toBeNull();
  });
});

describe("那一句话在浏览器里", () => {
  let browser: Browser, js: string;
  beforeAll(async () => {
    const r = await build({
      stdin: { contents: `import {createRoot} from 'react-dom/client';import D from '@/app/(app)/customers/DeniedNote';
        const q=new URLSearchParams(location.search);const r=createRoot(document.getElementById('root'));window.画=()=>r.render(<D 话={q.has('new')?${JSON.stringify(角色不能新建话)}:null}/>);window.画();`, loader: "tsx", resolveDir: process.cwd() },
      bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' },
      // 替身照 Next 的样：地址变了只叫醒订着地址的组件，不重传 props
      plugins: [{ name: "nav", setup(b) {
        b.onResolve({ filter: /^next\/navigation$/ }, () => ({ path: "nav", namespace: "stub" }));
        b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ resolveDir: process.cwd(), contents: `import {useSyncExternalStore} from 'react';const 们=new Set();window.去=(u)=>{history.pushState(null,'',u);们.forEach((f)=>f());};export const useSearchParams=()=>useSyncExternalStore((f)=>{们.add(f);return()=>们.delete(f);},()=>location.search);` }));
      } }],
    });
    js = r.outputFiles[0].text;
    browser = await chromium.launch();
  }, 120_000);
  afterAll(async () => { await browser?.close(); });

  it("390 宽看得全；参数抹掉、别的参数留着；刷新不再出；「知道了」收掉", async () => {
    const page = await browser.newPage({ viewport: { width: 390, height: 700 } });
    await page.route("http://t.test/**", (r) => r.fulfill({ contentType: "text/html; charset=utf-8", body: `<!doctype html><meta charset="utf-8"><style>${读全局样式()}</style><div id="root"></div><script>${js.replace(/<\/script/g, "<\\/script")}</script>` }));
    await page.goto("http://t.test/customers?new=1&scope=mine");
    const 条 = page.getByRole("status");
    expect(await 条.textContent()).toContain(角色不能新建话);
    expect(new URL(page.url()).search).toBe("?scope=mine");
    expect(await 条.evaluate((e) => e.scrollWidth <= e.clientWidth && e.getBoundingClientRect().right <= 390)).toBe(true);
    await page.reload();
    expect(await 条.count()).toBe(0);
    await page.goto("http://t.test/customers?new=1");
    await page.getByRole("button", { name: "知道了" }).click();
    expect(await 条.count()).toBe(0);
    // 收掉以后：数据刷新（话还在、地址上没参数）不出；同页再点一次「新建」要再出
    await page.evaluate(() => (window as unknown as { 画: () => void }).画());
    await page.waitForTimeout(100);
    expect(await 条.count()).toBe(0);
    await page.evaluate(() => (window as unknown as { 去: (u: string) => void }).去("/customers?new=1&scope=mine"));
    expect(await 条.textContent()).toContain(角色不能新建话);
    expect(new URL(page.url()).search).toBe("?scope=mine");
    await page.close();
  });
});
