/**
 * T-0882：确认结算的弹框写的「提成会怎样」要和点了确认之后的结果一样。
 * 旧页那几条：打开页面之后别人改了费用、公式、比例、口径，点确认要拒，不能照新数固定而人看的是旧话。
 * 走真的：读项目详情 出结算格 → 真的 ProjectSettle 画弹框 → 真的 确认结算 落库，三处对一遍。人、费用、数都是编的；时间用注入的固定时钟。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";

const mocks = vi.hoisted(() => ({ 预告坏: false, user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); }, redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), getCurrentUser: async () => mocks.user, requireUser: async () => mocks.user }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/packs/finance/lib/order-fx-db", async (原) => {
  const 真 = await 原<typeof import("@/packs/finance/lib/order-fx-db")>();
  return { ...真, 确认汇率门: (...a: Parameters<typeof 真.确认汇率门>) => { if (mocks.预告坏) throw new Error("编造的读库出错"); return 真.确认汇率门(...a); } };
});
vi.mock("@/app/(app)/projects/[id]/ProjectDetail", () => ({ default: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/biz-core/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 可标已开票键 } from "@/lib/biz-core/org";
import { 开票列表财务 } from "@/lib/biz-core/permissions";
import { 确认结算 } from "@/packs/finance/lib/settle-write";
import { 确认项目结算 } from "@/actions/project-settle-actions";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import type { 公式, 公式项id } from "@/packs/finance/lib/commission-formula";
import { 补全动作桩 } from "./helpers/action-stubs";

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
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){window.__刷新=(window.__刷新||0)+1},push(){}});");
  stub(/(^|\/)project-settle-actions$/, 补全动作桩("src/actions/project-settle-actions.ts", "export const 确认项目结算=async(...a)=>{(window.__确认||=[]).push(a);return window.__确认回??{ok:true}};"));
  stub(/board-fill-action$|\/project-actions$|project-followup-actions$|^\.\.\/actions$|^@\/app\/\(app\)\/projects\/actions$/, "const f=async()=>({ok:true});export const 补填项目底价=f;export const 项目沟通须知=async()=>({ok:false});");
  stub(/^\.\.\/commission-actions$|^@\/packs\/finance\/ui\/projects\/commission-actions$/, "export const 存项目底价=async()=>({ok:true});");
  stub(/^\.\/ProjectInvoiceCard$|^@\/packs\/finance\/ui\/projects\/id\/ProjectInvoiceCard$/, "export const 已开票只读格=()=>null;");
  stub(/^\.\/ProjectFillRequired$|^@\/app\/\(app\)\/projects\/\[id\]\/ProjectFillRequired$|^@\/components\/project\/locate-block$/, "export const 定位到模块=()=>{};");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import ProjectSettle from '@/packs/finance/ui/projects/id/ProjectSettle';
    window.__画=(结算)=>createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><div style={{padding:12}}><ProjectSettle projectId='p1' 结算={结算}/></div></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [桩], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); await prisma.$disconnect(); });

const 原财务 = [...开票列表财务];
beforeEach(async () => {
  mocks.预告坏 = false;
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
type 格 = Awaited<ReturnType<typeof 格of>>;
const 开页 = async (格: 格, 宽: number, 高: number) => {
  const page = await browser.newPage({ viewport: { width: 宽, height: 高 } }); page.setDefaultTimeout(8000);
  await page.route("http://t0882.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><meta charset='utf-8'><meta name='viewport' content='width=device-width'><div id='root'></div>" }));
  await page.goto("http://t0882.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 包 });
  await page.evaluate((v) => (window as unknown as { __画: (x: unknown) => void }).__画(v), JSON.parse(JSON.stringify(格)));
  return page;
};
/** 电脑、手机各画一遍弹框，回里面的字；弹框不出屏、「确认」点得到 */
const 弹框字 = async (u: 人): Promise<string> => {
  const 格 = await 格of(u), 字们: string[] = [];
  for (const [宽, 高] of [[1280, 800], [390, 844]]) {
    const page = await 开页(格, 宽, 高);
    try {
      await page.getByTestId("proj-settle-confirm").click();
      await page.getByTestId("proj-settle-confirm-tip").waitFor();
      await page.locator(".csq .csq-foot .ant-btn-primary").click({ trial: true }); // 等动画停
      const 位 = (await page.locator(".csq .ant-modal-container").boundingBox())!;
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
    expect((await 格of(财务)).确认后提成).toEqual({ 会固定: true, 话: "确认后提成当场固定，之后改提成公式不影响它", 核对码: expect.any(String) });
  }
  await 点确认(财务);
  expect((await 格of(财务)).确认后提成).toBeUndefined();
});

// ---------------------------------------------------------------- 打开页面之后别人改过
const 拒话 = "这一单的费用或提成设置刚被改过，请看一眼再确认";
/** 和 ProjectSettle 的「确认」交回的一样：全取自打开时那份页面数据（下面有一条在真界面上核交回的就是这几样） */
const 页面点确认 = (u: 人, g: 格, 换: { 核对码?: string } = {}) => 以(u, () => 确认项目结算(pid, { 结算金额: g.金额!, 币种: g.币种!, 底价: g.底价?.值 ?? null, 底价币种: g.底价?.币种 ?? null, 核对码: g.确认后提成?.核对码, ...换 } as Parameters<typeof 确认项目结算>[1]));
const 还没确认 = async () => {
  expect((await prisma.project.findUniqueOrThrow({ where: { id: pid } })).settleStatus).toBe("待确认");
  expect((await prisma.entCommission.findUnique({ where: { projectId: pid } }))?.fixedAt ?? null).toBeNull();
};
const 合计 = async () => (await prisma.entCommission.findUnique({ where: { projectId: pid } }))?.fixedTotal ?? null;
const 按结算 = (比例?: number) => 写("entCommissionRatesByUser", { [甲.id]: { 口径: "结算金额", ...(比例 == null ? {} : { 结算金额比例: 比例 }) } });
const 按底价 = (底价比例: number) => 写("entCommissionRatesByUser", { [甲.id]: { 底价比例, 溢价比例: 30 } });

it.each<[string, () => Promise<unknown>, () => Promise<unknown>, "话变" | "话没变", number]>([
  ["居间费被清空", () => 选公式([10, "结算金额", "-居间费"]), () => 改项({ brokerFee: null }), "话变", 10000],
  ["比例从没配到配好", () => 按结算(), () => 按结算(5), "话变", 5000],
  ["居间费 5000 改 500", () => 选公式([10, "结算金额", "-居间费"]), () => 改项({ brokerFee: 500 }), "话没变", 9950],
  ["公式 10% 改 20%", () => 选公式([10, "结算金额"]), () => 选公式([20, "结算金额"]), "话没变", 20000],
  ["结算金额比例 5 改 6", () => 按结算(5), () => 按结算(6), "话没变", 6000],
  ["底价比例 2 改 3", () => 按底价(2), () => 按底价(3), "话没变", 11100],
  ["口径从按底价改成按结算金额", () => 按底价(2), () => 按结算(5), "话变", 5000],
])("旧页：打开后%s，点确认被拒、什么都没写；重新读过再点才按新数固定", async (_名, 先, 后, 话, 新合计) => {
  await 先(); const 旧 = await 格of(财务);
  await 后();
  expect(await 页面点确认(财务, 旧)).toEqual({ ok: false, error: 拒话 });
  await 还没确认();
  const 新 = await 格of(财务);
  expect(新.确认后提成!.话 === 旧.确认后提成!.话 ? "话没变" : "话变").toBe(话);
  expect(await 页面点确认(财务, 新)).toMatchObject({ ok: true, 变了: true, 固定了提成: true });
  expect(await 合计()).toBe(新合计);
});
it("旧页：财务看不到的费用被改，也拒；拒的话和页面数据都不点名、不带数", async () => {
  const 填密 = (amount: number) => prisma.entProjectFeeValue.upsert({ where: { fieldId_projectId: { fieldId: 密费, projectId: pid } }, update: { amount }, create: { projectId: pid, fieldId: 密费, amount, currency: "CNY", updatedById: 管.id } });
  await 填密(4321); await 选公式([10, "结算金额", `-费用:${密费}`]);
  const 旧 = await 格of(财务);
  expect(JSON.stringify(旧)).not.toMatch(/密费|4321|9567/);
  await 填密(1234);
  expect(await 页面点确认(财务, 旧)).toEqual({ ok: false, error: 拒话 });
  await 还没确认();
});
it("核对码：没改过就一直是同一个（不随时间变）；没带、乱写、别人的、别的项目的都拒；已确认再点照旧回没变", async () => {
  await 选公式([10, "结算金额"]);
  const g = await 格of(财务), 码 = g.确认后提成!.核对码!;
  expect((await 格of(财务)).确认后提成!.核对码).toBe(码);
  expect((await 格of(管)).确认后提成!.核对码, "绑看的人").not.toBe(码);
  const p = await prisma.project.findUniqueOrThrow({ where: { id: pid } });
  const { id: _id, no: _no, ...抄 } = p as typeof p & { no?: unknown };
  const 二 = await prisma.project.create({ data: { ...抄, name: "编造订单二" } as never });
  await prisma.entCommission.create({ data: { projectId: 二.id, basePrice: 70000, basePriceCurrency: "CNY", updatedById: 甲.id } });
  const 载 = await 以(财务, () => 读项目详情(mocks.user as never, 二.id));
  const 二码 = 载.种 === "有" ? 载.props.p.结算!.确认后提成!.核对码 : undefined;
  expect(二码, "绑项目").toMatch(/./); expect(二码).not.toBe(码);
  for (const 坏 of [undefined, "", "乱写", (await 格of(管)).确认后提成!.核对码, 二码]) {
    expect(await 页面点确认(财务, g, { 核对码: 坏 }), String(坏)).toEqual({ ok: false, error: 拒话 });
  }
  await 还没确认();
  expect(await 页面点确认(财务, g)).toMatchObject({ ok: true, 变了: true, 固定了提成: true });
  await 选公式([20, "结算金额"]);
  for (const 换 of [{}, { 核对码: undefined }]) expect(await 页面点确认(财务, g, 换)).toMatchObject({ ok: true, 变了: false });
  expect(await 合计()).toBe(10000);
});
it("不经页面的调用（核对表导入、脚本）不带核对码，照旧能确认", async () => {
  await 选公式([10, "结算金额"]);
  expect(await 以(财务, () => 确认结算(财务, pid, { 结算金额: 100000, 币种: "CNY", 底价: 70000 }, 时(1)))).toMatchObject({ ok: true, 变了: true, 固定了提成: true });
});
it("真界面点确认：把页面上的核对码原样带回；被拒时出服务端那句并刷新一次", async () => {
  await 选公式([10, "结算金额"]);
  const g = await 格of(财务), page = await 开页(g, 1280, 800);
  expect(g.确认后提成!.核对码).toMatch(/^[\w-]{43}$/);
  try {
    await page.evaluate((error) => { (window as unknown as { __确认回: unknown }).__确认回 = { ok: false, error }; }, 拒话);
    await page.getByTestId("proj-settle-confirm").click();
    await page.locator(".csq .csq-foot .ant-btn-primary").click();
    await page.getByText(拒话).waitFor();
    const 窗 = await page.evaluate(() => { const w = window as unknown as { __确认: unknown[][]; __刷新: number }; return { 参: w.__确认, 刷: w.__刷新 }; });
    expect(窗).toEqual({ 参: [["p1", { 结算金额: 100000, 币种: "CNY", 底价: 70000, 底价币种: "CNY", 核对码: g.确认后提成!.核对码 }]], 刷: 1 });
  } finally { await page.close(); }
});
it("每人选口径关着：和原来一样，不给核对码、不带也能确认，中途改比例按新比例固定；财务管理关着整块不出、确认照拒", async () => {
  await 写能力开关("settle-pick", false); invalidateSettingsCache();
  await 按底价(2);
  const 说 = await 弹框字(财务), g = await 格of(财务);
  expect(说).toContain("确认后提成当场固定，之后改提成比例不影响它");
  expect(g.确认后提成).toEqual({ 会固定: true, 话: "确认后提成当场固定，之后改提成比例不影响它" });
  await 写能力开关("finance-mgmt", false); invalidateSettingsCache();
  expect(await 格of(财务)).toBeUndefined();
  expect(await 页面点确认(财务, g)).toMatchObject({ ok: false });
  await 写能力开关("finance-mgmt", true); invalidateSettingsCache();
  await 按底价(3);
  expect(await 页面点确认(财务, g)).toMatchObject({ ok: true, 变了: true, 固定了提成: true });
  expect(await 合计()).toBe(11100);
});
it("页面是每人选开着时打开的，点之前被关掉：算法变了，拒", async () => {
  await 选公式([10, "结算金额"]); const g = await 格of(财务);
  await 写能力开关("settle-pick", false); invalidateSettingsCache();
  expect(await 页面点确认(财务, g)).toEqual({ ok: false, error: 拒话 });
  await 还没确认();
});
it("外币没汇率：弹框写现在还不能确认，点了也确认不了；补上汇率后旧页要重看", async () => {
  await 写能力开关("payment-fx", true); invalidateSettingsCache();
  await 改项({ settleCurrency: "USD", contractCurrency: "USD" }); await 按结算(5);
  const 旧 = await 格of(财务), 说 = await 弹框字(财务), r = await 页面点确认(财务, 旧);
  expect(r.ok).toBe(false);
  expect(说).toContain(`现在还不能确认：${r.ok ? "" : r.error}`);
  await prisma.entProjectFx.create({ data: { projectId: pid, currency: "USD", rate: 7, day: "x" } });
  expect(await 页面点确认(财务, 旧)).toEqual({ ok: false, error: "汇率已变，请核对后再确认" });
  expect(await 页面点确认(财务, await 格of(财务))).toMatchObject({ ok: true, 变了: true, 固定了提成: true });
});
it.each([true, false])("外币单打开后汇率被改：拒并说汇率已变，没确认也没锁；刷新后能确认、已确认再点仍回没变（每人选开着=%s，T-0890）", async (每人选) => {
  await 写能力开关("payment-fx", true); await 写能力开关("settle-pick", 每人选); invalidateSettingsCache();
  await 改项({ settleCurrency: "USD", contractCurrency: "USD" });
  if (每人选) await 按结算(5); else { await 按底价(2); await prisma.entCommission.updateMany({ where: { projectId: pid }, data: { basePriceCurrency: "USD" } }); }
  await prisma.entProjectFx.create({ data: { projectId: pid, currency: "USD", rate: 7, day: "x" } });
  const 改汇 = (rate: number) => prisma.entProjectFx.updateMany({ where: { projectId: pid }, data: { rate } });
  const 旧 = await 格of(财务);
  await 改汇(7.5);
  expect(await 页面点确认(财务, 旧)).toEqual({ ok: false, error: "汇率已变，请核对后再确认" });
  await 还没确认();
  const 新 = await 格of(财务);
  expect(await 页面点确认(财务, 新)).toMatchObject({ ok: true, 变了: true });
  await 改汇(8);
  expect(await 页面点确认(财务, 新)).toMatchObject({ ok: true, 变了: false });
});
it("溢价分档坏了、还没确认：弹框叫人先配好再确认，不提撤销", async () => {
  await 写("entCommissionRatesByUser", { [甲.id]: { 溢价分档: [{ 起: 5, 比例: 1 }] } });
  const 说 = await 弹框字(财务);
  expect(说).toContain("确认后提成先不固定：负责人的溢价分档认不出来，请总管理或财务在设置里重新配；请先配好再确认");
  expect(说).not.toContain("撤销结算确认、再确认");
  expect((await 点确认(财务)).因, "确认之后那句不变").toContain("配好后撤销结算确认、再确认一次才固定提成");
});
it("预告读库出错：项目页照样打得开，没有那句话，「确认」灰着并写原因；电脑手机都看得到", async () => {
  const 静 = vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.预告坏 = true;
  const g = await 格of(财务);
  expect(g.确认后提成).toBeUndefined();
  expect(静.mock.calls.flat().join(" ")).not.toContain("编造的读库出错");
  静.mockRestore();
  for (const [宽, 高] of [[1280, 800], [390, 844]]) {
    const page = await 开页(g, 宽, 高);
    try {
      expect(await page.getByTestId("proj-settle-confirm").isDisabled()).toBe(true);
      const 因 = page.getByTestId("proj-settle-confirm-blocked");
      expect(await 因.innerText()).toBe("提成会怎样暂时没算出来，现在不能确认，请刷新页面再试");
      const 位 = (await 因.boundingBox())!;
      expect(位.x).toBeGreaterThanOrEqual(0); expect(位.x + 位.width).toBeLessThanOrEqual(宽);
    } finally { await page.close(); }
  }
});
