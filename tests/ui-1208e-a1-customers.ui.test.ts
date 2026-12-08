/**
 * UI-1208e A1（12-08 全视角修复 · 客户页）：
 *   1. 交接聚合条总数 = 所有待确认交接（含离职交接各批次）累加；逐笔统一紧凑单行，「改接手人 / 撤回」靠右对齐（没有改接手人的行只剩撤回，位置一致）
 *   2. 疑似重复胶囊 0 条不渲染（纯函数口径在 handover-total 同目录的页头条件里，这里钉源码里的条件和旧裸链已删）
 *   3. 固定选项下拉（≤12）选择框无输入、长列表搜索在弹层 —— 细节见 ent-f050-filter-search.ui.test.ts，这里钉一条无光标
 *   4. 1440 宽表格：负责人头像 + 3 字全名完整不截断；三态开着各列最小宽不再压到 92 / 80 / 76 / 60
 */
import { beforeAll, afterAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 交接涉及客户总数, 一笔涉及客户数 } from "@/app/(app)/customers/handover-total";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "ui-1208e-a1", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(){},refresh(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/^next\/link$/, "import React from 'react';export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  stub(/handover-actions$/, `
    const 记=()=>async()=>({ok:true,客户:0});
    export const 确认交接=记(),撤回交接=记(),拒收交接=记(),改接手人=记();
  `);
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

const 行 = (id: string, o: Record<string, unknown>) => ({
  id, kind: "转让", 从: "王芮", 给: "程俊杰", 发起人: "王芮", 自己的: true, way: null, reason: "造数",
  个数: {}, 确认说明: "", 客户: ["甲"], 客户总数: 1, 离职说: "", createdAt: new Date(Date.now() - 30 * 86_400_000).toISOString(),
  我能确认: false, 我能撤回: true, 我能改接手人: false, 接手人id: "u2", 状态: "待确认", ...o,
});
const 离职 = (id: string, 给: string) => 行(id, { kind: "离职", 从: "纵瑞涛", 发起人: "纵瑞涛", 给, 自己的: false, 客户: [], 客户总数: 0, 个数: { 客户: 123 }, 离职说: "全部（123 位客户）", 我能改接手人: true });

beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App, Table} from 'antd';
    import MotionTheme from '@/components/MotionTheme';
    import HandoverPending from '@/app/(app)/customers/HandoverPending';
    import FilterSelect from '@/components/FilterSelect';
    import {UserCell} from '@/components/ui';
    window.__画交接=(发起的)=>createRoot(document.getElementById('root')).render(<MotionTheme><App><HandoverPending 等我确认={[]} 我发起的={发起的} 候选={[]} 我="u1"/></App></MotionTheme>);
    window.__画下拉=()=>createRoot(document.getElementById('root')).render(<MotionTheme><App><div className="list-bar">
      <FilterSelect aria-label="状态" placeholder="全部客户状态" allowClear options={['潜在','未成交','跟进中','活跃推进','已成交','已签单','沉睡待定','临近回收'].map(x=>({value:x,label:x}))}/>
    </div></App></MotionTheme>);
    window.__画表=(宽)=>createRoot(document.getElementById('root')).render(<MotionTheme><App><div style={{width:900}}><Table size="middle" pagination={false} rowKey="id" scroll={{x:900}}
      columns={[{title:'负责人',key:'o',width:宽,render:(_,r)=><UserCell name={r.n} size={24}/>},{title:'其他',key:'x'}]} dataSource={[{id:'1',n:'石瑞行'},{id:'2',n:'欧阳小明'}]}/></div></App></MotionTheme>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(w: number, html = "") {
  const page = await browser.newPage({ viewport: { width: w, height: 800 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://a1.test/**", r => r.fulfill({ contentType: "text/html", body: `<meta charset='utf-8'><body style='margin:0'><div style='padding:16px'><div id='root'></div></div>${html}` }));
  await page.goto("http://a1.test/customers");
  await page.addStyleTag({ path: path.resolve("src/app/globals.css") });
  await page.addScriptTag({ content: bundle });
  return { page, errors };
}

it("纯函数：聚合总数 = 转让点名数 + 离职各批次（点名数或 个数.客户）累加", () => {
  expect(一笔涉及客户数({ kind: "转让", 客户总数: 1 })).toBe(1);
  expect(一笔涉及客户数({ kind: "离职", 客户总数: 0, 个数: { 客户: 123 } })).toBe(123);
  expect(一笔涉及客户数({ kind: "离职", 客户总数: 5, 个数: { 客户: 99 } })).toBe(5);
  expect(一笔涉及客户数({ kind: "转让", 客户总数: 0, 个数: { 客户: 9 } })).toBe(0);
  expect(交接涉及客户总数([])).toBe(0);
  expect(交接涉及客户总数([{ kind: "转让", 客户总数: 1 }, ...[1, 2, 3].map(() => ({ kind: "离职", 客户总数: 0, 个数: { 客户: 123 } }))])).toBe(370);
});

it("聚合条：4 笔（1 转让 + 3 离职各 123）写「共涉及 370 位客户（含离职交接 3 笔）」；逐笔单行，撤回靠右列对齐", async () => {
  for (const w of [1440, 1280]) {
    const { page, errors } = await 开(w);
    await page.evaluate((x) => (window as unknown as { __画交接: (v: unknown) => void }).__画交接(x), [行("h0", {}), 离职("h1", "李珍"), 离职("h2", "程俊杰"), 离职("h3", "邹锦锦")]);
    const 条 = page.getByTestId("cu-handover-bar");
    await 条.waitFor();
    const t = await 条.innerText();
    expect(t, `${w}`).toContain("共涉及 370 位客户");
    expect(t, `${w}`).toContain("含离职交接 3 笔");
    await page.getByTestId("cu-handover-toggle").click();
    const 量 = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>(".cu-ho-row")].map((r) => {
      const 撤 = [...r.querySelectorAll<HTMLElement>("button")].find((b) => /^撤回/.test(b.textContent ?? ""));
      return { 高: r.getBoundingClientRect().height, 撤右: 撤 ? Math.round(撤.getBoundingClientRect().right) : null, 有数: !!r.querySelector(".cu-ho-n, [data-testid^=cu-ho-names-]") };
    }));
    expect(量.length).toBe(4);
    expect(量.every((x) => x.高 < 48), `${w} 逐笔单行`).toBe(true);
    expect(量.every((x) => x.有数)).toBe(true);
    expect(new Set(量.map((x) => x.撤右)).size, `${w} 撤回右缘对齐`).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(errors).toEqual([]);
    await page.close();
  }
}, 120_000);

it("固定选项下拉（8 项，不多于 12）：选择框无输入光标、箭头不是放大镜、弹层里没有搜索框", async () => {
  const { page, errors } = await 开(1440);
  await page.evaluate(() => (window as unknown as { __画下拉: () => void }).__画下拉());
  const 框 = page.getByRole("combobox", { name: "状态" });
  await 框.waitFor();
  expect(await 框.evaluate((e) => (e as HTMLInputElement).readOnly)).toBe(true);
  expect(await page.locator(".ant-select .anticon-search").count()).toBe(0);
  await 框.click();
  await page.locator(".fp-pop").first().waitFor();
  expect(await page.locator(".fp-pop-search").count()).toBe(0);
  expect(errors).toEqual([]);
  await page.close();
});

it("1440：负责人列最小宽下，头像 + 3~4 字全名完整不截断；源码里三态开着各列最小宽不再压窄", async () => {
  const src = readFileSync(path.resolve("src/app/(app)/customers/CustomersView.tsx"), "utf8");
  const 宽 = (标题: string) => { const m = new RegExp(`title: "${标题}"[^\\n]*?width: (?:宽\\((\\d+), (\\d+)\\)|(\\d+))`).exec(src); return m ? Number(m[2] ?? m[3]) : 0; };
  expect(宽("负责人"), "负责人").toBeGreaterThanOrEqual(124);
  expect(宽("级别"), "级别").toBeGreaterThanOrEqual(76);
  expect(宽("当前节点"), "当前节点").toBeGreaterThanOrEqual(104);
  expect(宽("最近跟进"), "最近跟进").toBeGreaterThanOrEqual(140);
  const { page, errors } = await 开(1440);
  await page.evaluate((w) => (window as unknown as { __画表: (n: number) => void }).__画表(w), 宽("负责人"));
  await page.locator(".user-cell").first().waitFor();
  const 截 = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>(".user-cell, .user-cell *")].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.className));
  expect(截, "负责人格内没有被截断的").toEqual([]);
  const 全 = await page.evaluate(() => { const u = document.querySelector<HTMLElement>(".user-cell")!; const td = u.closest("td")!; return u.getBoundingClientRect().right <= td.getBoundingClientRect().right; });
  expect(全).toBe(true);
  expect(errors).toEqual([]);
  await page.close();
});

it("疑似重复：旧裸链已删；胶囊只在清单有组（> 0）时渲染，放在页头 extra 里挨着离职交接", () => {
  const v = readFileSync(path.resolve("src/app/(app)/customers/CustomersView.tsx"), "utf8");
  expect(v).not.toContain("cust-dupe-a");
  expect(v).toMatch(/疑似重复数 != null && 疑似重复数 > 0/);
  expect(v).toMatch(/\{疑似重复钮\}\s*\{离职交接钮\}/);
  const css = readFileSync(path.resolve("src/app/globals.css"), "utf8");
  expect(css).toMatch(/\.cust-dupe-pill \{[^}]*height: 32px/);
});
