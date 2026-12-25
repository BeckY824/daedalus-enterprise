/** T-1086：公海标无效归到「重复线索」，上级点通知进客户页，在类别小条上确认、再改类别。小条是真组件，点下去走真动作、真库；通知和页面数据也是真读法 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 读全局样式 } from "./css-read";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => mocks.user, requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", async (原) => ({ ...(await 原<object>()), llmEnabled: async () => false }));

import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 清能力缓存, 写能力开关, 载入能力开关 } from "@/lib/capability-store";
import { 能力表 } from "@/lib/capability-data";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 权限组织 } from "@/lib/enterprise/org";
import { 归原因 } from "@/lib/enterprise/reason-class-run";
import { 读公海类别 } from "@/lib/enterprise/reason-class-edit";
import { 标无效客户 } from "@/app/(app)/pool/actions";
import { 改原因类别, 确认重复线索 } from "@/app/(app)/reason-class-actions";

type 人 = { id: string; name: string; role: string };
let 总管: 人, 上级: 人, 销售: 人, browser: Browser, bundle: string;
const 当 = (u: 人) => { mocks.user = { ...mocks.user, id: u.id, name: u.name, role: u.role }; };
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { 当(u); return 以谁的身份(u.id, fn); };
async function 造人(email: string, role: string, bizRole: string, managerId: string | null = null): Promise<人> {
  const u = await raw.user.create({ data: { email, name: email, title: "", role, password: "x" } });
  await raw.entMember.create({ data: { userId: u.id, bizRole, managerId, line: bizRole === "director" ? null : "内贸" } });
  return { id: u.id, name: email, role };
}

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';
    import ReasonClass from '@/components/ReasonClass';
    const root = createRoot(document.getElementById('root'));
    window.__画 = async () => { const x = await window.__读(); root.render(x ? <ReasonClass key={JSON.stringify(x)} 现状={x} 锚="reason-class" /> : <i>无</i>); };
    window.__画();
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent", plugins: [{ name: "桩", setup(b) {
    const 桩 = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "s", pluginData: code }));
    桩(/^next\/navigation$/, "export const useRouter=()=>({refresh(){window.__画()}});");
    桩(/reason-class-actions$/, "export const 改原因类别=(...a)=>window.__改(...a);export const 确认重复线索=(...a)=>window.__确认(...a);");
    b.onLoad({ filter: /.*/, namespace: "s" }, (a) => ({ contents: a.pluginData, loader: "js" }));
  } }] })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(1_800_000_000_000);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache(); 清能力缓存(); 忘掉企业版范围();
  总管 = await 造人("dir@x", "ADMIN", "director");
  上级 = await 造人("mgr@x", "MANAGER", "sales_mgr", 总管.id);
  销售 = await 造人("sa@x", "SALES", "sales", 上级.id);
  await 写能力开关(能力表.原因填写, true); await 载入能力开关();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 清能力缓存(); 忘掉企业版范围(); });

describe("公海标无效的类别小条", () => {
  it("上级点通知进去，确认、再改类别都存上；没权限和切换视角没有按钮", async () => {
    const c = (await raw.customer.create({ data: { name: "客户甲", phone: "", salesOwnerId: 销售.id } })).id;
    await raw.customerPool.create({ data: { customerId: c, userId: 销售.id, reason: "手动" } });
    expect(await 以(上级, () => 标无效客户([c], "客户今年预算没批下来，明年再联系看看"))).toMatchObject({ ok: true, updated: 1 });
    await 归原因(null, { 判官: async () => "重复线索" });
    const 知 = await raw.entNotice.findFirstOrThrow({ where: { kind: "重复线索确认" } });
    expect(知.link).toBe(`/customers/${c}#reason-class`);

    const 读 = (u: 人, 只看 = false) => 以(u, async () => (await 读公海类别(u, await 权限组织(), c, 只看)) ?? null);
    for (const [u, 只看] of [[销售, false], [上级, false], [总管, true]] as const) expect(await 读(u, 只看)).toMatchObject({ 能改: false, 名单: [] });

    const page = await browser.newPage({ viewport: { width: 390, height: 700 } });
    page.setDefaultTimeout(5000);
    let 看的 = 总管;
    await page.exposeFunction("__读", () => 读(看的));
    await page.exposeFunction("__确认", (入: Parameters<typeof 确认重复线索>[0]) => 以(看的, () => 确认重复线索(入)));
    await page.exposeFunction("__改", (入: Parameters<typeof 改原因类别>[0], 类: string) => 以(看的, () => 改原因类别(入, 类)));
    // 通知页上点那条链接，落到的页面挂小条（上面垫高，滚得到才算落到小条）
    await page.route("http://kit.test/**", (r) => r.fulfill({ contentType: "text/html", body: r.request().url().endsWith("/notice")
      ? `<meta charset='utf-8'><a href='${知.link}'>去确认</a>`
      : "<meta charset='utf-8'><div style='height:1500px'></div><div id='root'></div><div style='height:1500px'></div>" }));
    await page.goto("http://kit.test/notice");
    await page.getByRole("link", { name: "去确认" }).click();
    await page.waitForURL(`http://kit.test/customers/${c}#reason-class`);
    await page.addStyleTag({ content: 读全局样式() });
    await page.addScriptTag({ content: bundle });

    const 行 = () => raw.entReasonClass.findFirstOrThrow({ where: { sourceId: `cust:${c}` } });
    await page.getByRole("button", { name: "确认是重复线索" }).click();
    await page.getByText("类别：重复线索").waitFor();
    expect(await 行()).toMatchObject({ status: "已归", category: "重复线索", editedById: 总管.id });
    await expect.poll(() => page.evaluate(() => { const r = document.getElementById("reason-class")!.getBoundingClientRect(); return r.top >= 0 && r.bottom <= window.innerHeight; })).toBe(true);
    await page.getByRole("combobox", { name: "改类别" }).click();
    const 项 = page.locator(".ant-select-item-option").first();
    const 改成 = (await 项.innerText()).trim();
    await 项.click();
    await page.getByText(`类别：${改成}`).waitFor();
    expect(改成).not.toBe("重复线索");
    expect(await 行()).toMatchObject({ status: "已归", category: 改成, by: "人" });

    看的 = 销售;
    await page.evaluate(() => (window as unknown as { __画: () => Promise<void> }).__画());
    await expect.poll(async () => [await page.getByRole("button", { name: "确认是重复线索" }).count(), await page.locator(".reason-class-pick").count()]).toEqual([0, 0]);
    expect(await page.getByText(`类别：${改成}`).count()).toBe(1);
    await page.close();
  });
  it("客户页接了小条", () => {
    const 页 = fs.readFileSync("src/app/(app)/customers/[id]/page.tsx", "utf8");
    expect(页).toContain("读公海类别(me, 组织, customer.id");
    expect(fs.readFileSync("src/app/(app)/customers/[id]/RecordView.tsx", "utf8")).toContain("{公海类别}");
  });
});
