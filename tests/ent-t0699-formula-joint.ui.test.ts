/**
 * T-0699 联调：界面接着真的服务端走一遍，不用手写的返回。人、费用、数都是编的；时间用注入的固定时钟。
 *   财务拼公式 → 试算（真的 读公式试算）→ 确认框写的笔数、合计 → 保存（真的 存提成公式）→ 库里当场固定的和框里写的一样
 *   提成卡拿 读项目提成 的真返回画：预估、没数的原因、确认了没固定时怎么办、固定后的算式；藏底价的人只有合计
 */
import { 读全局样式 } from "./css-read";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 可标已开票键, 权限组织 } from "@/lib/enterprise/org";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 确认结算 } from "@/packs/finance/lib/settle-write";
import { 公式补上就固定话, 公式补齐还没固定话, 公式没固定找谁话, 公式补齐了话 } from "@/lib/project/settle-words";
import { 结算底价名 } from "@/lib/project/settle-names";
import { 读项目提成 } from "@/packs/finance/lib/commission-db";
import { 读按人提成数据 } from "@/packs/finance/lib/commission-formula-settings";
import { 存提成公式, 读公式试算 } from "@/packs/finance/ui/projects/commission-formula-actions";
import type { 公式, 公式项id } from "@/packs/finance/lib/commission-formula";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 财务: 人, 销管: 人, 甲: 人, 乙: 人, pid = "", 客户id = "";
let browser: Browser, 包 = "";
const 时 = (分: number) => new Date(1_700_013_600_000 + 分 * 60_000); // 固定基准毫秒，不代表哪一天
const 造人 = async (key: string, name: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${key}@x`, role: "SALES", title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 造单 = async (name: string, 结: number, 底: number, 状: string) => {
  const p = await prisma.project.create({ data: { name, customerId: 客户id, ownerId: 甲.id, creatorId: 甲.id, phase: "订单", node: "生产备货", amount: 结, currency: "CNY", contractAmount: 结, contractCurrency: "CNY", settleAmount: 结, settleCurrency: "CNY", settleStatus: 状, ...(状 === "已确认" ? { settleConfirmedAt: 时(0) } : {}) } });
  await prisma.entCommission.create({ data: { projectId: p.id, basePrice: 底, basePriceCurrency: "CNY", updatedById: 甲.id } });
  return p.id;
};
const 确认 = async (分: number) => { const p = await prisma.project.findUniqueOrThrow({ where: { id: pid } }), c = await prisma.entCommission.findUnique({ where: { projectId: pid } }); return 以(财务, () => 确认结算(财务, pid, { 结算金额: p.settleAmount!, 币种: p.settleCurrency!, 底价: c?.basePrice ?? null }, 时(分))); };
const 选公式 = async (...行: [number, ...string[]][]) => {
  const f: 公式 = { 行: 行.map(([比例, ...们]) => ({ 比例, 项们: 们.map((x) => (x.startsWith("-") ? { 项: x.slice(1) as 公式项id, 号: "-" as const } : { 项: x as 公式项id, 号: "+" as const })) })), 下限: null, 上限: null };
  for (const [key, v] of [["entCommissionRatesByUser", { 口径: "公式" }], ["entCommissionFormulaByUser", { 版本: 1, ...f }]] as const) {
    const value = JSON.stringify({ [甲.id]: v });
    await prisma.setting.upsert({ where: { key }, update: { value }, create: { key, value } });
  }
  invalidateSettingsCache();
};

const 桩: Plugin = { name: "t0699joint", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){}});export const usePathname=()=>'/x';export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  // 过桥只能传 JSON：费用那张 Map 拆成数组传，到这边再拼回来
  stub(/^@\/components\/NavProgress$/, "export const LinkPending=()=>null;");
  stub(/commission-formula-actions$/, "export const 公式没固定名单=async id=>{(window.__查名单??=[]).push(id);return window.__名单??{ok:true,单:null}};export const 存提成公式=x=>window.__存真(x);export const 读公式试算=async(id,f)=>{const r=await window.__试真(id,f);return r.ok?{...r,项目们:r.项目们.map(p=>({...p,取值:{...p.取值,费用:new Map(p.取值.费用)}}))}:r};");
  stub(/commission-actions$/, "const f=async()=>({ok:true});export const 改按人提成比例=f,存项目底价=f,存提成分配=f,更正实际提成=f;");
  stub(/(^|\/)\.\.\/actions$|^@\/app\/\(app\)\/projects\/actions$/, "const f=async()=>({ok:true});export const 标项目提成已线下结清=f,判项目提成待判定=f;");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import Card from '@/packs/finance/ui/settings/seg/PerUserRates';
    import {ProjectCommissionCard} from '@/packs/finance/ui/projects/id/ProjectCommission';
    const root=createRoot(document.getElementById('root'));
    const 壳=(x)=>root.render(<ConfigProvider locale={zhCN}><App><div style={{padding:12}}>{x}</div></App></ConfigProvider>);
    window.__设=(值)=>壳(<Card {...值} 能改 忙={false} 存={async f=>f()}/>);
    window.__卡=(t)=>壳(<ProjectCommissionCard projectId='p1' 忙={false} 跑={async()=>true} 底价叫=${JSON.stringify(结算底价名)} 结算开 订单阶段 t={t}/>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [桩], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 原财务 = [...开票列表财务];
beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache(); 清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  财务 = await 造人("fin", "测试财务", "admin");
  销管 = await 造人("mgr", "测试销管", "sales_mgr");
  甲 = await 造人("s1", "测试甲", "sales");
  乙 = await 造人("s2", "测试乙", "sales");
  await prisma.entMember.update({ where: { userId: 甲.id }, data: { managerId: 销管.id } });
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 甲.id } })).id;
  pid = await 造单("编造订单一", 100000, 70000, "待确认");
  await prisma.projectMember.create({ data: { projectId: pid, userId: 乙.id, inviteStatus: "JOINED" } });
  await 写能力开关("finance-mgmt", true);
  await 写能力开关("settle-pick", true);
  invalidateSettingsCache(); 忘掉企业版范围();
});
afterEach(() => {
  开票列表财务.clear(); for (const id of 原财务) 开票列表财务.add(id);
  vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存();
});

const 画 = (page: Page, 名: string, 参: unknown) => page.evaluate(async ([k, a]) => {
  (window as unknown as Record<string, (x: unknown) => void>)[k as string](a);
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
}, [名, 参] as const);
async function 用(fn: (page: Page) => Promise<void>) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } }); page.setDefaultTimeout(8000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.exposeFunction("__试真", async (id: string, f: 公式) => {
    const r = await 以(财务, () => 读公式试算(id, f));
    return r.ok ? { ...r, 项目们: r.项目们.map((p) => ({ ...p, 取值: { ...p.取值, 费用: [...p.取值.费用] } })) } : r;
  });
  await page.exposeFunction("__存真", (x: Parameters<typeof 存提成公式>[0]) => 以(财务, () => 存提成公式(x)));
  await page.route("http://f.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://f.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 包 });
  try { await fn(page); expect(errors).toEqual([]); } finally { await page.close(); }
}
const 选 = async (page: Page, 框: string, 项: string) => {
  await page.getByRole("combobox", { name: 框, exact: true }).click();
  await page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option").filter({ hasText: 项 }).first().click();
  await page.waitForFunction(() => !document.querySelector(".ant-select-dropdown:not(.ant-select-dropdown-hidden)"));
};

it("财务拼好、试算、确认框写的笔数和合计 = 存完库里当场固定的；已固定的一分不动；页面旧了再存被拒", () => 用(async (page) => {
  const 一 = await 造单("编造已确认一", 100000, 70000, "已确认"), 二 = await 造单("编造已确认二", 50000, 40000, "已确认"), 旧 = await 造单("编造早固定", 9, 9, "已确认");
  await prisma.entCommission.update({ where: { projectId: 旧 }, data: { fixedAt: 时(0), fixedTotal: 123.45, fixedDeal: 9 } });
  const 旧行 = await prisma.entCommission.findUniqueOrThrow({ where: { projectId: 旧 } });
  const org = (await 权限组织())!, users = await prisma.user.findMany();
  const 设 = () => 以(财务, () => 读按人提成数据(财务, org, users));
  await 画(page, "__设", await 设());
  await 选(page, "测试甲 结算口径", "按公式");
  await 选(page, "测试甲 第 1 行 第 1 项", 结算底价名);
  const 比 = page.getByLabel("测试甲 第 1 行比例", { exact: true }); await 比.fill("2"); await 比.blur();
  await page.getByRole("button", { name: "测试甲 试算" }).click();
  await page.getByTestId("formula-trial").locator(".pu-calc-tot").waitFor();
  await 选(page, "测试甲 试算用的项目", "编造已确认二");
  expect(await page.getByTestId("formula-trial").innerText()).toContain("= 800 CNY");
  await page.getByRole("button", { name: "保存公式" }).click();
  // 70,000 × 2% + 40,000 × 2%
  expect(await page.getByTestId("formula-will-fix").innerText()).toMatch(/立刻固定 2 笔，合计 ¥\s?2,200；/);
  await page.getByRole("button", { name: "确认保存" }).click();
  await page.locator(".ant-modal").waitFor({ state: "hidden" });
  const 固定的 = await prisma.entCommission.findMany({ where: { fixedMode: "公式" } });
  expect(固定的.map((x) => [x.projectId, x.fixedTotal]).sort()).toEqual([[一, 1400], [二, 800]].sort());
  expect(await prisma.entCommission.findUniqueOrThrow({ where: { projectId: 旧 } })).toEqual(旧行);
  // 界面还拿着没刷新的旧数据（没存过、底价口径）：再改再存，服务端拒，库里还是第 1 版
  await 比.fill("9"); await 比.blur();
  await page.getByRole("button", { name: "测试甲 试算" }).click();
  await page.getByTestId("formula-trial").locator(".pu-calc-tot").waitFor();
  await page.getByRole("button", { name: "保存公式" }).click();
  await page.getByRole("button", { name: "确认保存" }).click();
  await page.getByText("刚被别人改过").first().waitFor();
  expect((await 设()).公式?.按人[甲.id]).toMatchObject({ 版本: 1, 公式: { 行: [{ 比例: 2 }] } });
}));

it("提成卡用真返回画：预估和算式、缺合同金额、确认了没固定、固定后；藏底价的人只有合计", () => 用(async (page) => {
  const 看 = async (u: 人) => {
    const t = await 以(u, async () => 读项目提成(u, await prisma.project.findUniqueOrThrow({ where: { id: pid } }), [乙.id], await 权限组织(), (id) => (id === 甲.id ? "测试甲" : "测试乙"), prisma));
    await 画(page, "__卡", JSON.parse(JSON.stringify(t)));
    return (await page.locator(".ant-card").innerText()).replace(/¥\s/g, "¥");
  };
  await 选公式([2, "底价"], [30, "结算金额", "-底价"]);
  const 预 = await 看(甲);
  for (const x of [`按公式（提成 = ${结算底价名}的 2%，加上（结算金额减${结算底价名}）的 30%）`, "¥10,400", `结算金额 ¥100,000 − ${结算底价名} ¥70,000 = ¥30,000，× 30%`, "由财务确认结算后固定"]) expect(预).toContain(x);
  await 写能力开关("settle-base-off", true);
  const 只合计 = async () => { for (const u of [销管, 乙]) { const t = await 看(u); expect(t, u.name).toContain("¥10,400"); expect(t, u.name).not.toMatch(/底价|70,000|30,000|30%|第 1 行/); } };
  await 只合计();
  expect(await 看(甲), "按底价算的本人照样看全").toContain("¥70,000");
  await 确认(1);
  const 定 = await 看(财务);
  for (const x of ["实际提成已固定", "赢单时按公式固定，已固定的不变", "× 30%"]) expect(定).toContain(x);
  await 只合计();
  await 写能力开关("settle-base-off", undefined);
  await prisma.entCommission.deleteMany();
  await prisma.project.update({ where: { id: pid }, data: { contractAmount: null, settleStatus: "待确认", settleConfirmedAt: null } });
  await 选公式([10, "合同金额"]);
  expect(await 看(甲)).toContain("合同金额没填");
  await 确认(2);
  const 缺 = await 看(甲);
  expect(缺).toContain("合同金额没填");
  expect(缺, "负责人不一定看得到全部费用，不承诺补上就固定（T-0836）").toContain(公式补齐还没固定话);
  expect(await 看(财务)).toContain(公式补上就固定话);
  expect(缺).not.toContain("由财务确认结算后固定");
  await prisma.project.update({ where: { id: pid }, data: { contractAmount: 90000 } });
  const 齐 = await 看(甲);
  expect(齐).toContain("¥9,000");
  expect(齐).toContain(公式没固定找谁话);
  expect(await 看(财务)).toContain(公式补齐了话);
}));
