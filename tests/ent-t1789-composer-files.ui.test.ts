/**
 * T-1789：AI 面板里选好没发的附件，窗口跨过 767 时输入框重挂一次，附件要还在。
 * 附件只在内存：发出、开新一屏、换对话、删对话、换人、刷新整页之后都不再出现。
 * 真 HomeChat（按 AppShell 的样子手机、电脑两支各挂一个），服务端动作换桩（假数据）
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { readFileSync } from "node:fs";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "t1789-files", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/project\/AttachEntry$/, "export default function A(){return null}");
  stub(/^next\/navigation$/, "const r={refresh(){},push(){},replace(){},prefetch(){}};export const useRouter=()=>r;export const usePathname=()=>'/dashboard';const s=new URLSearchParams();export const useSearchParams=()=>s;");
  stub(/^next\/link$/, "export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  stub(/^next\/dynamic$/, "export default ()=>()=>null;");
  stub(/(^|\/)ProposalCard$/, "import {createContext} from 'react';export default function C(){return null};export const 新线索来源=createContext(null),新线索要下一步=createContext(false),新线索企业=createContext(null);");
  stub(/(^|\/)ProposalBatch$/, "export default function B(){return null}");
  stub(/(^|\/)(ResearchRun|ResearchPerson)$/, "export default function View(){return null};export function ResearchPick(){return null}");
  stub(/(^|\/)AiCost$/, "export default function Cost(){return null};export const useAiOutOfCredits=()=>false;export function AiRemaining(){return null};export function AiMeterBar(){return null}");
  stub(/card-scan\/ask-image$/, "export const 图片后缀=['.png'],图片类型=['image/png'];export const 是图片文件=(f)=>f.name.endsWith('.png');export async function 认图成文本(){return {text:'示例'}};export const 截图名=()=>'截图.png';export const 粘的图=()=>null,切块方案=()=>({});");
  stub(/(^|\/)(AwaitAssignTodo|CoachTopicTodo|ReplyDueTodo|AssignEtaLine)$/, "export default function E(){return null}");
  b.onLoad({ filter: /[\\/]src[\\/].*\.tsx?$/ }, (a) => {
    const src = readFileSync(a.path, "utf8");
    if (!/^\s*(\/\/[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*["']use server["']/.test(src)) return undefined;
    const 名们 = [...src.matchAll(/export\s+(?:async\s+)?(?:function|const)\s+([\p{L}\p{N}_$]+)/gu)].map((m) => m[1]);
    return { contents: 名们.map((n) => `export async function ${n}(){return null}`).join("\n"), loader: "js" };
  });
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import HomeChat from '@/app/(app)/dashboard/HomeChat';
    import AskFiles,{useAskFiles} from '@/components/AskFiles';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import {我Provider} from '@/lib/me-client';
    import {useNarrow} from '@/lib/roster';
    import {清会话偏好} from '@/lib/local-pref';
    import {新起一屏,载入对话,删掉对话的屏,clearThread} from '@/lib/agent/home-thread';
    function 图壳() {
      const [files, setFiles] = useAskFiles('图');
      return <AskFiles files={files} onChange={setFiles} 只收图 />;
    }
    function 壳() {
      const 窄 = useNarrow('(max-width: 767px)');
      const [人, set人] = useState('u1'); const [屏, set屏] = useState('/customers');
      window.__ = { set人, set屏, 清会话偏好, 新起一屏, 载入对话, 删掉对话的屏, clearThread };
      const 聊 = <HomeChat 会话={null} userName="测试" suggestions={[]} context="" models={[]} 空库={false} 企业版 模式="窄" scope={屏} />;
      return <我Provider value={{id:人,name:'测试'}}>{窄 ? <div data-branch="s">{聊}</div> : <section data-branch="w">{聊}</section>}</我Provider>;
    }
    createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App component={false}><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}>{location.hash === '#only-img' ? <图壳 /> : <壳 />}</BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, loader: { ".css": "empty" }, plugins: [plugin], logLevel: "silent" });
  bundle = "window.process = { env: {} };\n" + r.outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

type 手 = { set人(x: string): void; set屏(x: string): void; 清会话偏好(): void; 新起一屏(s: string): void; 载入对话(s: string, id: string | null, h: unknown[]): void; 删掉对话的屏(id: string): void; clearThread(s: string): void };
const 件名 = ["甲清单.txt", "乙报价.csv"];
const 字 = "帮我看看这两份";

async function 挂(page: Page) {
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: bundle });
  await page.locator("textarea").first().waitFor();
}
async function 选附件(page: Page) {
  for (const name of 件名) {
    await page.locator('input[type="file"]').first().setInputFiles({ name, mimeType: "text/plain", buffer: Buffer.from("示例内容") });
    await page.getByRole("button", { name: `移除 ${name}` }).waitFor();
  }
  await page.locator("textarea").first().fill(字);
}
const 支 = async (page: Page, 宽: number) => {
  await page.setViewportSize({ width: 宽, height: 900 });
  await page.locator(`[data-branch="${宽 > 767 ? "w" : "s"}"] textarea`).first().waitFor();
};
const 拖一趟 = async (page: Page) => { await 支(page, 390); await 支(page, 1280); };
const 附件数 = (page: Page) => page.locator('button[aria-label^="移除 "]').count();
const 叫 = (page: Page, 名: keyof 手, ...参: unknown[]) =>
  page.evaluate(([n, a]) => (window as unknown as { __: Record<string, (...x: unknown[]) => void> }).__[n as string](...(a as unknown[])), [名, 参]);

async function 开页(做: (page: Page) => Promise<void>) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(8000);
  try {
    await page.route("http://t1789.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><meta charset='utf-8'><div id='root'></div>" }));
    await page.goto("http://t1789.test/customers");
    await 挂(page);
    await 选附件(page);
    await 做(page);
  } finally { await page.close(); }
}

it("拖窄再拖宽：两个附件和字都在，不说附件要重新选", () => 开页(async (page) => {
  await 支(page, 390);
  expect(await 附件数(page)).toBe(2);
  expect(await page.locator("textarea").first().inputValue()).toBe(字);
  expect(await page.getByText("附件没留住").count()).toBe(0);
  await 支(page, 1280);
  expect(await 附件数(page)).toBe(2);
  expect(await page.getByText("附件没留住").count()).toBe(0);
}), 60_000);

it("发出去以后再拖：附件不再出现", () => 开页(async (page) => {
  await page.locator("textarea").first().press("Enter");
  await expect.poll(() => 附件数(page)).toBe(0);
  await 拖一趟(page);
  expect(await 附件数(page)).toBe(0);
}), 60_000);

for (const [名, 参] of [["新起一屏", ["/customers"]], ["载入对话", ["/customers", "c2", []]], ["clearThread", ["/customers"]], ["清会话偏好", []]] as const) {
  it(`${名}：附件清掉，拖宽窄也不回来；之后还能照常选`, () => 开页(async (page) => {
    await 叫(page, 名, ...参);
    await expect.poll(() => 附件数(page)).toBe(0);
    await 拖一趟(page);
    expect(await 附件数(page)).toBe(0);
    await 选附件(page);
    expect(await 附件数(page)).toBe(2);
  }), 60_000);
}

it("删掉对话：挂在它名下那一屏的附件清掉", () => 开页(async (page) => {
  await 叫(page, "载入对话", "/customers", "c1", []);
  await expect.poll(() => 附件数(page)).toBe(0);
  await 选附件(page);
  await 叫(page, "删掉对话的屏", "c1");
  await expect.poll(() => 附件数(page)).toBe(0);
}), 60_000);

it("别的页那一屏、换了个人都看不到这份附件", () => 开页(async (page) => {
  await 叫(page, "set屏", "/leads");
  await expect.poll(() => 附件数(page)).toBe(0);
  await 叫(page, "set屏", "/customers");
  await expect.poll(() => 附件数(page)).toBe(2);
  await 叫(page, "set人", "u2");
  await expect.poll(() => 附件数(page)).toBe(0);
  await 拖一趟(page);
  expect(await 附件数(page)).toBe(0);
}), 60_000);

it("刷新整页：附件没了，照旧提示要重新选", () => 开页(async (page) => {
  await page.reload();
  await 挂(page);
  await page.getByText("附件没留住").waitFor();
  expect(await 附件数(page)).toBe(0);
}), 60_000);

for (const 换屏 of [false, true]) it(`文件还在读的时候拖宽窄${换屏 ? "，中间开了新一屏：读完不带过来" : "：读完只有一份，不丢不重"}`, () => 开页(async (page) => {
  await page.evaluate(() => {
    const w = window as unknown as { __放: () => void };
    const 闸 = new Promise<void>((r) => { w.__放 = r; });
    const 原 = Blob.prototype.text;
    Blob.prototype.text = async function () { await 闸; return 原.call(this); };
  });
  await page.locator('input[type="file"]').first().setInputFiles({ name: "丙备注.txt", mimeType: "text/plain", buffer: Buffer.from("示例内容") });
  await 支(page, 390);
  if (换屏) await 叫(page, "新起一屏", "/customers");
  await page.evaluate(() => (window as unknown as { __放: () => void }).__放());
  await expect.poll(() => 附件数(page)).toBe(换屏 ? 0 : 3);
  await 支(page, 1280);
  expect(await 附件数(page)).toBe(换屏 ? 0 : 3);
}), 60_000);

const 卡丙 = (page: Page) => page.evaluate(() => {
  const w = window as unknown as { __放: () => void };
  const 闸 = new Promise<void>((r) => { w.__放 = r; });
  const 原 = Blob.prototype.text;
  Blob.prototype.text = async function () { if ((this as File).name === "丙备注.txt") await 闸; return 原.call(this); };
});
const 放 = async (page: Page) => { await page.evaluate(() => (window as unknown as { __放: () => void }).__放()); await page.waitForTimeout(300); };
const 名们 = (page: Page) => page.locator('button[aria-label^="移除 "]').evaluateAll((xs) => xs.map((x) => x.getAttribute("aria-label")!.slice(3)).sort());
const 选 = (page: Page, name: string) => page.locator('input[type="file"]').first().setInputFiles({ name, mimeType: "text/plain", buffer: Buffer.from("示例内容") });
it("R1 读丙时拖窄、再选丁：丁不被盖掉", () => 开页(async (page) => {
  await 卡丙(page); await 选(page, "丙备注.txt"); await 支(page, 390); await 选(page, "丁.txt");
  await page.getByRole("button", { name: "移除 丁.txt" }).waitFor();
  await 放(page);
  expect(await 名们(page)).toContain("丁.txt");
}), 60_000);
it("R2 读丙时拖窄、把甲移除：甲不回来", () => 开页(async (page) => {
  await 卡丙(page); await 选(page, "丙备注.txt"); await 支(page, 390);
  await page.getByRole("button", { name: "移除 甲清单.txt" }).click();
  await 放(page);
  expect(await 名们(page)).not.toContain("甲清单.txt");
}), 60_000);
it("R3 读丙时拖窄、发出去：发过的甲乙不回来", () => 开页(async (page) => {
  await 卡丙(page); await 选(page, "丙备注.txt"); await 支(page, 390);
  await page.locator("textarea").first().press("Enter");
  await expect.poll(() => 附件数(page)).toBe(0);
  await 放(page);
  expect(await 名们(page)).not.toContain("甲清单.txt");
}), 60_000);
it("R4 不拖、读丙时发出去：发过的甲乙不回来", () => 开页(async (page) => {
  await 卡丙(page); await 选(page, "丙备注.txt");
  await page.locator("textarea").first().press("Enter");
  await expect.poll(() => 附件数(page)).toBe(0);
  await 放(page);
  expect(await 名们(page)).not.toContain("甲清单.txt");
}), 60_000);

it("手机一次选几张同名图：不互相顶掉；再选一次接着补序号", async () => {
  const page = await browser.newPage();
  page.setDefaultTimeout(8000);
  try {
    await page.route("http://t1789.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><meta charset='utf-8'><div id='root'></div>" }));
    await page.goto("http://t1789.test/#only-img");
    await page.addScriptTag({ content: bundle });
    const 图 = { name: "image.png", mimeType: "image/png", buffer: Buffer.from("x") };
    await page.locator('input[type="file"]').setInputFiles([图, 图]);
    await expect.poll(() => 附件数(page)).toBe(2);
    await page.locator('input[type="file"]').setInputFiles([图]);
    await expect.poll(() => 名们(page)).toEqual(["image-2.png", "image-3.png", "image.png"]);
  } finally { await page.close(); }
}, 60_000);
