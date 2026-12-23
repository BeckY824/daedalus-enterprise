/**
 * T-0882：确认结算的弹框写的「提成会怎样」要和点了确认之后的结果一样。
 * 走真的：读项目详情 出结算格 → 真的 ProjectSettle 画弹框 → 真的 确认结算 落库，三处对一遍。人、费用、数都是编的；时间用注入的固定时钟。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); }, redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), getCurrentUser: async () => mocks.user, requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/app/(app)/projects/[id]/ProjectDetail", () => ({ default: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 确认结算 } from "@/lib/project/settle-write";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import type { 公式, 公式项id } from "@/lib/project/commission-formula";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 财务: 人, 销管: 人, 甲: 人, pid = "", 密费 = "";
let browser: Browser, 包 = "";
const 时 = (分: number) => new Date(1_700_013_600_000 + 分 * 60_000); // 固定基准毫秒，不代表哪一天
const 造人 = async (key: string, name: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };
const 写 = async (key: string, v: unknown) => {
  const value = JSON.stringify(v);
  await prisma.setting.upsert({ where: { key }, update: { value }, create: { key, value } });
  invalidateSettingsCache();
};
const 选公式 = async (...行: [number, ...string[]][]) => {
  const f: 公式 = { 行: 行.map(([比例, ...们]) => ({ 比例, 项们: 们.map((x) => (x.startsWith("-") ? { 项: x.slice(1) as 公式项id, 号: "-" as const } : { 项: x as 公式项id, 号: "+" as const })) })), 下限: null, 上限: null };
  await 写("entCommissionRatesByUser", { [甲.id]: { 口径: "公式" } });
  await 写("entCommissionFormulaByUser", { [甲.id]: { 版本: 1, ...f } });
};
const 改项 = (data: Record<string, unknown>) => prisma.project.update({ where: { id: pid }, data });
const 没底价 = () => prisma.entCommission.deleteMany({ where: { projectId: pid } });

const 桩: Plugin = { name: "t0882", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){}});");
  stub(/^\.\.\/actions$/, "const f=async()=>({ok:true});export const 填项目结算=f,确认项目结算=f,撤销项目结算确认=f,改项目已开票金额=f,补填项目底价=f;");
  stub(/^\.\.\/commission-actions$/, "export const 存项目底价=async()=>({ok:true});");
  stub(/^\.\/ProjectInvoiceCard$/, "export const 已开票只读格=()=>null;");
  stub(/^\.\/ProjectFillRequired$/, "export const 定位到模块=()=>{};");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import ProjectSettle from '@/app/(app)/projects/[id]/ProjectSettle';
    window.__画=(结算)=>createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><div style={{padding:12}}><ProjectSettle projectId='p1' 结算={结算}/></div></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [桩], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); await prisma.$disconnect(); });

const 原财务 = [...开票列表财务];
beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache(); 清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  财务 = await 造人("fin", "测试财务", "SALES", "admin");
  销管 = await 造人("mgr", "测试销管", "SALES", "sales_mgr");
  甲 = await 造人("s1", "测试甲", "SALES", "sales");
  await prisma.entMember.update({ where: { userId: 甲.id }, data: { managerId: 销管.id } });
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  const 客户 = await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 甲.id } });
  // 合同金额和结算金额故意不同：预告要按确认之后的结算金额算
  pid = (await prisma.project.create({ data: { name: "编造订单一", customerId: 客户.id, ownerId: 甲.id, creatorId: 甲.id, phase: "订单", node: "生产备货", amount: 100000, currency: "CNY", contractAmount: 90000, contractCurrency: "CNY", brokerFee: 5000, otherFee: 0, settleAmount: 100000, settleCurrency: "CNY", settleStatus: "待确认" } })).id;
  await prisma.entCommission.create({ data: { projectId: pid, basePrice: 70000, basePriceCurrency: "CNY", updatedById: 甲.id } });
  密费 = (await prisma.entCustomFeeField.create({ data: { name: "编造密费", fillRoles: "[\"director\"]", viewRoles: "[\"director\"]" } })).id;
  await 写能力开关("finance-mgmt", true);
  await 写能力开关("settle-pick", true);
  invalidateSettingsCache(); 忘掉企业版范围();
  await 以(甲, () => 读项目详情(mocks.user as never, pid)); // 第一次读会补写字典，只读角色写不了
});
afterEach(() => {
  开票列表财务.clear(); for (const id of 原财务) 开票列表财务.add(id);
  vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存();
});

const 格of = async (u: 人) => {
  const 载 = await 以(u, () => 读项目详情(mocks.user as never, pid));
  if (载.种 !== "有") throw new Error(`读不到详情：${载.种}`);
  return 载.props.p.结算!;
};
/** 电脑、手机各画一遍弹框，回里面的字；弹框不出屏、「确认」点得到 */
const 弹框字 = async (u: 人): Promise<string> => {
  const 格 = await 格of(u), 字们: string[] = [];
  for (const [宽, 高] of [[1280, 800], [390, 844]]) {
    const page = await browser.newPage({ viewport: { width: 宽, height: 高 } }); page.setDefaultTimeout(8000);
    try {
      await page.route("http://t0882.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><meta charset='utf-8'><meta name='viewport' content='width=device-width'><div id='root'></div>" }));
      await page.goto("http://t0882.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 包 });
      await page.evaluate((v) => (window as unknown as { __画: (x: unknown) => void }).__画(v), JSON.parse(JSON.stringify(格)));
      await page.getByTestId("proj-settle-confirm").click();
      await page.getByTestId("proj-settle-confirm-tip").waitFor();
      await page.locator(".ant-popconfirm .ant-btn-primary").click({ trial: true }); // 等动画停
      const 位 = (await page.locator(".ant-popconfirm").boundingBox())!;
      expect(位.x, `${宽} 左`).toBeGreaterThanOrEqual(0);
      expect(位.x + 位.width, `${宽} 右`).toBeLessThanOrEqual(宽);
      字们.push(await page.getByTestId("proj-settle-confirm-tip").innerText());
    } finally { await page.close(); }
  }
  expect(字们[1], "手机和电脑同一句").toBe(字们[0]);
  return 字们[0];
};
const 点确认 = async (u: 人) => {
  const g = await 格of(u);
  const r = await 以(u, () => 确认结算(u, pid, { 结算金额: g.金额!, 币种: g.币种!, 底价: g.底价?.值 ?? null, 底价币种: g.底价?.币种 ?? null }, 时(1)));
  if (!r.ok) throw new Error(r.error);
  const c = await prisma.entCommission.findUnique({ where: { projectId: pid } });
  expect(!!c?.fixedAt, "库里和返回一致").toBe(r.固定了提成);
  return { 固定: r.固定了提成, 合计: c?.fixedTotal ?? null, 因: r.没固定原因 };
};
const 固定头 = "确认后提成当场固定", 不固定头 = "确认后提成先不固定：";

it("甲1 公式不用底价：没填底价也写当场固定、改公式不影响；确认后真的固定，再改公式数不变", async () => {
  await 没底价(); await 选公式([10, "结算金额"]);
  const 说 = await 弹框字(财务);
  expect(说).toContain("确认后提成当场固定（不用结算底价），之后改提成公式不影响它");
  expect(说).not.toContain("不固定");
  expect(await 点确认(财务)).toEqual({ 固定: true, 合计: 10000, 因: undefined });
  await 选公式([20, "结算金额"]);
  expect((await prisma.entCommission.findUniqueOrThrow({ where: { projectId: pid } })).fixedTotal).toBe(10000);
});
it("甲2 公式不用底价、底价币种和结算币种不同：照样固定，不写币种不同", async () => {
  await prisma.entCommission.updateMany({ data: { basePriceCurrency: "USD" } }); await 选公式([10, "结算金额"]);
  const 说 = await 弹框字(财务);
  expect(说).toContain(固定头); expect(说).not.toContain("币种不同");
  expect(await 点确认(财务)).toMatchObject({ 固定: true });
});
it("乙 公式用了底价没填：写先不固定、缺底价，和确认后的提示同一句", async () => {
  await 没底价(); await 选公式([30, "结算金额", "-底价"]);
  const 说 = await 弹框字(财务), r = await 点确认(财务);
  expect(r.固定).toBe(false);
  expect(r.因).toMatch(/底价/);
  expect(说).toContain(不固定头 + r.因); expect(说).not.toContain(固定头);
});
it("丙1 按结算金额、没填底价：写当场固定、改比例不影响；确认后真的固定", async () => {
  await 没底价(); await 写("entCommissionRatesByUser", { [甲.id]: { 口径: "结算金额", 结算金额比例: 5 } });
  const 说 = await 弹框字(财务);
  expect(说).toContain("确认后提成当场固定（不用结算底价），之后改提成比例不影响它");
  expect(await 点确认(财务)).toMatchObject({ 固定: true, 合计: 5000 });
});
it("丙2 按结算金额、比例没配：写先不固定、缺比例", async () => {
  await 写("entCommissionRatesByUser", { [甲.id]: { 口径: "结算金额" } });
  const 说 = await 弹框字(财务), r = await 点确认(财务);
  expect(r).toMatchObject({ 固定: false, 因: expect.stringContaining("比例还没配") });
  expect(说).toContain(不固定头 + r.因);
});
it("丁1 两段算法没底价：写先不固定、缺底价", async () => {
  await 没底价();
  const 说 = await 弹框字(财务), r = await 点确认(财务);
  expect(r).toMatchObject({ 固定: false, 因: "底价还没填，补上底价那一刻会自动固定提成" });
  expect(说).toContain(不固定头 + r.因);
});
it("丁2 两段算法有底价：写当场固定；底价币种不同：写先不固定、按结算币种重填", async () => {
  const 说 = await 弹框字(财务);
  expect(说).toContain("确认后提成当场固定，之后改提成比例不影响它");
  await prisma.entCommission.updateMany({ data: { basePriceCurrency: "USD" } });
  const 说2 = await 弹框字(财务), r = await 点确认(财务);
  expect(r.固定).toBe(false);
  expect(说2).toContain(不固定头 + r.因); expect(r.因).toContain("币种对不上");
});
it("戊1 只有费用没填：确认会按 0 固定，弹框写明哪项按 0 算；确认后真的按 0 固定", async () => {
  await 改项({ brokerFee: null }); await 选公式([10, "结算金额", "-居间费"]);
  const 说 = await 弹框字(财务);
  expect(说).toContain(固定头); expect(说).toContain("居间费没填，按 0 算，要算进去请先填好再确认");
  expect(await 点确认(财务)).toMatchObject({ 固定: true, 合计: 10000 });
});
it("戊2 费用和合同金额都没填：写先不固定、两样都点名", async () => {
  await 改项({ brokerFee: null, contractAmount: null }); await 选公式([10, "合同金额", "-居间费"]);
  const 说 = await 弹框字(管), r = await 点确认(管);
  expect(r.固定).toBe(false);
  expect(r.因).toMatch(/合同金额没填.*居间费没填/);
  expect(说).toContain(不固定头 + r.因);
});
it("己 财务看不到的费用：会固定、不固定两种都不点名，也不说还有别的项；系统管理员看得到就点名", async () => {
  await 改项({ brokerFee: null }); await 选公式([10, "合同金额", "-居间费", `-费用:${密费}`]);
  const 财 = await 弹框字(财务);
  expect(财).toContain("；居间费没填，按 0 算"); expect(财).not.toContain("密费");
  expect(await 弹框字(管)).toContain("居间费、编造密费没填，按 0 算");
  await 改项({ contractAmount: null });
  const 财2 = await 弹框字(财务);
  expect(财2).toContain(不固定头); expect(财2).not.toMatch(/密费|结算已确认/);
  expect(JSON.stringify(await 格of(财务)), "网页源数据里也没有").not.toMatch(/"话":"[^"]*密费/);
  expect((await 点确认(财务)).固定).toBe(false);
});
it("庚 不能确认的人（负责人、销售管理）数据里没有这一句，藏底价开着也一样；已确认的单不带", async () => {
  await 选公式([30, "结算金额", "-底价"]);
  for (const 藏 of [undefined, true]) {
    await 写能力开关("settle-base-off", 藏);
    for (const u of [甲, 销管]) expect((await 格of(u)).确认后提成, u.name).toBeUndefined();
    expect((await 格of(财务)).确认后提成).toEqual({ 会固定: true, 话: "确认后提成当场固定，之后改提成公式不影响它" });
  }
  await 点确认(财务);
  expect((await 格of(财务)).确认后提成).toBeUndefined();
});
